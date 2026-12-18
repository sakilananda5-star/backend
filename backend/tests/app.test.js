const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const test = require('node:test');
const express = require('express');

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
const errorHandler = require('../src/middleware/errorHandler');
const notFound = require('../src/middleware/notFound');
const { createShutdown } = require('../src/server');
const { parseEnv } = require('../src/config/env');

test('environment validation rejects incomplete required configuration', () => {
  assert.throws(
    () => parseEnv({
      PORT: '3000',
      DB_HOST: '127.0.0.1',
      DB_PORT: '3306',
      DB_NAME: 'test_database',
      DB_USER: 'test_user',
      DB_CONNECTION_LIMIT: '1',
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-with-more-than-thirty-two-bytes',
      JWT_ISSUER: 'test-issuer',
      JWT_AUDIENCE: 'test-audience'
    }),
    /Missing required environment variable: DB_PASSWORD/
  );
});

test('environment validation rejects weak JWT secrets', () => {
  assert.throws(
    () => parseEnv({
      PORT: '3000',
      DB_HOST: '127.0.0.1',
      DB_PORT: '3306',
      DB_NAME: 'test_database',
      DB_USER: 'test_user',
      DB_PASSWORD: 'test-only-password',
      DB_CONNECTION_LIMIT: '1',
      NODE_ENV: 'test',
      JWT_SECRET: 'too-short',
      JWT_ISSUER: 'test-issuer',
      JWT_AUDIENCE: 'test-audience'
    }),
    /JWT_SECRET must be at least 32 bytes/
  );
});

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

test('health returns a successful envelope and releases the DB connection', async () => {
  let query;
  let released = 0;
  const database = {
    async getConnection() {
      return {
        async query(...args) {
          query = args;
        },
        release() {
          released += 1;
        }
      };
    }
  };

  await withServer(createApp(database), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      success: true,
      message: 'API dan database sehat.',
      data: { status: 'ok', database: 'ok' },
      meta: {}
    });
  });

  assert.equal(query[0].sql, 'SELECT ? AS health');
  assert.deepEqual(query[1], [1]);
  assert.equal(released, 1);
});

test('health reports database failure without exposing the underlying error', async () => {
  let released = 0;
  const database = {
    async getConnection() {
      return {
        async query() {
          throw new Error('mysql://private-user:private-password@private-host');
        },
        release() {
          released += 1;
        }
      };
    }
  };

  await withServer(createApp(database), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.data.database, 'unavailable');
    assert.equal(JSON.stringify(body).includes('private-password'), false);
  });

  assert.equal(released, 1);
});

test('health destroys a connection when its query times out', async () => {
  let released = 0;
  let destroyed = 0;
  const timeoutError = new Error('query timeout');
  timeoutError.code = 'PROTOCOL_SEQUENCE_TIMEOUT';
  const database = {
    async getConnection() {
      return {
        async query() {
          throw timeoutError;
        },
        release() {
          released += 1;
        },
        destroy() {
          destroyed += 1;
        }
      };
    }
  };

  await withServer(createApp(database), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.data.database, 'unavailable');
  });

  assert.equal(released, 0);
  assert.equal(destroyed, 1);
});

test('unknown endpoints return the standard 404 envelope', async () => {
  await withServer(createApp({}), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/missing`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.deepEqual(body, {
      success: false,
      message: 'Endpoint tidak ditemukan.',
      data: null,
      meta: {}
    });
  });
});

test('auth routes validate credentials and protect profile and logout', async () => {
  const user = {
    user_id: 1,
    full_name: 'Owner Test',
    email: 'owner@example.test',
    role_name: 'Owner'
  };
  const calls = [];
  const auth = {
    async login(email, password) {
      calls.push(['login', email, password]);
      return {
        access_token: 'test-access-token',
        token_type: 'Bearer',
        expires_in: 900,
        user
      };
    },
    async authenticate(token) {
      if (token !== 'test-access-token') {
        const ApiError = require('../src/utils/ApiError');
        throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
      }

      return { user, token: { jti: 'test-jti', exp: 9999999999 } };
    },
    async logout(context) {
      calls.push(['logout', context.token.jti]);
    }
  };
  const app = createApp({}, { auth });

  await withServer(app, async (baseUrl) => {
    const invalidLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'secret' })
    });
    assert.equal(invalidLogin.status, 400);

    const missingToken = await fetch(`${baseUrl}/api/v1/auth/me`);
    assert.equal(missingToken.status, 401);

    const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ' OWNER@example.test ', password: 'secret' })
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).data.token_type, 'Bearer');

    const me = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { authorization: 'Bearer test-access-token' }
    });
    assert.equal(me.status, 200);
    assert.deepEqual((await me.json()).data, user);

    const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-access-token' }
    });
    assert.equal(logout.status, 200);
    assert.equal((await logout.json()).data, null);
  });

  assert.deepEqual(calls, [
    ['login', 'owner@example.test', 'secret'],
    ['logout', 'test-jti']
  ]);
});

test('dashboard requires authentication and an allowed role', async () => {
  const ApiError = require('../src/utils/ApiError');
  const user = {
    user_id: 2,
    full_name: 'Viewer Test',
    email: 'viewer@example.test',
    role_name: 'Visitor'
  };
  const auth = {
    async authenticate(token) {
      if (token !== 'viewer-token') {
        throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
      }

      return { user, token: { jti: 'viewer-jti', exp: 9999999999 } };
    }
  };
  const dashboard = {
    async summary() {
      return { inventory: {}, movement: {}, low_stock: [] };
    }
  };

  await withServer(createApp({}, { auth, dashboard }), async (baseUrl) => {
    const anonymous = await fetch(`${baseUrl}/api/v1/dashboard/summary`);
    assert.equal(anonymous.status, 401);

    const forbidden = await fetch(`${baseUrl}/api/v1/dashboard/summary`, {
      headers: { authorization: 'Bearer viewer-token' }
    });
    const body = await forbidden.json();
    assert.equal(forbidden.status, 403);
    assert.equal(body.meta.code, 'FORBIDDEN');
  });
});

test('JSON parsing errors return a generic client error envelope', async () => {
  await withServer(createApp({}), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{'
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Permintaan JSON tidak valid.');
  });
});

test('unexpected errors return a generic 500 without internal details', async () => {
  const app = express();
  app.get('/failure', (req, res, next) => {
    const error = new Error('private SQL and credentials');
    error.statusCode = 400;
    next(error);
  });
  app.use(notFound);
  app.use(errorHandler);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/failure`);
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Terjadi kesalahan internal.');
    assert.equal(JSON.stringify(body).includes('private SQL'), false);
  });
});

test('graceful shutdown closes the HTTP server and pool once', async () => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  let poolClosed = 0;
  const shutdown = createShutdown(server, async () => {
    poolClosed += 1;
  });

  await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);

  assert.equal(server.listening, false);
  assert.equal(poolClosed, 1);
});
