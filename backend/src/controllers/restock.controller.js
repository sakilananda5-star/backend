const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createRestockController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar kebutuhan restock berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await service.getById(req.params.restock_request_id);
      return sendSuccess(res, {
        message: 'Detail permintaan restock berhasil dimuat.',
        data
      });
    }),

    getHistory: asyncHandler(async (req, res) => {
      const data = await service.getHistory(req.params.restock_request_id);
      return sendSuccess(res, {
        message: 'Histori permintaan restock berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await service.create(req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        status: 201,
        message: 'Permintaan restock berhasil dibuat.',
        data
      });
    }),

    approve: asyncHandler(async (req, res) => {
      const data = await service.approve(req.params.restock_request_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Permintaan restock berhasil disetujui.',
        data
      });
    }),

    order: asyncHandler(async (req, res) => {
      const data = await service.order(req.params.restock_request_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Status pesanan lokal restock berhasil dicatat.',
        data
      });
    }),

    receive: asyncHandler(async (req, res) => {
      const data = await service.receive(req.params.restock_request_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Penerimaan restock dan penambahan stok berhasil dicatat.',
        data
      });
    }),

    cancel: asyncHandler(async (req, res) => {
      const data = await service.cancel(req.params.restock_request_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Permintaan restock berhasil dibatalkan.',
        data
      });
    }),

    restore: asyncHandler(async (req, res) => {
      const data = await service.restore(req.params.restock_request_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Permintaan restock berhasil dipulihkan.',
        data
      });
    })
  };
}

module.exports = createRestockController;
