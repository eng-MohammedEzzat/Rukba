'use strict';

const ApiError = require('../../utils/shared/ApiError');
const { isValidPosition, isValidRouteGeometry } = require('../../utils/trip/routeGeometry');

const TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_SNAP_METERS = 300;

function invalidResponse() {
  return new ApiError(502, 'تعذر قراءة رسم الطريق من خدمة الخرائط', {
    code: 'ROUTING_INVALID_RESPONSE',
  });
}

function unavailable() {
  return new ApiError(503, 'خدمة رسم الطريق غير متاحة الآن، حاول مجددًا', {
    code: 'ROUTING_UNAVAILABLE',
  });
}

function routingUrl(positions) {
  const configured = process.env.ROUTE_ROUTING_BASE_URL || 'https://router.project-osrm.org';
  let base;
  try { base = new URL(configured); } catch { throw unavailable(); }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.search || base.hash) throw unavailable();
  base.pathname = base.pathname.replace(/\/?$/, '/');
  const path = `route/v1/driving/${positions.map(point => point.join(',')).join(';')}`;
  const url = new URL(path, base);
  url.search = new URLSearchParams({ overview: 'full', geometries: 'geojson', steps: 'false',
    alternatives: 'false', radiuses: positions.map(() => MAX_SNAP_METERS).join(';') }).toString();
  return url;
}

async function readProviderJson(response) {
  if (!response.body) throw invalidResponse();
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw invalidResponse();
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function requestProvider(url) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error',
      headers: { Accept: 'application/json', 'User-Agent': 'RukbaRoutePreview/1.0' },
    });
    if (!response.ok && response.status !== 400) {
      await response.body?.cancel();
      if (response.status === 429 || response.status >= 500) throw unavailable();
      throw invalidResponse();
    }
    const reply = await readProviderJson(response);
    if (!response.ok && !['NoRoute', 'NoSegment'].includes(reply?.code)) throw invalidResponse();
    return reply;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new ApiError(504, 'استغرق رسم الطريق وقتًا طويلًا، حاول مجددًا', {
        code: 'ROUTING_TIMEOUT',
      });
    }
    if (error instanceof SyntaxError) throw invalidResponse();
    if (error instanceof TypeError) throw unavailable();
    throw error;
  }
}

function checkProviderCode(reply) {
  if (reply?.code === 'NoRoute' || reply?.code === 'NoSegment') {
    throw new ApiError(422, 'تعذر إيجاد طريق قريب من النقاط المحددة، عدّل اختيارك', {
      code: reply.code === 'NoRoute' ? 'ROUTING_NO_ROUTE' : 'ROUTING_NO_SEGMENT',
    });
  }
  if (reply?.code !== 'Ok') throw invalidResponse();
}

function saveableGeometry(geometry) {
  if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates) ||
      geometry.coordinates.length < 2 || !geometry.coordinates.every(isValidPosition)) {
    throw invalidResponse();
  }
  const coordinates = geometry.coordinates.filter((point, index, points) => index === 0 ||
    point[0] !== points[index - 1][0] || point[1] !== points[index - 1][1]);
  const normalized = { type: 'LineString', coordinates };
  if (!isValidRouteGeometry(normalized)) {
    throw new ApiError(422, 'الرسم غير مناسب لخط السير، جرّب تعديل نقاط المرور', {
      code: 'ROUTE_GEOMETRY_UNSUPPORTED',
    });
  }
  return normalized;
}

function snappedPoints(waypoints, positions) {
  if (!Array.isArray(waypoints) || waypoints.length !== positions.length) throw invalidResponse();
  return waypoints.map((point, index) => {
    if (!isValidPosition(point?.location) || !Number.isFinite(point.distance) ||
        point.distance < 0 || point.distance > MAX_SNAP_METERS) throw invalidResponse();
    return { input: positions[index], location: point.location,
      offsetMeters: Math.round(point.distance * 1000) / 1000 };
  });
}

async function previewRoute({ origin, destination, waypoints = [] }) {
  const positions = [origin, ...waypoints, destination];
  const reply = await requestProvider(routingUrl(positions));
  checkProviderCode(reply);
  const route = reply.routes?.[0];
  if (!route || !Number.isFinite(route.distance) || route.distance <= 0 ||
      !Number.isFinite(route.duration) || route.duration < 0 ||
      !Number.isSafeInteger(Math.round(route.distance)) ||
      !Number.isSafeInteger(Math.ceil(route.duration / 60))) throw invalidResponse();
  return {
    geometry: saveableGeometry(route.geometry),
    distanceMeters: Math.max(1, Math.round(route.distance)),
    estimatedDurationMinutes: Math.max(1, Math.ceil(route.duration / 60)),
    snappedPoints: snappedPoints(reply.waypoints, positions),
  };
}

module.exports = { previewRoute };
