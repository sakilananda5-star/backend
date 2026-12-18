const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  ensurePlainObject,
  parseEnumValue,
  parseNonNegativeInt,
  parseNonNegativeMoney,
  parseOptionalEnumQuery,
  parseOptionalNullableHexColor,
  parseOptionalNullablePositiveInt,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredPositiveInt,
  parseRequiredString,
  rejectUnknownFields,
  toBoolean,
  toIsoTimestamp,
  toNumber
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/variants.repository');

const ALLOWED_STATUSES = ['active', 'inactive'];
const ALLOWED_STOCK_STATES = ['low', 'safe'];
const ALLOWED_CREATE_FIELDS = [
  'sku',
  'barcode',
  'category_id',
  'preferred_supplier_id',
  'material_name',
  'model_name',
  'color_or_motif',
  'size_label',
  'stock_on_hand',
  'safety_stock',
  'unit_price',
  'display_tone',
  'variant_status'
];
const ALLOWED_PATCH_FIELDS = [
  'sku',
  'barcode',
  'category_id',
  'preferred_supplier_id',
  'material_name',
  'model_name',
  'color_or_motif',
  'size_label',
  'safety_stock',
  'unit_price',
  'display_tone',
  'variant_status'
];

function serializeVariant(row) {
  const stockOnHand = toNumber(row.stock_on_hand);
  const safetyStock = toNumber(row.safety_stock);

  return {
    variant_id: Number(row.variant_id),
    product_id: Number(row.product_id),
    product_name: row.product_name,
    sku: row.sku,
    barcode: row.barcode ?? null,
    material_name: row.material_name,
    model_name: row.model_name,
    color_or_motif: row.color_or_motif,
    size_label: row.size_label,
    stock_on_hand: stockOnHand,
    safety_stock: safetyStock,
    stock_state: stockOnHand <= safetyStock ? 'low' : 'safe',
    unit_price: toNumber(row.unit_price),
    display_tone: row.display_tone ?? null,
    variant_status: row.variant_status,
    category: {
      category_id: Number(row.category_id),
      category_name: row.category_name
    },
    preferred_supplier: row.preferred_supplier_id === null || row.preferred_supplier_id === undefined
      ? null
      : {
          supplier_id: Number(row.preferred_supplier_id),
          supplier_name: row.supplier_name
        },
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function parseVariantCreatePayload(body) {
  const payload = ensurePlainObject(body, 'Payload varian harus berupa objek JSON.');
  rejectUnknownFields(payload, ALLOWED_CREATE_FIELDS);

  return {
    sku: parseRequiredString(payload.sku, 'sku', 64),
    barcode: payload.barcode === undefined
      ? null
      : parseOptionalNullableString(payload.barcode, 'barcode', 128),
    category_id: parseRequiredPositiveInt(payload.category_id, 'category_id'),
    preferred_supplier_id: payload.preferred_supplier_id === undefined
      ? null
      : parseOptionalNullablePositiveInt(payload.preferred_supplier_id, 'preferred_supplier_id'),
    material_name: parseRequiredString(payload.material_name, 'material_name', 100),
    model_name: parseRequiredString(payload.model_name, 'model_name', 100),
    color_or_motif: parseRequiredString(payload.color_or_motif, 'color_or_motif', 100),
    size_label: parseRequiredString(payload.size_label, 'size_label', 80),
    stock_on_hand: payload.stock_on_hand === undefined
      ? 0
      : parseNonNegativeInt(payload.stock_on_hand, 'stock_on_hand'),
    safety_stock: payload.safety_stock === undefined
      ? 0
      : parseNonNegativeInt(payload.safety_stock, 'safety_stock'),
    unit_price: parseNonNegativeMoney(payload.unit_price, 'unit_price'),
    display_tone: payload.display_tone === undefined
      ? null
      : parseOptionalNullableHexColor(payload.display_tone, 'display_tone'),
    variant_status: payload.variant_status === undefined
      ? 'active'
      : parseEnumValue(payload.variant_status, 'variant_status', ALLOWED_STATUSES)
  };
}

function parseVariantPatchPayload(body) {
  const payload = ensurePlainObject(body, 'Payload pembaruan varian harus berupa objek JSON.');

  if (Object.prototype.hasOwnProperty.call(payload, 'stock_on_hand')) {
    throw new ApiError(
      422,
      'STOCK_DIRECT_UPDATE_FORBIDDEN',
      'Saldo stok tidak dapat diubah langsung; gunakan transaksi stok atau opname.'
    );
  }

  rejectUnknownFields(payload, ALLOWED_PATCH_FIELDS);

  const patch = {};

  if (Object.prototype.hasOwnProperty.call(payload, 'sku')) {
    patch.sku = parseRequiredString(payload.sku, 'sku', 64);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'barcode')) {
    patch.barcode = parseOptionalNullableString(payload.barcode, 'barcode', 128);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'category_id')) {
    patch.category_id = parseRequiredPositiveInt(payload.category_id, 'category_id');
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'preferred_supplier_id')) {
    patch.preferred_supplier_id = parseOptionalNullablePositiveInt(
      payload.preferred_supplier_id,
      'preferred_supplier_id'
    );
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'material_name')) {
    patch.material_name = parseRequiredString(payload.material_name, 'material_name', 100);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'model_name')) {
    patch.model_name = parseRequiredString(payload.model_name, 'model_name', 100);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'color_or_motif')) {
    patch.color_or_motif = parseRequiredString(payload.color_or_motif, 'color_or_motif', 100);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'size_label')) {
    patch.size_label = parseRequiredString(payload.size_label, 'size_label', 80);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'safety_stock')) {
    patch.safety_stock = parseNonNegativeInt(payload.safety_stock, 'safety_stock');
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'unit_price')) {
    patch.unit_price = parseNonNegativeMoney(payload.unit_price, 'unit_price');
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'display_tone')) {
    patch.display_tone = parseOptionalNullableHexColor(payload.display_tone, 'display_tone');
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'variant_status')) {
    patch.variant_status = parseEnumValue(payload.variant_status, 'variant_status', ALLOWED_STATUSES);
  }

  if (Object.keys(patch).length === 0) {
    throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field valid harus dikirim untuk pembaruan.');
  }

  return patch;
}

