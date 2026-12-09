'use strict';

const { test, expect } = require('@playwright/test');
const mongoose = require('mongoose');
const { createDriverRunFixture, removeDriverRunFixture } = require('../helpers/tripOperationFixtures');
const { closeDriverFixtures, createRoleFixture, deleteRoleFixture, fixtureDatabase } = require('../helpers/driverFixtures');

test.afterAll(async () => closeDriverFixtures());

test('created run retains authoritative Route and vehicle snapshots without private event fields', async ({ request }) => {
  const fixture = await createDriverRunFixture(request);
  const tripId = new mongoose.Types.ObjectId(fixture.tripId);
  try {
    const stored = await fixture.db.collection('trips').findOne({ _id: tripId });
    expect(stored).toMatchObject({
      route: fixture.routeId, driver: fixture.driver.user._id,
      fareMinor: 800, currency: 'ILS', estimatedDurationMinutes: 45,
      vehicleSnapshot: { description: 'Fixture minibus' },
      status: 'in_progress', driverActive: true, revision: 0,
    });
    expect(stored.startedAt).toBeInstanceOf(Date);
    const event = await fixture.db.collection('actionhistories').findOne({
      trip: tripId, actionType: 'trip_created',
    });
    expect(event.actor).toEqual(fixture.driver.user._id);
    expect(event.resultingStatus).toBe('in_progress');
    expect(JSON.stringify(event)).not.toMatch(/licen[cs]e|password|qrToken|tokenHash|passengerName|passengerPhone/);

    await fixture.db.collection('routes').updateOne({ _id: fixture.routeId }, {
      $set: { origin: 'Changed origin', defaultFareMinor: 900 },
    });
    const read = await request.get(`/api/v1/driver/trips/${fixture.tripId}`, { headers: fixture.headers });
    expect((await read.json()).data.trip).toMatchObject({
      origin: stored.routeOrigin, fareMinor: 800, vehicle: { description: 'Fixture minibus' },
    });

    const injected = await request.post('/api/v1/driver/trips', {
      headers: fixture.headers,
      data: { routeId: String(fixture.routeId), fareMinor: 1, driver: String(fixture.driver.user._id) },
    });
    expect(injected.status()).toBe(400);
    expect(await fixture.db.collection('trips').countDocuments({ driver: fixture.driver.user._id })).toBe(1);
  } finally {
    await removeDriverRunFixture(fixture);
  }
});

test('creation rejects missing or inactive Routes and incomplete or suspended Drivers', async ({ request }) => {
  const driver = await createRoleFixture({ verificationStatus: 'verified' });
  const db = await fixtureDatabase();
  const routeId = new mongoose.Types.ObjectId();
  await db.collection('routes').insertOne({
    _id: routeId, origin: 'Create origin', destination: 'Create destination',
    defaultFareMinor: 600, currency: 'ILS', estimatedDurationMinutes: 20, isActive: false,
  });
  try {
    const login = await request.post('/api/v1/driver/auth/login', {
      data: { username: driver.user.username, password: driver.password },
    });
    expect(login.status()).toBe(200);
    const headers = { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
    const missing = await request.post('/api/v1/driver/trips', {
      headers, data: { routeId: String(new mongoose.Types.ObjectId()) },
    });
    expect(missing.status()).toBe(404);
    const inactive = await request.post('/api/v1/driver/trips', {
      headers, data: { routeId: String(routeId) },
    });
    expect(inactive.status()).toBe(404);
    await db.collection('routes').updateOne({ _id: routeId }, { $set: { isActive: true } });
    await db.collection('driverprofiles').updateOne({ user: driver.user._id }, { $unset: { vehicleDescription: '' } });
    const incomplete = await request.post('/api/v1/driver/trips', {
      headers, data: { routeId: String(routeId) },
    });
    expect(incomplete.status()).toBe(403);
    await db.collection('users').updateOne({ _id: driver.user._id }, { $set: { status: 'suspended' } });
    const suspended = await request.post('/api/v1/driver/trips', {
      headers, data: { routeId: String(routeId) },
    });
    expect(suspended.status()).toBe(401);
    expect(await db.collection('trips').countDocuments({ driver: driver.user._id })).toBe(0);
  } finally {
    await db.collection('routes').deleteOne({ _id: routeId });
    await deleteRoleFixture(driver.user._id);
  }
});
