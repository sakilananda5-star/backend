const express = require('express');
const createUsersController = require('../controllers/users.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createUsersRouter(authService, service) {
  const router = express.Router();
  const controller = createUsersController(service);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      user_id: parsePositiveIntId(params.user_id, 'user_id')
    })
  });

  router.patch('/me', authenticate, authorize('Owner', 'Admin Gudang'), controller.updateMe);
  router.get('/', authenticate, authorize('Owner'), controller.list);
  router.post('/', authenticate, authorize('Owner'), controller.create);
  router.get('/:user_id', authenticate, authorize('Owner'), validateId, controller.getById);
  router.patch('/:user_id', authenticate, authorize('Owner'), validateId, controller.update);
  router.delete('/:user_id', authenticate, authorize('Owner'), validateId, controller.remove);

  return router;
}

module.exports = createUsersRouter;
