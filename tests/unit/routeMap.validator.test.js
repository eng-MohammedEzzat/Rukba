'use strict';

const {
  mapSearchBodySchema,
  routeMapParamsSchema,
} = require('../../src/validators/trip/routeMap.validator');

const validBody = {
  origin: [34.45, 31.5],
  destination: [34.46, 31.51],
};

describe('mapSearchBodySchema', () => {
  test('accepts_strict_numeric_lng_lat_pairs', () => {
    expect(mapSearchBodySchema.parse(validBody)).toEqual(validBody);
  });

  test.each([
    ['string numbers', { origin: ['34.45', '31.5'], destination: [34.46, 31.51] }],
    ['extra field', { ...validBody, radiusMeters: 500 }],
    ['missing destination', { origin: [34.45, 31.5] }],
    ['three-number point', { origin: [34.45, 31.5, 0], destination: [34.46, 31.51] }],
    ['out of range longitude', { origin: [181, 31.5], destination: [34.46, 31.51] }],
    ['out of range latitude', { origin: [34.45, 91], destination: [34.46, 31.51] }],
    ['non finite', { origin: [NaN, 31.5], destination: [34.46, 31.51] }],
    ['identical points', { origin: [34.45, 31.5], destination: [34.45, 31.5] }],
  ])('rejects_%s', (_label, body) => {
    expect(mapSearchBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('routeMapParamsSchema', () => {
  test('accepts_object_id_routeId', () => {
    expect(routeMapParamsSchema.parse({ routeId: '507f1f77bcf86cd799439011' })).toEqual({
      routeId: '507f1f77bcf86cd799439011',
    });
  });

  test('rejects_malformed_routeId', () => {
    expect(routeMapParamsSchema.safeParse({ routeId: 'not-an-id' }).success).toBe(false);
  });
});
