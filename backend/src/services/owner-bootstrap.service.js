const bcrypt = require('bcryptjs');
const { BCRYPT_ROUNDS } = require('./auth.service');

const MINIMUM_PASSWORD_LENGTH = 12;

function validateOwnerPassword(password) {
  if (
    typeof password !== 'string'
    || Buffer.byteLength(password, 'utf8') > 72
    || Array.from(password).length < MINIMUM_PASSWORD_LENGTH
  ) {
    throw new Error('Password Owner harus minimal 12 karakter dan maksimal 72 byte.');
  }
}

async function bootstrapOwner(repository, password, passwordHasher = bcrypt) {
  validateOwnerPassword(password);
  const passwordHash = await passwordHasher.hash(password, BCRYPT_ROUNDS);
  await repository.bootstrapOwner(passwordHash);
}

module.exports = {
  MINIMUM_PASSWORD_LENGTH,
  bootstrapOwner,
  validateOwnerPassword
};
