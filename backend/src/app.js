const express = require('express');
const cors = require('cors');
const createHealthRouter = require('./routes/health.routes');
const createAuthRouter = require('./routes/auth.routes');
const createDashboardRouter = require('./routes/dashboard.routes');
const createCategoriesRouter = require('./routes/categories.routes');
const createSuppliersRouter = require('./routes/suppliers.routes');
const createProductsRouter = require('./routes/products.routes');
const createVariantsRouter = require('./routes/variants.routes');
const createSettingsRouter = require('./routes/settings.routes');
const createStockTransactionsRouter = require('./routes/stock-transactions.routes');
const createStockOpnamesRouter = require('./routes/stock-opnames.routes');
const createRestockRouter = require('./routes/restock.routes');
const createNotificationsRouter = require('./routes/notifications.routes');
const createUsersRouter = require('./routes/users.routes');
const createStockMovementsRouter = require('./routes/stock-movements.routes');
const createReportsRouter = require('./routes/reports.routes');
const errorHandler = require('./middleware/errorHandler');
const notFound = require('./middleware/notFound');
const { AuthRepository } = require('./repositories/auth.repository');
const { DashboardRepository } = require('./repositories/dashboard.repository');
const { CategoriesRepository } = require('./repositories/categories.repository');
const { SuppliersRepository } = require('./repositories/suppliers.repository');
const { VariantsRepository } = require('./repositories/variants.repository');
const { ProductsRepository } = require('./repositories/products.repository');
const { SettingsRepository } = require('./repositories/settings.repository');
const { StockTransactionsRepository } = require('./repositories/stock-transactions.repository');
const { StockOpnamesRepository } = require('./repositories/stock-opnames.repository');
const { RestockRepository } = require('./repositories/restock.repository');
const { NotificationsRepository } = require('./repositories/notifications.repository');
const { UsersRepository } = require('./repositories/users.repository');
const { StockMovementsRepository } = require('./repositories/stock-movements.repository');
const { ReportsRepository } = require('./repositories/reports.repository');
const { createAuthService } = require('./services/auth.service');
const { createDashboardService } = require('./services/dashboard.service');
const { createCategoriesService } = require('./services/categories.service');
const { createSuppliersService } = require('./services/suppliers.service');
const { createVariantsService } = require('./services/variants.service');
const { createProductsService } = require('./services/products.service');
const { createSettingsService } = require('./services/settings.service');
const { createStockTransactionsService } = require('./services/stock-transactions.service');
const { createStockOpnamesService } = require('./services/stock-opnames.service');
const { createRestockService } = require('./services/restock.service');
const { createNotificationsService } = require('./services/notifications.service');
const { createUsersService } = require('./services/users.service');
const { createStockMovementsService } = require('./services/stock-movements.service');
const { createReportsService } = require('./services/reports.service');
const { config } = require('./config/env');

function createApp(database, services = {}) {
  const app = express();
  const resolvedDatabase = database || require('./config/database').pool;
  const authService = services.auth || createAuthService(
    new AuthRepository(resolvedDatabase),
    config.auth
  );
  const dashboardService = services.dashboard || createDashboardService(
    new DashboardRepository(resolvedDatabase)
  );
  const categoriesService = services.categories || createCategoriesService(
    new CategoriesRepository(resolvedDatabase)
  );
  const suppliersService = services.suppliers || createSuppliersService(
    new SuppliersRepository(resolvedDatabase)
  );
  const variantsRepository = new VariantsRepository(resolvedDatabase);
  const variantsService = services.variants || createVariantsService(variantsRepository);
  const productsService = services.products || createProductsService(
    new ProductsRepository(resolvedDatabase, variantsRepository),
    variantsRepository
  );
  const settingsService = services.settings || createSettingsService(
    new SettingsRepository(resolvedDatabase)
  );
  const stockTransactionsService = services.stockTransactions || createStockTransactionsService(
    new StockTransactionsRepository(resolvedDatabase)
  );
  const stockOpnamesService = services.stockOpnames || createStockOpnamesService(
    new StockOpnamesRepository(resolvedDatabase)
  );
  const restockRepository = new RestockRepository(resolvedDatabase);
  const restockService = services.restock || createRestockService(restockRepository);
  const notificationsService = services.notifications || createNotificationsService(
    new NotificationsRepository(resolvedDatabase)
  );
  const usersService = services.users || createUsersService(
    new UsersRepository(resolvedDatabase)
  );
  const stockMovementsService = services.stockMovements || createStockMovementsService(
    new StockMovementsRepository(resolvedDatabase)
  );
  const reportsService = services.reports || createReportsService(
    new ReportsRepository(resolvedDatabase),
    restockRepository
  );

  app.use(cors({
    origin: [
    'http://localhost:5173',
    'https://proyek-sakila.vercel.app'
  ],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type']
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', createHealthRouter(resolvedDatabase));
  app.use('/api/v1/auth', createAuthRouter(authService));
  app.use('/api/v1/dashboard', createDashboardRouter(authService, dashboardService));
  app.use('/api/v1/categories', createCategoriesRouter(authService, categoriesService));
  app.use('/api/v1/suppliers', createSuppliersRouter(authService, suppliersService));
  app.use('/api/v1/products', createProductsRouter(authService, productsService, variantsService));
  app.use('/api/v1/variants', createVariantsRouter(authService, variantsService));
  app.use('/api/v1/settings', createSettingsRouter(authService, settingsService));
  app.use('/api/v1/stock-transactions', createStockTransactionsRouter(authService, stockTransactionsService));
  app.use('/api/v1/stock-opnames', createStockOpnamesRouter(authService, stockOpnamesService));
  app.use('/api/v1/restock-requests', createRestockRouter(authService, restockService));
  app.use('/api/v1/notifications', createNotificationsRouter(authService, notificationsService));
  app.use('/api/v1/users', createUsersRouter(authService, usersService));
  app.use('/api/v1/stock-movements', createStockMovementsRouter(authService, stockMovementsService));
  app.use('/api/v1/reports', createReportsRouter(authService, reportsService));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;


  return app;
}

module.exports = createApp;
