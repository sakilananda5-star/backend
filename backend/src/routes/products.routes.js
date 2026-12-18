const express = require('express');
const createProductsController = require('../controllers/products.controller');
const createVariantsController = require('../controllers/variants.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createProductsRouter(authService, productsService, variantsService) {
  const router = express.Router();
  const controller = createProductsController(productsService);
  const variantsController = createVariantsController(variantsService);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      product_id: parsePositiveIntId(params.product_id, 'product_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.create);
  router.get('/:product_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.patch('/:product_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.update);
  router.delete('/:product_id', authenticate, authorize('Owner'), validateId, controller.remove);
  router.post(
    '/:product_id/variants',
    authenticate,
    authorize('Owner', 'Admin Gudang'),
    validateId,
    variantsController.createForProduct
  );

  return router;
}

module.exports = createProductsRouter;
