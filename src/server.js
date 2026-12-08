'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });

const { connectDb, closeDb } = require('./config/db');
const app = require('./app');
const logger = require('./utils/shared/logger');

async function start() {
  await connectDb();

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => logger.info('HTTP server listening', { port }));
  server.on('error', async (err) => {
    logger.error('HTTP server error', err);
    try {
      await closeDb();
    } catch (closeError) {
      logger.error('Database shutdown failed', closeError);
    }
    process.exit(1);
  });

  const shutdown = async () => {
    server.close(async () => {
      try {
        await closeDb();
        process.exit(0);
      } catch (err) {
        logger.error('Database shutdown failed', err);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  logger.error('Server startup failed', err);
  process.exit(1);
});
