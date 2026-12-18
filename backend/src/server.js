const { createServer } = require('node:http');
const { config } = require('./config/env');
const { pool } = require('./config/database');
const createApp = require('./app');

function createShutdown(server, closePool) {
  let shutdownPromise;

  return (signal) => {
    if (!shutdownPromise) {
      console.info(`Received ${signal}; shutting down gracefully.`);
      shutdownPromise = new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      }).finally(closePool);
    }

    return shutdownPromise;
  };
}

function startServer() {
  const server = createServer(createApp(pool));
  server.listen(config.port, () => {
    console.info(`API listening on port ${config.port}.`);
  });

  const shutdown = createShutdown(server, () => pool.end());
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      shutdown(signal).then(
        () => {
          process.exitCode = 0;
        },
        () => {
          console.error('Graceful shutdown failed.');
          process.exitCode = 1;
        }
      );
    });
  }

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createShutdown,
  startServer
};
