'use strict';

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const STATE_PATH = path.join(__dirname, '..', '.auth-e2e-state.json');

function e2eMongoUri() {
  if (process.env.E2E_MONGODB_URI) {
    const uri = process.env.E2E_MONGODB_URI.trim();
    assertSafeE2eMongoUri(uri, {
      allowlistedUris: readAllowlistedUris(),
    });
    return uri;
  }

  if (fs.existsSync(STATE_PATH)) {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (state.mongoUri) {
      if (state.targetKind === 'external') {
        assertSafeE2eMongoUri(state.mongoUri, {
          allowlistedUris: readAllowlistedUris(),
        });
      } else if (state.targetKind !== 'managed-memory') {
        throw new Error('The e2e database target has no trusted setup record.');
      } else {
        assertSafeE2eMongoUri(state.mongoUri, {
          allowlistedUris: readAllowlistedUris(),
        });
      }
      return state.mongoUri;
    }
  }

  const parsed = dotenv.config({
    path: path.resolve(process.cwd(), '.env'),
    quiet: true,
  });
  const fromEnvFile = parsed.parsed?.MONGODB_URI;
  const fromProcess = process.env.MONGODB_URI;
  const source = fromEnvFile || fromProcess;

  if (source) {
    const uri = rewriteDatabaseName(source, 'rukba-e2e');
    assertSafeE2eMongoUri(uri, {
      allowlistedUris: readAllowlistedUris(),
    });
    return uri;
  }

  throw new Error(
    'No managed e2e MongoDB target is available; configure the test setup first.'
  );
}

function rewriteDatabaseName(uri, dbName) {
  const url = new URL(uri);
  url.pathname = `/${dbName}`;
  return url.toString();
}

function readAllowlistedUris() {
  const rawAllowlist = process.env.E2E_MONGODB_URI_ALLOWLIST;
  if (!rawAllowlist) {
    return [];
  }

  let parsedAllowlist;
  try {
    parsedAllowlist = JSON.parse(rawAllowlist);
  } catch {
    throw new Error('E2E_MONGODB_URI_ALLOWLIST must be a JSON array of exact URIs.');
  }
  if (!Array.isArray(parsedAllowlist) || parsedAllowlist.some((uri) => typeof uri !== 'string')) {
    throw new Error('E2E_MONGODB_URI_ALLOWLIST must be a JSON array of exact URIs.');
  }
  if (parsedAllowlist.some((uri) => !uri.trim())) {
    throw new Error('E2E_MONGODB_URI_ALLOWLIST entries must be non-empty strings.');
  }
  return parsedAllowlist.map((uri) => uri.trim());
}

function assertSafeE2eMongoUri(uri, { allowlistedUris = [] } = {}) {
  let parsedUri;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new Error('The e2e MongoDB URI is invalid.');
  }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsedUri.protocol) || !parsedUri.pathname.slice(1)) {
    throw new Error('The e2e MongoDB URI must name a database.');
  }
  if (!allowlistedUris.includes(uri)) {
    throw new Error(
      'The e2e MongoDB target is not explicitly allowlisted as disposable.'
    );
  }
}

function assertReplicaSetCapable(hello) {
  if (!hello || !hello.setName) {
    throw new Error('Replica-set snapshots are unavailable; transactions cannot be verified.');
  }
}

async function clearAllCollections(mongoose, { uri, allowlistedUris = [] } = {}) {
  assertSafeE2eMongoUri(uri, { allowlistedUris });
  if (mongoose.connection.client?.s?.url !== uri) {
    throw new Error('The connected MongoDB target does not match the allowlisted e2e URI.');
  }
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

module.exports = {
  e2eMongoUri,
  readAllowlistedUris,
  assertSafeE2eMongoUri,
  assertReplicaSetCapable,
  clearAllCollections,
};
