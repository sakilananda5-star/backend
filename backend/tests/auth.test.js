const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const { createAuthService, hashTokenIdentifier } = require('../src/services/auth.service');
const ApiError = require('../src/utils/ApiError');

const authConfig = {
  jwtSecret: 'test-secret-with-more-than-thirty-two-bytes',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience'
};

const activeUser = {
  user_id: 12,
  full_name: 'Owner Test',
  email: 'owner@example.test',
  password_hash: 'stored-hash',
  role_name: 'Owner',
  account_status: 'active'
};

function createHasher() {
  return {
    async hash(value) {
      return `hash:${value}`;
    },
    async compare(value, storedHash) {
      return storedHash === `hash:${value}`;
    }
  };
}

test('login issues a short-lived JWT and excludes password hashes from the response', async () => {
  const repository = {
    async findByEmail() {
      return { ...activeUser, password_hash: 'hash:correct-password' };
    }
  };
  const service = createAuthService(repository, authConfig, {
    passwordHasher: createHasher(),
    createIdentifier: () => 'fixed-jti'
  });

  const response = await service.login('owner@example.test', 'correct-password');
  const claims = jwt.verify(response.access_token, authConfig.jwtSecret, {
    algorithms: ['HS256'],
    issuer: authConfig.jwtIssuer,
    audience: authConfig.jwtAudience
  });

  assert.equal(response.expires_in, 900);
  assert.equal(claims.sub, '12');
  assert.equal(claims.jti, 'fixed-jti');
  assert.equal(claims.exp - claims.iat, 900);
  assert.deepEqual(response.user, {
    user_id: 12,
    full_name: 'Owner Test',
    email: 'owner@example.test',
    role_name: 'Owner'
  });
  assert.equal(JSON.stringify(response).includes('password_hash'), false);
});

test('login rejects invalid passwords and inactive accounts generically', async () => {
  const repository = {
    async findByEmail(email) {
      if (email === 'pending@example.test') {
        return { ...activeUser, account_status: 'pending_setup' };
      }

      return { ...activeUser, password_hash: 'hash:correct-password' };
    }
  };
  const service = createAuthService(repository, authConfig, {
    passwordHasher: createHasher()
  });

  await assert.rejects(
    service.login('owner@example.test', 'wrong-password'),
    (error) => error instanceof ApiError
      && error.statusCode === 401
      && error.message === 'Email atau password tidak valid.'
  );
  await assert.rejects(
    service.login('pending@example.test', 'correct-password'),
    (error) => error instanceof ApiError
      && error.statusCode === 401
      && error.message === 'Email atau password tidak valid.'
  );
});

test('authentication rejects revoked tokens and logout stores only a token hash', async () => {
  const revokedTokenHashes = [];
  const repository = {
    async findByEmail() {
      return { ...activeUser, password_hash: 'hash:correct-password' };
    },
    async findActiveByIdAndTokenHash(userId, tokenHash) {
      assert.equal(userId, '12');
      return revokedTokenHashes.includes(tokenHash) ? null : {
        user_id: 12,
        full_name: 'Owner Test',
        email: 'owner@example.test',
        role_name: 'Owner'
      };
    },
    async revokeToken(userId, tokenHash, expiresAt) {
      assert.equal(userId, 12);
      assert.equal(expiresAt, Math.floor(Date.now() / 1000) + 900);
      revokedTokenHashes.push(tokenHash);
    }
  };
  const service = createAuthService(repository, authConfig, {
    passwordHasher: createHasher(),
    createIdentifier: () => 'logout-jti'
  });

  const login = await service.login('owner@example.test', 'correct-password');
  const authContext = await service.authenticate(login.access_token);
  await service.logout(authContext);

  assert.equal(revokedTokenHashes[0], hashTokenIdentifier('logout-jti'));
  await assert.rejects(
    service.authenticate(login.access_token),
    (error) => error instanceof ApiError && error.statusCode === 401
  );
});

test('authentication rejects expired and invalid-signature JWTs', async () => {
  const service = createAuthService({}, authConfig, {
    passwordHasher: createHasher()
  });
  const expiredToken = jwt.sign(
    { sub: '12', jti: 'expired-jti' },
    authConfig.jwtSecret,
    { algorithm: 'HS256', issuer: authConfig.jwtIssuer, audience: authConfig.jwtAudience, expiresIn: -1 }
  );
  const invalidToken = jwt.sign(
    { sub: '12', jti: 'bad-signature' },
    'another-secret-with-at-least-32-bytes',
    { algorithm: 'HS256', issuer: authConfig.jwtIssuer, audience: authConfig.jwtAudience, expiresIn: 900 }
  );

  await assert.rejects(
    service.authenticate(expiredToken),
    (error) => error instanceof ApiError && error.statusCode === 401
  );
  await assert.rejects(
    service.authenticate(invalidToken),
    (error) => error instanceof ApiError && error.statusCode === 401
  );
});
