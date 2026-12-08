'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

Object.assign(process.env, {
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'regression-access-secret-for-isolated-tests',
  QR_SECRET: 'regression-qr-secret-for-isolated-tests',
  PHONE_VERIFICATION_ENABLED: 'false',
  FIXED_OTP_CODE: '246810',
  WALLET_INITIAL_BALANCE_MINOR: '5000',
});

const { User, DriverProfile, Route } = require('../src/models');
let database;
let server;
let baseUrl;
let sequence = 0;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = database.getUri('rukba-regression');
  await require('../src/config/db').connectDb();
  await Promise.all(Object.values(require('../src/models')).map((model) => model.init()));
  server = require('../src/app').listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (database) await database.stop();
});

async function account(role, verificationStatus = 'verified') {
  sequence += 1;
  const username = `regression_${sequence}`;
  const password = 'Password123!';
  const user = await User.create({
    phone: `+970599${String(sequence).padStart(6, '0')}`,
    username, passwordHash: await bcrypt.hash(password, 10),
    fullName: username, role,
  });
  let profile;
  if (role === 'driver') {
    profile = await DriverProfile.create({
      user: user._id, licenseNumber: 'LICENSE', identificationNumber: '123456789',
      vehicleDescription: 'Minibus', verificationStatus,
      applicationSource: 'signup', submittedAt: new Date(),
      submission: {
        phone: user.phone, username, fullName: username,
        licenseNumber: 'LICENSE', vehicleDescription: 'Minibus',
      },
    });
  }
  return { user, profile, username, password };
}

function authPath(role) {
  return role === 'passenger' ? '/auth' : `/${role}/auth`;
}

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { ...(await response.json()), status: response.status };
}

async function login(fixture) {
  const response = await request(`${authPath(fixture.user.role)}/login`, {
    method: 'POST', body: { username: fixture.username, password: fixture.password },
  });
  assert.equal(response.status, 200, JSON.stringify(response));
  return response.data;
}

function profilePath(role) {
  return role === 'admin' ? '/admin/dashboard' : role === 'driver' ? '/driver/profile' : '/profile';
}

for (const role of ['passenger', 'driver', 'admin']) {
  test(`${role}: other-device login, refresh and logout preserve existing access`, async () => {
    const fixture = await account(role);
    const first = await login(fixture);
    const second = await login(fixture);
    const path = profilePath(role);
    assert.equal((await request(path, { token: first.accessToken })).status, 200);
    const rotated = await request(`${authPath(role)}/refresh`, {
      method: 'POST', body: { refreshToken: second.refreshToken },
    });
    assert.equal(rotated.status, 200);
    assert.equal((await request(path, { token: first.accessToken })).status, 200);
    await request(`${authPath(role)}/logout`, {
      method: 'POST', body: { refreshToken: rotated.data.refreshToken },
    });
    assert.equal((await request(path, { token: first.accessToken })).status, 200);
  });

  test(`${role}: logout-all immediately rejects old access and refresh tokens`, async () => {
    const fixture = await account(role);
    const sessions = [await login(fixture), await login(fixture)];
    const response = await request(`${authPath(role)}/logout-all`, {
      method: 'POST', body: {}, token: sessions[1].accessToken,
    });
    assert.equal(response.status, 200);
    for (const session of sessions) {
      assert.equal((await request(profilePath(role), { token: session.accessToken })).status, 401);
      assert.equal((await request(`${authPath(role)}/refresh`, {
        method: 'POST', body: { refreshToken: session.refreshToken },
      })).status, 401);
    }
    const later = await login(fixture);
    assert.equal((await request(profilePath(role), { token: later.accessToken })).status, 200);
  });
}

