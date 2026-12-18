const assert = require('node:assert/strict');
const test = require('node:test');
const { StockMovementsRepository } = require('../src/repositories/stock-movements.repository');
const { computeStockDelta, createStockMovementsService } = require('../src/services/stock-movements.service');
const { ReportsRepository } = require('../src/repositories/reports.repository');
const { createReportsService } = require('../src/services/reports.service');
const ApiError = require('../src/utils/ApiError');

test('stock movements computes signed stock_delta and queries confirmed operational tables only', async () => {
  assert.equal(computeStockDelta({ transaction_type: 'stock_in', quantity: 24 }), 24);
  assert.equal(computeStockDelta({ transaction_type: 'stock_out', quantity: 5 }), -5);
  assert.equal(computeStockDelta({ transaction_type: 'stock_adjustment', quantity: 2, stock_before: 8, stock_after: 6 }), -2);

  const queries = [];
  const repo = new StockMovementsRepository({
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }
      return [[{
        transaction_id: 1,
        transaction_item_id: 1,
        occurred_at: '2026-10-23 14:32:00',
        transaction_type: 'stock_in',
        product_name: 'Voal Premium',
        variant_id: 1,
        sku: 'SKL-VL-SQ-CRM',
        quantity: 24,
        stock_before: null,
        stock_after: null,
        performed_by: 1,
        performed_by_name: 'Sakila Putri',
        reference_code: 'INV-1024',
        notes: 'Penerimaan stok harian'
      }], []];
    }
  });

  const service = createStockMovementsService(repo);
  const result = await service.list({ from: '2026-10-01', to: '2026-10-31', sku: 'SKL-VL' });

  assert.equal(result.meta.total, 1);
  assert.equal(result.data[0].stock_delta, 24);
  assert.match(queries[0].sql, /transaction_status = 'confirmed'/);
  assert.doesNotMatch(queries[0].sql, /demo_movement_metrics/);
  assert.doesNotMatch(queries[1].sql, /demo_movement_metrics/);
});

test('reports service reconciles stock, movement, and restock totals from operational data and blocks unapproved export formats', async () => {
  const reportQueries = [];
  const reportsRepo = new ReportsRepository({
    async execute(sql, params = []) {
      reportQueries.push({ sql, params });
      if (sql.includes('FROM product_variants AS v')) {
        return [[
          { variant_id: 2, sku: 'SKL-CT-PM-BLK', product_name: 'Ceruty Babydoll', category_name: 'Premium', supplier_name: 'Hijab Supply Bogor', stock_on_hand: 8, safety_stock: 15, unit_price: '32000.00', inventory_value: '256000.00' },
          { variant_id: 3, sku: 'SKL-JR-IN-OLV', product_name: 'Jersey Premium', category_name: 'Instant', supplier_name: 'CV Berkah Textile', stock_on_hand: 6, safety_stock: 12, unit_price: '35000.00', inventory_value: '210000.00' },
          { variant_id: 5, sku: 'SKL-VL-PM-MOC', product_name: 'Voal Ultrafine', category_name: 'Premium', supplier_name: 'Hijab Supply Bogor', stock_on_hand: 14, safety_stock: 15, unit_price: '30000.00', inventory_value: '420000.00' }
        ], []];
      }
      if (sql.includes('DATE_FORMAT')) {
        return [[{ movement_date: '2026-10-23', inbound_quantity: '24', outbound_quantity: '5' }], []];
      }
      return [[
        { transaction_id: 1, transaction_item_id: 1, occurred_at: '2026-10-23 14:32:00', transaction_type: 'stock_in', reference_code: 'INV-1024', product_name: 'Voal Premium', variant_id: 1, sku: 'SKL-VL-SQ-CRM', quantity: 24, stock_before: null, stock_after: null, performed_by: 1, performed_by_name: 'Sakila Putri', notes: 'In' },
        { transaction_id: 2, transaction_item_id: 2, occurred_at: '2026-10-23 13:10:00', transaction_type: 'stock_out', reference_code: 'TRX-2810', product_name: 'Ceruty Babydoll', variant_id: 2, sku: 'SKL-CT-PM-BLK', quantity: 5, stock_before: null, stock_after: null, performed_by: 1, performed_by_name: 'Sakila Putri', notes: 'Out' },
        { transaction_id: 3, transaction_item_id: 3, occurred_at: '2026-10-22 16:45:00', transaction_type: 'stock_adjustment', reference_code: 'SO-009', product_name: 'Jersey Premium', variant_id: 3, sku: 'SKL-JR-IN-OLV', quantity: 2, stock_before: 8, stock_after: 6, performed_by: 1, performed_by_name: 'Sakila Putri', notes: 'Adj' }
      ], []];
    }
  });

  const restockRepo = {
    async findAllRecordedAndDerivedLowStock() {
      return {
        recorded: [],
        derivedLowStock: [
          { variant_id: 2, sku: 'SKL-CT-PM-BLK', product_name: 'Ceruty Babydoll', stock_on_hand: 8, safety_stock: 15, unit_price: '32000.00', supplier_id: 2, supplier_name: 'Hijab Supply Bogor' }
        ]
      };
    }
  };

  const service = createReportsService(reportsRepo, restockRepo);

  const stock = await service.stockReport({ stock_state: 'low' });
  assert.deepEqual(stock.totals, { variant_count: 3, unit_count: 28, inventory_value: 886000 });

  const movements = await service.movementsReport({ from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(movements.summary, {
    movement_count: 3,
    inbound_quantity: 24,
    outbound_quantity: 5,
    adjustment_net: -2
  });
  assert.equal(movements.daily.length, 1);

  const restock = await service.restockReport({});
  assert.deepEqual(restock.totals, {
    item_count: 1,
    total_recommended_quantity: 22,
    estimated_restock_cost: 704000
  });

  for (const query of reportQueries) {
    assert.doesNotMatch(query.sql, /demo_movement_metrics/);
  }

  await assert.rejects(
    service.stockReport({ format: 'pdf' }),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'EXPORT_FORMAT_NOT_APPROVED'
  );

  await assert.rejects(
    service.movementsReport({ format: 'xlsx' }),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'EXPORT_FORMAT_NOT_APPROVED'
  );
});
