'use strict';

const apiResponse = require('../../utils/shared/apiResponse');
const asyncHandler = require('../../utils/shared/asyncHandler');
const { previewRoute } = require('../../services/trip/routePreview.service');

const preview = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const data = await previewRoute(req.body);
  return apiResponse(res, { message: 'تم تجهيز معاينة الطريق', data });
});

module.exports = { preview };
