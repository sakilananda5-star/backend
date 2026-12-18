const assert = require('node:assert/strict');
const test = require('node:test');
const { DashboardRepository } = require('../src/repositories/dashboard.repository');

test('dashboard repository uses fixed parameterized date filters and live tables', async () => {
  const calls = [];
  const database = {
    async execute(sql, parameters = []) {
      calls.push({ sql, parameters });
      if (sql.includes('stock_transactions')) {
        return sql.includes('DATE_FORMAT')
          ? [[{ movement_date: '2026-12-01', inbound_quantity: '10', outbound_quantity: '4' }], []]
          : [[{ inbound_quantity: '10', outbound_quantity: '4' }], []];
      }

      if (sql.includes('product_variants') && sql.includes('WHERE stock_on_hand')) {
        return [[{ sku: 'SKU-LOW', stock_on_hand: 8, safety_stock: 15 }], []];
      }

      return [[{
        total_units: '153',
        variant_count: 6,
        low_stock_variant_count: '3',
        inventory_value: '3934000.00'
      }], []];
    }
  };
  const repository = new DashboardRepository(database);

  const inventory = await repository.getInventorySummary();
  const lowStock = await repository.getLowStockVariants();
  const movement = await repository.getMovementSummary('2026-12-01', '2026-12-04');

  assert.equal(inventory.total_units, '153');
  assert.equal(lowStock[0].sku, 'SKU-LOW');
  assert.equal(movement.totals.inbound_quantity, '10');
  assert.equal(movement.daily[0].movement_date, '2026-12-01');

  const movementQueries = calls.filter((call) => call.sql.includes('stock_transactions'));
  assert.equal(movementQueries.length, 2);
  for (const call of movementQueries) {
    assert.deepEqual(call.parameters, ['2026-12-01', '2026-12-01', '2026-12-04', '2026-12-04']);
    assert.match(call.sql, /transaction_status = 'confirmed'/);
    assert.match(call.sql, /DATE_ADD\(\?, INTERVAL 1 DAY\)/);
    assert.doesNotMatch(call.sql, /2026-12-0[14]/);
  }
});
