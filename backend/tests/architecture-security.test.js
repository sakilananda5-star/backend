const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(BACKEND_ROOT, 'src');

function collectJsFiles(directory) {
  const results = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

test('routes, controllers, and middleware contain no SQL queries', () => {
  const sqlPattern = /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;

  for (const folder of ['routes', 'controllers', 'middleware']) {
    const files = collectJsFiles(path.join(SRC_ROOT, folder));
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert.equal(
        sqlPattern.test(content),
        false,
        `Unexpected SQL statement found in ${path.relative(BACKEND_ROOT, filePath)}`
      );
    }
  }
});

test('source code never reads demo_movement_metrics and never hard-deletes historical or master tables', () => {
  const protectedTables = [
    'users',
    'categories',
    'suppliers',
    'products',
    'product_variants',
    'stock_transactions',
    'stock_transaction_items',
    'stock_opnames',
    'restock_requests',
    'restock_request_history',
    'notifications',
    'app_settings'
  ];

  const files = collectJsFiles(SRC_ROOT);
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      content.includes('demo_movement_metrics'),
      false,
      `demo_movement_metrics must not be referenced in ${path.relative(BACKEND_ROOT, filePath)}`
    );

    for (const table of protectedTables) {
      const deletePattern = new RegExp(`DELETE\\s+FROM\\s+${table}\\b`, 'i');
      assert.equal(
        deletePattern.test(content),
        false,
        `Forbidden hard delete on ${table} in ${path.relative(BACKEND_ROOT, filePath)}`
      );
    }
  }
});

test('package.json uses mysql2 without ORM and .env.example defines required environment keys', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(BACKEND_ROOT, 'package.json'), 'utf8'));
  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });

  assert.equal(deps.includes('mysql2'), true);
  for (const forbidden of ['sequelize', 'prisma', '@prisma/client', 'typeorm', 'knex', 'mongoose']) {
    assert.equal(deps.includes(forbidden), false, `Forbidden ORM/query builder dependency: ${forbidden}`);
  }

  const envExample = fs.readFileSync(path.join(BACKEND_ROOT, '.env.example'), 'utf8');
  for (const requiredKey of [
    'PORT=',
    'NODE_ENV=',
    'DB_HOST=',
    'DB_PORT=',
    'DB_NAME=',
    'DB_USER=',
    'DB_PASSWORD=',
    'DB_CONNECTION_LIMIT=',
    'JWT_SECRET=',
    'JWT_ISSUER=',
    'JWT_AUDIENCE='
  ]) {
    assert.equal(envExample.includes(requiredKey), true, `Missing ${requiredKey} in .env.example`);
  }
});
