const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createVariantsController(variantsService) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await variantsService.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar varian berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await variantsService.getById(req.params.variant_id);
      return sendSuccess(res, {
        message: 'Detail varian berhasil dimuat.',
        data
      });
    }),

    createForProduct: asyncHandler(async (req, res) => {
      const data = await variantsService.createForProduct(req.params.product_id, req.body);
      return sendSuccess(res, {
        status: 201,
        message: 'Varian produk berhasil dibuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await variantsService.update(req.params.variant_id, req.body);
      return sendSuccess(res, {
        message: 'Varian produk berhasil diperbarui.',
        data
      });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = await variantsService.remove(req.params.variant_id);
      return sendSuccess(res, {
        message: 'Varian produk berhasil diarsipkan.',
        data
      });
    })
  };
}

module.exports = createVariantsController;
