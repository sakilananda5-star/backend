const ApiError = require('./ApiError');

function mapDatabaseError(error, options = {}) {
  if (error instanceof ApiError) {
    return error;
  }

  const {
    duplicateCode = 'DUPLICATE_RESOURCE',
    duplicateMessage = 'Data sudah ada dan tidak boleh duplikat.',
    foreignKeyCode = 'INVALID_REFERENCE',
    foreignKeyMessage = 'Referensi data terkait tidak valid.',
    referencedCode = 'RESOURCE_IN_USE',
    referencedMessage = 'Data masih direferensikan dan tidak dapat dihapus.',
    unavailableMessage = 'Layanan database sedang tidak tersedia.'
  } = options;

  if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
    return new ApiError(409, duplicateCode, duplicateMessage);
  }

  if (error && (error.code === 'ER_NO_REFERENCED_ROW_2' || error.errno === 1452)) {
    return new ApiError(422, foreignKeyCode, foreignKeyMessage);
  }

  if (error && (error.code === 'ER_ROW_IS_REFERENCED_2' || error.errno === 1451)) {
    return new ApiError(409, referencedCode, referencedMessage);
  }

  if (error && (error.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || error.errno === 3819)) {
    return new ApiError(422, 'VALIDATION_ERROR', 'Nilai melanggar batasan data.');
  }

  return new ApiError(503, 'DATABASE_UNAVAILABLE', unavailableMessage);
}

module.exports = {
  mapDatabaseError
};
