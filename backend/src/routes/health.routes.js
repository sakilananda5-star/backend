const express = require('express');
const { sendFailure, sendSuccess } = require('../utils/response');

const HEALTH_QUERY_TIMEOUT_MS = 3000;

function createHealthRouter(database) {
  const router = express.Router();

  router.get('/health', async (req, res) => {
    let connection;
    let connectionTimedOut = false;

    try {
      connection = await database.getConnection();
      await connection.query(
        { sql: 'SELECT ? AS health', timeout: HEALTH_QUERY_TIMEOUT_MS },
        [1]
      );

      return sendSuccess(res, {
        message: 'API dan database sehat.',
        data: { status: 'ok', database: 'ok' }
      });
    } catch (error) {
      connectionTimedOut = error.code === 'PROTOCOL_SEQUENCE_TIMEOUT';

      return sendFailure(res, {
        status: 503,
        message: 'Database tidak tersedia.',
        data: { status: 'error', database: 'unavailable' }
      });
    } finally {
      if (connection) {
        if (connectionTimedOut) {
          connection.destroy();
        } else {
          connection.release();
        }
      }
    }
  });

  return router;
}

module.exports = createHealthRouter;
