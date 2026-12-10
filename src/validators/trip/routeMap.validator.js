'use strict';

const { z } = require('../../config/zod');

const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'المعرّف غير صالح');

const coordinatePair = z
  .tuple([z.number(), z.number()])
  .refine(
    ([longitude, latitude]) =>
      Number.isFinite(longitude) &&
      Number.isFinite(latitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      latitude >= -90 &&
      latitude <= 90,
    'إحداثيات غير صالحة'
  );

const mapSearchBodySchema = z
  .object({
    origin: coordinatePair,
    destination: coordinatePair,
  })
  .strict()
  .refine(
    ({ origin, destination }) => origin[0] !== destination[0] || origin[1] !== destination[1],
    'يجب أن تختلف نقطة البداية عن نقطة النهاية'
  );

const routeMapParamsSchema = z
  .object({
    routeId: objectId,
  })
  .strict();

module.exports = {
  coordinatePair,
  mapSearchBodySchema,
  routeMapParamsSchema,
};
