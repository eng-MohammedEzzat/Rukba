'use strict';

const apiResponse = require('../../utils/shared/apiResponse');
const asyncHandler = require('../../utils/shared/asyncHandler');
const routeMapService = require('../../services/trip/routeMap.service');

function noStore(res) {
  res.set('Cache-Control', 'no-store');
}

const searchMapRoutes = asyncHandler(async (req, res) => {
  noStore(res);
  const data = await routeMapService.searchMapRoutes(req.body);
  return apiResponse(res, {
    message: 'تمت العملية بنجاح',
    data,
  });
});

const getRouteMap = asyncHandler(async (req, res) => {
  noStore(res);
  const data = await routeMapService.getRouteMap(req.params.routeId);
  return apiResponse(res, {
    message: 'تمت العملية بنجاح',
    data,
  });
});

const listRouteMaps = asyncHandler(async (_req, res) => {
  noStore(res);
  const data = await routeMapService.listRouteMaps();
  return apiResponse(res, { message: 'تمت العملية بنجاح', data });
});

module.exports = {
  searchMapRoutes,
  getRouteMap,
  listRouteMaps,
};
