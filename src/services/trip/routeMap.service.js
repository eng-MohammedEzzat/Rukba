'use strict';

const { Route } = require('../../models');
const ApiError = require('../../utils/shared/ApiError');
const { routeCatalogDisplay } = require('../../utils/trip/journeyDisplay');
const { matchRoutePoints } = require('../../utils/trip/routeMapMatch');
const { getRouteGeometry } = require('../../utils/trip/routeGeometry');

const MATCH_OPTIONS = Object.freeze({
  maxOffsetMeters: 500,
  minAdvanceMeters: 20,
});

const MAP_SEARCH_FIELDS =
  'origin destination defaultFareMinor currency estimatedDurationMinutes lineLabel distanceMeters geometry mapGeometry';

const MAP_RESULT_LIMIT = 10;

const ACTIVE_MAP_FILTER = {
  isActive: true,
  $or: [
    { 'geometry.type': 'LineString' },
    { geometry: { $exists: false }, 'mapGeometry.type': 'LineString' },
  ],
};

function routeMapNotFound() {
  return new ApiError(404, 'خريطة خط السير غير موجودة', { code: 'ROUTE_MAP_NOT_FOUND' });
}

function toMapSearchItem(route, match) {
  return {
    id: String(route._id),
    origin: route.origin,
    destination: route.destination,
    defaultFareMinor: route.defaultFareMinor,
    currency: route.currency,
    estimatedDurationMinutes: route.estimatedDurationMinutes,
    ...routeCatalogDisplay(route),
    originOffsetMeters: match.originOffsetMeters,
    destinationOffsetMeters: match.destinationOffsetMeters,
  };
}

async function searchMapRoutes({ origin, destination }) {
  const routes = await Route.find(ACTIVE_MAP_FILTER)
    .select(MAP_SEARCH_FIELDS)
    .lean();

  const matched = [];
  for (const route of routes) {
    const match = matchRoutePoints(getRouteGeometry(route), origin, destination, MATCH_OPTIONS);
    if (!match) continue;
    matched.push({
      item: toMapSearchItem(route, match),
      offsetSum: match.originOffsetMeters + match.destinationOffsetMeters,
      id: String(route._id),
    });
  }

  matched.sort((a, b) => {
    if (a.offsetSum !== b.offsetSum) return a.offsetSum - b.offsetSum;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

  return {
    routes: matched.slice(0, MAP_RESULT_LIMIT).map((entry) => entry.item),
  };
}

async function getRouteMap(routeId) {
  const route = await Route.findOne({
    ...ACTIVE_MAP_FILTER,
    _id: routeId,
  })
    .select('_id geometry mapGeometry')
    .lean();

  if (!route) throw routeMapNotFound();

  return {
    routeId: String(route._id),
    geometry: getRouteGeometry(route),
  };
}

async function listRouteMaps() {
  const routes = await Route.find(ACTIVE_MAP_FILTER)
    .sort({ _id: 1 })
    .select('_id geometry mapGeometry')
    .lean();
  return {
    routes: routes.map((route) => ({ routeId: String(route._id), geometry: getRouteGeometry(route) })),
  };
}

module.exports = {
  searchMapRoutes,
  getRouteMap,
  listRouteMaps,
  MATCH_OPTIONS,
  MAP_RESULT_LIMIT,
};
