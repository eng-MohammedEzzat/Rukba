'use strict';

const MIN_POINTS = 2;
const MAX_POINTS = 2000;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidPosition(point) {
  if (!Array.isArray(point) || point.length !== 2) return false;
  const [longitude, latitude] = point;
  if (!isFiniteNumber(longitude) || !isFiniteNumber(latitude)) return false;
  return longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90;
}

function samePosition(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}

function crossesAntimeridian(a, b) {
  return Math.abs(a[0] - b[0]) > 180;
}

/**
 * Proper intersection of open segments AB and CD (shared endpoints do not count).
 */
function segmentsProperlyIntersect(a, b, c, d) {
  const orient = (p, q, r) => {
    const value = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (value > 0) return 1;
    if (value < 0) return -1;
    return 0;
  };

  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);

  if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) {
    return false;
  }

  return o1 !== o2 && o3 !== o4;
}

function hasSelfIntersection(coordinates) {
  const segmentCount = coordinates.length - 1;
  for (let i = 0; i < segmentCount; i += 1) {
    for (let j = i + 2; j < segmentCount; j += 1) {
      const a = coordinates[i];
      const b = coordinates[i + 1];
      const c = coordinates[j];
      const d = coordinates[j + 1];
      if (segmentsProperlyIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function isValidRouteGeometry(value) {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.type !== 'LineString' || !Array.isArray(value.coordinates)) return false;

  const { coordinates } = value;
  if (coordinates.length < MIN_POINTS || coordinates.length > MAX_POINTS) return false;

  for (let i = 0; i < coordinates.length; i += 1) {
    if (!isValidPosition(coordinates[i])) return false;
    if (i > 0) {
      if (samePosition(coordinates[i - 1], coordinates[i])) return false;
      if (crossesAntimeridian(coordinates[i - 1], coordinates[i])) return false;
    }
  }

  if (samePosition(coordinates[0], coordinates[coordinates.length - 1])) return false;
  if (hasSelfIntersection(coordinates)) return false;

  return true;
}

function getRouteGeometry(route) {
  // Explicit null removes a map even when a legacy value remains in storage.
  return route.geometry !== undefined ? route.geometry : route.mapGeometry ?? null;
}

module.exports = {
  isValidPosition,
  isValidRouteGeometry,
  getRouteGeometry,
};
