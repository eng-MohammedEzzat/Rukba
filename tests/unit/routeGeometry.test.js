'use strict';

const { isValidRouteGeometry } = require('../../src/utils/trip/routeGeometry');

/** Simple eastbound segment in Gaza coastal area (lng, lat). */
const VALID_LINE = {
  type: 'LineString',
  coordinates: [
    [34.45, 31.5],
    [34.46, 31.5],
    [34.47, 31.51],
  ],
};

describe('isValidRouteGeometry', () => {
  test('accepts_null', () => {
    expect(isValidRouteGeometry(null)).toBe(true);
  });

  test('accepts_valid_linestring', () => {
    expect(isValidRouteGeometry(VALID_LINE)).toBe(true);
  });

  test('accepts_minimum_two_distinct_points', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.46, 31.5],
        ],
      })
    ).toBe(true);
  });

  test.each([
    ['undefined', undefined],
    ['empty object', {}],
    ['wrong type', { type: 'Point', coordinates: [34.45, 31.5] }],
    ['missing coordinates', { type: 'LineString' }],
    ['coordinates not array', { type: 'LineString', coordinates: 'nope' }],
    ['single point', { type: 'LineString', coordinates: [[34.45, 31.5]] }],
    ['empty coordinates', { type: 'LineString', coordinates: [] }],
  ])('rejects_invalid_shape_%s', (_label, value) => {
    expect(isValidRouteGeometry(value)).toBe(false);
  });

  test('rejects_more_than_2000_points', () => {
    const coordinates = [];
    for (let i = 0; i <= 2000; i += 1) {
      coordinates.push([34.45 + i * 0.00001, 31.5]);
    }
    expect(coordinates).toHaveLength(2001);
    expect(isValidRouteGeometry({ type: 'LineString', coordinates })).toBe(false);
  });

  test('accepts_exactly_2000_points', () => {
    const coordinates = [];
    for (let i = 0; i < 2000; i += 1) {
      coordinates.push([34.45 + i * 0.00001, 31.5]);
    }
    expect(coordinates).toHaveLength(2000);
    expect(isValidRouteGeometry({ type: 'LineString', coordinates })).toBe(true);
  });

  test.each([
    ['longitude above 180', [[181, 31.5], [34.46, 31.5]]],
    ['longitude below -180', [[-181, 31.5], [34.46, 31.5]]],
    ['latitude above 90', [[34.45, 91], [34.46, 31.5]]],
    ['latitude below -90', [[34.45, -91], [34.46, 31.5]]],
  ])('rejects_out_of_range_%s', (_label, coordinates) => {
    expect(isValidRouteGeometry({ type: 'LineString', coordinates })).toBe(false);
  });

  test.each([
    ['NaN longitude', [[NaN, 31.5], [34.46, 31.5]]],
    ['Infinity latitude', [[34.45, Infinity], [34.46, 31.5]]],
    ['-Infinity longitude', [[-Infinity, 31.5], [34.46, 31.5]]],
  ])('rejects_non_finite_%s', (_label, coordinates) => {
    expect(isValidRouteGeometry({ type: 'LineString', coordinates })).toBe(false);
  });

  test.each([
    ['three numbers', [[34.45, 31.5, 0], [34.46, 31.5]]],
    ['one number', [[34.45], [34.46, 31.5]]],
    ['string coords', [['34.45', '31.5'], [34.46, 31.5]]],
    ['object point', [{ lng: 34.45, lat: 31.5 }, [34.46, 31.5]]],
    ['nested wrong', [[[34.45, 31.5]], [34.46, 31.5]]],
  ])('rejects_wrong_dimension_%s', (_label, coordinates) => {
    expect(isValidRouteGeometry({ type: 'LineString', coordinates })).toBe(false);
  });

  test('rejects_consecutive_duplicate_points', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.45, 31.5],
          [34.46, 31.5],
        ],
      })
    ).toBe(false);
  });

  test('rejects_all_identical_points_even_if_length_ge_2', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.45, 31.5],
        ],
      })
    ).toBe(false);
  });

  test('rejects_closed_ring_first_equals_last', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.46, 31.5],
          [34.46, 31.51],
          [34.45, 31.5],
        ],
      })
    ).toBe(false);
  });

  test('rejects_self_intersecting_bowtie', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.47, 31.52],
          [34.45, 31.52],
          [34.47, 31.5],
        ],
      })
    ).toBe(false);
  });

  test('rejects_antimeridian_crossing', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [179.5, 0],
          [-179.5, 0],
        ],
      })
    ).toBe(false);
  });

  test('allows_touching_endpoint_only_when_not_closed_or_crossing', () => {
    expect(
      isValidRouteGeometry({
        type: 'LineString',
        coordinates: [
          [34.45, 31.5],
          [34.46, 31.5],
          [34.47, 31.5],
        ],
      })
    ).toBe(true);
  });
});
