const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  ensurePlainObject,
  parseBooleanValue,
  parseOptionalBooleanQuery,
  parseOptionalEnumQuery,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredString,
  rejectUnknownFields,
  toBoolean,
  toIsoTimestamp
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/products.repository');
const {
  ensureActiveReferences,
  mapVariantDatabaseError,
  parseVariantCreatePayload,
  serializeVariant
} = require('./variants.service');

const ALLOWED_STOCK_STATES = ['low', 'safe'];
const ALLOWED_CREATE_FIELDS = ['product_name', 'description', 'is_active', 'variants'];
const ALLOWED_PATCH_FIELDS = ['product_name', 'description', 'is_active'];

function serializeProduct(row) {
  const variants = Array.isArray(row.variants) ? row.variants.map(serializeVariant) : [];
  return {
    product_id: Number(row.product_id),
    product_name: row.product_name,
    description: row.description ?? null,
    is_active: toBoolean(row.is_active),
    variants,
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function parseVariantsArray(rawVariants) {
  if (!Array.isArray(rawVariants)) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Field variants harus berupa array.');
  }

  if (rawVariants.length > 50) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Maksimal 50 varian dalam satu permintaan pembuatan produk.');
  }

  const parsed = rawVariants.map((item) => parseVariantCreatePayload(item));
  const seenSkus = new Set();
  const seenBarcodes = new Set();

  for (const variant of parsed) {
    const skuKey = variant.sku.toLowerCase();
    if (seenSkus.has(skuKey)) {
      throw new ApiError(409, 'DUPLICATE_SKU', 'SKU duplikat ditemukan pada daftar varian.');
    }
    seenSkus.add(skuKey);

    if (variant.barcode !== null) {
      const barcodeKey = variant.barcode.toLowerCase();
      if (seenBarcodes.has(barcodeKey)) {
        throw new ApiError(409, 'DUPLICATE_BARCODE', 'Barcode duplikat ditemukan pada daftar varian.');
      }
      seenBarcodes.add(barcodeKey);
    }
  }

  return parsed;
}

function createProductsService(repository, variantsRepository) {
  async function list(query = {}) {
    const q = parseOptionalSearchQuery(query.q);
    const categoryId = query.category_id === undefined || query.category_id === ''
      ? null
      : parsePositiveIntId(query.category_id, 'category_id');
    const stockState = parseOptionalEnumQuery(query.stock_state, 'stock_state', ALLOWED_STOCK_STATES);
    const isActive = parseOptionalBooleanQuery(query.is_active, 'is_active');
    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'product_name',
      defaultSortDir: 'asc'
    });

    try {
      const { rows, total } = await repository.list({
        q,
        categoryId,
        stockState,
        isActive,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeProduct),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar produk tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const productId = parsePositiveIntId(rawId, 'product_id');

    try {
      const product = await repository.findById(productId);
      if (!product) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
      }

      return serializeProduct(product);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Detail produk tidak tersedia.'
      });
    }
  }

  async function create(body) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_CREATE_FIELDS);

    const productName = parseRequiredString(payload.product_name, 'product_name', 160);
    const description = payload.description === undefined
      ? null
      : parseOptionalNullableString(payload.description, 'description', 500);
    const isActive = payload.is_active === undefined
      ? true
      : parseBooleanValue(payload.is_active, 'is_active');
    const variants = payload.variants === undefined
      ? []
      : parseVariantsArray(payload.variants);

    try {
      const checkedCategories = new Set();
      const checkedSuppliers = new Set();

      for (const variant of variants) {
        const checkCategory = !checkedCategories.has(variant.category_id)
          ? variant.category_id
          : undefined;
        const checkSupplier = variant.preferred_supplier_id !== null
          && !checkedSuppliers.has(variant.preferred_supplier_id)
          ? variant.preferred_supplier_id
          : undefined;

        await ensureActiveReferences(variantsRepository, {
          categoryId: checkCategory,
          supplierId: checkSupplier
        });

        checkedCategories.add(variant.category_id);
        if (variant.preferred_supplier_id !== null) {
          checkedSuppliers.add(variant.preferred_supplier_id);
        }
      }

      const created = await repository.create({
        product_name: productName,
        description,
        is_active: isActive,
        variants
      });

      return serializeProduct(created);
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Gagal menyimpan produk.');
    }
  }

  async function update(rawId, body) {
    const productId = parsePositiveIntId(rawId, 'product_id');
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ALLOWED_PATCH_FIELDS);

    const patch = {};

    if (Object.prototype.hasOwnProperty.call(payload, 'product_name')) {
      patch.product_name = parseRequiredString(payload.product_name, 'product_name', 160);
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
      const updated = await repository.update(productId, patch);
      if (!updated) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
      }

      return serializeProduct(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui produk.'
      });
    }
  }

  async function remove(rawId) {
    const productId = parsePositiveIntId(rawId, 'product_id');

    try {
      const archived = await repository.archive(productId);
      if (!archived) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
      }

      return serializeProduct(archived);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal mengarsipkan produk.'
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
  createProductsService,
  serializeProduct
};
