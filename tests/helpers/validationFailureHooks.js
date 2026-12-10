'use strict';

const mongoose = require('mongoose');

const COLLECTION = 'd3writebarriers';

async function failIfArmed(stage) {
  const armed = await mongoose.connection.db.collection(COLLECTION).findOne({ _id: stage, fail: true });
  if (armed) throw new Error(`injected ${stage} failure`);
}

function installValidationWriteBarriers() {
  const service = require('../../src/services/ticket/ticketValidation.service');
  service.setWriteBarriers({
    beforeTripWrite: () => failIfArmed('trip'),
    beforeTicketWrite: () => failIfArmed('ticket'),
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

module.exports = { installValidationWriteBarriers, armWriteFailure, clearWriteFailures };
