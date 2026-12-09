'use strict';

const mongoose = require('mongoose');

const COLLECTION = 'd4readbarriers';

async function barrierDoc(stage) {
  return mongoose.connection.db.collection(COLLECTION).findOne({ _id: stage });
}

async function failIfArmed(stage) {
  const armed = await barrierDoc(stage);
  if (armed?.fail) {
    const err = new Error(`injected ${stage} failure`);
    if (armed.transient) {
      err.errorLabels = ['TransientTransactionError'];
      err.hasErrorLabel = (label) => label === 'TransientTransactionError';
    }
    throw err;
  }
}

async function waitIfHeld(stage) {
  await mongoose.connection.db.collection(COLLECTION).updateOne(
    { _id: stage },
    { $set: { ready: true } },
    { upsert: true }
  );
  const started = Date.now();
  while (Date.now() - started < 10_000) {
    const doc = await barrierDoc(stage);
    if (!doc?.hold) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('activity hold timed out');
}

function installActivityReadBarriers() {
  const service = require('../../src/services/Driver/driverActivity.service');
  service.setReadBarriers({
    afterSnapshotStart: async () => {
      await failIfArmed('snapshot');
      await waitIfHeld('snapshot');
    },
    beforeRead: () => failIfArmed('read'),
  });
}

async function armReadFailure(db, stage, { transient = false } = {}) {
  await db.collection(COLLECTION).updateOne(
    { _id: stage },
    { $set: { fail: true, transient } },
    { upsert: true }
  );
}

async function armReadHold(db, stage) {
  await db.collection(COLLECTION).updateOne(
    { _id: stage },
    { $set: { hold: true, ready: false } },
    { upsert: true }
  );
}

async function waitUntilReady(db, stage) {
  const started = Date.now();
  while (Date.now() - started < 10_000) {
    const doc = await db.collection(COLLECTION).findOne({ _id: stage });
    if (doc?.ready) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('activity barrier never became ready');
}

async function releaseReadHold(db, stage) {
  await db.collection(COLLECTION).updateOne(
    { _id: stage },
    { $set: { hold: false } }
  );
}

async function clearReadBarriers(db) {
  await db.collection(COLLECTION).deleteMany({});
}

module.exports = {
  installActivityReadBarriers,
  armReadFailure,
  armReadHold,
  waitUntilReady,
  releaseReadHold,
  clearReadBarriers,
};
