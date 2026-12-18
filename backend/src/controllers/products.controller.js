const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createProductsController(productsService) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await productsService.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar produk berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await productsService.getById(req.params.product_id);
      return sendSuccess(res, {
        message: 'Detail produk berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await productsService.create(req.body);
      return sendSuccess(res, {
        status: 201,
        message: 'Produk berhasil dibuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await productsService.update(req.params.product_id, req.body);
      return sendSuccess(res, {
        message: 'Produk berhasil diperbarui.',
        data
      });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = await productsService.remove(req.params.product_id);
      return sendSuccess(res, {
        message: 'Produk berhasil diarsipkan.',
        data
      });
    })
  };
}

module.exports = createProductsController;
