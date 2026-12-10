'use strict';

const Route = require('../../src/models/trip/route.model');
const { createRoutesSchema, updateRouteSchema } = require('../../src/validators/trip/route.validator');
const { getRouteGeometry } = require('../../src/utils/trip/routeGeometry');

const geometry = {
  type: 'LineString',
  coordinates: [[34.45, 31.52], [34.44, 31.50], [34.43, 31.48]],
};
const fields = { origin: 'Geometry A', destination: 'Geometry B', defaultFareMinor: 500,
  estimatedDurationMinutes: 15 };

test('admin accepts canonical geometry on create, update, and clear', () => {
  expect(createRoutesSchema.parse({ ...fields, geometry }).geometry).toEqual(geometry);
  expect(updateRouteSchema.parse({ geometry }).geometry).toEqual(geometry);
  expect(updateRouteSchema.parse({ geometry: null }).geometry).toBeNull();
  expect(updateRouteSchema.safeParse({ geometry: { type: 'Point', coordinates: [34, 31] } }).success)
    .toBe(false);
});

test('canonical and legacy geometry inputs cannot be mixed', () => {
  expect(updateRouteSchema.safeParse({ geometry, mapGeometry: geometry }).success).toBe(false);
});

test('route persists and validates the canonical geometry', async () => {
  const route = new Route({ ...fields, geometry });
  expect(route.toObject().geometry).toEqual(geometry);
  await expect(route.validate()).resolves.toBeUndefined();
  route.geometry = { type: 'LineString', coordinates: [[181, 31], [34, 32]] };
  await expect(route.validate()).rejects.toHaveProperty('errors.geometry');
});

test('canonical geometry takes precedence, including explicit removal, with legacy fallback', () => {
  expect(getRouteGeometry({ geometry, mapGeometry: null })).toEqual(geometry);
  expect(getRouteGeometry({ mapGeometry: geometry })).toEqual(geometry);
  expect(getRouteGeometry({ geometry: null, mapGeometry: geometry })).toBeNull();
  expect(getRouteGeometry({})).toBeNull();
});
