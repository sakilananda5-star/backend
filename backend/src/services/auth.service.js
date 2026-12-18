const { randomBytes, randomUUID, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const ApiError = require('../utils/ApiError');

const TOKEN_TTL_SECONDS = 900;
const BCRYPT_ROUNDS = 12;

function hashTokenIdentifier(identifier) {
  return createHash('sha256').update(identifier).digest('hex');
}

function publicUser(user) {
  return {
    user_id: user.user_id,
    full_name: user.full_name,
    email: user.email,
    role_name: user.role_name
  };
}

function createAuthService(repository, authConfig, dependencies = {}) {
  const passwordHasher = dependencies.passwordHasher || bcrypt;
  const tokenLibrary = dependencies.tokenLibrary || jwt;
  const createIdentifier = dependencies.createIdentifier || randomUUID;
  const dummyHashPromise = passwordHasher.hash(
    randomBytes(32).toString('hex'),
    BCRYPT_ROUNDS
  );

  async function login(email, password) {
    let user;

    try {
      user = await repository.findByEmail(email);
      const candidateHash = user && user.password_hash
        ? user.password_hash
        : await dummyHashPromise;
      const passwordMatches = await passwordHasher.compare(password, candidateHash);

      if (
        !user
        || user.account_status !== 'active'
        || !user.password_hash
        || !passwordMatches
      ) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email atau password tidak valid.');
      }

      const tokenId = createIdentifier();
      const accessToken = tokenLibrary.sign(
        {},
        authConfig.jwtSecret,
        {
          algorithm: 'HS256',
          subject: String(user.user_id),
          jwtid: tokenId,
          issuer: authConfig.jwtIssuer,
          audience: authConfig.jwtAudience,
          expiresIn: TOKEN_TTL_SECONDS
        }
      );

      return {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: TOKEN_TTL_SECONDS,
        user: publicUser(user)
      };
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      throw new ApiError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Layanan autentikasi tidak tersedia.');
    }
  }

  async function authenticate(accessToken) {
    let claims;

    try {
      claims = tokenLibrary.verify(
        accessToken,
        authConfig.jwtSecret,
        {
          algorithms: ['HS256'],
          issuer: authConfig.jwtIssuer,
          audience: authConfig.jwtAudience
        }
      );
    } catch (error) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
    }

    if (
      !claims
      || typeof claims !== 'object'
      || typeof claims.sub !== 'string'
      || !/^[1-9]\d*$/.test(claims.sub)
      || typeof claims.jti !== 'string'
      || !Number.isInteger(claims.iat)
      || !Number.isInteger(claims.exp)
    ) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
    }

    try {
      const user = await repository.findActiveByIdAndTokenHash(
        claims.sub,
        hashTokenIdentifier(claims.jti)
      );

      if (!user) {
        throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau telah kedaluwarsa.');
      }

      return {
        user,
        token: { jti: claims.jti, exp: claims.exp }
      };
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      throw new ApiError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Layanan autentikasi tidak tersedia.');
    }
  }

  async function logout(authContext) {
    try {
      await repository.revokeToken(
        authContext.user.user_id,
        hashTokenIdentifier(authContext.token.jti),
        authContext.token.exp
      );
    } catch (error) {
      throw new ApiError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Layanan autentikasi tidak tersedia.');
    }
  }

  return {
    authenticate,
    login,
    logout
  };
}

module.exports = {
  BCRYPT_ROUNDS,
  TOKEN_TTL_SECONDS,
  createAuthService,
  hashTokenIdentifier,
  publicUser
};
