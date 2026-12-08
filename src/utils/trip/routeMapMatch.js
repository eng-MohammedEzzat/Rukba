'use strict';

const METERS_PER_DEG_LAT = 111_320;
const AMBIGUITY_OFFSET_METERS = 1;
const AMBIGUITY_ALONG_METERS = 20;

function meanLatitude(coordinates) {
  let sum = 0;
  for (const point of coordinates) sum += point[1];
  return sum / coordinates.length;
}

function toLocalMeters(point, originLngLat, metersPerDegLng) {
  return [
    (point[0] - originLngLat[0]) * metersPerDegLng,
    (point[1] - originLngLat[1]) * METERS_PER_DEG_LAT,
  ];
}

function distance2d(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.hypot(dx, dy);
}

/**
 * Project point P onto segment AB in local meters. t clamped to [0, 1].
 */
function projectOntoSegment(point, start, end) {
  const abx = end[0] - start[0];
  const aby = end[1] - start[1];
  const lengthSq = abx * abx + aby * aby;

  let t = 0;
  if (lengthSq > 0) {
    t = ((point[0] - start[0]) * abx + (point[1] - start[1]) * aby) / lengthSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }

  const projected = [start[0] + abx * t, start[1] + aby * t];
  return {
    t,
    projected,
    offsetMeters: distance2d(point, projected),
    segmentLengthMeters: Math.sqrt(lengthSq),
  };
}

function nearestProjections(coordinates, pointLngLat, metersPerDegLng) {
  const localPoint = toLocalMeters(pointLngLat, coordinates[0], metersPerDegLng);
  const candidates = [];
  let alongBefore = 0;

  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const start = toLocalMeters(coordinates[i], coordinates[0], metersPerDegLng);
    const end = toLocalMeters(coordinates[i + 1], coordinates[0], metersPerDegLng);
    const projection = projectOntoSegment(localPoint, start, end);
    candidates.push({
      offsetMeters: projection.offsetMeters,
      alongMeters: alongBefore + projection.t * projection.segmentLengthMeters,
    });
    alongBefore += projection.segmentLengthMeters;
  }

  let bestOffset = Infinity;
  for (const candidate of candidates) {
    if (candidate.offsetMeters < bestOffset) bestOffset = candidate.offsetMeters;
  }

  const nearest = candidates.filter(
    (candidate) => candidate.offsetMeters <= bestOffset + AMBIGUITY_OFFSET_METERS
  );

  return { bestOffset, nearest };
}

function resolveUniqueNearest(nearest) {
  if (nearest.length === 0) return null;

  let minAlong = nearest[0].alongMeters;
  let maxAlong = nearest[0].alongMeters;
  let best = nearest[0];

  for (let i = 1; i < nearest.length; i += 1) {
    const candidate = nearest[i];
    if (candidate.alongMeters < minAlong) minAlong = candidate.alongMeters;
    if (candidate.alongMeters > maxAlong) maxAlong = candidate.alongMeters;
    if (candidate.offsetMeters < best.offsetMeters) best = candidate;
  }

  if (maxAlong - minAlong > AMBIGUITY_ALONG_METERS) return null;
  return best;
}

function matchRoutePoints(geometry, origin, destination, options) {
  if (!geometry || geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates)) {
    return null;
  }

  const coordinates = geometry.coordinates;
  if (coordinates.length < 2) return null;

  const maxOffsetMeters = options?.maxOffsetMeters ?? 500;
  const minAdvanceMeters = options?.minAdvanceMeters ?? 20;
  const metersPerDegLng =
    METERS_PER_DEG_LAT * Math.cos((meanLatitude(coordinates) * Math.PI) / 180);

  const originNearest = nearestProjections(coordinates, origin, metersPerDegLng);
  const destinationNearest = nearestProjections(coordinates, destination, metersPerDegLng);

  const originMatch = resolveUniqueNearest(originNearest.nearest);
  const destinationMatch = resolveUniqueNearest(destinationNearest.nearest);
  if (!originMatch || !destinationMatch) return null;

  // Tiny epsilon absorbs local-projection float noise at exact boundaries.
  const boundaryEpsilonMeters = 1e-6;
  if (originMatch.offsetMeters > maxOffsetMeters + boundaryEpsilonMeters) return null;
  if (destinationMatch.offsetMeters > maxOffsetMeters + boundaryEpsilonMeters) return null;
  if (
    destinationMatch.alongMeters - originMatch.alongMeters + boundaryEpsilonMeters <
    minAdvanceMeters
  ) {
    return null;
  }

  return {
    originOffsetMeters: roundMeters(originMatch.offsetMeters),
    destinationOffsetMeters: roundMeters(destinationMatch.offsetMeters),
    originAlongMeters: roundMeters(originMatch.alongMeters),
    destinationAlongMeters: roundMeters(destinationMatch.alongMeters),
  };
}

function roundMeters(value) {
  return Math.round(value * 1000) / 1000;
}

module.exports = {
  matchRoutePoints,
};
