const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { AuthRepository } = require('../src/repositories/auth.repository');
const { bootstrapOwner, validateOwnerPassword } = require('../src/services/owner-bootstrap.service');
const { readHiddenPassword } = require('../src/cli/bootstrap-owner');

test('owner bootstrap hashes a valid password before persistence', async () => {
  let savedHash;
  const repository = {
    async bootstrapOwner(passwordHash) {
      savedHash = passwordHash;
    }
  };
  const hasher = {
    async hash(password, rounds) {
      assert.equal(password, 'a-secure-owner-password');
      assert.equal(rounds, 12);
      return 'bcrypt-hash';
    }
  };

  await bootstrapOwner(repository, 'a-secure-owner-password', hasher);
  assert.equal(savedHash, 'bcrypt-hash');
});

test('owner bootstrap enforces bcrypt-safe password length', () => {
  assert.throws(() => validateOwnerPassword('too-short'), /minimal 12 karakter/);
  assert.throws(() => validateOwnerPassword('x'.repeat(73)), /maksimal 72 byte/);
  assert.doesNotThrow(() => validateOwnerPassword('long-enough-password'));
});

test('CLI password input is hidden and handles terminal editing and UTF-8 chunks', async () => {
  const input = new EventEmitter();
  const output = { text: '', write(value) { this.text += value; } };
  const rawModeCalls = [];
  input.isTTY = true;
  input.setRawMode = (enabled) => rawModeCalls.push(enabled);
  input.resume = () => {};
  input.pause = () => {};

  const passwordPromise = readHiddenPassword('Password: ', input, output);
  input.emit('data', Buffer.from('initial'));
  input.emit('data', Buffer.from('\u007f'));
  input.emit('data', Buffer.from([0xc3]));
  input.emit('data', Buffer.from([0xa9, 0x0d]));

  assert.equal(await passwordPromise, 'initiaé');
  assert.deepEqual(rawModeCalls, [true, false]);
  assert.equal(output.text.includes('initia'), false);
  assert.equal(output.text, 'Password: \n');
});

test('CLI password input rejects non-interactive input', async () => {
  await assert.rejects(
    readHiddenPassword('Password: ', { isTTY: false }, { write() {} }),
    /terminal interaktif/
  );
});

test('owner bootstrap activates exactly one pending seed account transactionally', async () => {
  const operations = [];
  const connection = {
    async beginTransaction() {
      operations.push('begin');
    },
    async execute(sql, parameters) {
      operations.push([sql, parameters]);
      if (sql.includes('SELECT user_id')) {
        return [[{ user_id: 1 }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
    async commit() {
      operations.push('commit');
    },
    async rollback() {
      operations.push('rollback');
    },
    release() {
      operations.push('release');
    }
  };
  const repository = new AuthRepository({
    async getConnection() {
      return connection;
    }
  });

  await repository.bootstrapOwner('bcrypt-hash');

  assert.equal(operations[0], 'begin');
  assert.equal(operations[3], 'commit');
  assert.equal(operations[4], 'release');
  assert.deepEqual(operations[1][1], ['Owner', 'pending_setup']);
  assert.deepEqual(operations[2][1], ['bcrypt-hash', 'active', 1, 'Owner', 'pending_setup']);
  assert.equal(operations[2][0].includes('password_hash = ?'), true);
});

test('owner bootstrap rolls back if more than one eligible account exists', async () => {
  let rolledBack = false;
  let released = false;
  const connection = {
    async beginTransaction() {},
    async execute() {
      return [[{ user_id: 1 }, { user_id: 2 }], []];
    },
    async rollback() {
      rolledBack = true;
    },
    async release() {
      released = true;
    }
  };
  const repository = new AuthRepository({
    async getConnection() {
      return connection;
    }
  });

  await assert.rejects(repository.bootstrapOwner('bcrypt-hash'), /Exactly one pending Owner/);
  assert.equal(rolledBack, true);
  assert.equal(released, true);
});
