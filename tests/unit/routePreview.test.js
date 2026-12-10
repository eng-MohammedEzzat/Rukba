'use strict';

const { routePreviewBodySchema } = require('../../src/validators/trip/routePreview.validator');
const { previewRoute } = require('../../src/services/trip/routePreview.service');

const input = { origin: [34.45, 31.5], destination: [34.47, 31.52] };
const via = [34.46, 31.51];
const geometry = { type: 'LineString', coordinates: [input.origin, via, input.destination] };
function providerReply() {
  return { code: 'Ok', routes: [{ geometry, distance: 3200.4, duration: 601 }],
    waypoints: [input.origin, input.destination].map(location => ({ location, distance: 0 })) };
}
const originalBase = process.env.ROUTE_ROUTING_BASE_URL;

afterEach(() => {
  jest.restoreAllMocks();
  if (originalBase === undefined) delete process.env.ROUTE_ROUTING_BASE_URL;
  else process.env.ROUTE_ROUTING_BASE_URL = originalBase;
});

test('preview body accepts ordered waypoints and rejects invalid or duplicate coordinates', () => {
  expect(routePreviewBodySchema.parse(input)).toEqual({ ...input, waypoints: [] });
  expect(routePreviewBodySchema.parse({ ...input, waypoints: [via] }).waypoints).toEqual([via]);
  for (const body of [
    { ...input, origin: ['34.45', 31.5] }, { ...input, origin: [181, 31] },
    { ...input, destination: input.origin }, { ...input, waypoints: [input.origin] },
    { ...input, waypoints: Array(9).fill(via) }, { ...input, url: 'https://example.com' },
  ]) expect(routePreviewBodySchema.safeParse(body).success).toBe(false);
});

test('preview requests a full driving route in waypoint order and returns save-ready fields', async () => {
  const reply = providerReply();
  reply.waypoints.splice(1, 0, { location: via, distance: 12.5 });
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(reply)));
  process.env.ROUTE_ROUTING_BASE_URL = 'https://routing.example.test/osrm/';
  const result = await previewRoute({ ...input, waypoints: [via] });
  const url = new URL(fetchMock.mock.calls[0][0]);
  expect(url.pathname).toBe('/osrm/route/v1/driving/34.45,31.5;34.46,31.51;34.47,31.52');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ overview: 'full', geometries: 'geojson',
    radiuses: '300;300;300', alternatives: 'false', steps: 'false' });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
  expect(result).toMatchObject({ geometry, distanceMeters: 3200, estimatedDurationMinutes: 11,
    snappedPoints: [{ input: input.origin, location: input.origin, offsetMeters: 0 },
      { input: via, location: via, offsetMeters: 12.5 },
      { input: input.destination, location: input.destination, offsetMeters: 0 }] });
});

test.each(['NoRoute', 'NoSegment'])('provider %s becomes a useful 422 without fabricating a route', async code => {
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ code }), { status: 400 }));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 422,
    details: { code: code === 'NoRoute' ? 'ROUTING_NO_ROUTE' : 'ROUTING_NO_SEGMENT' } });
});

test.each([
  ['unreachable', new TypeError('fetch failed'), 503, 'ROUTING_UNAVAILABLE'],
  ['timeout', new DOMException('timeout', 'TimeoutError'), 504, 'ROUTING_TIMEOUT'],
])('%s upstream has a stable error', async (_label, error, statusCode, code) => {
  jest.spyOn(global, 'fetch').mockRejectedValue(error);
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode, details: { code } });
});

test.each([
  ['bad JSON', () => 'not json'],
  ['missing route', () => ({ code: 'Ok', routes: [], waypoints: [] })],
  ['bad distance', () => { const r = providerReply(); r.routes[0].distance = -1; return r; }],
  ['missing waypoints', () => { const r = providerReply(); r.waypoints = []; return r; }],
  ['far snapped point', () => { const r = providerReply(); r.waypoints[0].distance = 301; return r; }],
  ['wrong coordinate', () => { const r = providerReply(); r.waypoints[0].location = [181, 31]; return r; }],
])('rejects provider %s', async (_label, buildReply) => {
  const reply = buildReply();
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(typeof reply === 'string' ? reply : JSON.stringify(reply)));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 502,
    details: { code: 'ROUTING_INVALID_RESPONSE' } });
});

test('refuses loops unsupported by saved route geometry', async () => {
  const reply = providerReply();
  reply.routes[0].geometry = { type: 'LineString', coordinates: [input.origin, via, input.origin] };
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(reply)));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 422,
    details: { code: 'ROUTE_GEOMETRY_UNSUPPORTED' } });
});

test('rejects oversized provider responses and upstream outages', async () => {
  const mock = jest.spyOn(global, 'fetch');
  mock.mockResolvedValueOnce(new Response('x'.repeat(2 * 1024 * 1024 + 1)));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 502 });
  mock.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 503,
    details: { code: 'ROUTING_UNAVAILABLE' } });
});

test('does not accept a success-shaped body with a provider error HTTP status', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(providerReply()), { status: 400 }));
  await expect(previewRoute(input)).rejects.toMatchObject({ statusCode: 502,
    details: { code: 'ROUTING_INVALID_RESPONSE' } });
});
