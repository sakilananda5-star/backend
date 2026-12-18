const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createStockMovementsController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query);
      return sendSuccess(res, {
        message: 'Histori mutasi stok berhasil dimuat.',
        data,
        meta
      });
    })
  };
}

module.exports = createStockMovementsController;
