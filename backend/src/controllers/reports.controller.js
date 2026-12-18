const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createReportsController(service) {
  return {
    stock: asyncHandler(async (req, res) => {
      const data = await service.stockReport(req.query);
      return sendSuccess(res, {
        message: 'Laporan stok berhasil dibuat.',
        data
      });
    }),

    movements: asyncHandler(async (req, res) => {
      const data = await service.movementsReport(req.query);
      return sendSuccess(res, {
        message: 'Laporan mutasi stok berhasil dibuat.',
        data
      });
    }),

    restock: asyncHandler(async (req, res) => {
      const data = await service.restockReport(req.query);
      return sendSuccess(res, {
        message: 'Laporan kebutuhan restock berhasil dibuat.',
        data
      });
    })
  };
}

module.exports = createReportsController;
