const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createCategoriesController(categoriesService) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await categoriesService.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar kategori berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await categoriesService.getById(req.params.category_id);
      return sendSuccess(res, {
        message: 'Detail kategori berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await categoriesService.create(req.body);
      return sendSuccess(res, {
        status: 201,
        message: 'Kategori berhasil dibuat.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await categoriesService.update(req.params.category_id, req.body);
      return sendSuccess(res, {
        message: 'Kategori berhasil diperbarui.',
        data
      });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = await categoriesService.remove(req.params.category_id);
      return sendSuccess(res, {
        message: 'Kategori berhasil diarsipkan.',
        data
      });
    })
  };
}

module.exports = createCategoriesController;
