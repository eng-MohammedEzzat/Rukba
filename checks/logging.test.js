'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDb, closeDb } = require('../src/config/db');
const { errorHandler } = require('../src/middlewares/shared/error.middleware');

test('database connection and disconnection are logged without the connection URI', async (t) => {
  const messages = [];
  t.mock.method(console, 'info', (...args) => messages.push(args));
  const database = await MongoMemoryServer.create();
  const previousUri = process.env.MONGODB_URI;
  process.env.MONGODB_URI = database.getUri('rukba-logging');
  try {
    await connectDb();
    await closeDb();
    const logged = JSON.stringify(messages);
    assert.match(logged, /Database connected/);
    assert.match(logged, /Database disconnected/);
    assert.ok(!logged.includes(process.env.MONGODB_URI));
  } finally {
    await closeDb();
    await database.stop();
    if (previousUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousUri;
  }
});

test('a final failed database attempt is logged and still rejects', async (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args));
  const previousUri = process.env.MONGODB_URI;
  process.env.MONGODB_URI = 'invalid://database-user:database-password@localhost/private-db';
  try {
    await assert.rejects(connectDb(5));
    const logged = JSON.stringify(errors);
    assert.match(logged, /Database connection failed/);
    assert.ok(!logged.includes('database-password'));
    assert.ok(!logged.includes(process.env.MONGODB_URI));
  } finally {
    if (previousUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousUri;
  }
});

test('HTTP failures log diagnostic context without exposing secrets or changing the response', (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args));
  const failure = new Error('password=private-password token=private-token');
  const request = {
    method: 'POST', route: { path: '/login' },
    headers: { authorization: 'Bearer private-token' }, body: { password: 'private-password' },
    originalUrl: '/login?token=private-token',
  };
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  errorHandler(failure, request, response);
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.data.code, 'INTERNAL_ERROR');
  const logged = JSON.stringify(errors);
  assert.match(logged, /HTTP request failed/);
  assert.match(logged, /POST/);
  assert.match(logged, /logging\.test\.js/);
  assert.doesNotMatch(logged, /private-password|private-token/);
});

test('startup failure is logged before the server exits unsuccessfully', () => {
  const child = spawnSync(process.execPath, ['src/server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, MONGODB_URI: '' },
    encoding: 'utf8', timeout: 10000,
  });
  assert.equal(child.error, undefined);
  assert.equal(child.status, 1);
  assert.match(child.stderr, /Database configuration missing/);
  assert.match(child.stderr, /MONGODB_URI/);
  assert.match(child.stderr, /Server startup failed/);
});
