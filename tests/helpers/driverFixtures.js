'use strict';

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { e2eMongoUri } = require('./e2eMongo');

let connection;
let sequence = 0;

async function fixtureDatabase() {
  if (!connection) {
    connection = await mongoose.createConnection(e2eMongoUri()).asPromise();
  }
  return connection.db;
}

async function initializeDriverIndexes() {
  const db = await fixtureDatabase();
  await Promise.all([
    db.collection('users').createIndex({ phone: 1 }, { unique: true }),
    db.collection('users').createIndex({ usernameNormalized: 1 }, { unique: true }),
    db.collection('driverprofiles').createIndex({ user: 1 }, { unique: true }),
    db.collection('refreshtokens').createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection('refreshtokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('authfailurecounters').createIndex({ key: 1 }, { unique: true }),
  ]);
}

function uniqueIdentity() {
  sequence += 1;
  const suffix = `${Date.now()}${sequence}`.slice(-8);
  return {
    phone: `+970599${suffix.slice(-6)}`,
    username: `Fixture${suffix}`,
    password: 'FixturePassword1!',
  };
}

async function createRoleFixture({
  role = 'driver',
  status = 'active',
  isDeleted = false,
  profile = 'complete',
  verificationStatus = 'pending',
  applicationSource = 'signup',
  overrides = {},
} = {}) {
  const db = await fixtureDatabase();
  const identity = uniqueIdentity();
  const user = {
    _id: new mongoose.Types.ObjectId(),
    phone: identity.phone,
    username: identity.username,
    usernameNormalized: identity.username.toLowerCase(),
    passwordHash: await bcrypt.hash(identity.password, 10),
    fullName: 'Fixture Driver',
    role,
    status,
    isDeleted,
    authRevision: 0,
    image: { url: '', publicId: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  await db.collection('users').insertOne(user);

  let driverProfile = null;
  if (role === 'driver' && profile !== 'missing') {
    driverProfile = {
      _id: new mongoose.Types.ObjectId(),
      user: user._id,
      licenseNumber: 'Fixture license',
      vehicleDescription: 'Fixture minibus',
      verificationStatus,
      verifiedAt: verificationStatus === 'verified' ? new Date() : null,
      applicationSource,
      submittedAt: applicationSource === 'signup' ? new Date() : null,
      payout: { enabled: false, method: null, details: null },
      ratingAvg: 0,
      ratingCount: 0,
      totalTrips: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    if (applicationSource === 'signup') {
      driverProfile.submission = {
        phone: user.phone,
        username: user.username,
        fullName: user.fullName,
        licenseNumber: driverProfile.licenseNumber,
        vehicleDescription: driverProfile.vehicleDescription,
      };
      driverProfile.decision = null;
    }
    await db.collection('driverprofiles').insertOne(driverProfile);
  }
  return { user, profile: driverProfile, password: identity.password };
}

async function closeDriverFixtures() {
  if (connection) {
    await connection.close();
    connection = null;
  }
}

async function setRoleFixtureState(userId, fields) {
  const db = await fixtureDatabase();
  return db.collection('users').updateOne(
    { _id: new mongoose.Types.ObjectId(userId) },
    { $set: fields }
  );
}

async function deleteRoleFixture(userId) {
  const db = await fixtureDatabase();
  const objectId = new mongoose.Types.ObjectId(userId);
  await Promise.all([
    db.collection('driverprofiles').deleteMany({ user: objectId }),
    db.collection('refreshtokens').deleteMany({ user: objectId }),
    db.collection('users').deleteOne({ _id: objectId }),
  ]);
}

module.exports = {
  fixtureDatabase,
  initializeDriverIndexes,
  createRoleFixture,
  setRoleFixtureState,
  deleteRoleFixture,
  closeDriverFixtures,
};
