const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');

process.env.PORT = process.env.PORT || '3000';
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.DB_PORT || '3306';
process.env.DB_NAME = process.env.DB_NAME || 'test_database';
process.env.DB_USER = process.env.DB_USER || 'test_user';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test-only-password';
process.env.DB_CONNECTION_LIMIT = process.env.DB_CONNECTION_LIMIT || '1';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-with-more-than-thirty-two-bytes';
process.env.JWT_ISSUER = process.env.JWT_ISSUER || 'sot-backend-tests';
process.env.JWT_AUDIENCE = process.env.JWT_AUDIENCE || 'sot-backend-test-client';

const createApp = require('../src/app');
const ApiError = require('../src/utils/ApiError');

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function createAuthStub() {
  const users = {
    'owner-token': {
      user_id: 1,
      full_name: 'Sakila Putri',
      email: 'sakila@hijabsakila.id',
      role_name: 'Owner'
    },
    'admin-token': {
      user_id: 2,
      full_name: 'Admin Gudang',
      email: 'admin@hijabsakila.id',
      role_name: 'Admin Gudang'
    }
  };

  return {
    async authenticate(token) {
      const user = users[token];
      if (!user) {
        throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
      }
      return { user, token: { jti: `${token}-jti`, exp: 9999999999 } };
    }
  };
}

function createMasterDataStubs() {
  return {
    categories: {
      async list() {
        return {
          data: [{ category_id: 1, category_name: 'Daily Wear', is_active: true }],
          meta: { page: 1, page_size: 20, total: 1, total_pages: 1 }
        };
      },
      async getById(id) {
        return { category_id: Number(id), category_name: 'Daily Wear', is_active: true };
      },
      async create(body) {
        return { category_id: 4, category_name: body.category_name, is_active: true };
      },
      async update(id, body) {
        return { category_id: Number(id), category_name: body.category_name || 'Daily Wear', is_active: true };
      },
      async remove(id) {
        return { category_id: Number(id), category_name: 'Daily Wear', is_active: false };
      }
    },
    suppliers: {
      async list() {
        return {
          data: [{ supplier_id: 1, supplier_name: 'CV Berkah Textile', supplier_status: 'active', categories: ['Voal'] }],
          meta: { page: 1, page_size: 20, total: 1, total_pages: 1 }
        };
      },
      async getById(id) {
        return { supplier_id: Number(id), supplier_name: 'CV Berkah Textile', supplier_status: 'active', categories: ['Voal'] };
      },
      async create(body) {
        return { supplier_id: 4, supplier_name: body.supplier_name, supplier_status: 'active', categories: [] };
      },
      async update(id, body) {
        return { supplier_id: Number(id), supplier_name: body.supplier_name || 'CV Berkah Textile', supplier_status: 'active', categories: [] };
      },
      async remove(id) {
        return { supplier_id: Number(id), supplier_name: 'CV Berkah Textile', supplier_status: 'inactive', categories: [] };
      }
    },
    products: {
      async list() {
        return {
          data: [{ product_id: 1, product_name: 'Voal Premium', is_active: true, variants: [] }],
          meta: { page: 1, page_size: 20, total: 1, total_pages: 1 }
        };
      },
      async getById(id) {
        return { product_id: Number(id), product_name: 'Voal Premium', is_active: true, variants: [] };
      },
      async create(body) {
        return { product_id: 6, product_name: body.product_name, is_active: true, variants: [] };
      },
      async update(id, body) {
        return { product_id: Number(id), product_name: body.product_name || 'Voal Premium', is_active: true, variants: [] };
      },
      async remove(id) {
        return { product_id: Number(id), product_name: 'Voal Premium', is_active: false, variants: [] };
      }
    },
    variants: {
      async list() {
        return {
          data: [{ variant_id: 1, sku: 'SKL-VL-SQ-CRM', stock_state: 'safe' }],
          meta: { page: 1, page_size: 20, total: 1, total_pages: 1 }
        };
      },
      async getById(id) {
        return { variant_id: Number(id), sku: 'SKL-VL-SQ-CRM', stock_state: 'safe' };
      },
      async createForProduct(productId, body) {
        return { variant_id: 7, product_id: Number(productId), sku: body.sku };
      },
      async update(id, body) {
        return { variant_id: Number(id), sku: 'SKL-VL-SQ-CRM', safety_stock: body.safety_stock ?? 20 };
      },
      async remove(id) {
        return { variant_id: Number(id), sku: 'SKL-VL-SQ-CRM', variant_status: 'inactive' };
      }
    },
    settings: {
      async getAll() {
        return {
          settings: { 'store.name': 'Toko Hijab Sakila' },
          items: [],
          editable_keys: ['store.name', 'inventory.timezone']
        };
      },
      async update(body, actorUserId) {
        return {
          settings: { 'store.name': body['store.name'] },
          items: [{ setting_name: 'store.name', setting_value: body['store.name'], updated_by: actorUserId }],
          editable_keys: ['store.name', 'inventory.timezone']
        };
      }
    }
  };
}

