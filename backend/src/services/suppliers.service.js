const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  ensurePlainObject,
  parseEnumValue,
  parseOptionalEnumQuery,
  parseOptionalNullableEmail,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredString,
  rejectUnknownFields,
  toIsoTimestamp
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/suppliers.repository');

const ALLOWED_STATUSES = ['active', 'inactive'];
const ALLOWED_FIELDS = ['supplier_name', 'phone', 'email', 'address', 'supplier_status', 'categories'];

function parseCategoryLabels(value) {
  if (!Array.isArray(value)) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Field categories harus berupa array teks.');
  }

  if (value.length > 50) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Maksimal 50 label kategori per pemasok.');
  }

  const unique = [];
  const seen = new Set();

  for (const item of value) {
    const label = parseRequiredString(item, 'categories[]', 100);
    const normalizedKey = label.toLowerCase();
    if (!seen.has(normalizedKey)) {
      seen.add(normalizedKey);
      unique.push(label);
    }
  }

  return unique;
}

function serializeSupplier(row) {
  return {
    supplier_id: Number(row.supplier_id),
    supplier_name: row.supplier_name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    address: row.address ?? null,
    supplier_status: row.supplier_status,
    categories: Array.isArray(row.categories) ? row.categories : [],
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function createSuppliersService(repository) {
  async function list(query = {}) {
    const q = parseOptionalSearchQuery(query.q);
    const supplierStatus = parseOptionalEnumQuery(
      query.supplier_status,
      'supplier_status',
      ALLOWED_STATUSES
    );
    const categoryLabel = parseOptionalSearchQuery(query.category_label, 100);
    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'supplier_name',
      defaultSortDir: 'asc'
    });

    try {
      const { rows, total } = await repository.list({
        q,
        supplierStatus,
        categoryLabel,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeSupplier),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Data pemasok tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const supplierId = parsePositiveIntId(rawId, 'supplier_id');

    try {
      const supplier = await repository.findById(supplierId);
      if (!supplier) {
        throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
      }

      return serializeSupplier(supplier);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Data pemasok tidak tersedia.'
      });
    }
  }

  async function create(body) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_FIELDS);

    const supplierName = parseRequiredString(payload.supplier_name, 'supplier_name', 160);
    const phone = payload.phone === undefined
      ? null
      : parseOptionalNullableString(payload.phone, 'phone', 32);
    const email = payload.email === undefined
      ? null
      : parseOptionalNullableEmail(payload.email, 'email', 190);
    const address = payload.address === undefined
      ? null
      : parseOptionalNullableString(payload.address, 'address', 500);
    const supplierStatus = payload.supplier_status === undefined
      ? 'active'
      : parseEnumValue(payload.supplier_status, 'supplier_status', ALLOWED_STATUSES);
    const categories = payload.categories === undefined
      ? []
      : parseCategoryLabels(payload.categories);

    try {
      const created = await repository.create({
        supplier_name: supplierName,
        phone,
        email,
        address,
        supplier_status: supplierStatus,
        categories
      });

      return serializeSupplier(created);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_SUPPLIER',
        duplicateMessage: 'Nama pemasok sudah digunakan.',
        unavailableMessage: 'Gagal menyimpan pemasok.'
      });
    }
  }

  async function update(rawId, body) {
    const supplierId = parsePositiveIntId(rawId, 'supplier_id');
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_FIELDS);

    const patch = {};

    if (Object.prototype.hasOwnProperty.call(payload, 'supplier_name')) {
      patch.supplier_name = parseRequiredString(payload.supplier_name, 'supplier_name', 160);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'phone')) {
      patch.phone = parseOptionalNullableString(payload.phone, 'phone', 32);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'email')) {
      patch.email = parseOptionalNullableEmail(payload.email, 'email', 190);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'address')) {
      patch.address = parseOptionalNullableString(payload.address, 'address', 500);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'supplier_status')) {
      patch.supplier_status = parseEnumValue(payload.supplier_status, 'supplier_status', ALLOWED_STATUSES);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'categories')) {
      patch.categories = parseCategoryLabels(payload.categories);
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field valid harus dikirim untuk pembaruan.');
    }

    try {
      const updated = await repository.update(supplierId, patch);
      if (!updated) {
        throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
      }

      return serializeSupplier(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_SUPPLIER',
        duplicateMessage: 'Nama pemasok sudah digunakan.',
        unavailableMessage: 'Gagal memperbarui pemasok.'
      });
    }
  }

  async function remove(rawId) {
    const supplierId = parsePositiveIntId(rawId, 'supplier_id');

    try {
      const archived = await repository.archiveIfUnused(supplierId);
      if (!archived) {
        throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
      }

      return serializeSupplier(archived);
    } catch (error) {
      throw mapDatabaseError(error, {
        referencedCode: 'SUPPLIER_IN_USE',
        referencedMessage: 'Pemasok masih direferensikan oleh varian produk, transaksi, atau restock.',
        unavailableMessage: 'Gagal mengarsipkan pemasok.'
      });
    }
  }

  return {
    create,
    getById,
    list,
    remove,
    update
  };
}

module.exports = {
  createSuppliersService,
  serializeSupplier
};
