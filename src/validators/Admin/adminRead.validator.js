'use strict';

const { z } = require('../../config/zod');
const { ROLES } = require('../../constants/enums');

const listUsersSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  search: z.string().trim().min(1).max(120).optional(),
}).strict();

const userParamsSchema = z.object({
  userId: z.string().regex(/^[a-f\d]{24}$/i, 'المعرّف غير صالح'),
}).strict();

module.exports = { listUsersSchema, userParamsSchema };
