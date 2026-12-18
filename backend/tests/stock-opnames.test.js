const assert = require('node:assert/strict');
const test = require('node:test');
const { StockOpnamesRepository } = require('../src/repositories/stock-opnames.repository');
const { createStockOpnamesService } = require('../src/services/stock-opnames.service');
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

test('stock opname confirm locks variants, recomputes live difference, writes stock_adjustment, and updates stock atomically', async () => {
  const variantUpdates = [];
  const adjustmentInserts = [];
  const opnameItemUpdates = [];

  const tx = createMockConnection((sql, params) => {
    if (sql.includes('FROM stock_opnames') && sql.includes('FOR UPDATE')) {
      return [[{
        opname_id: 2,
        reference_code: 'SO-010',
        opname_status: 'draft',
        occurred_at: '2026-12-04 10:00:00',
        notes: 'Hitung fisik mingguan'
      }], []];
    }
    if (sql.includes('SELECT opname_item_id, variant_id, physical_quantity, reason')) {
      return [[
        { opname_item_id: 10, variant_id: 3, physical_quantity: 5, reason: 'Kurang 1 unit' },
        { opname_item_id: 11, variant_id: 4, physical_quantity: 56, reason: 'Cocok' }
      ], []];
    }
    if (sql.includes('FROM product_variants') && sql.includes('FOR UPDATE')) {
      return [[
        { variant_id: 3, sku: 'SKL-JR-IN-OLV', stock_on_hand: 6, safety_stock: 12, variant_status: 'active' },
        { variant_id: 4, sku: 'SKL-PR-SQ-WHT', stock_on_hand: 56, safety_stock: 20, variant_status: 'active' }
      ], []];
    }
    if (sql.includes('INSERT INTO stock_transactions')) {
      return [{ insertId: 50 }, []];
    }
    if (sql.includes('INSERT INTO stock_transaction_items')) {
      adjustmentInserts.push(params);
      return [{ insertId: 500 }, []];
    }
    if (sql.includes('UPDATE product_variants')) {
      variantUpdates.push(params);
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('UPDATE stock_opname_items')) {
      opnameItemUpdates.push(params);
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('UPDATE stock_opnames')) {
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes("WHERE role_name = 'Owner'")) {
      return [[{ user_id: 1 }], []];
    }
    if (sql.includes('INSERT INTO notifications')) {
      return [{ insertId: 1 }, []];
    }
    if (sql.includes('FROM stock_opnames AS o')) {
      return [[{
        opname_id: 2,
        reference_code: 'SO-010',
        performed_by: 1,
        performed_by_name: 'Sakila Putri',
        opname_status: 'confirmed',
        occurred_at: '2026-12-04 10:00:00',
        notes: 'Hitung fisik mingguan',
        created_at: '2026-12-04 10:00:00'
      }], []];
    }
    if (sql.includes('FROM stock_opname_items AS i')) {
      return [[
        {
          opname_item_id: 10,
          opname_id: 2,
          variant_id: 3,
          sku: 'SKL-JR-IN-OLV',
          product_name: 'Jersey Premium',
          adjustment_transaction_item_id: 500,
          system_quantity: 6,
          physical_quantity: 5,
          difference_value: -1,
          reason: 'Kurang 1 unit'
        },
        {
          opname_item_id: 11,
          opname_id: 2,
          variant_id: 4,
          sku: 'SKL-PR-SQ-WHT',
          product_name: 'Paris Japan',
          adjustment_transaction_item_id: null,
          system_quantity: 56,
          physical_quantity: 56,
          difference_value: 0,
          reason: 'Cocok'
        }
      ], []];
    }
    return [[], []];
  });

  const repo = new StockOpnamesRepository({
    async getConnection() {
      return tx.connection;
    }
  });

  const result = await repo.confirm(2, 1);
  assert.equal(result.opname_status, 'confirmed');
  assert.equal(adjustmentInserts.length, 1);
  assert.deepEqual(adjustmentInserts[0], [50, 3, 1, 6, 5, 'Kurang 1 unit']);
  assert.deepEqual(variantUpdates, [[5, 3]]);
  assert.deepEqual(opnameItemUpdates, [
    [6, -1, 500, 10],
    [56, 0, null, 11]
  ]);
  assert.equal(tx.state.committed, true);
  assert.equal(tx.state.released, true);
});

test('stock opname rejects editing confirmed opnames and validates negative physical quantities', async () => {
  const confirmedTx = createMockConnection(() => [[{ opname_id: 1, opname_status: 'confirmed' }], []]);
  const repo = new StockOpnamesRepository({
    async getConnection() {
      return confirmedTx.connection;
    }
  });

  await assert.rejects(
    repo.updateDraft(1, { notes: 'ubah' }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'INVALID_OPNAME_STATE'
  );
  assert.equal(confirmedTx.state.rolledBack, true);

  const service = createStockOpnamesService(repo);
  await assert.rejects(
    service.create({
      reference_code: 'SO-011',
      items: [{ variant_id: 1, physical_quantity: -5 }]
    }, 1),
    (error) => error instanceof ApiError && error.statusCode === 422
  );
});
