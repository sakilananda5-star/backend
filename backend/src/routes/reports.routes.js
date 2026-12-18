const express = require('express');
const createReportsController = require('../controllers/reports.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

function createReportsRouter(authService, service) {
  const router = express.Router();
  const controller = createReportsController(service);
  const authenticate = createAuthenticate(authService);

  router.get('/stock', authenticate, authorize('Owner'), controller.stock);
  router.get('/movements', authenticate, authorize('Owner'), controller.movements);
  router.get('/restock', authenticate, authorize('Owner'), controller.restock);

  return router;
}

module.exports = createReportsRouter;
