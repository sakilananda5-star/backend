const { sendFailure } = require('../utils/response');
const ApiError = require('../utils/ApiError');

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error.type === 'entity.parse.failed') {
    return sendFailure(res, {
      status: 400,
      message: 'Permintaan JSON tidak valid.'
    });
  }

  if (error.type === 'entity.too.large') {
    return sendFailure(res, {
      status: 413,
      message: 'Ukuran permintaan terlalu besar.'
    });
  }

  if (
    error instanceof ApiError
    && ((error.statusCode >= 400 && error.statusCode < 500) || error.statusCode === 503)
  ) {
    return sendFailure(res, {
      status: error.statusCode,
      message: error.message,
      meta: { code: error.code }
    });
  }

  return sendFailure(res, {
    status: 500,
    message: 'Terjadi kesalahan internal.'
  });
}

module.exports = errorHandler;
