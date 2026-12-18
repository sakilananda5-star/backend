const express = require('express');
const createStockOpnamesController = require('../controllers/stock-opnames.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createStockOpnamesRouter(authService, service) {
  const router = express.Router();
  const controller = createStockOpnamesController(service);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      opname_id: parsePositiveIntId(params.opname_id, 'opname_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.create);
  router.get('/:opname_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.patch('/:opname_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.update);
  router.post('/:opname_id/confirm', authenticate, authorize('Owner'), validateId, controller.confirm);

  return router;
}

module.exports = createStockOpnamesRouter;
