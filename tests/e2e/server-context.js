'use strict';

/** Shared between Playwright globalSetup and globalTeardown (same process). */
module.exports = {
  server: null,
  routingServer: null,
  baseURL: null,
  memoryReplSet: null,
  mongoUri: null,
  mongoTargetKind: null,
  allowlistedMongoUris: [],
};
