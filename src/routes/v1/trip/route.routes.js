'use strict';

const { Router } = require('express');
const routeController = require('../../../controllers/trip/route.controller');
const routeMapController = require('../../../controllers/trip/routeMap.controller');
const authenticate = require('../../../middlewares/auth/auth.middleware');
const requireRole = require('../../../middlewares/auth/role.middleware');
const validate = require('../../../middlewares/shared/validate.middleware');
const {
  listRoutesSchema,
  routeParamsSchema,
} = require('../../../validators/trip/route.validator');
const {
  mapSearchBodySchema,
  routeMapParamsSchema,
} = require('../../../validators/trip/routeMap.validator');

const router = Router();

router.use(authenticate, requireRole('passenger'));
router.get('/', validate(listRoutesSchema, 'query'), routeController.listRoutes);
router.get('/map', routeMapController.listRouteMaps);
router.post('/map-search', validate(mapSearchBodySchema, 'body'), routeMapController.searchMapRoutes);
router.get(
  '/:routeId/map',
  validate(routeMapParamsSchema, 'params'),
  routeMapController.getRouteMap
);
router.get(
  '/:routeId',
  validate(routeParamsSchema, 'params'),
  routeController.getRoute
);

module.exports = router;
