'use strict';

const { test, expect } = require('@playwright/test');
const mongoose = require('mongoose');
const {
  fixtureDatabase,
  initializeDriverIndexes,
  createRoleFixture,
  deleteRoleFixture,
  closeDriverFixtures,
} = require('../helpers/driverFixtures');

const API = '/api/v1';

async function adminHeaders(request, admin) {
  const response = await request.post(`${API}/admin/auth/login`, {
    data: { username: admin.user.username, password: admin.password },
  });
  expect(response.status()).toBe(200);
  const { accessToken } = (await response.json()).data;
  return { Authorization: `Bearer ${accessToken}` };
}

function routeDocument(fields) {
  const now = new Date();
  return {
    _id: new mongoose.Types.ObjectId(),
    origin: 'Gaza',
    destination: 'Rafah',
    defaultFareMinor: 1200,
    currency: 'ILS',
    estimatedDurationMinutes: 45,
    lineLabel: null,
    distanceMeters: null,
    isActive: true,
    bookingFence: 0,
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

test.describe('Admin route management API', () => {
  test.beforeAll(async () => initializeDriverIndexes());
  test.afterAll(async () => closeDriverFixtures());

  test('admin lists all routes, filters them, and reads an inactive route', async ({ request }) => {
    const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
    const driver = await createRoleFixture();
    const active = routeDocument({ origin: 'Admin City A', destination: 'Admin City B' });
    const inactive = routeDocument({
      origin: 'Admin City A',
      destination: 'Admin City C',
      isActive: false,
      lineLabel: 'Admin Line',
    });
    const db = await fixtureDatabase();
    await db.collection('routes').insertMany([active, inactive]);
    try {
      const headers = await adminHeaders(request, admin);
      const listed = await request.get(
        `${API}/admin/routes?origin=Admin%20City%20A&isActive=false&search=Admin%20Line`,
        { headers }
      );
      expect(listed.status()).toBe(200);
      const listData = (await listed.json()).data;
      expect(listData.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(listData.routes).toEqual([
        expect.objectContaining({ id: String(inactive._id), isActive: false, bookingFence: 0 }),
      ]);

      const detail = await request.get(`${API}/admin/routes/${inactive._id}`, { headers });
      expect(detail.status()).toBe(200);
      expect((await detail.json()).data.route).toMatchObject({
        id: String(inactive._id),
        isActive: false,
        lineLabel: 'Admin Line',
      });

      const missing = await request.get(`${API}/admin/routes/${new mongoose.Types.ObjectId()}`, {
        headers,
      });
      const malformed = await request.get(`${API}/admin/routes/not-an-id`, { headers });
      expect([missing.status(), malformed.status()]).toEqual([404, 400]);

      const driverLogin = await request.post(`${API}/driver/auth/login`, {
        data: { username: driver.user.username, password: driver.password },
      });
      const driverToken = (await driverLogin.json()).data.accessToken;
      const forbidden = await request.get(`${API}/admin/routes`, {
        headers: { Authorization: `Bearer ${driverToken}` },
      });
      expect(forbidden.status()).toBe(403);
    } finally {
      await Promise.all([
        db.collection('routes').deleteMany({ _id: { $in: [active._id, inactive._id] } }),
        deleteRoleFixture(admin.user._id),
        deleteRoleFixture(driver.user._id),
      ]);
    }
  });

  test('admin creates a route and receives validation and duplicate errors', async ({ request }) => {
    const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
    let routeId;
    try {
      const headers = await adminHeaders(request, admin);
      const body = {
        origin: 'Admin Create A',
        destination: 'Admin Create B',
        defaultFareMinor: 1750,
        estimatedDurationMinutes: 55,
        lineLabel: 'A-5',
        distanceMeters: 24000,
      };
      const created = await request.post(`${API}/admin/routes`, { headers, data: body });
      expect(created.status()).toBe(201);
      const route = (await created.json()).data.route;
      routeId = route.id;
      expect(route).toMatchObject({ ...body, currency: 'ILS', isActive: true, bookingFence: 0 });

      const duplicate = await request.post(`${API}/admin/routes`, { headers, data: body });
      expect(duplicate.status()).toBe(409);
      expect((await duplicate.json()).data.code).toBe('ROUTE_ALREADY_EXISTS');

      const invalid = await request.post(`${API}/admin/routes`, {
        headers,
        data: { origin: 'Missing route fields' },
      });
      const sameEndpoints = await request.post(`${API}/admin/routes`, {
        headers,
        data: { ...body, destination: body.origin },
      });
      expect([invalid.status(), sameEndpoints.status()]).toEqual([400, 400]);
    } finally {
      if (routeId) {
        await (await fixtureDatabase()).collection('routes').deleteOne({
          _id: new mongoose.Types.ObjectId(routeId),
        });
      }
      await deleteRoleFixture(admin.user._id);
    }
  });

  test('admin partially updates a route without allowing conflicting endpoints', async ({ request }) => {
    const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
    const target = routeDocument({ origin: 'Admin Update A', destination: 'Admin Update B' });
    const conflicting = routeDocument({ origin: 'Admin Update C', destination: 'Admin Update D' });
    const db = await fixtureDatabase();
    await db.collection('routes').insertMany([target, conflicting]);
    try {
      const headers = await adminHeaders(request, admin);
      const updated = await request.patch(`${API}/admin/routes/${target._id}`, {
        headers,
        data: { defaultFareMinor: 2200, isActive: false, lineLabel: 'Updated line' },
      });
      expect(updated.status()).toBe(200);
      expect((await updated.json()).data.route).toMatchObject({
        id: String(target._id),
        defaultFareMinor: 2200,
        isActive: false,
        lineLabel: 'Updated line',
      });

      const conflict = await request.patch(`${API}/admin/routes/${target._id}`, {
        headers,
        data: { origin: conflicting.origin, destination: conflicting.destination },
      });
      expect(conflict.status()).toBe(409);
      expect((await conflict.json()).data.code).toBe('ROUTE_ALREADY_EXISTS');

      const sameEndpoints = await request.patch(`${API}/admin/routes/${target._id}`, {
        headers,
        data: { destination: target.origin },
      });
      expect(sameEndpoints.status()).toBe(400);

      const empty = await request.patch(`${API}/admin/routes/${target._id}`, { headers, data: {} });
      const unknown = await request.patch(`${API}/admin/routes/${target._id}`, {
        headers,
        data: { unsupported: true },
      });
      expect([empty.status(), unknown.status()]).toEqual([400, 400]);
    } finally {
      await Promise.all([
        db.collection('routes').deleteMany({ _id: { $in: [target._id, conflicting._id] } }),
        deleteRoleFixture(admin.user._id),
      ]);
    }
  });

  test('admin updates removes and reads optional mapGeometry without changing fare', async ({
    request,
  }) => {
    const admin = await createRoleFixture({ role: 'admin', profile: 'missing' });
    const legacy = routeDocument({
      origin: 'Admin Geometry A',
      destination: 'Admin Geometry B',
      defaultFareMinor: 1500,
    });
    delete legacy.mapGeometry;
    const db = await fixtureDatabase();
    await db.collection('routes').insertOne(legacy);
    const geometry = {
      type: 'LineString',
      coordinates: [
        [34.45, 31.5],
        [34.46, 31.5],
        [34.47, 31.51],
      ],
    };
    try {
      const headers = await adminHeaders(request, admin);

      const before = await request.get(`${API}/admin/routes/${legacy._id}`, { headers });
      expect(before.status()).toBe(200);
      expect((await before.json()).data.route).toMatchObject({
        id: String(legacy._id),
        defaultFareMinor: 1500,
        mapGeometry: null,
      });

      const withGeometry = await request.patch(`${API}/admin/routes/${legacy._id}`, {
        headers,
        data: { mapGeometry: geometry },
      });
      expect(withGeometry.status()).toBe(200);
      const afterSet = (await withGeometry.json()).data.route;
      expect(afterSet).toMatchObject({
        id: String(legacy._id),
        defaultFareMinor: 1500,
        mapGeometry: geometry,
      });

      const cleared = await request.patch(`${API}/admin/routes/${legacy._id}`, {
        headers,
        data: { mapGeometry: null },
      });
      expect(cleared.status()).toBe(200);
      expect((await cleared.json()).data.route).toMatchObject({
        id: String(legacy._id),
        defaultFareMinor: 1500,
        mapGeometry: null,
      });

      const invalid = await request.patch(`${API}/admin/routes/${legacy._id}`, {
        headers,
        data: {
          mapGeometry: {
            type: 'LineString',
            coordinates: [
              [34.45, 31.5],
              [34.46, 31.5],
              [34.45, 31.5],
            ],
          },
        },
      });
      expect(invalid.status()).toBe(400);
    } finally {
      await Promise.all([
        db.collection('routes').deleteOne({ _id: legacy._id }),
        deleteRoleFixture(admin.user._id),
      ]);
    }
  });
});
