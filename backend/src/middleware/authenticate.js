const ApiError = require('../utils/ApiError');

function createAuthenticate(authService) {
  return async function authenticate(req, res, next) {
    const authorization = req.get('authorization');
    const match = typeof authorization === 'string'
      ? /^Bearer ([^\s]+)$/i.exec(authorization)
      : null;

    if (!match) {
      return next(new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Autentikasi diperlukan.'));
    }

    try {
      req.auth = await authService.authenticate(match[1]);
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = createAuthenticate;