function mapVariantDatabaseError(error, fallbackMessage) {
  if (error instanceof ApiError) {
    return error;
  }

  if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
    const rawMessage = typeof error.message === 'string' ? error.message : '';
    if (rawMessage.includes('uq_product_variants_barcode') || rawMessage.includes('barcode')) {
      return new ApiError(409, 'DUPLICATE_BARCODE', 'Barcode sudah digunakan oleh varian lain.');
    }

    return new ApiError(409, 'DUPLICATE_SKU', 'SKU sudah digunakan oleh varian lain.');
  }

  return mapDatabaseError(error, {
    foreignKeyCode: 'INVALID_REFERENCE',
    foreignKeyMessage: 'Kategori, produk, atau pemasok yang dipilih tidak valid.',
    unavailableMessage: fallbackMessage
  });
}

async function ensureActiveReferences(repository, { categoryId, supplierId }, connection) {
  if (categoryId !== undefined) {
    const category = await repository.findCategoryState(categoryId, connection);
    if (!category || !toBoolean(category.is_active)) {
      throw new ApiError(422, 'INVALID_CATEGORY', 'Kategori harus merujuk entitas aktif yang valid.');
    }
  }

  if (supplierId !== undefined && supplierId !== null) {
    const supplier = await repository.findSupplierState(supplierId, connection);
    if (!supplier || supplier.supplier_status !== 'active') {
      throw new ApiError(422, 'INVALID_SUPPLIER', 'Pemasok utama harus merujuk pemasok aktif yang valid.');
    }
  }
}

function createVariantsService(repository) {
  async function list(query = {}) {
    const q = parseOptionalSearchQuery(query.q);
    const categoryId = query.category_id === undefined || query.category_id === ''
      ? null
      : parsePositiveIntId(query.category_id, 'category_id');
    const supplierId = query.supplier_id === undefined || query.supplier_id === ''
      ? null
      : parsePositiveIntId(query.supplier_id, 'supplier_id');
    const stockState = parseOptionalEnumQuery(query.stock_state, 'stock_state', ALLOWED_STOCK_STATES);
    const variantStatus = parseOptionalEnumQuery(query.variant_status, 'variant_status', ALLOWED_STATUSES);

    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'variant_id',
      defaultSortDir: 'asc'
    });

    try {
      const { rows, total } = await repository.list({
        q,
        categoryId,
        supplierId,
        stockState,
        variantStatus,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeVariant),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Daftar varian tidak tersedia.');
    }
  }

  async function getById(rawId) {
    const variantId = parsePositiveIntId(rawId, 'variant_id');

    try {
      const variant = await repository.findById(variantId);
      if (!variant) {
        throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Varian produk tidak ditemukan.');
      }

      return serializeVariant(variant);
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Detail varian tidak tersedia.');
    }
  }

  async function createForProduct(rawProductId, body) {
    const productId = parsePositiveIntId(rawProductId, 'product_id');
    const data = parseVariantCreatePayload(body);

    try {
      const product = await repository.findProductState(productId);
      if (!product) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
      }

      if (!toBoolean(product.is_active)) {
        throw new ApiError(422, 'INACTIVE_PRODUCT', 'Produk nonaktif tidak dapat ditambahkan varian baru.');
      }

      await ensureActiveReferences(repository, {
        categoryId: data.category_id,
        supplierId: data.preferred_supplier_id
      });

      const created = await repository.create(productId, data);
      return serializeVariant(created);
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Gagal menyimpan varian produk.');
    }
  }

  async function update(rawId, body) {
    const variantId = parsePositiveIntId(rawId, 'variant_id');
    const patch = parseVariantPatchPayload(body);

    try {
      await ensureActiveReferences(repository, {
        categoryId: patch.category_id,
        supplierId: patch.preferred_supplier_id
      });

      const updated = await repository.update(variantId, patch);
      if (!updated) {
        throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Varian produk tidak ditemukan.');
      }

      return serializeVariant(updated);
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Gagal memperbarui varian produk.');
    }
  }

  async function remove(rawId) {
    const variantId = parsePositiveIntId(rawId, 'variant_id');

    try {
      const archived = await repository.archive(variantId);
      if (!archived) {
        throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Varian produk tidak ditemukan.');
      }

      return serializeVariant(archived);
    } catch (error) {
      throw mapVariantDatabaseError(error, 'Gagal mengarsipkan varian produk.');
    }
  }

  return {
    createForProduct,
    getById,
    list,
    remove,
    update
  };
}

module.exports = {
  createVariantsService,
  ensureActiveReferences,
  mapVariantDatabaseError,
  parseVariantCreatePayload,
  parseVariantPatchPayload,
  serializeVariant
};
