const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createDashboardController(dashboardService) {
  return {
    summary: asyncHandler(async (req, res) => {
      const data = await dashboardService.summary(req.query);
      return sendSuccess(res, {
        message: 'Ringkasan dashboard berhasil dimuat.',
        data
      });
    })
  };
}

module.exports = createDashboardController;
