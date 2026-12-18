const mysql = require('mysql2/promise');
const { config } = require('./env');

function createPool(databaseConfig) {
  return mysql.createPool({
    host: databaseConfig.host,
    port: databaseConfig.port,
    database: databaseConfig.name,
    user: databaseConfig.user,
    password: databaseConfig.password,
    connectionLimit: databaseConfig.connectionLimit,
    waitForConnections: true,
    queueLimit: 10,
    connectTimeout: 5000,
    charset: 'UTF8MB4_UNICODE_CI',
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  });
}

const pool = createPool(config.database);

module.exports = {
  createPool,
  pool
};
