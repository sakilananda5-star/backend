const assert = require('node:assert/strict');
const test = require('node:test');
const { SuppliersRepository } = require('../src/repositories/suppliers.repository');
const { createSuppliersService } = require('../src/services/suppliers.service');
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

test('suppliers repository batch-loads categories without N+1 and parameterizes category_label filter', async () => {
  const queries = [];
  const database = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 2 }], []];
      }
      if (sql.includes('SELECT supplier_id, category_label')) {
        return [[
          { supplier_id: 1, category_label: 'Jersey' },
          { supplier_id: 1, category_label: 'Voal' },
          { supplier_id: 2, category_label: 'Ceruty' }
        ], []];
      }

      return [[
        {
          supplier_id: 1,
          supplier_name: 'CV Berkah Textile',
          phone: '0812-8800-1221',
          email: 'supplier@berkahtextile.id',
          address: 'Bogor',
          supplier_status: 'active',
          created_at: '2026-10-23T00:00:00.000Z',
          updated_at: '2026-10-23T00:00:00.000Z'
        },
        {
          supplier_id: 2,
          supplier_name: 'Hijab Supply Bogor',
          phone: '0813-9912-4550',
          email: 'halo@hijabsupply.id',
          address: 'Sentul',
          supplier_status: 'active',
          created_at: '2026-10-23T00:00:00.000Z',
          updated_at: '2026-10-23T00:00:00.000Z'
        }
      ], []];
    }
  };

  const repo = new SuppliersRepository(database);
  const result = await repo.list({
    q: 'Bogor',
    supplierStatus: 'active',
    categoryLabel: 'Voal',
    sortBy: 'supplier_name',
    sortDir: 'ASC',
    limit: 20,
    offset: 0
  });

  assert.equal(queries.length, 3);
  assert.deepEqual(result.rows[0].categories, ['Jersey', 'Voal']);
  assert.deepEqual(result.rows[1].categories, ['Ceruty']);
  assert.deepEqual(queries[2].params, [1, 2]);
});

test('suppliers repository creates supplier with categories atomically and rejects archiving referenced suppliers', async () => {
  const created = createMockConnection((sql) => {
    if (sql.includes('INSERT INTO suppliers')) {
      return [{ insertId: 10 }, []];
    }
    if (sql.includes('INSERT INTO supplier_categories')) {
      return [{ affectedRows: 1 }, []];
    }
    if (sql.includes('FROM suppliers')) {
      return [[{
        supplier_id: 10,
        supplier_name: 'Pemasok Baru',
        phone: null,
        email: 'baru@example.id',
        address: null,
        supplier_status: 'active',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z'
      }], []];
    }
    if (sql.includes('FROM supplier_categories')) {
      return [[{ supplier_id: 10, category_label: 'Voal' }], []];
    }
    return [[], []];
  });

  const repo = new SuppliersRepository({
    async getConnection() {
      return created.connection;
    }
  });

  const row = await repo.create({
    supplier_name: 'Pemasok Baru',
    email: 'baru@example.id',
    categories: ['Voal']
  });

  assert.equal(row.supplier_id, 10);
  assert.deepEqual(row.categories, ['Voal']);
  assert.equal(created.state.committed, true);
  assert.equal(created.state.released, true);

  const referenced = createMockConnection((sql) => {
    if (sql.includes('FOR UPDATE')) {
      return [[{ supplier_id: 1 }], []];
    }
    if (sql.includes('AS ref_count')) {
      return [[{ ref_count: 3 }], []];
    }
    return [[], []];
  });

  const refRepo = new SuppliersRepository({
    async getConnection() {
      return referenced.connection;
    }
  });

  await assert.rejects(
    refRepo.archiveIfUnused(1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'SUPPLIER_IN_USE'
  );
  assert.equal(referenced.state.rolledBack, true);
  assert.equal(referenced.state.released, true);
});

test('suppliers service deduplicates categories, validates email/status, and maps duplicate conflicts', async () => {
  let receivedPayload = null;
  const service = createSuppliersService({
    async create(payload) {
      receivedPayload = payload;
      return {
        supplier_id: 5,
        ...payload,
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z'
      };
    }
  });

  const created = await service.create({
    supplier_name: '  Textile Nusantara  ',
    email: ' INFO@TEXTILE.ID ',
    categories: ['Voal', 'voal', ' Ceruty ']
  });

  assert.equal(created.supplier_name, 'Textile Nusantara');
  assert.equal(created.email, 'info@textile.id');
  assert.deepEqual(receivedPayload.categories, ['Voal', 'Ceruty']);

  await assert.rejects(
    service.create({ supplier_name: 'A', email: 'not-an-email' }),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  await assert.rejects(
    service.create({ supplier_name: 'A', supplier_status: 'deleted' }),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  const conflictService = createSuppliersService({
    async create() {
      const err = new Error('Duplicate entry');
      err.code = 'ER_DUP_ENTRY';
      throw err;
    }
  });

  await assert.rejects(
    conflictService.create({ supplier_name: 'CV Berkah Textile' }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_SUPPLIER'
  );
});
