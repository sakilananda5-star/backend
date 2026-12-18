const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createStockTransactionsController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar transaksi stok berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await service.getById(req.params.transaction_id);
      return sendSuccess(res, {
        message: 'Detail transaksi stok berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await service.create(req.body, req.auth.user.user_id);
      const message = data.transaction_status === 'confirmed'
        ? 'Transaksi stok berhasil dicatat dan dikonfirmasi.'
        : 'Draft transaksi stok berhasil dibuat.';
      return sendSuccess(res, {
        status: 201,
        message,
        data
      });
    }),

    confirm: asyncHandler(async (req, res) => {
      const data = await service.confirm(req.params.transaction_id);
      return sendSuccess(res, {
        message: 'Transaksi stok berhasil dikonfirmasi.',
        data
      });
    }),

    cancel: asyncHandler(async (req, res) => {
      const data = await service.cancel(req.params.transaction_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Transaksi stok berhasil dibatalkan.',
        data
      });
    })
  };
}

module.exports = createStockTransactionsController;
