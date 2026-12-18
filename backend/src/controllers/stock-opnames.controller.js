const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createStockOpnamesController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar stock opname berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await service.getById(req.params.opname_id);
      return sendSuccess(res, {
        message: 'Detail stock opname berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await service.create(req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        status: 201,
        message: 'Draft stock opname berhasil dibuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await service.update(req.params.opname_id, req.body);
      return sendSuccess(res, {
        message: 'Draft stock opname berhasil diperbarui.',
        data
      });
    }),

    confirm: asyncHandler(async (req, res) => {
      const data = await service.confirm(req.params.opname_id, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Stock opname berhasil dikonfirmasi.',
        data
      });
    })
  };
}

module.exports = createStockOpnamesController;
