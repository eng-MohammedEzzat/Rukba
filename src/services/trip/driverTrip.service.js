'use strict';

const { User, DriverProfile, Route, Trip, Ticket, ActionHistory, Earning } = require('../../models');
const { runInTransaction } = require('../../utils/shared/runInTransaction');
const ApiError = require('../../utils/shared/ApiError');
const isTransientTransactionError = require('../../utils/shared/isTransientTransactionError');
const { isEligibleDriver, allowedActions } = require('../../utils/trip/driverTripEligibility');
const { calculateEarning } = require('../../utils/Driver/earningCalculator');
const { earningSnapshotsMatch } = require('../../utils/Driver/earningSnapshotsMatch');
const { createRunFingerprint, lifecycleFingerprint } = require('../../utils/trip/driverTripFingerprint');
const { routeCatalogDisplay, runJourneyDisplay } = require('../../utils/trip/journeyDisplay');
const { createOperationId } = require('../../utils/shared/operationId');
const walletService = require('../wallet/wallet.service');
const {
  ensureNotificationCollection,
  recordTripCompletedNotification,
} = require('../shared/notification.service');

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_COMPLETION_RETRIES = 2;
const writeBarriers = {
  beforeEarningCreate: null,
  beforeTripWrite: null,
  beforeDriverCount: null,
  beforeEventWrite: null,
  beforeCommit: null,
};

function setWriteBarriers(next = {}) {
  writeBarriers.beforeEarningCreate = next.beforeEarningCreate || null;
  writeBarriers.beforeTripWrite = next.beforeTripWrite || null;
  writeBarriers.beforeDriverCount = next.beforeDriverCount || null;
  writeBarriers.beforeEventWrite = next.beforeEventWrite || null;
  writeBarriers.beforeCommit = next.beforeCommit || null;
}

function conflict(code, message) {
  return new ApiError(409, message, { code });
}

