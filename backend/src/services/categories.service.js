const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  ensurePlainObject,
  parseBooleanValue,
  parseOptionalBooleanQuery,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredString,
  rejectUnknownFields,
  toBoolean,
  toIsoTimestamp
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/categories.repository');

const ALLOWED_CREATE_FIELDS = ['category_name', 'description', 'is_active'];
const ALLOWED_PATCH_FIELDS = ['category_name', 'description', 'is_active'];

function serializeCategory(row) {
  return {
    category_id: Number(row.category_id),
    category_name: row.category_name,
    description: row.description ?? null,
    is_active: toBoolean(row.is_active),
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function createCategoriesService(repository) {
  async function list(query = {}) {
    const q = parseOptionalSearchQuery(query.q);
    const isActive = parseOptionalBooleanQuery(query.is_active, 'is_active');
    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'category_name',
      defaultSortDir: 'asc'
    });

    try {
      const { rows, total } = await repository.list({
        q,
        isActive,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeCategory),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Data kategori tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const categoryId = parsePositiveIntId(rawId, 'category_id');

    try {
      const category = await repository.findById(categoryId);
      if (!category) {
        throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan.');
      }

      return serializeCategory(category);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Data kategori tidak tersedia.'
      });
    }
  }

  async function create(body) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_CREATE_FIELDS);

    const categoryName = parseRequiredString(payload.category_name, 'category_name', 100);
    const description = payload.description === undefined
      ? null
      : parseOptionalNullableString(payload.description, 'description', 500);
    const isActive = payload.is_active === undefined
      ? true
      : parseBooleanValue(payload.is_active, 'is_active');

    try {
      const created = await repository.create({
        category_name: categoryName,
        description,
        is_active: isActive
      });

      return serializeCategory(created);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_CATEGORY',
        duplicateMessage: 'Nama kategori sudah digunakan.',
        unavailableMessage: 'Gagal menyimpan kategori.'
      });
    }
  }

  async function update(rawId, body) {
    const categoryId = parsePositiveIntId(rawId, 'category_id');
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_PATCH_FIELDS);

    const patch = {};

    if (Object.prototype.hasOwnProperty.call(payload, 'category_name')) {
      patch.category_name = parseRequiredString(payload.category_name, 'category_name', 100);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'description')) {
      patch.description = parseOptionalNullableString(payload.description, 'description', 500);
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'is_active')) {
      patch.is_active = parseBooleanValue(payload.is_active, 'is_active');
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field valid harus dikirim untuk pembaruan.');
    }

    try {
      const updated = await repository.update(categoryId, patch);
      if (!updated) {
        throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan.');
      }

      return serializeCategory(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_CATEGORY',
        duplicateMessage: 'Nama kategori sudah digunakan.',
        unavailableMessage: 'Gagal memperbarui kategori.'
      });
    }
  }

  async function remove(rawId) {
    const categoryId = parsePositiveIntId(rawId, 'category_id');

    try {
      const archived = await repository.archiveIfUnused(categoryId);
      if (!archived) {
        throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan.');
      }

      return serializeCategory(archived);
    } catch (error) {
      throw mapDatabaseError(error, {
        referencedCode: 'CATEGORY_IN_USE',
        referencedMessage: 'Kategori masih digunakan oleh varian produk.',
        unavailableMessage: 'Gagal mengarsipkan kategori.'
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
  createCategoriesService,
  serializeCategory
};
