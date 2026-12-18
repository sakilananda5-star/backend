const express = require('express');
const createSettingsController = require('../controllers/settings.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

function createSettingsRouter(authService, settingsService) {
  const router = express.Router();
  const controller = createSettingsController(settingsService);
  const authenticate = createAuthenticate(authService);

  router.get('/', authenticate, authorize('Owner'), controller.getAll);
  router.patch('/', authenticate, authorize('Owner'), controller.update);

  return router;
}

module.exports = createSettingsRouter;
