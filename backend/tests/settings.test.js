const assert = require('node:assert/strict');
const test = require('node:test');
const { SettingsRepository } = require('../src/repositories/settings.repository');
const {
  READABLE_SETTING_NAMES,
  createSettingsService
} = require('../src/services/settings.service');
const ApiError = require('../src/utils/ApiError');

test('settings repository queries only requested allowlisted keys and upserts atomically with updated_by', async () => {
  const queries = [];
  let committed = false;
  let released = false;

  const database = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      return [[
        {
          setting_id: 1,
          setting_name: 'store.name',
          setting_value: 'Toko Hijab Sakila Kab. Bogor',
          value_format: 'text',
          updated_by: 1,
          updated_at: '2026-10-23T00:00:00.000Z'
        }
      ], []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {
          committed = true;
        },
        async rollback() {},
        release() {
          released = true;
        },
        async execute(sql, params = []) {
          queries.push({ sql, params });
          if (sql.includes('SELECT setting_id')) {
            return [[
              {
                setting_id: 1,
                setting_name: 'store.name',
                setting_value: 'Toko Hijab Sakila Baru',
                value_format: 'text',
                updated_by: 1,
                updated_at: '2026-12-01T00:00:00.000Z'
              }
            ], []];
          }
          return [{ affectedRows: 1 }, []];
        }
      };
    }
  };

  const repo = new SettingsRepository(database);
  const fetched = await repo.findByNames(READABLE_SETTING_NAMES);
  assert.equal(fetched.length, 1);
  assert.deepEqual(queries[0].params, [...READABLE_SETTING_NAMES]);

  const updated = await repo.upsertMany(
    [{ setting_name: 'store.name', setting_value: 'Toko Hijab Sakila Baru', value_format: 'text' }],
    1,
    READABLE_SETTING_NAMES
  );
  assert.equal(committed, true);
  assert.equal(released, true);
  assert.equal(updated[0].setting_value, 'Toko Hijab Sakila Baru');
  assert.deepEqual(queries[1].params, ['store.name', 'Toko Hijab Sakila Baru', 'text', 1]);
});

test('settings service allows editable keys, filters out non-allowlisted rows, and blocks read-only keys', async () => {
  let savedEntries = null;
  let savedActor = null;

  const service = createSettingsService({
    async findByNames() {
      return [
        {
          setting_name: 'store.name',
          setting_value: 'Toko Hijab Sakila',
          value_format: 'text',
          updated_by: 1,
          updated_at: '2026-10-23T00:00:00.000Z'
        },
        {
          setting_name: 'inventory.restock_formula',
          setting_value: 'max(2 * safety_stock - stock_on_hand, safety_stock)',
          value_format: 'text',
          updated_by: 1,
          updated_at: '2026-10-23T00:00:00.000Z'
        },
        {
          setting_name: 'secret.api_key',
          setting_value: 'should-never-appear',
          value_format: 'text',
          updated_by: 1,
          updated_at: '2026-10-23T00:00:00.000Z'
        }
      ];
    },
    async upsertMany(entries, actorUserId) {
      savedEntries = entries;
      savedActor = actorUserId;
      return entries.map((entry) => ({
        ...entry,
        updated_by: actorUserId,
        updated_at: '2026-12-01T00:00:00.000Z'
      }));
    }
  });

  const all = await service.getAll();
  assert.equal(all.settings['store.name'], 'Toko Hijab Sakila');
  assert.equal(all.settings['secret.api_key'], undefined);
  assert.equal(all.items.some((item) => item.setting_name === 'secret.api_key'), false);

  const updated = await service.update(
    { 'store.name': '  Toko Hijab Sakila Sentul ', 'inventory.timezone': 'Asia/Makassar' },
    7
  );
  assert.equal(savedActor, 7);
  assert.equal(savedEntries.length, 2);
  assert.equal(updated.settings['store.name'], 'Toko Hijab Sakila Sentul');
  assert.equal(updated.settings['inventory.timezone'], 'Asia/Makassar');

  await assert.rejects(
    service.update({}, 7),
    (error) => error instanceof ApiError && error.statusCode === 400 && error.code === 'EMPTY_UPDATE'
  );

  await assert.rejects(
    service.update({ 'inventory.restock_formula': 'custom' }, 7),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'SETTING_NOT_ALLOWED'
  );

  await assert.rejects(
    service.update({ 'inventory.low_stock_operator': '<' }, 7),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'SETTING_NOT_ALLOWED'
  );

  await assert.rejects(
    service.update({ 'unknown.setting': 'x' }, 7),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'SETTING_NOT_ALLOWED'
  );

  await assert.rejects(
    service.update({ 'inventory.timezone': 'Invalid/Timezone' }, 7),
    (error) => error instanceof ApiError && error.statusCode === 422 && error.code === 'INVALID_TIMEZONE'
  );
});
