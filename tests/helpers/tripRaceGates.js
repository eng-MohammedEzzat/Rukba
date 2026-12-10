'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');

const COLLECTION = 'd2racegates';
const POLL_MS = 10;
const TIMEOUT_MS = 10_000;

function gateId(kind, target) {
  return `${kind}:${target}`;
}

function validationGateTarget(qrToken) {
  return crypto.createHash('sha256').update(String(qrToken)).digest('hex');
}

async function waitForState(db, id, expected) {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const gate = await db.collection(COLLECTION).findOne({ _id: id });
    if (gate?.state === expected) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`D2 race gate ${id} did not reach ${expected}`);
}

async function holdAtGate(kind, target) {
  const db = mongoose.connection.db;
  const id = gateId(kind, target);
  const gate = await db.collection(COLLECTION).findOneAndUpdate(
    { _id: id, state: 'holding' }, { $set: { state: 'arrived' } },
    { returnDocument: 'after' }
  );
  if (gate) await waitForState(db, id, 'released');
}

function installTripRaceGates() {
  const driverService = require('../../src/services/trip/driverTrip.service');
  const ticketService = require('../../src/services/ticket/ticket.service');
  const validationService = require('../../src/services/ticket/ticketValidation.service');
  const createRun = driverService.createRun;
  const transitionRun = driverService.transitionRun;
  const bookTicket = ticketService.bookTicket;
  const cancelTicket = ticketService.cancelTicket;
  const validateTicket = validationService.validateTicket;
  driverService.createRun = async (driverId, input) => {
    await holdAtGate('create', String(driverId));
    return createRun(driverId, input);
  };
  driverService.transitionRun = async (driverId, tripId, action) => {
    await holdAtGate('driver', `${tripId}:${action}`);
    return transitionRun(driverId, tripId, action);
  };
  ticketService.bookTicket = async (passenger, booking) => {
    await holdAtGate('booking', booking.routeId);
    return bookTicket(passenger, booking);
  };
  ticketService.cancelTicket = async (passengerId, ticketId) => {
    await holdAtGate('cancellation', ticketId);
    return cancelTicket(passengerId, ticketId);
  };
  validationService.validateTicket = async (driverId, input) => {
    await holdAtGate('validation', validationGateTarget(input.qrToken));
    return validateTicket(driverId, input);
  };
}

async function createGate(db, kind, target) {
  const id = gateId(kind, target);
  await db.collection(COLLECTION).insertOne({ _id: id, state: 'holding' });
  return {
    waitUntilArrived: () => waitForState(db, id, 'arrived'),
    release: () => db.collection(COLLECTION).updateOne({ _id: id }, { $set: { state: 'released' } }),
    remove: () => db.collection(COLLECTION).deleteOne({ _id: id }),
  };
}

module.exports = { installTripRaceGates, createGate, validationGateTarget };
