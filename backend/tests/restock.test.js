const assert = require('node:assert/strict');
const test = require('node:test');
const { RestockRepository } = require('../src/repositories/restock.repository');
const {
  computePriority,
  computeRecommendedQuantity,
  createRestockService
} = require('../src/services/restock.service');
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

test('restock formula and priority match seed specification for <= safety_stock thresholds', () => {
  assert.equal(computeRecommendedQuantity(8, 15), 22);
  assert.equal(computeRecommendedQuantity(6, 12), 18);
  assert.equal(computeRecommendedQuantity(14, 15), 16);
  assert.equal(computeRecommendedQuantity(15, 15), 15);

  assert.equal(computePriority(8, 15), 'medium');
  assert.equal(computePriority(6, 12), 'high');
  assert.equal(computePriority(14, 15), 'medium');
  assert.equal(computePriority(15, 15), 'low');
});

test('restock service combines recorded requests and derived suggested items without hidden writes', async () => {
  const service = createRestockService({
    async findAllRecordedAndDerivedLowStock() {
      return {
        recorded: [],
        derivedLowStock: [
          {
            variant_id: 2,
            sku: 'SKL-CT-PM-BLK',
            product_name: 'Ceruty Babydoll',
            stock_on_hand: 8,
            safety_stock: 15,
            unit_price: '32000.00',
            supplier_id: 2,
            supplier_name: 'Hijab Supply Bogor'
          },
          {
            variant_id: 3,
            sku: 'SKL-JR-IN-OLV',
            product_name: 'Jersey Premium',
            stock_on_hand: 6,
            safety_stock: 12,
            unit_price: '35000.00',
            supplier_id: 1,
            supplier_name: 'CV Berkah Textile'
          },
          {
            variant_id: 5,
            sku: 'SKL-VL-PM-MOC',
            product_name: 'Voal Ultrafine',
            stock_on_hand: 14,
            safety_stock: 15,
            unit_price: '30000.00',
            supplier_id: 2,
            supplier_name: 'Hijab Supply Bogor'
          }
        ]
      };
    }
  });

  const result = await service.list({ page: '1', page_size: '20' });
  assert.equal(result.meta.total, 3);
  assert.equal(result.data[0].sku, 'SKL-JR-IN-OLV');
  assert.equal(result.data[0].recommended_quantity, 18);
  assert.equal(result.data[0].priority, 'high');
  assert.equal(result.data[1].sku, 'SKL-CT-PM-BLK');
  assert.equal(result.data[1].recommended_quantity, 22);
  assert.equal(result.data[1].request_status, 'suggested');
});

test('restock repository enforces valid status transitions, logs history, and receives into stock_in atomically', async () => {
  const invalidTx = createMockConnection(() => [[{
    restock_request_id: 1,
    variant_id: 2,
    request_status: 'received'
  }], []]);

  const invalidRepo = new RestockRepository({
    async getConnection() {
      return invalidTx.connection;
    }
  });

  await assert.rejects(
    invalidRepo.transitionStatus(1, {
      allowedFrom: ['suggested'],
      nextStatus: 'approved',
      actorUserId: 1,
      note: 'approve'
    }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'INVALID_STATUS_TRANSITION'
  );
  assert.equal(invalidTx.state.rolledBack, true);

  const stockUpdates = [];
  const historyInserts = [];
  const receiveTx = createMockConnection((sql, params) => {
    if (sql.includes('FROM restock_requests') && sql.includes('FOR UPDATE')) {
      return [[{
        restock_request_id: 4,
        variant_id: 2,
        supplier_id: 2,
        recommended_quantity: 22,
        request_status: 'ordered'
      }], []];
    }
    if (sql.includes('FROM product_variants') && sql.includes('FOR UPDATE')) {
      return [[{
        variant_id: 2,
        sku: 'SKL-CT-PM-BLK',
        stock_on_hand: 8,
        unit_price: '32000.00',
        variant_status: 'active'
      }], []];
    }
    if (sql.includes('INSERT INTO stock_transactions')) {
      return [{ insertId: 77 }, []];
    }
    if (sql.includes('INSERT INTO stock_transaction_items')) {
      return [{ insertId: 770 }, []];
    }
    if (sql.includes('UPDATE product_variants')) {
      stockUpdates.push(params);
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('UPDATE restock_requests')) {
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('INSERT INTO restock_request_history')) {
      historyInserts.push(params);
      return [{ insertId: 9 }, []];
    }
    if (sql.includes('FROM restock_requests AS r')) {
      return [[{
        restock_request_id: 4,
        variant_id: 2,
        sku: 'SKL-CT-PM-BLK',
        product_name: 'Ceruty Babydoll',
        stock_on_hand: 30,
        safety_stock: 15,
        unit_price: '32000.00',
        supplier_id: 2,
        supplier_name: 'Hijab Supply Bogor',
        recommended_quantity: 22,
        request_status: 'received',
        cancel_reason: null,
        requested_at: '2026-12-01 09:00:00',
        approved_at: '2026-12-01 10:00:00',
        ordered_at: '2026-12-01 11:00:00',
        received_at: '2026-12-04 10:00:00'
      }], []];
    }
    return [[], []];
  });

  const receiveRepo = new RestockRepository({
    async getConnection() {
      return receiveTx.connection;
    }
  });

  const received = await receiveRepo.receive(4, {
    actorUserId: 2,
    receivedQuantity: 22,
    referenceCode: 'INV-RST-4',
    occurredAt: '2026-12-04 10:00:00',
    notes: 'Barang diterima lengkap'
  });

  assert.equal(received.stock_transaction_id, 77);
  assert.equal(received.stock_before, 8);
  assert.equal(received.stock_after, 30);
  assert.deepEqual(stockUpdates, [[30, 2]]);
  assert.equal(historyInserts.length, 1);
  assert.equal(receiveTx.state.committed, true);
});

test('restock cancel requires a non-empty reason', async () => {
  const service = createRestockService({});
  await assert.rejects(
    service.cancel('1', { reason: '   ' }, 1),
    (error) => error instanceof ApiError && error.statusCode === 422
  );
});
