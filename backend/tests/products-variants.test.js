const assert = require('node:assert/strict');
const test = require('node:test');
const { ProductsRepository } = require('../src/repositories/products.repository');
const { VariantsRepository } = require('../src/repositories/variants.repository');
const { createProductsService } = require('../src/services/products.service');
const { createVariantsService } = require('../src/services/variants.service');
const ApiError = require('../src/utils/ApiError');

function createMockConnection(handler) {
  const state = {
    began: false,
    committed: false,
    rolledBack: false,
    released: false,
    queries: []
  };

  const connection = {
    async beginTransaction() {
      state.began = true;
    },
    async commit() {
      state.committed = true;
    },
    async rollback() {
      state.rolledBack = true;
    },
    release() {
      state.released = true;
    },
    async execute(sql, params = []) {
      state.queries.push({ sql, params });
      return handler(sql, params);
    }
  };

  return { connection, state };
}

function sampleVariantRow(overrides = {}) {
  return {
    variant_id: 2,
    product_id: 2,
    product_name: 'Ceruty Babydoll',
    category_id: 2,
    category_name: 'Premium',
    preferred_supplier_id: 2,
    supplier_name: 'Hijab Supply Bogor',
    sku: 'SKL-CT-PM-BLK',
    barcode: null,
    material_name: 'Ceruty',
    model_name: 'Pashmina',
    color_or_motif: 'Hitam',
    size_label: '180 x 75 cm',
    stock_on_hand: 8,
    safety_stock: 15,
    unit_price: '32000.00',
    display_tone: '#343b3c',
    variant_status: 'active',
    created_at: '2026-10-23T00:00:00.000Z',
    updated_at: '2026-10-23T00:00:00.000Z',
    ...overrides
  };
}

test('variants service rejects direct stock_on_hand edits and recomputes stock_state when safety_stock changes', async () => {
  const repository = {
    async findCategoryState(id) {
      return id === 2 ? { category_id: 2, is_active: 1 } : null;
    },
    async findSupplierState(id) {
      return id === 2 ? { supplier_id: 2, supplier_status: 'active' } : null;
    },
    async update(variantId, patch) {
      return sampleVariantRow({
        variant_id: variantId,
        stock_on_hand: 8,
        safety_stock: patch.safety_stock ?? 15
      });
    }
  };

  const service = createVariantsService(repository);

  await assert.rejects(
    service.update('2', { stock_on_hand: 99 }),
    (error) => error instanceof ApiError
      && error.statusCode === 422
      && error.code === 'STOCK_DIRECT_UPDATE_FORBIDDEN'
  );

  const loweredThreshold = await service.update('2', { safety_stock: 5 });
  assert.equal(loweredThreshold.stock_on_hand, 8);
  assert.equal(loweredThreshold.safety_stock, 5);
  assert.equal(loweredThreshold.stock_state, 'safe');

  const raisedThreshold = await service.update('2', { safety_stock: 8 });
  assert.equal(raisedThreshold.stock_state, 'low');
});

test('variants service validates active FK references, non-negative numbers, and SKU/barcode uniqueness', async () => {
  let insertedData = null;
  const repository = {
    async findProductState(id) {
      if (id === 1) return { product_id: 1, is_active: 1 };
      if (id === 2) return { product_id: 2, is_active: 0 };
      return null;
    },
    async findCategoryState(id) {
      if (id === 1) return { category_id: 1, is_active: 1 };
      if (id === 9) return { category_id: 9, is_active: 0 };
      return null;
    },
    async findSupplierState(id) {
      if (id === 1) return { supplier_id: 1, supplier_status: 'active' };
      if (id === 8) return { supplier_id: 8, supplier_status: 'inactive' };
      return null;
    },
    async create(productId, data) {
      insertedData = data;
      if (data.sku === 'DUP-SKU') {
        const err = new Error("Duplicate entry 'DUP-SKU' for key 'product_variants.uq_product_variants_sku'");
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      if (data.barcode === 'DUP-BC') {
        const err = new Error("Duplicate entry 'DUP-BC' for key 'product_variants.uq_product_variants_barcode'");
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      return sampleVariantRow({ product_id: productId, ...data });
    }
  };

  const service = createVariantsService(repository);
  const validPayload = {
    sku: 'SKL-NEW-01',
    barcode: '   ',
    category_id: 1,
    preferred_supplier_id: 1,
    material_name: 'Voal',
    model_name: 'Segi empat',
    color_or_motif: 'Sage',
    size_label: '115 x 115 cm',
    stock_on_hand: 0,
    safety_stock: 10,
    unit_price: 28000,
    display_tone: '#AABBCC'
  };

  const created = await service.createForProduct('1', validPayload);
  assert.equal(created.sku, 'SKL-NEW-01');
  assert.equal(insertedData.barcode, null);
  assert.equal(insertedData.display_tone, '#aabbcc');

  await assert.rejects(
    service.createForProduct('999', validPayload),
    (error) => error instanceof ApiError && error.statusCode === 404 && error.code === 'PRODUCT_NOT_FOUND'
  );

  await assert.rejects(
    service.createForProduct('2', validPayload),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'INACTIVE_PRODUCT'
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, category_id: 9 }),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'INVALID_CATEGORY'
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, preferred_supplier_id: 8 }),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'INVALID_SUPPLIER'
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, unit_price: -100 }),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, safety_stock: -1 }),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, sku: 'DUP-SKU' }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_SKU'
  );

  await assert.rejects(
    service.createForProduct('1', { ...validPayload, barcode: 'DUP-BC' }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_BARCODE'
  );
});

