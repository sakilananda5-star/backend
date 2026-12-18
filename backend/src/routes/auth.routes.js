const express = require('express');
const createAuthController = require('../controllers/auth.controller');
const createAuthenticate = require('../middleware/authenticate');

function createAuthRouter(authService) {
  const router = express.Router();
  const controller = createAuthController(authService);
  const authenticate = createAuthenticate(authService);

  router.post('/login', controller.login);
  router.get('/me', authenticate, controller.me);
  router.post('/logout', authenticate, controller.logout);

  return router;
}

module.exports = createAuthRouter;
