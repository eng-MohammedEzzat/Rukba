'use strict';

const { z } = require('../../config/zod');
const { coordinatePair } = require('./routeMap.validator');

const routePreviewBodySchema = z.object({
  origin: coordinatePair,
  destination: coordinatePair,
  waypoints: z.array(coordinatePair).max(8).default([]),
}).strict().refine(({ origin, destination, waypoints }) => {
  const positions = [origin, ...waypoints, destination];
  return new Set(positions.map(point => point.join(','))).size === positions.length;
}, 'يجب أن تكون نقاط المسار مختلفة');

module.exports = { routePreviewBodySchema };
