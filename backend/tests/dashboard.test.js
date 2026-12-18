const assert = require('node:assert/strict');
const test = require('node:test');
const { createDashboardService } = require('../src/services/dashboard.service');
const ApiError = require('../src/utils/ApiError');

function createRepository() {
  const calls = [];
  return {
    calls,
    async getInventorySummary() {
      calls.push(['inventory']);
      return {
        total_units: '153',
        variant_count: 6,
        low_stock_variant_count: '3',
        inventory_value: '3934000.00'
      };
    },
    async getMovementSummary(from, to) {
      calls.push(['movement', from, to]);
      return {
        totals: { inbound_quantity: '24', outbound_quantity: 13 },
        daily: [{ movement_date: '2026-12-01', inbound_quantity: '24', outbound_quantity: '13' }]
      };
    },
    async getLowStockVariants() {
      calls.push(['low-stock']);
      return [{ sku: 'SKU-LOW', stock_on_hand: 8, safety_stock: 15 }];
    }
  };
}

test('dashboard summary returns numeric aggregates and forwards a validated range', async () => {
  const repository = createRepository();
  const service = createDashboardService(repository);

  const result = await service.summary({ from: '2026-12-01', to: '2026-12-04' });

  assert.deepEqual(result, {
    inventory: {
      total_units: 153,
      variant_count: 6,
      low_stock_variant_count: 3,
      inventory_value: 3934000
    },
    movement: {
      inbound_quantity: 24,
      outbound_quantity: 13,
      daily: [{
        date: '2026-12-01',
        inbound_quantity: 24,
        outbound_quantity: 13
      }]
    },
    low_stock: [{ sku: 'SKU-LOW', stock_on_hand: 8, safety_stock: 15 }]
  });
  assert.deepEqual(repository.calls[1], ['movement', '2026-12-01', '2026-12-04']);
});

test('dashboard rejects incomplete, malformed, impossible, and reversed date ranges', async () => {
  const service = createDashboardService(createRepository());

  for (const query of [
    { from: '2026-12-01' },
    { from: '2026-13-01', to: '2026-12-04' },
    { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-12-05', to: '2026-12-04' }
  ]) {
    await assert.rejects(
      service.summary(query),
      (error) => error instanceof ApiError && error.statusCode === 400
    );
  }
});

test('dashboard reports database failures without internal details', async () => {
  const service = createDashboardService({
    async getInventorySummary() {
      throw new Error('private SQL credentials');
    },
    async getMovementSummary() {
      return { totals: {}, daily: [] };
    },
    async getLowStockVariants() {
      return [];
    }
  });

  await assert.rejects(
    service.summary({}),
    (error) => error.statusCode === 503
      && error.message === 'Data dashboard tidak tersedia.'
      && !error.message.includes('private SQL')
  );
});
