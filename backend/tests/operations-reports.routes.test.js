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
    'owner-token': { user_id: 1, full_name: 'Sakila Putri', email: 'sakila@hijabsakila.id', role_name: 'Owner' },
    'admin-token': { user_id: 2, full_name: 'Admin Gudang', email: 'admin@hijabsakila.id', role_name: 'Admin Gudang' }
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

test('Phase 4, 5, and 6 routes enforce RBAC boundaries across transactions, opnames, restock, notifications, users, movements, and reports', async () => {
  const app = createApp({}, {
    auth: createAuthStub(),
    stockTransactions: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; },
      async getById(id) { return { transaction_id: Number(id), transaction_status: 'draft', items: [] }; },
      async create() { return { transaction_id: 10, transaction_status: 'draft', items: [] }; },
      async confirm(id) { return { transaction_id: Number(id), transaction_status: 'confirmed', items: [] }; },
      async cancel(id) { return { transaction: { transaction_id: Number(id), transaction_status: 'cancelled' }, reversal: null }; }
    },
    stockOpnames: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; },
      async getById(id) { return { opname_id: Number(id), opname_status: 'draft', items: [] }; },
      async create() { return { opname_id: 2, opname_status: 'draft', items: [] }; },
      async update(id) { return { opname_id: Number(id), opname_status: 'draft', items: [] }; },
      async confirm(id) { return { opname_id: Number(id), opname_status: 'confirmed', items: [] }; }
    },
    restock: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; },
      async getById(id) { return { restock_request_id: Number(id), request_status: 'suggested' }; },
      async getHistory() { return []; },
      async create() { return { restock_request_id: 1, request_status: 'suggested' }; },
      async approve(id) { return { restock_request_id: Number(id), request_status: 'approved' }; },
      async order(id) { return { restock_request_id: Number(id), request_status: 'ordered' }; },
      async receive(id) { return { restock_request_id: Number(id), request_status: 'received' }; },
      async cancel(id) { return { restock_request_id: Number(id), request_status: 'cancelled' }; },
      async restore(id) { return { restock_request_id: Number(id), request_status: 'suggested' }; }
    },
    notifications: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; },
      async markRead(id) { return { notification_id: Number(id), delivery_status: 'read' }; }
    },
    users: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; },
      async getById(id) { return { user_id: Number(id), role_name: 'Admin Gudang' }; },
      async create() { return { user_id: 3, account_status: 'pending_setup' }; },
      async updateMe(id) { return { user_id: Number(id), full_name: 'Updated' }; },
      async update(id) { return { user_id: Number(id), full_name: 'Updated' }; },
      async remove(id) { return { user_id: Number(id), account_status: 'inactive' }; }
    },
    stockMovements: {
      async list() { return { data: [], meta: { page: 1, page_size: 20, total: 0, total_pages: 0 } }; }
    },
    reports: {
      async stockReport() { return { rows: [], totals: { variant_count: 0, unit_count: 0, inventory_value: 0 } }; },
      async movementsReport() { return { rows: [], summary: { movement_count: 0, inbound_quantity: 0, outbound_quantity: 0, adjustment_net: 0 }, daily: [] }; },
      async restockReport() { return { rows: [], totals: { item_count: 0, total_recommended_quantity: 0, estimated_restock_cost: 0 } }; }
    }
  });

  await withServer(app, async (baseUrl) => {
    const adminCancelTx = await fetch(`${baseUrl}/api/v1/stock-transactions/1/cancel`, {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'test' })
    });
    assert.equal(adminCancelTx.status, 403);

    const adminConfirmOpname = await fetch(`${baseUrl}/api/v1/stock-opnames/1/confirm`, {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminConfirmOpname.status, 403);

    const ownerConfirmOpname = await fetch(`${baseUrl}/api/v1/stock-opnames/1/confirm`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-token' }
    });
    assert.equal(ownerConfirmOpname.status, 200);

    const adminApproveRestock = await fetch(`${baseUrl}/api/v1/restock-requests/1/approve`, {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminApproveRestock.status, 403);

    const adminReceiveRestock = await fetch(`${baseUrl}/api/v1/restock-requests/1/receive`, {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(adminReceiveRestock.status, 200);

    const adminUpdateOwnProfile = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: 'PATCH',
      headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' },
      body: JSON.stringify({ full_name: 'Admin Baru' })
    });
    assert.equal(adminUpdateOwnProfile.status, 200);

    const adminListUsers = await fetch(`${baseUrl}/api/v1/users`, {
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminListUsers.status, 403);

    const adminReadMovements = await fetch(`${baseUrl}/api/v1/stock-movements`, {
      headers: { authorization: 'Bearer admin-token' }
    });
    assert.equal(adminReadMovements.status, 200);

    for (const reportPath of ['/reports/stock', '/reports/movements', '/reports/restock']) {
      const adminReport = await fetch(`${baseUrl}/api/v1${reportPath}`, {
        headers: { authorization: 'Bearer admin-token' }
      });
      assert.equal(adminReport.status, 403, `Expected 403 for Admin Gudang on ${reportPath}`);

      const ownerReport = await fetch(`${baseUrl}/api/v1${reportPath}`, {
        headers: { authorization: 'Bearer owner-token' }
      });
      assert.equal(ownerReport.status, 200, `Expected 200 for Owner on ${reportPath}`);
    }
  });
});
