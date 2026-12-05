'use strict';

const { Router } = require('express');
const controller = require('../../../controllers/Admin/adminRead.controller');
const authenticate = require('../../../middlewares/auth/auth.middleware');
const requireRole = require('../../../middlewares/auth/role.middleware');
const validate = require('../../../middlewares/shared/validate.middleware');
const { listUsersSchema, userParamsSchema } = require('../../../validators/Admin/adminRead.validator');

const router = Router();
router.get('/dashboard', authenticate, requireRole('admin'), controller.dashboard);
router.get('/users', authenticate, requireRole('admin'), validate(listUsersSchema, 'query'), controller.listUsers);
router.get('/users/:userId', authenticate, requireRole('admin'), validate(userParamsSchema, 'params'), controller.getUser);

module.exports = router;
