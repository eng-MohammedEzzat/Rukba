'use strict';

const { test, expect } = require('@playwright/test');
const mongoose = require('mongoose');
const { fixtureDatabase, initializeDriverIndexes, createRoleFixture, deleteRoleFixture,
  closeDriverFixtures } = require('../helpers/driverFixtures');

const API = '/api/v1';
const points = { origin: [34.45, 31.5], destination: [34.47, 31.52], waypoints: [[34.46, 31.51]] };

async function authHeaders(request, account) {
  const prefix = account.user.role === 'passenger' ? '' : `/${account.user.role}`;
  const login = await request.post(`${API}${prefix}/auth/login`, {
    data: { username: account.user.username, password: account.password },
  });
  expect(login.status()).toBe(200);
  return { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
}

test.beforeAll(async () => initializeDriverIndexes());
test.afterAll(async () => closeDriverFixtures());

test('admin previews without writing and explicitly saves or updates the returned geometry', async ({ request }) => {
  const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
  const db = await fixtureDatabase();
  let routeId;
  try {
    const headers = await authHeaders(request, admin);
    const countBefore = await db.collection('routes').countDocuments({});
    const preview = await request.post(`${API}/admin/routes/preview`, { headers, data: points });
    expect(preview.status()).toBe(200);
    expect(preview.headers()['cache-control']).toMatch(/no-store/);
    const data = (await preview.json()).data;
    expect(data).toMatchObject({ geometry: { type: 'LineString',
      coordinates: [points.origin, ...points.waypoints, points.destination] },
      distanceMeters: 2000, estimatedDurationMinutes: 4 });
    expect(data.snappedPoints.map(p => p.input)).toEqual(data.geometry.coordinates);
    expect(await db.collection('routes').countDocuments({})).toBe(countBefore);
    const create = await request.post(`${API}/admin/routes`, { headers, data: {
      origin: 'Preview Start', destination: 'Preview End', defaultFareMinor: 500,
      geometry: data.geometry, distanceMeters: data.distanceMeters,
      estimatedDurationMinutes: data.estimatedDurationMinutes,
    } });
    expect(create.status()).toBe(201);
    routeId = (await create.json()).data.route.id;
    const changed = await request.post(`${API}/admin/routes/preview`, { headers, data: {
      origin: points.destination, destination: points.origin,
    } });
    expect(changed.status()).toBe(200);
    const changedData = (await changed.json()).data;
    const update = await request.patch(`${API}/admin/routes/${routeId}`, {
      headers, data: { geometry: changedData.geometry, distanceMeters: changedData.distanceMeters },
    });
    expect(update.status()).toBe(200);
    expect((await update.json()).data.route).toMatchObject({ geometry: changedData.geometry,
      defaultFareMinor: 500 });
    expect((await db.collection('routes').findOne({ _id: new mongoose.Types.ObjectId(routeId) })).geometry)
      .toEqual(changedData.geometry);
  } finally {
    if (routeId) await db.collection('routes').deleteOne({ _id: new mongoose.Types.ObjectId(routeId) });
    await deleteRoleFixture(admin.user._id);
  }
});

test('preview restricts roles and rejects invalid points or missing road connections', async ({ request }) => {
  const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
  const passenger = await createRoleFixture({ role: 'passenger', profile: 'missing' });
  const driver = await createRoleFixture({ verificationStatus: 'verified' });
  try {
    expect((await request.post(`${API}/admin/routes/preview`, { data: points })).status()).toBe(401);
    for (const account of [passenger, driver]) {
      expect((await request.post(`${API}/admin/routes/preview`, {
        headers: await authHeaders(request, account), data: points,
      })).status()).toBe(403);
    }
    const headers = await authHeaders(request, admin);
    const invalid = await request.post(`${API}/admin/routes/preview`, {
      headers, data: { ...points, providerUrl: 'https://example.com' },
    });
    expect(invalid.status()).toBe(400);
    const noRoute = await request.post(`${API}/admin/routes/preview`, {
      headers, data: { origin: [0, 0], destination: [1, 1] },
    });
    expect(noRoute.status()).toBe(422);
    expect((await noRoute.json()).data.code).toBe('ROUTING_NO_ROUTE');
  } finally {
    await Promise.all([admin, passenger, driver].map(account => deleteRoleFixture(account.user._id)));
  }
});
