const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createSuppliersController(suppliersService) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await suppliersService.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar pemasok berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await suppliersService.getById(req.params.supplier_id);
      return sendSuccess(res, {
        message: 'Detail pemasok berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await suppliersService.create(req.body);
      return sendSuccess(res, {
        status: 201,
        message: 'Pemasok berhasil dibuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await suppliersService.update(req.params.supplier_id, req.body);
      return sendSuccess(res, {
        message: 'Pemasok berhasil diperbarui.',
        data
      });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = await suppliersService.remove(req.params.supplier_id);
      return sendSuccess(res, {
        message: 'Pemasok berhasil diarsipkan.',
        data
      });
    })
  };
}

module.exports = createSuppliersController;
