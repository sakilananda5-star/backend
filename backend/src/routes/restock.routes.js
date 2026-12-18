const express = require('express');
const createRestockController = require('../controllers/restock.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createRestockRouter(authService, service) {
  const router = express.Router();
  const controller = createRestockController(service);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      restock_request_id: parsePositiveIntId(params.restock_request_id, 'restock_request_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner'), controller.create);
  router.get('/:restock_request_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.get('/:restock_request_id/history', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getHistory);
  router.post('/:restock_request_id/approve', authenticate, authorize('Owner'), validateId, controller.approve);
  router.post('/:restock_request_id/order', authenticate, authorize('Owner'), validateId, controller.order);
  router.post('/:restock_request_id/receive', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.receive);
  router.post('/:restock_request_id/cancel', authenticate, authorize('Owner'), validateId, controller.cancel);
  router.post('/:restock_request_id/restore', authenticate, authorize('Owner'), validateId, controller.restore);

  return router;
}

module.exports = createRestockRouter;
