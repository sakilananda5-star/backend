const express = require('express');
const createNotificationsController = require('../controllers/notifications.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { parsePositiveIntId } = require('../utils/validation');

function createNotificationsRouter(authService, service) {
  const router = express.Router();
  const controller = createNotificationsController(service);
  const authenticate = createAuthenticate(authService);
  const validateId = validate({
    params: (params) => ({
      notification_id: parsePositiveIntId(params.notification_id, 'notification_id')
    })
  });

  router.get('/', authenticate, authorize('Owner', 'Admin Gudang'), controller.list);
  router.patch('/:notification_id/read', authenticate, authorize('Owner', 'Admin Gudang'), validateId, controller.markRead);

  return router;
}

module.exports = createNotificationsRouter;
