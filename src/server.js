'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });

const { connectDb, closeDb } = require('./config/db');
const app = require('./app');

async function start() {
  await connectDb();

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port);

  const shutdown = async () => {
    server.close(async () => {
      try {
        await closeDb();
        process.exit(0);
      } catch {
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch(() => {
  process.exit(1);
});
