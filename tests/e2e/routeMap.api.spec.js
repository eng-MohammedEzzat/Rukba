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
const LAT = 31.5;
const METERS_PER_DEG_LAT = 111_320;
const METERS_PER_DEG_LNG = 111_320 * Math.cos((LAT * Math.PI) / 180);

function lngOffset(meters) {
  return meters / METERS_PER_DEG_LNG;
}

function latOffset(meters) {
  return meters / METERS_PER_DEG_LAT;
}

function eastboundGeometry(startLng = 34.45) {
  return {
    type: 'LineString',
    coordinates: [
      [startLng, LAT],
      [startLng + lngOffset(1000), LAT],
      [startLng + lngOffset(2000), LAT],
    ],
  };
}

function routeDoc(fields) {
  const now = new Date();
  return {
    _id: new mongoose.Types.ObjectId(),
    origin: 'Map Origin',
    destination: 'Map Destination',
    defaultFareMinor: 900,
    currency: 'ILS',
    estimatedDurationMinutes: 40,
    lineLabel: null,
    distanceMeters: null,
    isActive: true,
    bookingFence: 0,
    mapGeometry: eastboundGeometry(),
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

async function passengerHeaders(request) {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-6);
  const body = {
    phone: `+970598${suffix}`,
    username: `map_${suffix}`,
    password: 'Password123!',
    fullName: 'Map Passenger',
  };
  const registered = await request.post(`${API}/auth/register`, { data: body });
  expect(registered.status()).toBe(201);
  const { accessToken } = (await registered.json()).data;
  return { Authorization: `Bearer ${accessToken}` };
}

async function driverHeaders(request, driver) {
  const login = await request.post(`${API}/driver/auth/login`, {
    data: { username: driver.user.username, password: driver.password },
  });
  expect(login.status()).toBe(200);
  return { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
}

const searchBodyNear = {
  origin: [34.45 + lngOffset(100), LAT + latOffset(20)],
  destination: [34.45 + lngOffset(1500), LAT - latOffset(25)],
};

const searchBodyFar = {
  origin: [35.5, 32.5],
  destination: [35.6, 32.6],
};

test.describe('Route map discovery API', () => {
  test.beforeAll(async () => initializeDriverIndexes());
  test.afterAll(async () => closeDriverFixtures());

  test('passenger and eligible driver can search and fetch maps; guest and pending are blocked', async ({
    request,
  }) => {
    const eligible = await createRoleFixture({ verificationStatus: 'verified' });
    const pending = await createRoleFixture({ verificationStatus: 'pending' });
    const matching = routeDoc({
      origin: 'Map Match A',
      destination: 'Map Match B',
      lineLabel: 'M1',
      distanceMeters: 2000,
    });
    const db = await fixtureDatabase();
    await db.collection('routes').insertOne(matching);
    try {
      const passenger = await passengerHeaders(request);
      const driver = await driverHeaders(request, eligible);

      const guestSearch = await request.post(`${API}/routes/map-search`, { data: searchBodyNear });
      expect(guestSearch.status()).toBe(401);

      const pendingSearch = await request.post(`${API}/driver/routes/map-search`, {
        headers: await driverHeaders(request, pending),
        data: searchBodyNear,
      });
      expect(pendingSearch.status()).toBe(403);

      const passengerSearch = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: searchBodyNear,
      });
      expect(passengerSearch.status()).toBe(200);
      expect(passengerSearch.headers()['cache-control']).toMatch(/no-store/i);
      const passengerData = (await passengerSearch.json()).data;
      expect(passengerData.routes).toEqual([
        expect.objectContaining({
          id: String(matching._id),
          origin: matching.origin,
          destination: matching.destination,
          defaultFareMinor: matching.defaultFareMinor,
          currency: 'ILS',
          estimatedDurationMinutes: matching.estimatedDurationMinutes,
          lineLabel: 'M1',
          distanceMeters: 2000,
        }),
      ]);
      expect(passengerData.routes[0]).toEqual(
        expect.objectContaining({
          originOffsetMeters: expect.any(Number),
          destinationOffsetMeters: expect.any(Number),
        })
      );
      expect(JSON.stringify(passengerData)).not.toMatch(/bookingFence|password|license|driver/);

      const driverSearch = await request.post(`${API}/driver/routes/map-search`, {
        headers: driver,
        data: searchBodyNear,
      });
      expect(driverSearch.status()).toBe(200);
      expect(driverSearch.headers()['cache-control']).toMatch(/no-store/i);
      expect((await driverSearch.json()).data.routes[0].id).toBe(String(matching._id));

      const empty = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: searchBodyFar,
      });
      expect(empty.status()).toBe(200);
      expect((await empty.json()).data.routes).toEqual([]);

      const passengerMap = await request.get(`${API}/routes/${matching._id}/map`, {
        headers: passenger,
      });
      expect(passengerMap.status()).toBe(200);
      expect(passengerMap.headers()['cache-control']).toMatch(/no-store/i);
      expect((await passengerMap.json()).data).toEqual({
        routeId: String(matching._id),
        geometry: matching.mapGeometry,
      });

      const driverMap = await request.get(`${API}/driver/routes/${matching._id}/map`, {
        headers: driver,
      });
      expect(driverMap.status()).toBe(200);
      expect((await driverMap.json()).data.routeId).toBe(String(matching._id));

      const guestMap = await request.get(`${API}/routes/${matching._id}/map`);
      expect(guestMap.status()).toBe(401);
    } finally {
      await Promise.all([
        db.collection('routes').deleteOne({ _id: matching._id }),
        deleteRoleFixture(eligible.user._id),
        deleteRoleFixture(pending.user._id),
      ]);
    }
  });

  test('map search rejects invalid bodies and map fetch returns ROUTE_MAP_NOT_FOUND', async ({
    request,
  }) => {
    const passenger = await passengerHeaders(request);
    const activeNoGeometry = routeDoc({
      origin: 'No Geom A',
      destination: 'No Geom B',
      mapGeometry: null,
    });
    const inactive = routeDoc({
      origin: 'Inactive Map A',
      destination: 'Inactive Map B',
      isActive: false,
    });
    const db = await fixtureDatabase();
    await db.collection('routes').insertMany([activeNoGeometry, inactive]);
    try {
      const identical = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: { origin: [34.45, 31.5], destination: [34.45, 31.5] },
      });
      expect(identical.status()).toBe(400);

      const coerced = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: { origin: ['34.45', '31.5'], destination: [34.46, 31.51] },
      });
      expect(coerced.status()).toBe(400);

      const extra = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: { ...searchBodyNear, maxOffsetMeters: 500 },
      });
      expect(extra.status()).toBe(400);

      for (const routeId of [activeNoGeometry._id, inactive._id, new mongoose.Types.ObjectId()]) {
        const missing = await request.get(`${API}/routes/${routeId}/map`, { headers: passenger });
        expect(missing.status()).toBe(404);
        expect((await missing.json()).data.code).toBe('ROUTE_MAP_NOT_FOUND');
      }
    } finally {
      await db.collection('routes').deleteMany({
        _id: { $in: [activeNoGeometry._id, inactive._id] },
      });
    }
  });

  test('map search ranks by offset sum then id, caps at ten, and inactive routes drop out of create', async ({
    request,
  }) => {
    const eligible = await createRoleFixture({ verificationStatus: 'verified' });
    const db = await fixtureDatabase();
    // Shift each line north by i meters so offset-sum ranking is deterministic.
    const ranked = Array.from({ length: 12 }, (_, i) =>
      routeDoc({
        origin: `Rank Origin ${i}`,
        destination: `Rank Destination ${i}`,
        defaultFareMinor: 800 + i,
        mapGeometry: {
          type: 'LineString',
          coordinates: [
            [34.45, LAT + latOffset(i)],
            [34.45 + lngOffset(1000), LAT + latOffset(i)],
            [34.45 + lngOffset(2000), LAT + latOffset(i)],
          ],
        },
      })
    );
    await db.collection('routes').insertMany(ranked);
    const target = ranked[0];
    try {
      const passenger = await passengerHeaders(request);
      const driver = await driverHeaders(request, eligible);
      const body = {
        origin: [34.45 + lngOffset(100), LAT + latOffset(0)],
        destination: [34.45 + lngOffset(1500), LAT + latOffset(0)],
      };

      const searched = await request.post(`${API}/routes/map-search`, {
        headers: passenger,
        data: body,
      });
      expect(searched.status()).toBe(200);
      const items = (await searched.json()).data.routes;
      expect(items).toHaveLength(10);
      const sums = items.map((item) => item.originOffsetMeters + item.destinationOffsetMeters);
      for (let i = 1; i < sums.length; i += 1) {
        expect(sums[i]).toBeGreaterThanOrEqual(sums[i - 1]);
      }
      expect(items[0].id).toBe(String(ranked[0]._id));

      await db.collection('routes').updateOne({ _id: target._id }, { $set: { isActive: false } });
      const create = await request.post(`${API}/driver/trips`, {
        headers: driver,
        data: { routeId: String(target._id) },
      });
      expect(create.status()).toBe(404);
    } finally {
      await Promise.all([
        db.collection('routes').deleteMany({ _id: { $in: ranked.map((route) => route._id) } }),
        deleteRoleFixture(eligible.user._id),
      ]);
    }
  });
});
