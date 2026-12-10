'use strict';

const mongoose = require('mongoose');
const {
  fixtureDatabase, createRoleFixture, deleteRoleFixture,
} = require('./driverFixtures');

let sequence = 0;

async function createDriverRunFixture(request, { verificationStatus = 'verified' } = {}) {
  const driver = await createRoleFixture({ verificationStatus });
  const db = await fixtureDatabase();
  const routeId = new mongoose.Types.ObjectId();
  sequence += 1;
  await db.collection('routes').insertOne({
    _id: routeId, origin: `Origin ${Date.now()} ${sequence}`,
    destination: `Destination ${Date.now()} ${sequence}`,
    defaultFareMinor: 800, currency: 'ILS', estimatedDurationMinutes: 45,
    isActive: true, bookingFence: 0,
  });
  const login = await request.post('/api/v1/driver/auth/login', {
    data: { username: driver.user.username, password: driver.password },
  });
  if (login.status() !== 200) throw new Error(`Driver fixture login failed: ${login.status()}`);
  const headers = { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
  let tripId = null;
  if (verificationStatus === 'verified') {
    const created = await request.post('/api/v1/driver/trips', {
      headers, data: { routeId: String(routeId) },
    });
    if (created.status() !== 201) throw new Error(`Driver fixture run creation failed: ${created.status()}`);
    tripId = (await created.json()).data.trip.id;
  }
  return { db, driver, routeId, tripId, headers };
}

async function removeDriverRunFixture(fixture) {
  const { db, driver, routeId } = fixture;
  const trips = await db.collection('trips').find({ driver: driver.user._id }).project({ _id: 1 }).toArray();
  const tripIds = trips.map((trip) => trip._id);
  await db.collection('actionhistories').deleteMany({ trip: { $in: tripIds } });
  await db.collection('tickets').deleteMany({ trip: { $in: tripIds } });
  await db.collection('trips').deleteMany({ driver: driver.user._id });
  await db.collection('routes').deleteOne({ _id: routeId });
  await deleteRoleFixture(driver.user._id);
}

module.exports = { createDriverRunFixture, removeDriverRunFixture };
