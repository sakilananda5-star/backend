const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

function createAuthController(authService) {
  return {
    login: asyncHandler(async (req, res) => {
      if (
        !req.body
        || typeof req.body !== 'object'
        || Array.isArray(req.body)
        || typeof req.body.email !== 'string'
        || typeof req.body.password !== 'string'
        || Buffer.byteLength(req.body.email.trim(), 'utf8') > 190
        || req.body.password.length === 0
        || Buffer.byteLength(req.body.password, 'utf8') > 72
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email.trim())
      ) {
        throw new ApiError(400, 'INVALID_CREDENTIALS_INPUT', 'Email dan password harus diisi dengan format yang valid.');
      }

      const data = await authService.login(req.body.email.trim().toLowerCase(), req.body.password);
      return sendSuccess(res, {
        message: 'Autentikasi berhasil.',
        data
      });
    }),

    me: asyncHandler(async (req, res) => sendSuccess(res, {
      message: 'Profil berhasil dimuat.',
      data: req.auth.user
    })),

    logout: asyncHandler(async (req, res) => {
      await authService.logout(req.auth);
      return sendSuccess(res, {
        message: 'Logout berhasil.',
        data: null
      });
    })
  };
}

module.exports = createAuthController;
