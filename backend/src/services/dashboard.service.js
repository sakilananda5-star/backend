const ApiError = require('../utils/ApiError');

function parseDate(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, 'INVALID_DATE', `Parameter ${name} harus berformat YYYY-MM-DD.`);
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    throw new ApiError(400, 'INVALID_DATE', `Parameter ${name} harus berformat YYYY-MM-DD.`);
  }

  return value;
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function createDashboardService(repository) {
  async function summary(query) {
    let from = null;
    let to = null;

    if (query.from !== undefined || query.to !== undefined) {
      if (query.from === undefined || query.to === undefined) {
        throw new ApiError(400, 'INVALID_DATE_RANGE', 'Parameter from dan to harus diberikan bersama.');
      }

      from = parseDate(query.from, 'from');
      to = parseDate(query.to, 'to');

      if (from > to) {
        throw new ApiError(400, 'INVALID_DATE_RANGE', 'Parameter from tidak boleh setelah to.');
      }
    }

    try {
      const [inventory, movement, lowStock] = await Promise.all([
        repository.getInventorySummary(),
        repository.getMovementSummary(from, to),
        repository.getLowStockVariants()
      ]);

      return {
        inventory: {
          total_units: toNumber(inventory.total_units),
          variant_count: toNumber(inventory.variant_count),
          low_stock_variant_count: toNumber(inventory.low_stock_variant_count),
          inventory_value: toNumber(inventory.inventory_value)
        },
        movement: {
          inbound_quantity: toNumber(movement.totals.inbound_quantity),
          outbound_quantity: toNumber(movement.totals.outbound_quantity),
          daily: movement.daily.map((row) => ({
            date: row.movement_date,
            inbound_quantity: toNumber(row.inbound_quantity),
            outbound_quantity: toNumber(row.outbound_quantity)
          }))
        },
        low_stock: lowStock
      };
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Data dashboard tidak tersedia.');
    }
  }

  return { summary };
}

module.exports = {
  createDashboardService,
  parseDate
};
