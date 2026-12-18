const ApiError = require('../utils/ApiError');

function validate(validators = {}) {
  return function validateRequest(req, res, next) {
    try {
      req.validated = {};

      if (validators.params) {
        req.validated.params = validators.params(req.params);
      }

      if (validators.query) {
        req.validated.query = validators.query(req.query);
      }

      if (validators.body) {
        req.validated.body = validators.body(req.body);
      }

      return next();
    } catch (error) {
      if (error instanceof ApiError) {
        return next(error);
      }

      return next(new ApiError(400, 'VALIDATION_ERROR', 'Permintaan tidak valid.'));
    }
  };
}

module.exports = validate;
