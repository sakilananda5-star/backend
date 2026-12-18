const express = require('express');
const createDashboardController = require('../controllers/dashboard.controller');
const createAuthenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

function createDashboardRouter(authService, dashboardService) {
  const router = express.Router();
  const controller = createDashboardController(dashboardService);
  const authenticate = createAuthenticate(authService);

  router.get(
    '/summary',
    authenticate,
    authorize('Owner', 'Admin Gudang'),
    controller.summary
  );

  return router;
}

module.exports = createDashboardRouter;
