const express = require('express');
const createStockMovementsController = require('../controllers/stock-movements.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

function createStockMovementsRouter(authService, service) {
  const router = express.Router();
  const controller = createStockMovementsController(service);
  const authenticate = createAuthenticate(authService);

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);

  return router;
}

module.exports = createStockMovementsRouter;
