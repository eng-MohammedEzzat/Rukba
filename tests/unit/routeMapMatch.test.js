'use strict';

const { matchRoutePoints } = require('../../src/utils/trip/routeMapMatch');

const LAT = 31.5;
const METERS_PER_DEG_LAT = 111_320;
const METERS_PER_DEG_LNG = 111_320 * Math.cos((LAT * Math.PI) / 180);

function lngOffset(meters) {
  return meters / METERS_PER_DEG_LNG;
}

function latOffset(meters) {
  return meters / METERS_PER_DEG_LAT;
}

/** Eastbound 2 km line with a mid vertex at 1 km. */
function eastboundGeometry() {
  return {
    type: 'LineString',
    coordinates: [
      [34.45, LAT],
      [34.45 + lngOffset(1000), LAT],
      [34.45 + lngOffset(2000), LAT],
    ],
  };
}

const DEFAULT_OPTIONS = Object.freeze({
  maxOffsetMeters: 500,
  minAdvanceMeters: 20,
});

describe('matchRoutePoints', () => {
  test('matches_forward_points_near_the_line', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT + latOffset(30)];
    const destination = [34.45 + lngOffset(1500), LAT - latOffset(40)];

    const match = matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS);

    expect(match).not.toBeNull();
    expect(match.originOffsetMeters).toBeCloseTo(30, 0);
    expect(match.destinationOffsetMeters).toBeCloseTo(40, 0);
    expect(match.originAlongMeters).toBeCloseTo(100, 0);
    expect(match.destinationAlongMeters).toBeCloseTo(1500, 0);
    expect(match.destinationAlongMeters - match.originAlongMeters).toBeGreaterThanOrEqual(20);
  });

  test('rejects_reverse_direction', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(1500), LAT];
    const destination = [34.45 + lngOffset(100), LAT];

    expect(matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS)).toBeNull();
  });

  test('rejects_identical_origin_and_destination', () => {
    const geometry = eastboundGeometry();
    const point = [34.45 + lngOffset(500), LAT];

    expect(matchRoutePoints(geometry, point, point, DEFAULT_OPTIONS)).toBeNull();
  });

  test('rejects_point_farther_than_500_meters', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT + latOffset(501)];
    const destination = [34.45 + lngOffset(1500), LAT];

    expect(matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS)).toBeNull();
  });

  test('projects_onto_segment_interior_not_only_vertices', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(250), LAT + latOffset(10)];
    const destination = [34.45 + lngOffset(1750), LAT - latOffset(15)];

    const match = matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS);

    expect(match).not.toBeNull();
    expect(match.originAlongMeters).toBeCloseTo(250, 0);
    expect(match.destinationAlongMeters).toBeCloseTo(1750, 0);
    expect(match.originOffsetMeters).toBeCloseTo(10, 0);
    expect(match.destinationOffsetMeters).toBeCloseTo(15, 0);
  });

  test('accepts_offset_exactly_at_500_meter_boundary', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT + latOffset(500)];
    const destination = [34.45 + lngOffset(1500), LAT];

    const match = matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS);

    expect(match).not.toBeNull();
    expect(match.originOffsetMeters).toBeLessThanOrEqual(500);
    expect(match.originOffsetMeters).toBeCloseTo(500, 0);
  });

  test('rejects_offset_just_over_500_meters', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT + latOffset(505)];
    const destination = [34.45 + lngOffset(1500), LAT];

    expect(matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS)).toBeNull();
  });

  test('accepts_advance_exactly_at_20_meter_boundary', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT];
    const destination = [34.45 + lngOffset(120), LAT];

    const match = matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS);

    expect(match).not.toBeNull();
    expect(match.destinationAlongMeters - match.originAlongMeters).toBeCloseTo(20, 0);
  });

  test('rejects_advance_under_20_meters', () => {
    const geometry = eastboundGeometry();
    const origin = [34.45 + lngOffset(100), LAT];
    const destination = [34.45 + lngOffset(115), LAT];

    expect(matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS)).toBeNull();
  });

  test('returns_null_when_nearest_positions_are_ambiguous', () => {
    const geometry = {
      type: 'LineString',
      coordinates: [
        [34.45, LAT],
        [34.45 + lngOffset(100), LAT],
        [34.45 + lngOffset(100), LAT + latOffset(100)],
        [34.45, LAT + latOffset(100)],
        [34.45, LAT],
      ],
    };
    // Closed ring is invalid for storage, but matcher should still guard ambiguity:
    // a point equally near two distant segments.
    // Use an open U-shape instead (drop closing point).
    geometry.coordinates.pop();

    const origin = [34.45 + lngOffset(50), LAT + latOffset(50)];
    const destination = [34.45 + lngOffset(50), LAT + latOffset(50) + latOffset(30)];

    // Origin sits in the middle of the U; two arms are ~50m away and >20m apart along route.
    expect(matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS)).toBeNull();
  });

  test('does_not_mutate_input_geometry_coordinates', () => {
    const geometry = eastboundGeometry();
    const snapshot = JSON.stringify(geometry.coordinates);
    const origin = [34.45 + lngOffset(100), LAT];
    const destination = [34.45 + lngOffset(1500), LAT];

    matchRoutePoints(geometry, origin, destination, DEFAULT_OPTIONS);

    expect(JSON.stringify(geometry.coordinates)).toBe(snapshot);
  });
});
