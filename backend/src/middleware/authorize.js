const ApiError = require('../utils/ApiError');

function authorize(...allowedRoles) {
  return function authorizeRole(req, res, next) {
    if (!req.auth || !allowedRoles.includes(req.auth.user.role_name)) {
      return next(new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke resource ini.'));
    }

    return next();
  };
}

module.exports = authorize;
