const assert = require('node:assert/strict');
const test = require('node:test');
const { StockTransactionsRepository } = require('../src/repositories/stock-transactions.repository');
const { createStockTransactionsService } = require('../src/services/stock-transactions.service');
const ApiError = require('../src/utils/ApiError');

function createMockConnection(handler) {
  const state = {
    began: false,
    committed: false,
    rolledBack: false,
    released: false,
    queries: []
  };

  const connection = {
    async beginTransaction() {
      state.began = true;
    },
    async commit() {
      state.committed = true;
    },
    async rollback() {
      state.rolledBack = true;
    },
    release() {
      state.released = true;
    },
    async execute(sql, params = []) {
      state.queries.push({ sql, params });
      return handler(sql, params);
    }
  };

  return { connection, state };
}

test('stock transaction confirmation locks variants in ascending order, prevents negative stock, and rolls back atomically', async () => {
  const tx = createMockConnection((sql) => {
    if (sql.includes('FROM stock_transactions') && sql.includes('FOR UPDATE')) {
      return [[{ transaction_id: 10, transaction_type: 'stock_out', transaction_status: 'draft' }], []];
    }
    if (sql.includes('FROM stock_transaction_items')) {
      return [[
        { transaction_item_id: 101, variant_id: 2, quantity: 5 },
        { transaction_item_id: 102, variant_id: 1, quantity: 50 }
      ], []];
    }
    if (sql.includes('FROM product_variants') && sql.includes('FOR UPDATE')) {
      return [[
        { variant_id: 1, sku: 'SKL-1', stock_on_hand: 20, safety_stock: 10, variant_status: 'active' },
        { variant_id: 2, sku: 'SKL-2', stock_on_hand: 15, safety_stock: 5, variant_status: 'active' }
      ], []];
    }
    return [[], []];
  });

  const repo = new StockTransactionsRepository({
    async getConnection() {
      return tx.connection;
    }
  });

  await assert.rejects(
    repo.confirm(10),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'INSUFFICIENT_STOCK'
  );

  assert.equal(tx.state.rolledBack, true);
  assert.equal(tx.state.committed, false);
  assert.equal(tx.state.released, true);
  const lockQuery = tx.state.queries.find((q) => q.sql.includes('FROM product_variants') && q.sql.includes('FOR UPDATE'));
  assert.deepEqual(lockQuery.params, [1, 2]);
  assert.match(lockQuery.sql, /ORDER BY variant_id ASC\s+FOR UPDATE/);
});

