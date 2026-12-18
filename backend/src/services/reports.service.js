const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { parseOptionalDateRange } = require('../utils/datetime');
const {
  parseOptionalEnumQuery,
  parsePositiveIntId,
  toNumber
} = require('../utils/validation');
const { serializeMovement } = require('./stock-movements.service');
const { serializeRestockRow } = require('./restock.service');

const ALLOWED_STOCK_STATES = ['low', 'safe'];
const ALLOWED_TRANSACTION_TYPES = ['stock_in', 'stock_out', 'stock_adjustment'];
const ALLOWED_RESTOCK_STATUSES = ['suggested', 'approved', 'ordered', 'received', 'rejected', 'cancelled'];
const ALLOWED_PRIORITIES = ['high', 'medium', 'low'];
const ALLOWED_FORMATS = ['json', 'pdf', 'xlsx'];

function validateFormat(rawFormat) {
  const format = parseOptionalEnumQuery(rawFormat, 'format', ALLOWED_FORMATS) || 'json';

  if (format !== 'json') {
    throw new ApiError(
      422,
      'EXPORT_FORMAT_NOT_APPROVED',
      `Ekspor laporan format ${format.toUpperCase()} belum disahkan untuk diaktifkan.`
    );
  }

  return format;
}

function createReportsService(reportsRepository, restockRepository) {
  async function stockReport(query = {}) {
    validateFormat(query.format);

    const categoryId = query.category_id === undefined || query.category_id === ''
      ? null
      : parsePositiveIntId(query.category_id, 'category_id');
    const supplierId = query.supplier_id === undefined || query.supplier_id === ''
      ? null
      : parsePositiveIntId(query.supplier_id, 'supplier_id');
    const stockState = parseOptionalEnumQuery(query.stock_state, 'stock_state', ALLOWED_STOCK_STATES);

    try {
      const rawRows = await reportsRepository.getStockPosition({
        categoryId,
        supplierId,
        stockState
      });

      const rows = rawRows.map((row) => {
        const stockOnHand = toNumber(row.stock_on_hand);
        const safetyStock = toNumber(row.safety_stock);
        const unitPrice = toNumber(row.unit_price);
        const inventoryValue = row.inventory_value !== undefined
          ? toNumber(row.inventory_value)
          : stockOnHand * unitPrice;

        return {
          variant_id: Number(row.variant_id),
          sku: row.sku,
          product_name: row.product_name,
          category_name: row.category_name,
          supplier_name: row.supplier_name ?? null,
          stock_on_hand: stockOnHand,
          safety_stock: safetyStock,
          stock_state: stockOnHand <= safetyStock ? 'low' : 'safe',
          unit_price: unitPrice,
          inventory_value: inventoryValue
        };
      });

      const totals = rows.reduce((acc, row) => ({
        variant_count: acc.variant_count + 1,
        unit_count: acc.unit_count + row.stock_on_hand,
        inventory_value: acc.inventory_value + row.inventory_value
      }), { variant_count: 0, unit_count: 0, inventory_value: 0 });

      return { rows, totals };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Laporan stok tidak tersedia.'
      });
    }
  }

  async function movementsReport(query = {}) {
    validateFormat(query.format);

    const { from, to } = parseOptionalDateRange(query);
    const transactionType = parseOptionalEnumQuery(
      query.transaction_type,
      'transaction_type',
      ALLOWED_TRANSACTION_TYPES
    );
    const variantId = query.variant_id === undefined || query.variant_id === ''
      ? null
      : parsePositiveIntId(query.variant_id, 'variant_id');
    const performedBy = query.performed_by === undefined || query.performed_by === ''
      ? null
      : parsePositiveIntId(query.performed_by, 'performed_by');

    try {
      const { rows: rawRows, daily: rawDaily } = await reportsRepository.getMovementReport({
        from,
        to,
        transactionType,
        variantId,
        performedBy
      });

      const rows = rawRows.map(serializeMovement);
      const summary = rows.reduce((acc, row) => {
        const next = { ...acc, movement_count: acc.movement_count + 1 };
        if (row.transaction_type === 'stock_in') {
          next.inbound_quantity += row.quantity;
        } else if (row.transaction_type === 'stock_out') {
          next.outbound_quantity += row.quantity;
        } else if (row.transaction_type === 'stock_adjustment') {
          next.adjustment_net += row.stock_delta;
        }
        return next;
      }, {
        movement_count: 0,
        inbound_quantity: 0,
        outbound_quantity: 0,
        adjustment_net: 0
      });

      const daily = rawDaily.map((row) => ({
        date: row.movement_date,
        inbound_quantity: toNumber(row.inbound_quantity),
        outbound_quantity: toNumber(row.outbound_quantity)
      }));

      return { rows, summary, daily };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Laporan mutasi stok tidak tersedia.'
      });
    }
  }

  async function restockReport(query = {}) {
    validateFormat(query.format);

    const requestStatus = parseOptionalEnumQuery(
      query.request_status,
      'request_status',
      ALLOWED_RESTOCK_STATUSES
    );
    const supplierId = query.supplier_id === undefined || query.supplier_id === ''
      ? null
      : parsePositiveIntId(query.supplier_id, 'supplier_id');
    const priority = parseOptionalEnumQuery(query.priority, 'priority', ALLOWED_PRIORITIES);

    try {
      const { recorded, derivedLowStock } = await restockRepository.findAllRecordedAndDerivedLowStock();

      const combined = [
        ...recorded.map((row) => serializeRestockRow(row, false)),
        ...derivedLowStock.map((row) => serializeRestockRow(row, true))
      ];

      const rows = combined
        .filter((item) => {
          if (requestStatus && item.request_status !== requestStatus) return false;
          if (supplierId !== null && item.supplier_id !== supplierId) return false;
          if (priority && item.priority !== priority) return false;
          return true;
        })
        .map((item) => ({
          ...item,
          estimated_cost: item.recommended_quantity * item.unit_price
        }));

      const totals = rows.reduce((acc, row) => ({
        item_count: acc.item_count + 1,
        total_recommended_quantity: acc.total_recommended_quantity + row.recommended_quantity,
        estimated_restock_cost: acc.estimated_restock_cost + row.estimated_cost
      }), {
        item_count: 0,
        total_recommended_quantity: 0,
        estimated_restock_cost: 0
      });

      return { rows, totals };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Laporan kebutuhan restock tidak tersedia.'
      });
    }
  }

  return {
    movementsReport,
    restockReport,
    stockReport
  };
}

module.exports = {
  createReportsService
};
