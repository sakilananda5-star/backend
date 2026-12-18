const express = require('express');
const createSuppliersController = require('../controllers/suppliers.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createSuppliersRouter(authService, suppliersService) {
  const router = express.Router();
  const controller = createSuppliersController(suppliersService);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      supplier_id: parsePositiveIntId(params.supplier_id, 'supplier_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.create);
  router.get('/:supplier_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.patch('/:supplier_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.update);
  router.delete('/:supplier_id', authenticate, authorize('Owner'), validateId, controller.remove);

  return router;
}

module.exports = createSuppliersRouter;