test('master data and settings routes enforce authentication, RBAC, ID validation, and standard envelopes', async () => {
  const app = createApp({}, {
    auth: createAuthStub(),
    ...createMasterDataStubs()
  });

  await withServer(app, async (baseUrl) => {
    for (const path of ['/categories', '/suppliers', '/products', '/variants', '/settings']) {
      const anonymous = await fetch(`${baseUrl}/api/v1${path}`);
      assert.equal(anonymous.status, 401, `Expected 401 for unauthenticated ${path}`);
    }

    const adminReadCategories = await fetch(`${baseUrl}/api/v1/categories`, {
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminReadCategories.status, 200);
    assert.equal((await adminReadCategories.json()).meta.total, 1);

    const adminCreateCategory = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ category_name: 'Baru' })
    });
    assert.equal(adminCreateCategory.status, 403);

    const ownerCreateCategory = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ category_name: 'Baru' })
    });
    assert.equal(ownerCreateCategory.status, 201);

    const invalidCategoryId = await fetch(`${baseUrl}/api/v1/categories/not-a-number`, {
      headers: { authorization: 'Bearer owner-token' }
    });
    const invalidIdBody = await invalidCategoryId.json();
    assert.equal(invalidCategoryId.status, 400);
    assert.equal(invalidIdBody.meta.code, 'INVALID_ID');

    const adminCreateSupplier = await fetch(`${baseUrl}/api/v1/suppliers`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ supplier_name: 'Supplier Baru' })
    });
    assert.equal(adminCreateSupplier.status, 201);

    const adminDeleteSupplier = await fetch(`${baseUrl}/api/v1/suppliers/1`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminDeleteSupplier.status, 403);

    const ownerDeleteSupplier = await fetch(`${baseUrl}/api/v1/suppliers/1`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner-token' }
    });
    assert.equal(ownerDeleteSupplier.status, 200);
    assert.equal((await ownerDeleteSupplier.json()).data.supplier_status, 'inactive');

    const adminCreateVariant = await fetch(`${baseUrl}/api/v1/products/1/variants`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ sku: 'SKL-NEW-01' })
    });
    assert.equal(adminCreateVariant.status, 201);
    assert.equal((await adminCreateVariant.json()).data.product_id, 1);

    const adminDeleteProduct = await fetch(`${baseUrl}/api/v1/products/1`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminDeleteProduct.status, 403);

    const adminDeleteVariant = await fetch(`${baseUrl}/api/v1/variants/1`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminDeleteVariant.status, 403);

    const ownerDeleteVariant = await fetch(`${baseUrl}/api/v1/variants/1`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner-token' }
    });
    assert.equal(ownerDeleteVariant.status, 200);
    assert.equal((await ownerDeleteVariant.json()).data.variant_status, 'inactive');

    const adminSettings = await fetch(`${baseUrl}/api/v1/settings`, {
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminSettings.status, 403);

    const ownerPatchSettings = await fetch(`${baseUrl}/api/v1/settings`, {
      method: 'PATCH',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ 'store.name': 'Toko Hijab Sakila Bogor' })
    });
    const settingsBody = await ownerPatchSettings.json();
    assert.equal(ownerPatchSettings.status, 200);
    assert.equal(settingsBody.data.items[0].updated_by, 1);
  });
});
