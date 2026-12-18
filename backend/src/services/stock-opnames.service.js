const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const { parseOccurredAt, parseOptionalDateRange } = require('../utils/datetime');
const {
  ensurePlainObject,
  parseNonNegativeInt,
  parseOptionalEnumQuery,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredPositiveInt,
  parseRequiredString,
  rejectUnknownFields,
  toIsoTimestamp,
  toNumber
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/stock-opnames.repository');

const ALLOWED_STATUSES = ['draft', 'confirmed', 'cancelled'];
const ALLOWED_CREATE_FIELDS = ['reference_code', 'occurred_at', 'notes', 'items'];
const ALLOWED_PATCH_FIELDS = ['occurred_at', 'notes', 'items'];
const ALLOWED_ITEM_FIELDS = ['variant_id', 'physical_quantity', 'reason'];

function serializeOpnameItem(row) {
  return {
    opname_item_id: Number(row.opname_item_id),
    variant_id: Number(row.variant_id),
    sku: row.sku,
    product_name: row.product_name,
    adjustment_transaction_item_id: row.adjustment_transaction_item_id === null || row.adjustment_transaction_item_id === undefined
      ? null
      : Number(row.adjustment_transaction_item_id),
    system_quantity: toNumber(row.system_quantity),
    physical_quantity: toNumber(row.physical_quantity),
    difference_value: toNumber(row.difference_value),
    reason: row.reason ?? null
  };
}

function serializeOpname(row) {
  return {
    opname_id: Number(row.opname_id),
    reference_code: row.reference_code,
    performed_by: Number(row.performed_by),
    performed_by_name: row.performed_by_name ?? null,
    opname_status: row.opname_status,
    occurred_at: toIsoTimestamp(row.occurred_at),
    notes: row.notes ?? null,
    items: Array.isArray(row.items) ? row.items.map(serializeOpnameItem) : [],
    created_at: toIsoTimestamp(row.created_at)
  };
}

function parseOpnameItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Field items wajib berupa array minimal 1 item.');
  }

  if (rawItems.length > 200) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Maksimal 200 item dalam satu sesi stock opname.');
  }

  const seenVariants = new Set();

  return rawItems.map((raw) => {
    const item = ensurePlainObject(raw, 'Setiap item opname harus berupa objek JSON.');
    rejectUnknownFields(item, ALLOWED_ITEM_FIELDS);

    const variantId = parseRequiredPositiveInt(item.variant_id, 'items[].variant_id');
    if (seenVariants.has(variantId)) {
      throw new ApiError(422, 'DUPLICATE_ITEM_VARIANT', 'Varian tidak boleh duplikat dalam satu sesi opname.');
    }
    seenVariants.add(variantId);

    const physicalQuantity = parseNonNegativeInt(item.physical_quantity, 'items[].physical_quantity');
    const reason = item.reason === undefined
      ? null
      : parseOptionalNullableString(item.reason, 'items[].reason', 500);

    return {
      variant_id: variantId,
      physical_quantity: physicalQuantity,
      reason
    };
  });
}

function createStockOpnamesService(repository) {
  async function list(query = {}) {
    const opnameStatus = parseOptionalEnumQuery(query.opname_status, 'opname_status', ALLOWED_STATUSES);
    const performedBy = query.performed_by === undefined || query.performed_by === ''
      ? null
      : parsePositiveIntId(query.performed_by, 'performed_by');
    const referenceCode = parseOptionalSearchQuery(query.reference_code, 80);
    const { from, to } = parseOptionalDateRange(query);

    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'occurred_at',
      defaultSortDir: 'desc'
    });

    try {
      const { rows, total } = await repository.list({
        opnameStatus,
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
        data: rows.map(serializeOpname),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar stock opname tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const opnameId = parsePositiveIntId(rawId, 'opname_id');

    try {
      const opname = await repository.findById(opnameId);
      if (!opname) {
        throw new ApiError(404, 'OPNAME_NOT_FOUND', 'Sesi stock opname tidak ditemukan.');
      }

      return serializeOpname(opname);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Detail stock opname tidak tersedia.'
      });
    }
  }

  async function create(body, actorUserId) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_CREATE_FIELDS);

    const referenceCode = parseRequiredString(payload.reference_code, 'reference_code', 80);
    const occurredAt = parseOccurredAt(payload.occurred_at, 'occurred_at');
    const notes = payload.notes === undefined
      ? null
      : parseOptionalNullableString(payload.notes, 'notes', 1000);
    const items = parseOpnameItems(payload.items);

    try {
      const created = await repository.create({
        reference_code: referenceCode,
        performed_by: actorUserId,
        occurred_at: occurredAt,
        notes,
        items
      });

      return serializeOpname(created);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_REFERENCE',
        duplicateMessage: 'Kode referensi stock opname sudah digunakan.',
        unavailableMessage: 'Gagal membuat sesi stock opname.'
      });
    }
  }

  async function update(rawId, body) {
    const opnameId = parsePositiveIntId(rawId, 'opname_id');
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_PATCH_FIELDS);

    const patch = {};

    if (Object.prototype.hasOwnProperty.call(payload, 'occurred_at')) {
      patch.occurred_at = parseOccurredAt(payload.occurred_at, 'occurred_at');
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'notes')) {
      patch.notes = parseOptionalNullableString(payload.notes, 'notes', 1000);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'items')) {
      patch.items = parseOpnameItems(payload.items);
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field valid harus dikirim untuk pembaruan.');
    }

    try {
      const updated = await repository.updateDraft(opnameId, patch);
      if (!updated) {
        throw new ApiError(404, 'OPNAME_NOT_FOUND', 'Sesi stock opname tidak ditemukan.');
      }

      return serializeOpname(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui sesi stock opname.'
      });
    }
  }

  async function confirm(rawId, actorUserId) {
    const opnameId = parsePositiveIntId(rawId, 'opname_id');

    try {
      const confirmed = await repository.confirm(opnameId, actorUserId);
      if (!confirmed) {
        throw new ApiError(404, 'OPNAME_NOT_FOUND', 'Sesi stock opname tidak ditemukan.');
      }

      return serializeOpname(confirmed);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_REFERENCE',
        duplicateMessage: 'Referensi adjustment opname sudah digunakan pada transaksi stok.',
        unavailableMessage: 'Gagal mengonfirmasi sesi stock opname.'
      });
    }
  }

  return {
    confirm,
    create,
    getById,
    list,
    update
  };
}

module.exports = {
  createStockOpnamesService,
  serializeOpname
};
