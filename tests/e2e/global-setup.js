'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const bcrypt = require('bcryptjs');
const {
  assertSafeE2eMongoUri,
  assertReplicaSetCapable,
  clearAllCollections,
  readAllowlistedUris,
} = require('../helpers/e2eMongo');
const serverContext = require('./server-context');

const STATE_PATH = path.join(__dirname, '..', '.auth-e2e-state.json');
const E2E_PORT = Number(process.env.E2E_PORT) || 3100;

async function resolveMongoTarget() {
  if (process.env.E2E_MONGODB_URI) {
    return {
      uri: process.env.E2E_MONGODB_URI.trim(),
      targetKind: 'external',
    };
  }

  const { MongoMemoryReplSet } = require('mongodb-memory-server');
  serverContext.memoryReplSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const memoryUri = new URL(serverContext.memoryReplSet.getUri());
  memoryUri.pathname = '/rukba-e2e';
  return {
    uri: memoryUri.toString(),
    targetKind: 'managed-memory',
  };
}

/**
 * Boots Express against a dedicated e2e Mongo database.
 * Clears collections first so each run starts clean.
 */
module.exports = async function globalSetup() {
  require('dotenv').config({ quiet: true });
  const { uri, targetKind } = await resolveMongoTarget();
  const allowlistedUris =
    targetKind === 'managed-memory' ? [uri] : readAllowlistedUris();
  assertSafeE2eMongoUri(uri, { allowlistedUris });
  serverContext.mongoUri = uri;
  serverContext.mongoTargetKind = targetKind;
  serverContext.allowlistedMongoUris = allowlistedUris;

  process.env.E2E_MONGODB_URI = uri;
  if (targetKind === 'managed-memory') {
    process.env.E2E_MONGODB_URI_ALLOWLIST = JSON.stringify([uri]);
  }
  process.env.MONGODB_URI = uri;
  require('../helpers/loadTestEnv');
  require('../helpers/mockCloudinary')();
  const { startMockRoutingProvider } = require('../helpers/mockRoutingProvider');
  serverContext.routingServer = await startMockRoutingProvider();
  process.env.ROUTE_ROUTING_BASE_URL = `http://127.0.0.1:${serverContext.routingServer.address().port}`;
  process.env.E2E_MONGODB_URI = uri;
  process.env.MONGODB_URI = uri;

  const mongoose = require('mongoose');
  const { connectDb } = require('../../src/config/db');
  const app = require('../../src/app');
  const { User, Trip, Ticket, ActionHistory, Route, Notification } = require('../../src/models');

  await connectDb();
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  assertReplicaSetCapable(hello);
  await clearAllCollections(mongoose, { uri, allowlistedUris });
  const { Earning, Wallet, WalletTransaction } = require('../../src/models');
  await Promise.all([
    Trip.init(), Ticket.init(), ActionHistory.init(), Route.init(), Earning.init(), Notification.init(),
    Wallet.init(), WalletTransaction.init(),
  ]);
  require('../helpers/tripRaceGates').installTripRaceGates();
  require('../helpers/validationFailureHooks').installValidationWriteBarriers();
  require('../helpers/activityReadBarriers').installActivityReadBarriers();
  require('../helpers/earningWriteBarriers').installEarningWriteBarriers();
  require('../helpers/earningReadBarriers').installEarningReadBarriers();

  const driver = {
    phone: '+970599000002',
    username: 'driver_e2e',
    password: 'Password123!',
  };
  const createdDriver = await User.create({
    phone: driver.phone,
    username: driver.username,
    passwordHash: await bcrypt.hash(driver.password, 10),
    fullName: 'E2E Driver',
    role: 'driver',
    status: 'active',
  });

  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(E2E_PORT, '127.0.0.1', resolve);
  });

  const baseURL = `http://127.0.0.1:${E2E_PORT}`;
  serverContext.server = server;
  serverContext.baseURL = baseURL;
  process.env.BASE_URL = baseURL;

  fs.writeFileSync(
    STATE_PATH,
    JSON.stringify(
      {
        baseURL,
        mongoUri: uri,
        targetKind,
        driver: { ...driver, id: String(createdDriver._id) },
      },
      null,
      2
    )
  );
};
