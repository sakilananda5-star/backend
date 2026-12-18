const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const { parseOptionalDateRange } = require('../utils/datetime');
const {
  parseOptionalEnumQuery,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  toIsoTimestamp,
  toNumber
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/stock-movements.repository');

const ALLOWED_TYPES = ['stock_in', 'stock_out', 'stock_adjustment'];

function computeStockDelta(row) {
  const quantity = toNumber(row.quantity);

  if (row.transaction_type === 'stock_in') {
    return quantity;
  }

  if (row.transaction_type === 'stock_out') {
    return -quantity;
  }

  if (row.stock_before !== null && row.stock_before !== undefined
    && row.stock_after !== null && row.stock_after !== undefined) {
    return toNumber(row.stock_after) - toNumber(row.stock_before);
  }

  return quantity;
}

function serializeMovement(row) {
  return {
    transaction_id: Number(row.transaction_id),
    transaction_item_id: Number(row.transaction_item_id),
    occurred_at: toIsoTimestamp(row.occurred_at),
    transaction_type: row.transaction_type,
    product_name: row.product_name,
    variant_id: Number(row.variant_id),
    sku: row.sku,
    quantity: toNumber(row.quantity),
    stock_delta: computeStockDelta(row),
    stock_before: row.stock_before === null || row.stock_before === undefined ? null : toNumber(row.stock_before),
    stock_after: row.stock_after === null || row.stock_after === undefined ? null : toNumber(row.stock_after),
    performed_by: Number(row.performed_by),
    performed_by_name: row.performed_by_name,
    reference_code: row.reference_code,
    notes: row.notes ?? null
  };
}

function createStockMovementsService(repository) {
  async function list(query = {}) {
    const transactionType = parseOptionalEnumQuery(
      query.transaction_type,
      'transaction_type',
      ALLOWED_TYPES
    );
    const variantId = query.variant_id === undefined || query.variant_id === ''
      ? null
      : parsePositiveIntId(query.variant_id, 'variant_id');
    const performedBy = query.performed_by === undefined || query.performed_by === ''
      ? null
      : parsePositiveIntId(query.performed_by, 'performed_by');
    const sku = parseOptionalSearchQuery(query.sku, 64);
    const referenceCode = parseOptionalSearchQuery(query.reference_code, 80);
    const { from, to } = parseOptionalDateRange(query);

    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'occurred_at',
      defaultSortDir: 'desc'
    });

    try {
      const { rows, total } = await repository.list({
        transactionType,
        variantId,
        sku,
        performedBy,
        from,
        to,
        referenceCode,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeMovement),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Histori mutasi stok tidak tersedia.'
      });
    }
  }

  return {
    list
  };
}

module.exports = {
  computeStockDelta,
  createStockMovementsService,
  serializeMovement
};
