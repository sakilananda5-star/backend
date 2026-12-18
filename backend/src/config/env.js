const fs = require('node:fs');
const path = require('node:path');

const envFilePath = path.resolve(process.cwd(), '.env');

if (fs.existsSync(envFilePath)) {
  if (typeof process.loadEnvFile !== 'function') {
    throw new Error('Node.js 20.12.0 or newer is required to load the .env file.');
  }

  process.loadEnvFile(envFilePath);
}

function requiredString(source, name) {
  const value = source[name];

  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value.trim();
}

function requiredPassword(source) {
  const value = source.DB_PASSWORD;

  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('Missing required environment variable: DB_PASSWORD');
  }

  return value;
}

function requiredInteger(source, name, minimum, maximum) {
  const value = requiredString(source, name);

  if (!/^\d+$/.test(value)) {
    throw new Error(`Environment variable ${name} must be an integer.`);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`Environment variable ${name} must be between ${minimum} and ${maximum}.`);
  }

  return parsed;
}

function parseEnv(source) {
  const nodeEnv = requiredString(source, 'NODE_ENV');
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('Environment variable NODE_ENV must be development, test, or production.');
  }

  const jwtSecret = requiredString(source, 'JWT_SECRET');
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('Environment variable JWT_SECRET must be at least 32 bytes.');
  }

  return Object.freeze({
    port: requiredInteger(source, 'PORT', 1, 65535),
    database: Object.freeze({
      host: requiredString(source, 'DB_HOST'),
      port: requiredInteger(source, 'DB_PORT', 1, 65535),
      name: requiredString(source, 'DB_NAME'),
      user: requiredString(source, 'DB_USER'),
      password: requiredPassword(source),
      connectionLimit: requiredInteger(source, 'DB_CONNECTION_LIMIT', 1, 100)
    }),
    auth: Object.freeze({
      jwtSecret,
      jwtIssuer: requiredString(source, 'JWT_ISSUER'),
      jwtAudience: requiredString(source, 'JWT_AUDIENCE')
    }),
    nodeEnv
  });
}

module.exports = {
  config: parseEnv(process.env),
  parseEnv
};
