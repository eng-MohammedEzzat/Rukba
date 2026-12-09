'use strict';

const mongoose = require('mongoose');

const COLLECTION = 'd5writebarriers';

async function failIfArmed(stage) {
  const armed = await mongoose.connection.db.collection(COLLECTION).findOne({ _id: stage, fail: true });
  if (armed) throw new Error(`injected ${stage} failure`);
}

function installEarningWriteBarriers() {
  const service = require('../../src/services/trip/driverTrip.service');
  service.setWriteBarriers({
    beforeEarningCreate: () => failIfArmed('earning'),
    beforeTripWrite: () => failIfArmed('trip'),
    beforeDriverCount: () => failIfArmed('driver'),
    beforeEventWrite: () => failIfArmed('event'),
    beforeCommit: () => failIfArmed('commit'),
  });
}

async function armWriteFailure(db, stage) {
  await db.collection(COLLECTION).updateOne(
    { _id: stage },
    { $set: { fail: true } },
    { upsert: true }
  );
}

async function clearWriteFailures(db) {
  await db.collection(COLLECTION).deleteMany({});
}

module.exports = { installEarningWriteBarriers, armWriteFailure, clearWriteFailures };
