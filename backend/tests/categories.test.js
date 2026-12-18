const assert = require('node:assert/strict');
const test = require('node:test');
const { CategoriesRepository } = require('../src/repositories/categories.repository');
const { createCategoriesService } = require('../src/services/categories.service');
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

test('categories repository parameterizes filters, escapes LIKE wildcards, and uses allowlist sort', async () => {
  const queries = [];
  const database = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)')) {
        return [[{ total: 1 }], []];
      }

      return [[{
        category_id: 1,
        category_name: 'Daily_Wear',
        description: '100% katun',
        is_active: 1,
        created_at: '2026-10-23T00:00:00.000Z',
        updated_at: '2026-10-23T00:00:00.000Z'
      }], []];
    }
  };

  const repo = new CategoriesRepository(database);
  const result = await repo.list({
    q: '100%_test',
    isActive: true,
    sortBy: 'category_name; DROP TABLE categories',
    sortDir: 'DESC',
    limit: 10,
    offset: 20
  });

  assert.equal(result.total, 1);
  assert.equal(result.rows.length, 1);
  assert.equal(queries.length, 2);
  assert.equal(queries[0].params[0], '%100\\%\\_test%');
  assert.equal(queries[0].params[3], 1);
  assert.match(queries[1].sql, /ORDER BY c\.category_name DESC, c\.category_id ASC/);
  assert.doesNotMatch(queries[1].sql, /DROP TABLE/);
  assert.deepEqual(queries[1].params.slice(-2), ['10', '20']);
});

test('categories repository archiveIfUnused rejects referenced categories and soft-archives unused ones', async () => {
  const used = createMockConnection((sql) => {
    if (sql.includes('FOR UPDATE')) {
      return [[{ category_id: 1 }], []];
    }
    if (sql.includes('product_variants')) {
      return [[{ ref_count: 2 }], []];
    }
    return [[], []];
  });

  const usedRepo = new CategoriesRepository({
    async getConnection() {
      return used.connection;
    }
  });

  await assert.rejects(
    usedRepo.archiveIfUnused(1),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'CATEGORY_IN_USE'
  );
  assert.equal(used.state.rolledBack, true);
  assert.equal(used.state.released, true);

  const unused = createMockConnection((sql) => {
    if (sql.includes('FOR UPDATE')) {
      return [[{ category_id: 4 }], []];
    }
    if (sql.includes('product_variants')) {
      return [[{ ref_count: 0 }], []];
    }
    if (sql.includes('UPDATE categories')) {
      return [{ affectedRows: 1 }, []];
    }
    return [[{
      category_id: 4,
      category_name: 'Arsip',
      description: null,
      is_active: 0,
      created_at: '2026-10-23T00:00:00.000Z',
      updated_at: '2026-10-23T00:00:00.000Z'
    }], []];
  });

  const unusedRepo = new CategoriesRepository({
    async getConnection() {
      return unused.connection;
    }
  });

  const archived = await unusedRepo.archiveIfUnused(4);
  assert.equal(archived.is_active, 0);
  assert.equal(unused.state.committed, true);
  assert.equal(unused.state.released, true);
  assert.equal(unused.state.queries.some((q) => q.sql.includes('DELETE FROM')), false);
});

test('categories service validates payloads, pagination, duplicate conflicts, and empty updates', async () => {
  const service = createCategoriesService({
    async list() {
      return {
        rows: [{
          category_id: 1,
          category_name: 'Daily Wear',
          description: 'Harian',
          is_active: 1,
          created_at: '2026-10-23T00:00:00.000Z',
          updated_at: '2026-10-23T00:00:00.000Z'
        }],
        total: 1
      };
    },
    async create() {
      const error = new Error('Duplicate entry');
      error.code = 'ER_DUP_ENTRY';
      throw error;
    },
    async update() {
      return null;
    }
  });

  const listed = await service.list({ page: '1', page_size: '10', is_active: 'true' });
  assert.equal(listed.data[0].is_active, true);
  assert.deepEqual(listed.meta, { page: 1, page_size: 10, total: 1, total_pages: 1 });

  await assert.rejects(
    service.list({ page_size: '101' }),
    (error) => error instanceof ApiError && error.statusCode === 400
  );

  await assert.rejects(
    service.list({ sort_by: 'invalid_column' }),
    (error) => error instanceof ApiError && error.statusCode === 400
  );

  await assert.rejects(
    service.create({ category_name: 'Daily Wear' }),
    (error) => error instanceof ApiError && error.statusCode === 409 && error.code === 'DUPLICATE_CATEGORY'
  );

  await assert.rejects(
    service.create({ category_name: '   ' }),
    (error) => error instanceof ApiError && error.statusCode === 422
  );

  await assert.rejects(
    service.update('1', {}),
    (error) => error instanceof ApiError && error.statusCode === 400 && error.code === 'EMPTY_UPDATE'
  );

  await assert.rejects(
    service.update('1', { unknown_field: 'x' }),
    (error) => error instanceof ApiError && error.statusCode === 400 && error.code === 'UNKNOWN_FIELD'
  );

  await assert.rejects(
    service.update('99', { category_name: 'Premium' }),
    (error) => error instanceof ApiError && error.statusCode === 404 && error.code === 'CATEGORY_NOT_FOUND'
  );
});
