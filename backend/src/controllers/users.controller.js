const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createUsersController(service) {
  return {
    list: asyncHandler(async (req, res) => {
      const { data, meta } = await service.list(req.query);
      return sendSuccess(res, {
        message: 'Daftar pengguna berhasil dimuat.',
        data,
        meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const data = await service.getById(req.params.user_id);
      return sendSuccess(res, {
        message: 'Detail pengguna berhasil dimuat.',
        data
      });
    }),

    create: asyncHandler(async (req, res) => {
      const data = await service.create(req.body);
      return sendSuccess(res, {
        status: 201,
        message: 'Akun pengguna berhasil dibuat dalam status pending_setup.',
        data
      });
    }),

    updateMe: asyncHandler(async (req, res) => {
      const data = await service.updateMe(req.auth.user.user_id, req.body);
      return sendSuccess(res, {
        message: 'Profil Anda berhasil diperbarui.',
        data
      });
    }),

    update: asyncHandler(async (req, res) => {
      const data = await service.update(req.params.user_id, req.body, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Akun pengguna berhasil diperbarui.',
        data
      });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = await service.remove(req.params.user_id, req.auth.user.user_id);
      return sendSuccess(res, {
        message: 'Akun pengguna berhasil dinonaktifkan.',
        data
      });
    })
  };
}

module.exports = createUsersController;
