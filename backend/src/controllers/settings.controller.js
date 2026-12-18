const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createSettingsController(settingsService) {
  return {
    getAll: asyncHandler(async (req, res) => {
      const data = await settingsService.getAll();
      return sendSuccess(res, {
        message: 'Pengaturan aplikasi berhasil dimuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await settingsService.update(req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Pengaturan aplikasi berhasil diperbarui.',
        data
      });
    })
  };
}

module.exports = createSettingsController;
