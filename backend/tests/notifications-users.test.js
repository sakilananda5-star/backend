const assert = require('node:assert/strict');
const test = require('node:test');
const { NotificationsRepository } = require('../src/repositories/notifications.repository');
const { createNotificationsService } = require('../src/services/notifications.service');
const { UsersRepository } = require('../src/repositories/users.repository');
const { createUsersService } = require('../src/services/users.service');
const ApiError = require('../src/utils/ApiError');

test('notifications repository scopes queries and read updates to the active user and in_app channel only', async () => {
  const queries = [];
  const repo = new NotificationsRepository({
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes('UPDATE notifications')) {
        return [{ affectedRows: params[1] === 1 ? 1 : 0 }, []];
      }
      return [[{
        notification_id: 5,
        user_id: 1,
        variant_id: 2,
        sku: 'SKL-CT-PM-BLK',
        notification_channel: 'in_app',
        notification_title: 'Stok rendah: SKL-CT-PM-BLK',
        notification_message: 'Stok rendah',
        delivery_status: 'read',
        created_at: '2026-12-04 10:00:00',
        read_at: '2026-12-04 10:05:00'
      }], []];
    }
  });

  const service = createNotificationsService(repo);
  const listed = await service.list({}, 1);
  assert.equal(listed.data.length, 1);
  assert.match(queries[0].sql, /notification_channel = 'in_app'/);
  assert.equal(queries[0].params[0], 1);

  const marked = await service.markRead('5', 1);
  assert.equal(marked.delivery_status, 'read');

  await assert.rejects(
    service.markRead('5', 99),
    (error) => error instanceof ApiError && error.statusCode === 404 && error.code === 'NOTIFICATION_NOT_FOUND'
  );
});

test('users service creates pending_setup accounts, prevents self-lockout, and blocks activating users without password', async () => {
  const createdCalls = [];
  const repo = new UsersRepository({
    async execute(sql, params = []) {
      createdCalls.push({ sql, params });
      if (sql.includes('INSERT INTO users')) {
        return [{ insertId: 2 }, []];
      }
      return [[{
        user_id: 2,
        full_name: 'Rina Gudang',
        email: 'rina@hijabsakila.id',
        phone: '08120000',
        role_name: 'Admin Gudang',
        account_status: 'pending_setup',
        created_at: '2026-12-04 10:00:00',
        updated_at: '2026-12-04 10:00:00'
      }], []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async execute(sql) {
          if (sql.includes('FOR UPDATE')) {
            return [[{ user_id: 2, role_name: 'Admin Gudang', account_status: 'pending_setup', has_password: 0 }], []];
          }
          return [[], []];
        }
      };
    }
  });

  const service = createUsersService(repo);
  const created = await service.create({
    full_name: 'Rina Gudang',
    email: 'RINA@hijabsakila.id',
    phone: '08120000',
    role_name: 'Admin Gudang'
  });

  assert.equal(created.account_status, 'pending_setup');
  assert.equal(created.email, 'rina@hijabsakila.id');
  assert.equal('password_hash' in created, false);

  await assert.rejects(
    service.update('1', { role_name: 'Admin Gudang' }, 1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'SELF_LOCKOUT'
  );

  await assert.rejects(
    service.update('1', { account_status: 'inactive' }, 1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'SELF_LOCKOUT'
  );

  await assert.rejects(
    service.remove('1', 1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'SELF_LOCKOUT'
  );

  await assert.rejects(
    service.update('2', { account_status: 'active' }, 1),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'PASSWORD_NOT_CONFIGURED'
  );
});
