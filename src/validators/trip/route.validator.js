'use strict';

const { z } = require('../../config/zod');
const { CURRENCIES } = require('../../constants/enums');
const { isValidRouteGeometry } = require('../../utils/trip/routeGeometry');

const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'المعرّف غير صالح');

const listRoutesSchema = z.object({
  origin: z.string().trim().min(1).max(120).optional(),
  destination: z.string().trim().min(1).max(120).optional(),
});

const mapGeometrySchema = z
  .object({
    type: z.literal('LineString'),
    coordinates: z.array(z.tuple([z.number(), z.number()])).min(2).max(2000),
  })
  .strict()
  .nullable()
  .refine((value) => isValidRouteGeometry(value), {
    message: 'هندسة الخط غير صالحة',
  });

const routeFieldsSchema = {
  origin: z.string().trim().min(1).max(120),
  destination: z.string().trim().min(1).max(120),
  defaultFareMinor: z.number().int().min(0),
  currency: z.enum(CURRENCIES),
  estimatedDurationMinutes: z.number().int().min(1),
  lineLabel: z.string().trim().min(1).max(40).nullable(),
  distanceMeters: z.number().int().min(1).nullable(),
  mapGeometry: mapGeometrySchema,
  geometry: mapGeometrySchema,
  isActive: z.boolean(),
};

const createRoutesSchema = z
  .object({
    origin: routeFieldsSchema.origin,
    destination: routeFieldsSchema.destination,
    defaultFareMinor: routeFieldsSchema.defaultFareMinor,
    estimatedDurationMinutes: routeFieldsSchema.estimatedDurationMinutes,
    currency: routeFieldsSchema.currency.optional(),
    lineLabel: routeFieldsSchema.lineLabel.optional(),
    distanceMeters: routeFieldsSchema.distanceMeters.optional(),
    mapGeometry: routeFieldsSchema.mapGeometry.optional(),
    geometry: routeFieldsSchema.geometry.optional(),
    isActive: routeFieldsSchema.isActive.optional(),
  })
  .strict()
  .refine(hasSingleGeometryField, 'أرسل geometry أو mapGeometry وليس كليهما');

const updateRouteSchema = z
  .object({
    origin: routeFieldsSchema.origin.optional(),
    destination: routeFieldsSchema.destination.optional(),
    defaultFareMinor: routeFieldsSchema.defaultFareMinor.optional(),
    currency: routeFieldsSchema.currency.optional(),
    estimatedDurationMinutes: routeFieldsSchema.estimatedDurationMinutes.optional(),
    lineLabel: routeFieldsSchema.lineLabel.optional(),
    distanceMeters: routeFieldsSchema.distanceMeters.optional(),
    mapGeometry: routeFieldsSchema.mapGeometry.optional(),
    geometry: routeFieldsSchema.geometry.optional(),
    isActive: routeFieldsSchema.isActive.optional(),
  })
  .strict()
  .refine(hasSingleGeometryField, 'أرسل geometry أو mapGeometry وليس كليهما')
  .refine((fields) => Object.keys(fields).length > 0, 'يجب إرسال حقل واحد على الأقل للتحديث');

function hasSingleGeometryField(fields) {
  return fields.geometry === undefined || fields.mapGeometry === undefined;
}

const adminListRoutesSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    origin: z.string().trim().min(1).max(120).optional(),
    destination: z.string().trim().min(1).max(120).optional(),
    isActive: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
    search: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
const routeParamsSchema = z
  .object({
    routeId: objectId,
  })
  .strict();

module.exports = {
  listRoutesSchema,
  adminListRoutesSchema,
  routeParamsSchema,
  createRoutesSchema,
  updateRouteSchema,
};
