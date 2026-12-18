const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createNotificationsController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Daftar notifikasi berhasil dimuat.',
        data,
        meta
      });
    }),

    markRead: asyncHandler(async (req, res) => {
      const data = await service.markRead(req.params.notification_id, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Notifikasi ditandai telah dibaca.',
        data
      });
    })
  };
}

module.exports = createNotificationsController;
