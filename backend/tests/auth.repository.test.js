const assert = require('node:assert/strict');
const test = require('node:test');
const { AuthRepository } = require('../src/repositories/auth.repository');

test('auth repository binds login and token values to fixed SQL statements', async () => {
  const calls = [];
  const database = {
    async execute(sql, parameters) {
      calls.push({ sql, parameters });
      return [[{
        user_id: 7,
        full_name: 'Owner',
        email: 'owner@example.test',
        password_hash: 'secret-hash',
        role_name: 'Owner',
        account_status: 'active'
      }], []];
    }
  };
  const repository = new AuthRepository(database);

  await repository.findByEmail("owner@example.test' OR 1=1 --");
  await repository.findActiveByIdAndTokenHash('7', 'a'.repeat(64));
  await repository.revokeToken(7, 'b'.repeat(64), 1_800_000_000);

  assert.deepEqual(calls[0].parameters, ["owner@example.test' OR 1=1 --"]);
  assert.match(calls[0].sql, /WHERE email = \?/);
  assert.deepEqual(calls[1].parameters, ['7', 'a'.repeat(64)]);
  assert.match(calls[1].sql, /expires_at > CURRENT_TIMESTAMP/);
  assert.deepEqual(calls[2].parameters, ['b'.repeat(64), 7, 1_800_000_000]);
  assert.match(calls[2].sql, /FROM_UNIXTIME\(\?\)/);
});
