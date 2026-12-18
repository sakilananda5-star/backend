const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const { parseOccurredAt } = require('../utils/datetime');
const {
  ensurePlainObject,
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

const ALLOWED_STATUSES = ['suggested', 'approved', 'ordered', 'received', 'rejected', 'cancelled'];
const ALLOWED_PRIORITIES = ['high', 'medium', 'low'];
const SORT_FIELDS = Object.freeze({
  priority: 'priority',
  sku: 'sku',
  stock_on_hand: 'stock_on_hand',
  recommended_quantity: 'recommended_quantity',
  request_status: 'request_status',
  requested_at: 'requested_at'
});
const PRIORITY_RANK = Object.freeze({ high: 1, medium: 2, low: 3 });

function computeRecommendedQuantity(stockOnHand, safetyStock) {
  return Math.max(2 * safetyStock - stockOnHand, safetyStock, 1);
}

function computePriority(stockOnHand, safetyStock) {
  if (stockOnHand === 0 || stockOnHand <= Math.floor(safetyStock / 2)) {
    return 'high';
  }
  if (stockOnHand < safetyStock) {
    return 'medium';
  }
  return 'low';
}

function serializeRestockRow(row, isDerived = false) {
  const stockOnHand = toNumber(row.stock_on_hand);
  const safetyStock = toNumber(row.safety_stock);
  const recommendedQty = isDerived
    ? computeRecommendedQuantity(stockOnHand, safetyStock)
    : toNumber(row.recommended_quantity);

  return {
    restock_request_id: isDerived ? null : Number(row.restock_request_id),
    variant_id: Number(row.variant_id),
    sku: row.sku,
    product_name: row.product_name,
    stock_on_hand: stockOnHand,
    safety_stock: safetyStock,
    recommended_quantity: recommendedQty,
    unit_price: toNumber(row.unit_price),
    supplier_id: row.supplier_id === null || row.supplier_id === undefined ? null : Number(row.supplier_id),
    supplier_name: row.supplier_name ?? null,
    priority: computePriority(stockOnHand, safetyStock),
    request_status: isDerived ? 'suggested' : row.request_status,
    is_derived: isDerived,
    cancel_reason: isDerived ? null : (row.cancel_reason ?? null),
    requested_at: isDerived ? null : toIsoTimestamp(row.requested_at),
    approved_at: isDerived ? null : toIsoTimestamp(row.approved_at),
    ordered_at: isDerived ? null : toIsoTimestamp(row.ordered_at),
    received_at: isDerived ? null : toIsoTimestamp(row.received_at)
  };
}

function serializeHistoryRow(row) {
  return {
    restock_history_id: Number(row.restock_history_id),
    restock_request_id: Number(row.restock_request_id),
    previous_status: row.previous_status ?? null,
    next_status: row.next_status,
    changed_by: Number(row.changed_by),
    changed_by_name: row.changed_by_name ?? null,
    change_note: row.change_note ?? null,
    changed_at: toIsoTimestamp(row.changed_at)
  };
}

function compareItems(a, b, sortBy, sortDir) {
  const factor = sortDir === 'DESC' ? -1 : 1;

  if (sortBy === 'priority') {
    const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (diff !== 0) return diff * factor;
    return a.stock_on_hand - b.stock_on_hand;
  }

  if (sortBy === 'stock_on_hand' || sortBy === 'recommended_quantity') {
    return (a[sortBy] - b[sortBy]) * factor;
  }

  const left = String(a[sortBy] ?? '');
  const right = String(b[sortBy] ?? '');
  return left.localeCompare(right) * factor;
}

function createRestockService(repository) {
  async function list(query = {}) {
    const requestStatus = parseOptionalEnumQuery(query.request_status, 'request_status', ALLOWED_STATUSES);
    const priority = parseOptionalEnumQuery(query.priority, 'priority', ALLOWED_PRIORITIES);
    const sku = parseOptionalSearchQuery(query.sku, 64);
    const supplierId = query.supplier_id === undefined || query.supplier_id === ''
      ? null
      : parsePositiveIntId(query.supplier_id, 'supplier_id');

    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_FIELDS,
      defaultSortBy: 'priority',
      defaultSortDir: 'asc'
    });

    try {
      const { recorded, derivedLowStock } = await repository.findAllRecordedAndDerivedLowStock();

      const combined = [
        ...recorded.map((row) => serializeRestockRow(row, false)),
        ...derivedLowStock.map((row) => serializeRestockRow(row, true))
      ];

      const filtered = combined.filter((item) => {
        if (requestStatus && item.request_status !== requestStatus) {
          return false;
        }
        if (priority && item.priority !== priority) {
          return false;
        }
        if (supplierId !== null && item.supplier_id !== supplierId) {
          return false;
        }
        if (sku && !item.sku.toLowerCase().includes(sku.toLowerCase())) {
          return false;
        }
        return true;
      });

      filtered.sort((a, b) => compareItems(a, b, paging.sortBy, paging.sortDir));

      const total = filtered.length;
      const paged = filtered.slice(paging.offset, paging.offset + paging.limit);

      return {
        data: paged,
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar kebutuhan restock tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');

    try {
      const row = await repository.findById(requestId);
      if (!row) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return serializeRestockRow(row, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Detail permintaan restock tidak tersedia.'
      });
    }
  }

  async function getHistory(rawId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');

    try {
      const existing = await repository.findById(requestId);
      if (!existing) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      const history = await repository.findHistory(requestId);
      return history.map(serializeHistoryRow);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Histori restock tidak tersedia.'
      });
    }
  }

  async function create(body, actorUserId) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ['variant_id', 'supplier_id', 'recommended_quantity', 'note']);

    const variantId = parseRequiredPositiveInt(payload.variant_id, 'variant_id');
    const supplierId = payload.supplier_id === undefined
      ? undefined
      : parseOptionalNullablePositiveInt(payload.supplier_id, 'supplier_id');
    const recommendedQuantity = payload.recommended_quantity === undefined
      ? undefined
      : parseRequiredPositiveInt(payload.recommended_quantity, 'recommended_quantity');
    const note = payload.note === undefined
      ? null
      : parseOptionalNullableString(payload.note, 'note', 500);

    try {
      const created = await repository.create({
        variant_id: variantId,
        supplier_id: supplierId,
        recommended_quantity: recommendedQuantity,
        requested_by: actorUserId,
        note
      });

      return serializeRestockRow(created, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal membuat permintaan restock.'
      });
    }
  }

  async function approve(rawId, body, actorUserId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');
    const payload = body === undefined ? {} : ensurePlainObject(body);
    rejectUnknownFields(payload, ['note']);
    const note = payload.note === undefined
      ? 'Disetujui oleh Owner'
      : parseOptionalNullableString(payload.note, 'note', 500);

    try {
      const updated = await repository.transitionStatus(requestId, {
        allowedFrom: ['suggested'],
        nextStatus: 'approved',
        actorUserId,
        note
      });

      if (!updated) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return serializeRestockRow(updated, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal menyetujui permintaan restock.'
      });
    }
  }

  async function order(rawId, body, actorUserId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');
    const payload = body === undefined ? {} : ensurePlainObject(body);
    rejectUnknownFields(payload, ['note']);
    const note = payload.note === undefined
      ? 'PO lokal diterbitkan'
      : parseOptionalNullableString(payload.note, 'note', 500);

    try {
      const updated = await repository.transitionStatus(requestId, {
        allowedFrom: ['approved'],
        nextStatus: 'ordered',
        actorUserId,
        note
      });

      if (!updated) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return serializeRestockRow(updated, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui status pesanan restock.'
      });
    }
  }

  async function receive(rawId, body, actorUserId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');
    const payload = body === undefined ? {} : ensurePlainObject(body);
    rejectUnknownFields(payload, ['received_quantity', 'reference_code', 'occurred_at', 'notes']);

    const receivedQuantity = payload.received_quantity === undefined
      ? undefined
      : parseRequiredPositiveInt(payload.received_quantity, 'received_quantity');
    const referenceCode = payload.reference_code === undefined
      ? null
      : parseOptionalNullableString(payload.reference_code, 'reference_code', 80);
    const occurredAt = parseOccurredAt(payload.occurred_at, 'occurred_at');
    const notes = payload.notes === undefined
      ? null
      : parseOptionalNullableString(payload.notes, 'notes', 500);

    try {
      const result = await repository.receive(requestId, {
        actorUserId,
        receivedQuantity,
        referenceCode,
        occurredAt,
        notes
      });

      if (!result) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return {
        ...serializeRestockRow(result.request, false),
        stock_transaction_id: result.stock_transaction_id,
        reference_code: result.reference_code,
        received_quantity: result.received_quantity,
        stock_before: result.stock_before,
        stock_after: result.stock_after
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_REFERENCE',
        duplicateMessage: 'Kode referensi penerimaan restock sudah digunakan.',
        unavailableMessage: 'Gagal mencatat penerimaan restock.'
      });
    }
  }

  async function cancel(rawId, body, actorUserId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');
    const payload = ensurePlainObject(body, 'Payload pembatalan restock harus berupa objek JSON.');
    rejectUnknownFields(payload, ['reason']);
    const reason = parseRequiredString(payload.reason, 'reason', 500);

    try {
      const updated = await repository.transitionStatus(requestId, {
        allowedFrom: ['suggested', 'approved', 'ordered'],
        nextStatus: 'cancelled',
        actorUserId,
        cancelReason: reason,
        note: `Dibatalkan: ${reason}`
      });

      if (!updated) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return serializeRestockRow(updated, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal membatalkan permintaan restock.'
      });
    }
  }

  async function restore(rawId, body, actorUserId) {
    const requestId = parsePositiveIntId(rawId, 'restock_request_id');
    const payload = body === undefined ? {} : ensurePlainObject(body);
    rejectUnknownFields(payload, ['note']);
    const note = payload.note === undefined
      ? 'Usulan restock dipulihkan'
      : parseOptionalNullableString(payload.note, 'note', 500);

    try {
      const updated = await repository.transitionStatus(requestId, {
        allowedFrom: ['cancelled', 'rejected'],
        nextStatus: 'suggested',
        actorUserId,
        note
      });

      if (!updated) {
        throw new ApiError(404, 'RESTOCK_NOT_FOUND', 'Permintaan restock tidak ditemukan.');
      }

      return serializeRestockRow(updated, false);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memulihkan permintaan restock.'
      });
    }
  }

  return {
    approve,
    cancel,
    create,
    getById,
    getHistory,
    list,
    order,
    receive,
    restore
  };
}

module.exports = {
  computePriority,
  computeRecommendedQuantity,
  createRestockService,
  serializeRestockRow
};
