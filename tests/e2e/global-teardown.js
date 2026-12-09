'use strict';

const fs = require('fs');
const path = require('path');
const serverContext = require('./server-context');
const { assertSafeE2eMongoUri } = require('../helpers/e2eMongo');

const STATE_PATH = path.join(__dirname, '..', '.auth-e2e-state.json');

module.exports = async function globalTeardown() {
  if (serverContext.mongoUri) {
    assertSafeE2eMongoUri(serverContext.mongoUri, {
      allowlistedUris: serverContext.allowlistedMongoUris,
    });
  }

  if (serverContext.server) {
    await new Promise((resolve) => serverContext.server.close(resolve));
    serverContext.server = null;
  }

  if (serverContext.routingServer) {
    await new Promise(resolve => serverContext.routingServer.close(resolve));
    serverContext.routingServer = null;
  }

  if (serverContext.mongoUri) {
    const { closeDb } = require('../../src/config/db');
    await closeDb();
  }

  if (fs.existsSync(STATE_PATH)) {
    fs.unlinkSync(STATE_PATH);
  }

  if (serverContext.memoryReplSet) {
    await serverContext.memoryReplSet.stop();
    serverContext.memoryReplSet = null;
  }
};
