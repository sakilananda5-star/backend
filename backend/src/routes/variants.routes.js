const express = require('express');
const createVariantsController = require('../controllers/variants.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createVariantsRouter(authService, variantsService) {
  const router = express.Router();
  const controller = createVariantsController(variantsService);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      variant_id: parsePositiveIntId(params.variant_id, 'variant_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.get('/:variant_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.patch('/:variant_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.update);
  router.delete('/:variant_id', authenticate, authorize('Owner'), validateId, controller.remove);

  return router;
}

module.exports = createVariantsRouter;