for (const role of ['passenger', 'driver']) {
  test(`${role}: phone verification rejects a wrong OTP and permits login after confirmation`, async () => {
    const fixture = await account(role);
    await User.updateOne({ _id: fixture.user._id }, { $set: { phoneVerified: false } });
    const denied = await request(`${authPath(role)}/login`, {
      method: 'POST', body: { username: fixture.username, password: fixture.password },
    });
    assert.equal(denied.status, 403);
    const path = `${authPath(role)}/register/verify-phone`;
    const body = { phone: fixture.user.phone, code: '000000' };
    assert.equal((await request(path, { method: 'POST', body })).status, 400);
    assert.equal((await request(path, { method: 'POST', body: { ...body, code: '246810' } })).status, 200);
    await login(fixture);
  });

  test(`${role}: OTP password reset invalidates sessions and changes the password`, async () => {
    const fixture = await account(role);
    const session = await login(fixture);
    const path = `${authPath(role)}/password/forgot/reset`;
    const body = { phone: fixture.user.phone, code: '000000', newPassword: 'Replacement123!' };
    assert.equal((await request(path, { method: 'POST', body })).status, 400);
    const reset = await request(path, { method: 'POST', body: { ...body, code: '246810' } });
    assert.equal(reset.status, 200, JSON.stringify(reset));
    assert.equal((await request(profilePath(role), { token: session.accessToken })).status, 401);
    assert.equal((await request(`${authPath(role)}/refresh`, {
      method: 'POST', body: { refreshToken: session.refreshToken },
    })).status, 401);
    const later = await login({ ...fixture, password: body.newPassword });
    assert.equal((await request(profilePath(role), { token: later.accessToken })).status, 200);
  });
}

test('driver password change returns a usable session and rejects previous credentials', async () => {
  const fixture = await account('driver');
  const session = await login(fixture);
  const changed = await request('/driver/auth/password', {
    method: 'PATCH', token: session.accessToken,
    body: { currentPassword: fixture.password, newPassword: 'Replacement123!' },
  });
  assert.equal(changed.status, 200);
  assert.equal((await request('/driver/profile', { token: session.accessToken })).status, 401);
  assert.equal((await request('/driver/profile', { token: changed.data.accessToken })).status, 200);
  const oldLogin = await request('/driver/auth/login', {
    method: 'POST', body: { username: fixture.username, password: fixture.password },
  });
  assert.equal(oldLogin.status, 401);
});

test('legacy access tokens without a revision are rejected and a new login succeeds', async () => {
  const fixture = await account('passenger');
  const legacyToken = require('jsonwebtoken').sign({
    sub: fixture.user.id, role: 'passenger', typ: 'access',
  }, process.env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
  assert.equal((await request('/profile', { token: legacyToken })).status, 401);
  const session = await login(fixture);
  assert.equal((await request('/profile', { token: session.accessToken })).status, 200);
});

test('admin application decisions preserve the reviewing admin session', async () => {
  const admin = await account('admin');
  const applicant = await account('driver', 'pending');
  const session = await login(admin);
  const decision = await request(`/admin/driver-applications/${applicant.profile.id}/decision`, {
    method: 'POST', token: session.accessToken, body: { decision: 'approve' },
  });
  assert.equal(decision.status, 200, JSON.stringify(decision));
  assert.equal((await request('/admin/dashboard', { token: session.accessToken })).status, 200);
});

test('starting and completing a driver trip preserve the driver session', async () => {
  const driver = await account('driver');
  const session = await login(driver);
  const route = await Route.create({
    origin: 'Regression Origin', destination: 'Regression Destination',
    defaultFareMinor: 500, estimatedDurationMinutes: 15,
  });
  const start = await request('/driver/trips', {
    method: 'POST', token: session.accessToken, body: { routeId: route.id },
  });
  assert.equal(start.status, 201, JSON.stringify(start));
  const complete = await request(`/driver/trips/${start.data.trip.id}/complete`, {
    method: 'POST', token: session.accessToken,
  });
  assert.equal(complete.status, 200, JSON.stringify(complete));
  assert.equal((await request('/driver/profile', { token: session.accessToken })).status, 200);
});
