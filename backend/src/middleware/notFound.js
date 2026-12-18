const { sendFailure } = require('../utils/response');

function notFound(req, res) {
  return sendFailure(res, {
    status: 404,
    message: 'Endpoint tidak ditemukan.'
  });
}

module.exports = notFound;
