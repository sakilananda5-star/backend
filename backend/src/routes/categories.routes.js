const express = require('express');
const createCategoriesController = require('../controllers/categories.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createCategoriesRouter(authService, categoriesService) {
  const router = express.Router();
  const controller = createCategoriesController(categoriesService);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      category_id: parsePositiveIntId(params.category_id, 'category_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.post('/', authenticate, authorize('Owner'), controller.create);
  router.get('/:category_id', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.getById);
  router.patch('/:category_id', authenticate, authorize('Owner'), validateId, controller.update);
  router.delete('/:category_id', authenticate, authorize('Owner'), validateId, controller.remove);

  return router;
}

module.exports = createCategoriesRouter;