test('stock transaction confirm updates balances, records snapshots, emits low-stock notification, and rejects double confirm', async () => {
  const balanceUpdates = [];
  const notifications = [];

  const tx = createMockConnection((sql, params) => {
    if (sql.includes('FROM stock_transactions') && sql.includes('FOR UPDATE')) {
      return [[{ transaction_id: 11, transaction_type: 'stock_out', transaction_status: 'draft' }], []];
    }
    if (sql.includes('SELECT transaction_item_id, variant_id, quantity')) {
      return [[{ transaction_item_id: 201, variant_id: 2, quantity: 4 }], []];
    }
    if (sql.includes('FROM product_variants') && sql.includes('FOR UPDATE')) {
      return [[{ variant_id: 2, sku: 'SKL-CT-PM-BLK', stock_on_hand: 12, safety_stock: 10, variant_status: 'active' }], []];
    }
    if (sql.includes('UPDATE product_variants')) {
      balanceUpdates.push(params);
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('UPDATE stock_transaction_items') || sql.includes('UPDATE stock_transactions')) {
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes("WHERE role_name = 'Owner'")) {
      return [[{ user_id: 1 }], []];
    }
    if (sql.includes('INSERT INTO notifications')) {
      notifications.push(params);
      return [{ insertId: 1 }, []];
    }
    if (sql.includes('FROM stock_transactions AS t')) {
      return [[{
        transaction_id: 11,
        transaction_type: 'stock_out',
        reference_code: 'TRX-900',
        supplier_id: null,
        supplier_name: null,
        performed_by: 1,
        performed_by_name: 'Sakila Putri',
        transaction_status: 'confirmed',
        occurred_at: '2026-12-04 10:00:00',
        notes: 'Penjualan',
        created_at: '2026-12-04 10:00:00',
        updated_at: '2026-12-04 10:00:00'
      }], []];
    }
    if (sql.includes('FROM stock_transaction_items AS i')) {
      return [[{
        transaction_item_id: 201,
        transaction_id: 11,
        variant_id: 2,
        sku: 'SKL-CT-PM-BLK',
        product_name: 'Ceruty Babydoll',
        quantity: 4,
        unit_price: '32000.00',
        stock_before: 12,
        stock_after: 8,
        item_note: null
      }], []];
    }
    return [[], []];
  });

  const repo = new StockTransactionsRepository({
    async getConnection() {
      return tx.connection;
    }
  });

  const confirmed = await repo.confirm(11);
  assert.equal(confirmed.transaction_status, 'confirmed');
  assert.deepEqual(balanceUpdates, [[8, 2]]);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0][0], 1);
  assert.equal(notifications[0][1], 2);
  assert.equal(tx.state.committed, true);

  const alreadyConfirmed = createMockConnection(() => [[{
    transaction_id: 11,
    transaction_type: 'stock_out',
    transaction_status: 'confirmed'
  }], []]);

  const idempotentRepo = new StockTransactionsRepository({
    async getConnection() {
      return alreadyConfirmed.connection;
    }
  });

  await assert.rejects(
    idempotentRepo.confirm(11),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'INVALID_TRANSACTION_STATE'
  );
  assert.equal(alreadyConfirmed.state.rolledBack, true);
});

test('stock transaction cancel creates atomic reversal for confirmed stock_in and prevents negative reversal', async () => {
  const tx = createMockConnection((sql) => {
    if (sql.includes('FROM stock_transactions') && sql.includes('FOR UPDATE')) {
      return [[{
        transaction_id: 5,
        transaction_type: 'stock_in',
        reference_code: 'INV-1021',
        supplier_id: 2,
        transaction_status: 'confirmed'
      }], []];
    }
    if (sql.includes('SELECT transaction_item_id, variant_id, quantity, unit_price')) {
      return [[{ transaction_item_id: 5, variant_id: 5, quantity: 30, unit_price: '30000.00' }], []];
    }
    if (sql.includes('FROM product_variants') && sql.includes('FOR UPDATE')) {
      return [[{ variant_id: 5, sku: 'SKL-VL-PM-MOC', stock_on_hand: 14, safety_stock: 15 }], []];
    }
    if (sql.includes('INSERT INTO stock_transactions')) {
      return [{ insertId: 99 }, []];
    }
    return [[], []];
  });

  const repo = new StockTransactionsRepository({
    async getConnection() {
      return tx.connection;
    }
  });

  await assert.rejects(
    repo.cancel(5, 1, 'Kesalahan input', '2026-12-04 12:00:00'),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'INSUFFICIENT_STOCK'
  );
  assert.equal(tx.state.rolledBack, true);
});

test('stock transactions service validates items, rejects supplier_id on stock_out, and maps duplicate references', async () => {
  const service = createStockTransactionsService({
    async create() {
      const err = new Error('Duplicate entry');
      err.code = 'ER_DUP_ENTRY';
      throw err;
    }
  });

  await assert.rejects(
    service.create({
      transaction_type: 'stock_out',
      reference_code: 'TRX-1',
      supplier_id: 1,
      items: [{ variant_id: 1, quantity: 2 }]
    }, 1),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  await assert.rejects(
    service.create({
      transaction_type: 'stock_in',
      reference_code: 'INV-1',
      items: [
        { variant_id: 1, quantity: 5 },
        { variant_id: 1, quantity: 3 }
      ]
    }, 1),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'DUPLICATE_ITEM_VARIANT'
  );

  await assert.rejects(
    service.create({
      transaction_type: 'stock_in',
      reference_code: 'INV-1024',
      items: [{ variant_id: 1, quantity: 5 }]
    }, 1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_REFERENCE'
  );
});
