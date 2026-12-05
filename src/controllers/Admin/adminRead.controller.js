'use strict';

const apiResponse = require('../../utils/shared/apiResponse');
const asyncHandler = require('../../utils/shared/asyncHandler');
const userService = require('../../services/Admin/user.service');
const dashboardService = require('../../services/Admin/dashboard.service');

const dashboard = asyncHandler(async (_req, res) => {
  return apiResponse(res, { data: await dashboardService.getDashboard() });
});

const listUsers = asyncHandler(async (req, res) => {
  return apiResponse(res, { data: await userService.listUsers(req.validatedQuery) });
});

const getUser = asyncHandler(async (req, res) => {
  return apiResponse(res, { data: { user: await userService.getUser(req.params.userId) } });
});

module.exports = { dashboard, listUsers, getUser };
