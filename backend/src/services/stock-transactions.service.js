const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const { parseOccurredAt, parseOptionalDateRange } = require('../utils/datetime');
const {
  ensurePlainObject,
  parseBooleanValue,
  parseEnumValue,
  parseNonNegativeMoney,
  parseOptionalEnumQuery,
  parseOptionalNullablePositiveInt,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredPositiveInt,
  parseRequiredString,
  rejectUnknownFields,
  toIsoTimestamp,
  toNumber
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/stock-transactions.repository');

const ALLOWED_QUERY_TYPES = ['stock_in', 'stock_out', 'stock_adjustment'];
const ALLOWED_CREATE_TYPES = ['stock_in', 'stock_out'];
const ALLOWED_STATUSES = ['draft', 'confirmed', 'cancelled'];
const ALLOWED_CREATE_FIELDS = [
  'transaction_type',
  'reference_code',
  'supplier_id',
  'occurred_at',
  'notes',
  'items',
  'confirm'
];
const ALLOWED_ITEM_FIELDS = ['variant_id', 'quantity', 'unit_price', 'item_note'];

function serializeItem(row) {
  return {
    transaction_item_id: Number(row.transaction_item_id),
    variant_id: Number(row.variant_id),
    sku: row.sku,
    product_name: row.product_name,
    quantity: toNumber(row.quantity),
    unit_price: row.unit_price === null || row.unit_price === undefined ? null : toNumber(row.unit_price),
    stock_before: row.stock_before === null || row.stock_before === undefined ? null : toNumber(row.stock_before),
    stock_after: row.stock_after === null || row.stock_after === undefined ? null : toNumber(row.stock_after),
    item_note: row.item_note ?? null
  };
}

function serializeTransaction(row) {
  return {
    transaction_id: Number(row.transaction_id),
    transaction_type: row.transaction_type,
    reference_code: row.reference_code,
    supplier_id: row.supplier_id === null || row.supplier_id === undefined ? null : Number(row.supplier_id),
    supplier_name: row.supplier_name ?? null,
    performed_by: Number(row.performed_by),
    performed_by_name: row.performed_by_name ?? null,
    transaction_status: row.transaction_status,
    occurred_at: toIsoTimestamp(row.occurred_at),
    notes: row.notes ?? null,
    items: Array.isArray(row.items) ? row.items.map(serializeItem) : [],
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function parseTransactionItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Field items wajib berupa array minimal 1 item.');
  }

  if (rawItems.length > 100) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Maksimal 100 item dalam satu transaksi stok.');
  }

  const seenVariants = new Set();

  return rawItems.map((raw) => {
    const item = ensurePlainObject(raw, 'Setiap item transaksi harus berupa objek JSON.');
    rejectUnknownFields(item, ALLOWED_ITEM_FIELDS);

    const variantId = parseRequiredPositiveInt(item.variant_id, 'items[].variant_id');
    if (seenVariants.has(variantId)) {
      throw new ApiError(422, 'DUPLICATE_ITEM_VARIANT', 'Varian tidak boleh duplikat dalam satu transaksi.');
    }
    seenVariants.add(variantId);

    const quantity = parseRequiredPositiveInt(item.quantity, 'items[].quantity');
    const unitPrice = item.unit_price === undefined || item.unit_price === null
      ? null
      : parseNonNegativeMoney(item.unit_price, 'items[].unit_price');
    const itemNote = item.item_note === undefined
      ? null
      : parseOptionalNullableString(item.item_note, 'items[].item_note', 500);

    return {
      variant_id: variantId,
      quantity,
      unit_price: unitPrice,
      item_note: itemNote
    };
  });
}

function createStockTransactionsService(repository) {
  async function list(query = {}) {
    const transactionType = parseOptionalEnumQuery(
      query.transaction_type,
      'transaction_type',
      ALLOWED_QUERY_TYPES
    );
    const transactionStatus = parseOptionalEnumQuery(
      query.transaction_status,
      'transaction_status',
      ALLOWED_STATUSES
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
        transactionStatus,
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
        data: rows.map(serializeTransaction),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar transaksi stok tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const transactionId = parsePositiveIntId(rawId, 'transaction_id');

    try {
      const tx = await repository.findById(transactionId);
      if (!tx) {
        throw new ApiError(404, 'TRANSACTION_NOT_FOUND', 'Transaksi stok tidak ditemukan.');
      }

      return serializeTransaction(tx);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Detail transaksi stok tidak tersedia.'
      });
    }
  }

  async function create(body, actorUserId) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_CREATE_FIELDS);

    const transactionType = parseEnumValue(
      payload.transaction_type,
      'transaction_type',
      ALLOWED_CREATE_TYPES
    );
    const referenceCode = parseRequiredString(payload.reference_code, 'reference_code', 80);
    const supplierId = payload.supplier_id === undefined
      ? null
      : parseOptionalNullablePositiveInt(payload.supplier_id, 'supplier_id');

    if (transactionType === 'stock_out' && supplierId !== null) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Field supplier_id tidak berlaku untuk transaksi barang keluar.');
    }

    const occurredAt = parseOccurredAt(payload.occurred_at, 'occurred_at');
    const notes = payload.notes === undefined
      ? null
      : parseOptionalNullableString(payload.notes, 'notes', 1000);
    const confirm = payload.confirm === undefined
      ? false
      : parseBooleanValue(payload.confirm, 'confirm');
    const items = parseTransactionItems(payload.items);

    try {
      const created = await repository.create({
        transaction_type: transactionType,
        reference_code: referenceCode,
        supplier_id: supplierId,
        performed_by: actorUserId,
        occurred_at: occurredAt,
        notes,
        items,
        confirm
      });

      return serializeTransaction(created);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_REFERENCE',
        duplicateMessage: 'Kode referensi transaksi sudah digunakan.',
        unavailableMessage: 'Gagal menyimpan transaksi stok.'
      });
    }
  }

  async function confirm(rawId) {
    const transactionId = parsePositiveIntId(rawId, 'transaction_id');

    try {
      const confirmed = await repository.confirm(transactionId);
      if (!confirmed) {
        throw new ApiError(404, 'TRANSACTION_NOT_FOUND', 'Transaksi stok tidak ditemukan.');
      }

      return serializeTransaction(confirmed);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal mengonfirmasi transaksi stok.'
      });
    }
  }

  async function cancel(rawId, body, actorUserId) {
    const transactionId = parsePositiveIntId(rawId, 'transaction_id');
    const payload = ensurePlainObject(body, 'Payload pembatalan transaksi harus berupa objek JSON.');
    rejectUnknownFields(payload, ['reason']);
    const reason = parseRequiredString(payload.reason, 'reason', 500);
    const occurredAt = parseOccurredAt(undefined);

    try {
      const result = await repository.cancel(transactionId, actorUserId, reason, occurredAt);
      if (!result) {
        throw new ApiError(404, 'TRANSACTION_NOT_FOUND', 'Transaksi stok tidak ditemukan.');
      }

      return {
        transaction: serializeTransaction(result.cancelled),
        reversal: result.reversal ? serializeTransaction(result.reversal) : null
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_REFERENCE',
        duplicateMessage: 'Referensi pembalikan transaksi sudah ada.',
        unavailableMessage: 'Gagal membatalkan transaksi stok.'
      });
    }
  }

  return {
    cancel,
    confirm,
    create,
    getById,
    list
  };
}

module.exports = {
  createStockTransactionsService,
  serializeTransaction
};