test('products service rejects duplicate SKUs within nested variants and creates product + variants atomically', async () => {
  const variantsRepo = {
    async findCategoryState() {
      return { category_id: 1, is_active: 1 };
    },
    async findSupplierState() {
      return { supplier_id: 1, supplier_status: 'active' };
    },
    async insertVariant(productId, data, connection) {
      await connection.execute('INSERT INTO product_variants ...', [productId, data.sku]);
      return 100;
    },
    async findByProductIds(productIds, connection) {
      await connection.execute('SELECT * FROM product_variants WHERE product_id IN (?)', productIds);
      return [sampleVariantRow({ variant_id: 100, product_id: productIds[0], sku: 'SKL-A' })];
    }
  };

  const tx = createMockConnection((sql) => {
    if (sql.includes('INSERT INTO products')) {
      return [{ insertId: 12 }, []];
    }
    if (sql.includes('FROM products')) {
      return [[{
        product_id: 12,
        product_name: 'Silk Scarf',
        description: 'Limited',
        is_active: 1,
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z'
      }], []];
    }
    return [[], []];
  });

  const productsRepo = new ProductsRepository({
    async getConnection() {
      return tx.connection;
    }
  }, variantsRepo);

  const service = createProductsService(productsRepo, variantsRepo);

  const variantItem = {
    sku: 'SKL-A',
    category_id: 1,
    preferred_supplier_id: 1,
    material_name: 'Silk',
    model_name: 'Segi empat',
    color_or_motif: 'Ivory',
    size_label: '115 x 115 cm',
    stock_on_hand: 10,
    safety_stock: 5,
    unit_price: 55000
  };

  await assert.rejects(
    service.create({
      product_name: 'Silk Scarf',
      variants: [variantItem, { ...variantItem, sku: 'skl-a' }]
    }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_SKU'
  );

  const created = await service.create({
    product_name: 'Silk Scarf',
    description: 'Limited',
    variants: [variantItem]
  });

  assert.equal(created.product_id, 12);
  assert.equal(created.variants.length, 1);
  assert.equal(tx.state.committed, true);
  assert.equal(tx.state.released, true);
});

test('products and variants repositories archive without hard delete and bind list filters safely', async () => {
  const archiveTx = createMockConnection((sql) => {
    if (sql.includes('FOR UPDATE')) {
      return [[{ product_id: 2 }], []];
    }
    if (sql.includes('UPDATE products') || sql.includes('UPDATE product_variants')) {
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('FROM products')) {
      return [[{
        product_id: 2,
        product_name: 'Ceruty Babydoll',
        description: null,
        is_active: 0,
        created_at: '2026-10-23T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z'
      }], []];
    }
    return [[sampleVariantRow({ variant_status: 'inactive' })], []];
  });

  const variantsRepo = new VariantsRepository({
    async execute(sql, params = []) {
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }
      return [[sampleVariantRow()], []];
    },
    async getConnection() {
      return archiveTx.connection;
    }
  });

  const productsRepo = new ProductsRepository({
    async getConnection() {
      return archiveTx.connection;
    }
  }, variantsRepo);

  const archived = await productsRepo.archive(2);
  assert.equal(archived.is_active, 0);
  assert.equal(archived.variants[0].variant_status, 'inactive');
  assert.equal(archiveTx.state.committed, true);
  assert.equal(archiveTx.state.queries.some((q) => q.sql.includes('DELETE FROM')), false);

  const listQueries = [];
  const variantListRepo = new VariantsRepository({
    async execute(sql, params = []) {
      listQueries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }
      return [[sampleVariantRow()], []];
    }
  });

  const listed = await variantListRepo.list({
    q: 'SKL-CT',
    categoryId: 2,
    supplierId: 2,
    stockState: 'low',
    variantStatus: 'active',
    sortBy: 'unit_price',
    sortDir: 'DESC',
    limit: 15,
    offset: 0
  });

  assert.equal(listed.total, 1);
  assert.match(listQueries[1].sql, /ORDER BY v\.unit_price DESC, v\.variant_id ASC/);
  assert.deepEqual(listQueries[1].params.slice(-2), ['15', '0']);

  const productListQueries = [];
  const listDb = {
    async execute(sql, params = []) {
      productListQueries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes('FROM product_variants AS v')) {
        return [[sampleVariantRow({ product_id: 2 })], []];
      }
      return [[{
        product_id: 2,
        product_name: 'Ceruty Babydoll',
        description: null,
        is_active: 1,
        created_at: '2026-10-23T00:00:00.000Z',
        updated_at: '2026-10-23T00:00:00.000Z'
      }], []];
    }
  };
  const productsListRepo = new ProductsRepository(listDb, new VariantsRepository(listDb));
  const listedProducts = await productsListRepo.list({
    q: 'Ceruty',
    categoryId: 2,
    stockState: 'low',
    isActive: true,
    sortBy: 'product_name',
    sortDir: 'ASC',
    limit: 20,
    offset: 0
  });

  assert.equal(listedProducts.total, 1);
  assert.equal(listedProducts.rows[0].variants.length, 1);
  assert.equal(productListQueries.length, 3);
  assert.deepEqual(productListQueries[2].params, [2]);
});