function exactFilter(value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}$`, 'i');
}

async function eligibleInSession(driverId, session) {
  const user = await User.findById(driverId).session(session);
  const profile = await DriverProfile.findOne({ user: driverId })
    .select('+opFence')
    .session(session);
  if (!isEligibleDriver(user, profile)) {
    throw new ApiError(403, 'السائق غير مؤهل للعمل حاليًا', { code: 'DRIVER_INELIGIBLE' });
  }
  const fence = Number.isSafeInteger(profile.opFence) ? profile.opFence : 0;
  if (fence >= MAX_SAFE) {
    throw conflict('TRIP_STATE_CONFLICT', 'تعذّر التحقق من صلاحية السائق');
  }
  const fenced = await DriverProfile.updateOne(
    {
      _id: profile._id,
      user: driverId,
      verificationStatus: 'verified',
      $or: [{ opFence: fence }, ...(fence === 0 ? [{ opFence: { $exists: false } }] : [])],
    },
    { $inc: { opFence: 1 } },
    { session }
  );
  if (fenced.matchedCount !== 1) {
    throw new ApiError(403, 'السائق غير مؤهل للعمل حاليًا', { code: 'DRIVER_INELIGIBLE' });
  }
  return profile;
}

async function findReplay(driverId, operationId, inputFingerprint, session) {
  const query = ActionHistory.findOne({ actor: driverId, operationId });
  const event = await (session ? query.session(session) : query);
  if (!event) return null;
  if (event.inputFingerprint !== inputFingerprint) {
    throw conflict('OPERATION_KEY_REUSED', 'معرّف العملية مستخدم لإجراء آخر');
  }
  return { ...event.meta.result, replayed: true };
}

function transaction(work) {
  return runInTransaction(async (session) => {
    const committedReply = await work(session);
    if (writeBarriers.beforeCommit) await writeBarriers.beforeCommit();
    return committedReply;
  });
}

async function touchActiveRoute(routeId, session) {
  return Route.findOneAndUpdate(
    { _id: routeId, isActive: true, $or: [
      { bookingFence: { $exists: false } }, { bookingFence: { $lt: MAX_SAFE } },
    ] },
    { $inc: { bookingFence: 1 } },
    { session, returnDocument: 'after' }
  );
}

async function recordDriverEvent({ session, driverId, tripId, operationId,
  inputFingerprint, actionType, resultingStatus, reply, occurredAt }) {
  await ActionHistory.create([{
    actionType, actor: driverId, actorRole: 'driver', trip: tripId,
    operationId, inputFingerprint, resultingStatus, occurredAt,
    meta: { result: reply },
  }], { session });
}

async function listRoutes(query) {
  const filter = { isActive: true };
  if (query.origin) filter.origin = exactFilter(query.origin);
  if (query.destination) filter.destination = exactFilter(query.destination);
  const sort = { origin: 1, destination: 1, defaultFareMinor: 1, _id: 1 };
  const [total, routes] = await Promise.all([
    Route.countDocuments(filter),
    Route.find(filter).sort(sort).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
  ]);
  return {
    items: routes.map((route) => ({
      id: String(route._id), origin: route.origin, destination: route.destination,
      defaultFareMinor: route.defaultFareMinor, currency: route.currency,
      estimatedDurationMinutes: route.estimatedDurationMinutes,
      ...routeCatalogDisplay(route),
    })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

/**
 * A repeated start for the same route and vehicle label returns the driver's
 * active run; any other start while a run is active is a conflict.
 */
async function replayActiveRun(driverId, inputFingerprint, session) {
  const tripQuery = Trip.findOne({ driver: driverId, driverActive: true, isDeleted: false });
  const active = await (session ? tripQuery.session(session) : tripQuery).lean();
  if (!active) return null;
  const eventQuery = ActionHistory.findOne({
    actor: driverId, trip: active._id, actionType: 'trip_created',
  });
  const created = await (session ? eventQuery.session(session) : eventQuery).lean();
  if (created?.inputFingerprint !== inputFingerprint) {
    throw conflict('ACTIVE_TRIP_EXISTS', 'لدى السائق رحلة نشطة بالفعل');
  }
  return { trip: toPublicDriverTrip(active), replayed: true, occurredAt: created.occurredAt };
}

async function createRun(driverId, { routeId, vehicleLabel }) {
  const operationId = createOperationId();
  const inputFingerprint = createRunFingerprint(routeId, vehicleLabel);
  try {
    return await transaction((session) => createRunInTransaction({
      session, driverId, routeId, operationId, inputFingerprint, vehicleLabel,
    }));
  } catch (error) {
    if (error.code === 11000) {
      const replay = await replayActiveRun(driverId, inputFingerprint);
      if (replay) return replay;
      throw conflict('ACTIVE_TRIP_EXISTS', 'لدى السائق رحلة نشطة بالفعل');
    }
    throw error;
  }
}

async function createRunInTransaction({
  session, driverId, routeId, operationId, inputFingerprint, vehicleLabel,
}) {
  const profile = await eligibleInSession(driverId, session);
  const replay = await replayActiveRun(driverId, inputFingerprint, session);
  if (replay) return replay;
  const route = await touchActiveRoute(routeId, session);
  if (!route) throw new ApiError(404, 'خط السير غير موجود', { code: 'ROUTE_NOT_FOUND' });
  const catalog = routeCatalogDisplay(route);
  const occurredAt = new Date();
  const [trip] = await Trip.create([{
    driver: driverId, route: route._id, routeOrigin: route.origin,
    routeDestination: route.destination, fareMinor: route.defaultFareMinor,
    currency: route.currency, estimatedDurationMinutes: route.estimatedDurationMinutes,
    lineLabel: catalog.lineLabel,
    distanceMeters: catalog.distanceMeters,
    vehicleLabel: vehicleLabel ?? null,
    vehicleSnapshot: { description: profile.vehicleDescription },
    status: 'in_progress', startedAt: occurredAt, driverActive: true, revision: 0,
  }], { session });
  const reply = { trip: toPublicDriverTrip(trip), replayed: false, occurredAt };
  await recordDriverEvent({ session, driverId, tripId: trip._id, operationId,
    inputFingerprint, actionType: 'trip_created', resultingStatus: 'in_progress',
    reply, occurredAt });
  return reply;
}

async function currentRun(driverId) {
  const trip = await Trip.findOne({ driver: driverId, driverActive: true, isDeleted: false })
    .sort({ createdAt: -1, _id: -1 }).lean();
  return { trip: trip ? toPublicDriverTrip(trip) : null };
}

async function ownedRun(driverId, tripId) {
  const trip = await Trip.findOne({ _id: tripId, driver: driverId, isDeleted: false }).lean();
  if (!trip) throw new ApiError(404, 'الرحلة غير موجودة', { code: 'TRIP_NOT_FOUND' });
  return { trip: toPublicDriverTrip(trip) };
}

const TRANSITIONS = {
  complete: { actionType: 'trip_completed', from: ['boarding', 'in_progress'], to: 'completed' },
};

function matchesFromStatus(rule, status) {
  return Array.isArray(rule.from) ? rule.from.includes(status) : rule.from === status;
}

function expectedEarningSnapshot(calculation, driverId, trip) {
  return {
    driver: driverId,
    trip: trip._id,
    ticketCount: calculation.ticketCount,
    grossMinor: calculation.grossMinor,
    platformFeeMinor: calculation.platformFeeMinor,
    netMinor: calculation.netMinor,
    currency: calculation.currency,
    status: calculation.status,
    periodKey: calculation.periodKey,
    routeOrigin: trip.routeOrigin,
    routeDestination: trip.routeDestination,
    policyVersion: calculation.policyVersion,
    feeBasisPoints: calculation.feeBasisPoints,
    trigger: calculation.trigger,
    paymentTreatment: calculation.paymentTreatment,
    accruedAt: calculation.accruedAt,
  };
}

async function transitionRun(driverId, tripId, action) {
  const rule = TRANSITIONS[action];
  const operationId = `${rule.actionType}:${tripId}`;
  const inputFingerprint = lifecycleFingerprint(rule.actionType, tripId);
  const existing = await findReplay(driverId, operationId, inputFingerprint);
  if (existing) return existing;
  if (action === 'complete') {
    await walletService.ensureWalletCollections();
    await ensureNotificationCollection();
  }
  let attempt = 0;
  while (true) {
    try {
      return await transaction((session) => transitionInTransaction({
        session, driverId, tripId, action, rule, operationId, inputFingerprint,
      }));
    } catch (error) {
      if (error.code === 11000) {
        const replay = await findReplay(driverId, operationId, inputFingerprint);
        if (replay) return replay;
        if (action === 'complete') {
          throw conflict('EARNING_CONFLICT', 'توجد أرباح غير متوافقة مسجّلة لهذه الرحلة');
        }
        throw conflict('TRIP_STATE_CONFLICT', 'تغيّرت حالة الرحلة أثناء تنفيذ العملية');
      }
      const revisionConflict = error?.details?.code === 'TRIP_STATE_CONFLICT';
      const canRetry = action === 'complete'
        && attempt < MAX_COMPLETION_RETRIES
        && (isTransientTransactionError(error) || revisionConflict);
      if (canRetry) {
        const trip = await Trip.findOne({ _id: tripId, driver: driverId }).lean();
        if (['boarding', 'in_progress'].includes(trip?.status) && trip.driverActive) {
          attempt += 1;
          continue;
        }
      }
      const replay = await findReplay(driverId, operationId, inputFingerprint);
      if (replay) return replay;
      throw error;
    }
  }
}

function assertTransitionAllowed(trip, rule, action) {
  if (!matchesFromStatus(rule, trip.status) || !trip.driverActive) {
    throw conflict('TRIP_STATE_CONFLICT', 'حالة الرحلة لا تسمح بهذا الإجراء');
  }
  if (!Number.isSafeInteger(trip.revision) || trip.revision >= MAX_SAFE) {
    throw conflict('TRIP_STATE_CONFLICT', 'إصدار الرحلة غير متوفر');
  }
  if (action === 'complete' && trip.status === 'in_progress' && !trip.startedAt) {
    throw conflict('TRIP_STATE_CONFLICT', 'لا يوجد وقت بدء للرحلة');
  }
}

function transitionWrite(trip, driverId, rule, action, occurredAt) {
  const fromStatus = Array.isArray(rule.from) ? { $in: rule.from } : rule.from;
  const filter = { _id: trip._id, driver: driverId, isDeleted: false,
    driverActive: true, status: fromStatus, revision: trip.revision };
  const startedAt = trip.startedAt || occurredAt;
  const update = { $set: { status: rule.to }, $inc: { revision: 1 } };
  if (action === 'complete') {
    update.$set.startedAt = startedAt;
    update.$set.completedAt = occurredAt < startedAt ? startedAt : occurredAt;
    update.$set.driverActive = false;
  }
  return { filter, update };
}

async function incrementCompletedTrips(driverId, session) {
  const incremented = await DriverProfile.updateOne(
    { user: driverId, $or: [
      { totalTrips: { $exists: false } }, { totalTrips: { $lt: MAX_SAFE } },
    ] },
    { $inc: { totalTrips: 1 } }, { session }
  );
  if (incremented.matchedCount !== 1) {
    throw conflict('TRIP_STATE_CONFLICT', 'إجمالي رحلة السائق غير متوفر');
  }
}

async function creditDriverWallet({ session, driverId, trip, earning, usedTickets }) {
  let paidMinor = 0;
  for (const ticket of usedTickets) {
    if (ticket.paymentStatus === 'paid') paidMinor += ticket.fareMinor;
  }
  if (paidMinor <= 0) return 0;
  await walletService.credit({
    userId: driverId,
    ownerRole: 'driver',
    amountMinor: paidMinor,
    type: 'trip_earning',
    refs: { trip: trip._id, earning: earning._id },
    session,
  });
  return paidMinor;
}

async function transitionInTransaction({ session, driverId, tripId, action,
  rule, operationId, inputFingerprint }) {
  const replay = await findReplay(driverId, operationId, inputFingerprint, session);
  if (replay) return replay;
  await eligibleInSession(driverId, session);
  const trip = await Trip.findOne({ _id: tripId, driver: driverId, isDeleted: false }).session(session);
  if (!trip) throw new ApiError(404, 'الرحلة غير موجودة', { code: 'TRIP_NOT_FOUND' });
  assertTransitionAllowed(trip, rule, action);
  const occurredAt = new Date();
  const startedAt = trip.startedAt || occurredAt;
  let calculation = null;
  let creditedMinor = 0;
  if (action === 'complete') {
    const usedTickets = await Ticket.find({ trip: trip._id, status: 'used' })
      .select('_id fareMinor currency status trip paymentStatus')
      .session(session)
      .lean();
    calculation = calculateEarning({
      tickets: usedTickets,
      ticketsUsed: trip.stats?.ticketsUsed,
      completedAt: occurredAt < startedAt ? startedAt : occurredAt,
      tripId: trip._id,
    });
    if (calculation) {
      const existing = await Earning.findOne({ trip: trip._id }).session(session).lean();
      if (existing) {
        if (!earningSnapshotsMatch(existing, expectedEarningSnapshot(calculation, driverId, trip))) {
          throw conflict('EARNING_CONFLICT', 'توجد أرباح غير متوافقة مسجّلة لهذه الرحلة');
        }
      } else {
        if (writeBarriers.beforeEarningCreate) await writeBarriers.beforeEarningCreate();
        let earning;
        try {
          [earning] = await Earning.create([{
            trip: trip._id,
            driver: driverId,
            routeOrigin: trip.routeOrigin,
            routeDestination: trip.routeDestination,
            currency: calculation.currency,
            ticketCount: calculation.ticketCount,
            grossMinor: calculation.grossMinor,
            platformFeeMinor: calculation.platformFeeMinor,
            netMinor: calculation.netMinor,
            feeBasisPoints: calculation.feeBasisPoints,
            status: calculation.status,
            accruedAt: calculation.accruedAt,
            periodKey: calculation.periodKey,
            policyVersion: calculation.policyVersion,
            trigger: calculation.trigger,
            paymentTreatment: calculation.paymentTreatment,
          }], { session });
        } catch (error) {
          if (error.code !== 11000) throw error;
          throw conflict('EARNING_CONFLICT', 'توجد أرباح غير متوافقة مسجّلة لهذه الرحلة');
        }
        creditedMinor = await creditDriverWallet({ session, driverId, trip, earning, usedTickets });
      }
    }
  }
  if (writeBarriers.beforeTripWrite) await writeBarriers.beforeTripWrite();
  const { filter, update } = transitionWrite(trip, driverId, rule, action, occurredAt);
  const changed = await Trip.findOneAndUpdate(filter, update, { session, returnDocument: 'after' });
  if (!changed) throw conflict('TRIP_STATE_CONFLICT', 'تغيّرت حالة الرحلة أثناء تنفيذ العملية');
  if (action === 'complete') {
    if (writeBarriers.beforeDriverCount) await writeBarriers.beforeDriverCount();
    await incrementCompletedTrips(driverId, session);
    await recordTripCompletedNotification(session, {
      driverId, trip: changed, ticketCount: calculation?.ticketCount ?? 0, creditedMinor,
    });
  }
  const reply = { trip: toPublicDriverTrip(changed), replayed: false, occurredAt };
  if (writeBarriers.beforeEventWrite) await writeBarriers.beforeEventWrite();
  await recordDriverEvent({ session, driverId, tripId: trip._id, operationId,
    inputFingerprint, actionType: rule.actionType, resultingStatus: rule.to, reply, occurredAt });
  return reply;
}

function toPublicDriverTrip(trip) {
  const journey = runJourneyDisplay(trip);
  return {
    id: String(trip._id),
    routeId: String(trip.route),
    origin: trip.routeOrigin,
    destination: trip.routeDestination,
    lineLabel: journey.lineLabel,
    distanceMeters: journey.distanceMeters,
    vehicleLabel: journey.vehicleLabel,
    fareMinor: trip.fareMinor,
    currency: trip.currency,
    estimatedDurationMinutes: trip.estimatedDurationMinutes,
    vehicle: { description: trip.vehicleSnapshot?.description ?? null },
    status: trip.status,
    startedAt: trip.startedAt ?? null,
    completedAt: trip.completedAt ?? null,
    stats: {
      ticketsIssued: trip.stats?.ticketsIssued ?? 0,
      ticketsUsed: trip.stats?.ticketsUsed ?? 0,
      ticketsCancelled: trip.stats?.ticketsCancelled ?? 0,
    },
    allowedActions: allowedActions(trip),
  };
}

module.exports = {
  listRoutes,
  createRun,
  currentRun,
  ownedRun,
  transitionRun,
  setWriteBarriers,
  toPublicDriverTrip,
};
