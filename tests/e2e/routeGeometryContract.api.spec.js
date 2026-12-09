'use strict';

const { test, expect } = require('@playwright/test');
const mongoose = require('mongoose');
const { fixtureDatabase, initializeDriverIndexes, createRoleFixture, deleteRoleFixture,
  closeDriverFixtures } = require('../helpers/driverFixtures');

const API = '/api/v1';
const geometry = { type: 'LineString', coordinates: [[34.45, 31.52], [34.44, 31.50], [34.43, 31.48]] };
const search = { origin: [34.449, 31.518], destination: [34.431, 31.482] };

async function headersFor(request, fixture) {
  const prefix = fixture.user.role === 'passenger' ? '' : `/${fixture.user.role}`;
  const login = await request.post(`${API}${prefix}/auth/login`, {
    data: { username: fixture.user.username, password: fixture.password },
  });
  expect(login.status()).toBe(200);
  return { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
}

test.beforeAll(async () => initializeDriverIndexes());
test.afterAll(async () => closeDriverFixtures());

test('canonical geometry flows from admin create/patch to both map searches and bulk reads', async ({ request }) => {
  const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
  const passenger = await createRoleFixture({ role: 'passenger', profile: 'missing' });
  const driver = await createRoleFixture({ verificationStatus: 'verified' });
  const pending = await createRoleFixture({ verificationStatus: 'pending' });
  const routeIds = [];
  const db = await fixtureDatabase();
  try {
    const adminHeaders = await headersFor(request, admin);
    const passengerHeaders = await headersFor(request, passenger);
    const driverHeaders = await headersFor(request, driver);
    const created = await request.post(`${API}/admin/routes`, {
      headers: adminHeaders,
      data: { origin: 'Canonical A', destination: 'Canonical B', defaultFareMinor: 500,
        estimatedDurationMinutes: 15, geometry },
    });
    expect(created.status()).toBe(201);
    const routeId = (await created.json()).data.route.id;
    routeIds.push(new mongoose.Types.ObjectId(routeId));
    expect((await created.json()).data.route.geometry).toEqual(geometry);
    expect((await db.collection('routes').findOne({ _id: routeIds[0] })).geometry).toEqual(geometry);

    for (const [prefix, headers] of [['', passengerHeaders], ['/driver', driverHeaders]]) {
      const found = await request.post(`${API}${prefix}/routes/map-search`, { headers, data: search });
      expect(found.status()).toBe(200);
      expect((await found.json()).data.routes).toEqual([expect.objectContaining({
        id: routeId, originOffsetMeters: expect.any(Number), destinationOffsetMeters: expect.any(Number),
      })]);
      const reverse = await request.post(`${API}${prefix}/routes/map-search`, {
        headers, data: { origin: search.destination, destination: search.origin },
      });
      expect((await reverse.json()).data.routes).toEqual([]);
      const map = await request.get(`${API}${prefix}/routes/${routeId}/map`, { headers });
      expect(map.status()).toBe(200);
      expect((await map.json()).data).toEqual({ routeId, geometry });
      const bulk = await request.get(`${API}${prefix}/routes/map`, { headers });
      expect(bulk.status()).toBe(200);
      expect(bulk.headers()['cache-control']).toMatch(/no-store/);
      expect((await bulk.json()).data.routes).toEqual([{ routeId, geometry }]);
    }

    expect((await request.get(`${API}/routes/map`)).status()).toBe(401);
    expect((await request.get(`${API}/driver/routes/map`, {
      headers: await headersFor(request, pending),
    })).status()).toBe(403);
    const updatedGeometry = { ...geometry, coordinates: [...geometry.coordinates].reverse() };
    const updated = await request.patch(`${API}/admin/routes/${routeId}`, {
      headers: adminHeaders, data: { geometry: updatedGeometry },
    });
    expect(updated.status()).toBe(200);
    expect((await (await request.get(`${API}/routes/${routeId}/map`, {
      headers: passengerHeaders,
    })).json()).data.geometry).toEqual(updatedGeometry);
    const legacyUpdate = await request.patch(`${API}/admin/routes/${routeId}`, {
      headers: adminHeaders, data: { mapGeometry: geometry },
    });
    expect(legacyUpdate.status()).toBe(200);
    expect((await legacyUpdate.json()).data.route.geometry).toEqual(geometry);
    const removed = await request.patch(`${API}/admin/routes/${routeId}`, {
      headers: adminHeaders, data: { geometry: null },
    });
    expect(removed.status()).toBe(200);
    expect((await removed.json()).data.route).toMatchObject({ geometry: null, defaultFareMinor: 500 });
    expect((await request.get(`${API}/routes/${routeId}/map`, { headers: passengerHeaders })).status()).toBe(404);
    expect((await (await request.get(`${API}/routes/map`, { headers: passengerHeaders })).json()).data.routes)
      .toEqual([]);
  } finally {
    await db.collection('routes').deleteMany({ _id: { $in: routeIds } });
    await Promise.all([admin, passenger, driver, pending].map(f => deleteRoleFixture(f.user._id)));
  }
});

test('direct canonical data and legacy maps work; null and inactive maps stay excluded', async ({ request }) => {
  const passenger = await createRoleFixture({ role: 'passenger', profile: 'missing' });
  const db = await fixtureDatabase();
  const docs = [
    { geometry }, { mapGeometry: geometry }, { geometry: null, mapGeometry: geometry },
    { geometry, isActive: false }, {},
  ].map((fields, i) => ({ _id: new mongoose.Types.ObjectId(), origin: `Direct ${i}`,
    destination: `Direct end ${i}`, defaultFareMinor: 500, currency: 'ILS',
    estimatedDurationMinutes: 15, isActive: true, ...fields }));
  await db.collection('routes').insertMany(docs);
  try {
    const headers = await headersFor(request, passenger);
    const found = await request.post(`${API}/routes/map-search`, { headers, data: search });
    expect(found.status()).toBe(200);
    expect((await found.json()).data.routes.map(r => r.id).sort())
      .toEqual(docs.slice(0, 2).map(r => String(r._id)).sort());
    const bulk = await request.get(`${API}/routes/map`, { headers });
    expect(bulk.status()).toBe(200);
    expect((await bulk.json()).data.routes.map(r => r.routeId).sort())
      .toEqual(docs.slice(0, 2).map(r => String(r._id)).sort());
    for (const route of docs.slice(2)) {
      expect((await request.get(`${API}/routes/${route._id}/map`, { headers })).status()).toBe(404);
    }
  } finally {
    await db.collection('routes').deleteMany({ _id: { $in: docs.map(r => r._id) } });
    await deleteRoleFixture(passenger.user._id);
  }
});
