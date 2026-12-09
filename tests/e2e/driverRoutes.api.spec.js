'use strict';

const { test, expect } = require('@playwright/test');
const mongoose = require('mongoose');
const {
  fixtureDatabase, createRoleFixture, deleteRoleFixture, closeDriverFixtures,
} = require('../helpers/driverFixtures');

test.afterAll(async () => closeDriverFixtures());

test('eligible Driver lists only active Routes with exact normalized filters and stable totals', async ({ request }) => {
  const driver = await createRoleFixture({ verificationStatus: 'verified' });
  const db = await fixtureDatabase();
  const routeIds = Array.from({ length: 4 }, () => new mongoose.Types.ObjectId());
  await db.collection('routes').insertMany([
    { _id: routeIds[0], origin: 'Gaza', destination: 'Rafah', defaultFareMinor: 800, currency: 'ILS', estimatedDurationMinutes: 45, isActive: true },
    { _id: routeIds[1], origin: 'Gaza', destination: 'Jabalia', defaultFareMinor: 400, currency: 'ILS', estimatedDurationMinutes: 25, isActive: true },
    { _id: routeIds[2], origin: 'Gaza', destination: 'Inactive', defaultFareMinor: 100, currency: 'ILS', estimatedDurationMinutes: 10, isActive: false },
    { _id: routeIds[3], origin: 'Gaza East', destination: 'Rafah', defaultFareMinor: 700, currency: 'ILS', estimatedDurationMinutes: 40, isActive: true },
  ]);
  try {
    const login = await request.post('/api/v1/driver/auth/login', {
      data: { username: driver.user.username, password: driver.password },
    });
    expect(login.status()).toBe(200);
    const headers = { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
    const matching = await request.get('/api/v1/driver/routes?origin=%20gaza%20&limit=1&page=1', { headers });
    expect(matching.status()).toBe(200);
    const firstPage = (await matching.json()).data;
    expect(firstPage.pagination).toMatchObject({ page: 1, limit: 1, total: 2, pages: 2 });
    expect(firstPage.items[0]).toMatchObject({ id: String(routeIds[1]), origin: 'Gaza', destination: 'Jabalia' });
    expect(JSON.stringify(firstPage)).not.toMatch(/bookingFence|scheduledDeparture|driverActive/);
    const secondPage = await request.get('/api/v1/driver/routes?origin=GAZA&limit=1&page=2', { headers });
    expect((await secondPage.json()).data.items[0].id).toBe(String(routeIds[0]));
    const destination = await request.get('/api/v1/driver/routes?origin=gaza&destination=%20RAFAH%20', { headers });
    expect((await destination.json()).data).toMatchObject({
      pagination: { total: 1 }, items: [{ id: String(routeIds[0]) }],
    });
    const absent = await request.get('/api/v1/driver/routes?origin=Missing', { headers });
    expect((await absent.json()).data).toMatchObject({ pagination: { total: 0 }, items: [] });
    const invalid = await request.get('/api/v1/driver/routes?limit=51', { headers });
    expect(invalid.status()).toBe(400);
    expect((await request.get('/api/v1/driver/routes?page=0', { headers })).status()).toBe(400);
  } finally {
    await db.collection('routes').deleteMany({ _id: { $in: routeIds } });
    await deleteRoleFixture(driver.user._id);
  }
});

test('pending Driver cannot browse operational Routes', async ({ request }) => {
  const pending = await createRoleFixture({ verificationStatus: 'pending' });
  try {
    const login = await request.post('/api/v1/driver/auth/login', {
      data: { username: pending.user.username, password: pending.password },
    });
    expect(login.status()).toBe(200);
    const routes = await request.get('/api/v1/driver/routes', {
      headers: { Authorization: `Bearer ${(await login.json()).data.accessToken}` },
    });
    expect(routes.status()).toBe(403);
    expect((await routes.json()).message).toBe('السائق غير مؤهل للعمل حاليًا');
  } finally {
    await deleteRoleFixture(pending.user._id);
  }
});
