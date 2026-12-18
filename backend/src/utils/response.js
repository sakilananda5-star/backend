function sendSuccess(res, { status = 200, message, data, meta = {} }) {
  return res.status(status).json({
    success: true,
    message,
    data,
    meta
  });
}

function sendFailure(res, { status = 500, message, data = null, meta = {} }) {
  return res.status(status).json({
    success: false,
    message,
    data,
    meta
  });
}

module.exports = {
  sendFailure,
  sendSuccess
};
