const express = require('express');
const createStockTransactionsController = require('../controllers/stock-transactions.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createStockTransactionsRouter(authService, service) {
  const router = express.Router();
  const controller = createStockTransactionsController(service);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      transaction_id: parsePositiveIntId(params.transaction_id, 'transaction_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.create);
  router.get('/:transaction_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.post('/:transaction_id/confirm', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.confirm);
  router.post('/:transaction_id/cancel', authenticate, authorize('Owner'), validateId, controller.cancel);

  return router;
}

module.exports = createStockTransactionsRouter;
