# Rukba Admin API Reference

Verified against the local implementation on December 5, 2026.

## 1. Connection and response conventions

Base URL: `{BASE_URL}/api/v1`.  Base URL=https://rukba.gazagate.store/api/v1 Every endpoint below is relative to that base URL.

Protected endpoints require an active, non-deleted account with role `admin`:

```http
Authorization: Bearer <accessToken>
Accept: application/json
```

For JSON request bodies, also send `Content-Type: application/json`. All request and response examples use illustrative values; substitute existing account credentials, IDs and tokens. Responses use Arabic messages even though this reference is in English. Use HTTP status and `data.code` for error handling rather than matching message text.

Success envelope:

```json
{
  "status": "success",
  "message": "تمت العملية بنجاح",
  "data": {}
}
```

Error envelope, for example an absent user:

```json
{
  "status": "error",
  "message": "المستخدم غير موجود",
  "data": { "code": "USER_NOT_FOUND" }
}
```

IDs in path parameters must be 24 hexadecimal characters. Malformed IDs return `400 VALIDATION_FAILED`; well-formed IDs that do not identify a visible record return the endpoint's `404` code. Dates are JSON date strings, normally in UTC ISO 8601 format; nullable dates are noted below.

Validated request bodies and list queries reject unknown fields. All `GET` endpoints use path/query parameters and require no body.

## 2. Endpoint index

| Method | Endpoint | Admin bearer required | Success |
|--------|----------|-----------------------|---------|
| POST | `/admin/auth/login` | No | 200 |
| POST | `/admin/auth/refresh` | No | 200 |
| POST | `/admin/auth/logout` | No | 200 |
| POST | `/admin/auth/logout-all` | Yes | 200 |
| GET | `/admin/dashboard` | Yes | 200 |
| GET | `/admin/users` | Yes | 200 |
| GET | `/admin/users/:userId` | Yes | 200 |
| GET | `/admin/driver-applications` | Yes | 200 |
| GET | `/admin/driver-applications/:applicationId` | Yes | 200 |
| POST | `/admin/driver-applications/:applicationId/decision` | Yes | 200 |
| GET | `/admin/routes` | Yes | 200 |
| GET | `/admin/routes/:routeId` | Yes | 200 |
| POST | `/admin/routes` | Yes | 201 |
| POST | `/admin/routes/preview` | Yes | 200 (preview only, no database write) |
| PATCH | `/admin/routes/:routeId` | Yes | 200 |

There is no admin registration endpoint. The former admin-issued driver password-reset endpoint has been removed and is not part of this API.

## 3. Authentication and sessions

### POST /admin/auth/login

Body:

```json
{ "username": "admin.demo", "password": "ExamplePassword123!" }
```

| Field | Requirements |
|-------|--------------|
| `username` | Required string, trimmed, 3–40 characters; letters A–Z/a–z, digits, periods and underscores only |
| `password` | Required string, 1–128 characters |

Username lookup is case-insensitive. Phone login and additional body fields are rejected.

Example **200** response:

```json
{
  "status": "success",
  "message": "تم تسجيل الدخول بنجاح",
  "data": {
    "user": {
      "id": "64b7f0c2a1b2c3d4e5f60718",
      "phone": "+970599000001",
      "phoneVerified": true,
      "username": "admin.demo",
      "fullName": "Demo Admin",
      "role": "admin",
      "status": "active"
    },
    "accessToken": "<accessToken>",
    "refreshToken": "<refreshToken>",
    "expiresIn": "15m"
  }
}
```

`expiresIn` is a duration string controlled by server configuration, defaulting to `15m`; do not assume it is a number of seconds. Invalid credentials, a non-admin account, a suspended account or a deleted account return `401 INVALID_CREDENTIALS`. Valid credentials on an account with an unverified phone return `403 PHONE_NOT_VERIFIED` with `data.phone`.

### POST /admin/auth/refresh

Body: `{ "refreshToken": "<refreshToken>" }`.

`refreshToken` must be a string of 20–1024 characters. No access token is required.

**200** response data: `{ "accessToken": "<newAccessToken>", "refreshToken": "<newRefreshToken>", "expiresIn": "15m" }`.

Refresh tokens rotate: store both new tokens and discard the old refresh token. An expired, revoked, consumed or wrong-role refresh token returns `401 INVALID_REFRESH_TOKEN`. A refresh request also requires the associated account to remain active and non-deleted.

### POST /admin/auth/logout

Body: `{ "refreshToken": "<refreshToken>" }`, with the same string length constraint as refresh.

**200** response data: `{ "revoked": true }`.

Revokes the matching refresh-token family. An unknown or expired token still returns the same success data. No access token is required.

### POST /admin/auth/logout-all

Requires the admin bearer token. Body must be `{}`.

**200** response data: `{ "revokedAll": true }`.

Revokes all admin refresh sessions for the authenticated account and invalidates its existing access tokens.

### Current session behavior

The implementation checks an account revision on every protected request. Admin login, refresh, and logout of a recognized token family change that revision, which invalidates previously issued access tokens for that account, including tokens from other sessions. Refresh tokens from other families are not automatically revoked by login or refresh.

Deciding a driver application also changes the reviewing admin's revision. After an application decision, obtain a fresh token pair through `/admin/auth/refresh` before the next protected request. A previously issued access token can return `401 UNAUTHORIZED` even before its configured expiry. Serialize refresh requests and replace the stored pair together. If refresh returns `INVALID_REFRESH_TOKEN`, request sign-in again.

## 4. Dashboard

### GET /admin/dashboard

No body or query parameters are needed.

Example **200** response:

```json
{
  "status": "success",
  "message": "تمت العملية بنجاح",
  "data": {
    "users": { "total": 125, "passengers": 100, "drivers": 22, "admins": 3 },
    "pendingDriverApplications": 4,
    "activeTrips": 7
  }
}
```

| Metric | Definition |
|--------|------------|
| `users.total` | Sum of passenger, driver and admin accounts, excluding `isDeleted=true` or `status=deleted` |
| `users.passengers` | Visible accounts with role `passenger` |
| `users.drivers` | Visible accounts with role `driver`, regardless of driver verification status |
| `users.admins` | Visible accounts with role `admin` |
| `pendingDriverApplications` | Same eligibility and count as the pending application list in section 6 |
| `activeTrips` | Trips with status `boarding` or `in_progress`, excluding `isDeleted=true` |

Suspended users are included in user counts. Metrics are independent current reads, not a shared snapshot across collections. No date-range filter is implemented.

## 5. Users

### GET /admin/users

Example request:

```http
GET /api/v1/admin/users?role=driver&status=active&search=ahmad&page=1&limit=20
Authorization: Bearer <accessToken>
```

| Query parameter | Type / values | Default |
|-----------------|---------------|---------|
| `page` | Integer, 1–100000 | 1 |
| `limit` | Integer, 1–50 | 20 |
| `role` | Optional `passenger`, `driver`, `admin` | All roles |
| `status` | Optional `active`, `suspended` | Both statuses |
| `search` | Optional trimmed string, 1–120 characters | No search |

Search performs a literal, case-insensitive substring match across `fullName`, `username` and the stored `phone` value. Regex characters are treated literally. Search does not normalize phone input. Filters combine with AND; search fields combine with OR.

Accounts with `isDeleted=true` or `status=deleted` are excluded. Results sort by `createdAt` descending, then `_id` descending. A page beyond the available results returns an empty `users` array. Pagination totals and results are independent reads and may differ during concurrent updates.

Example **200** response:

```json
{
  "status": "success",
  "message": "تمت العملية بنجاح",
  "data": {
    "users": [
      {
        "id": "64b7f0c2a1b2c3d4e5f60719",
        "phone": "+970599000002",
        "phoneVerified": true,
        "username": "ahmad.driver",
        "fullName": "Ahmad Demo",
        "image": { "url": null },
        "role": "driver",
        "status": "active",
        "createdAt": "2026-12-01T09:00:00.000Z",
        "updatedAt": "2026-12-01T09:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

`image.url` is a string or `null` when missing; stored empty strings remain empty. Missing legacy `phoneVerified` values default to `true`, matching the User model. Password hashes, authentication revisions, device tokens and image storage IDs are excluded. User lookup does not include the driver's license or vehicle profile.

### GET /admin/users/:userId

Path parameter: `userId`, the User ID.

**200** response data: `{ "user": <user object shown above> }`.

Suspended accounts can be read; deleted accounts cannot. An absent or deleted account returns `404 USER_NOT_FOUND`.

## 6. Driver applications

### GET /admin/driver-applications

Query parameters: `page` (1–100000, default 1), `limit` (1–50, default 20). No status/search filter is implemented.

Returns pending profiles with a submission date and nonempty string submission fields (`phone`, `username`, `fullName`, `licenseNumber`, `vehicleDescription`). The associated User must have role `driver`, must not be soft-deleted, and must not have status `deleted`. Suspended driver accounts are included.

Oldest `submittedAt` first, then `_id` ascending. Application rows and total are read within the same snapshot transaction.

**200** response data: `{ "applications": [<application object below>], "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }`.

Application object example:

```json
{
  "id": "64b7f0c2a1b2c3d4e5f60720",
  "user": {
    "id": "64b7f0c2a1b2c3d4e5f60719",
    "phone": "+970599000002",
    "phoneVerified": true,
    "username": "ahmad.driver",
    "fullName": "Ahmad Demo",
    "role": "driver",
    "status": "active"
  },
  "submission": {
    "phone": "+970599000002",
    "username": "ahmad.driver",
    "fullName": "Ahmad Demo",
    "licenseNumber": "DEMO-LICENSE-001",
    "vehicleDescription": "Demo minibus"
  },
  "submittedAt": "2026-12-01T09:00:00.000Z",
  "applicationSource": "signup",
  "verificationStatus": "pending",
  "verifiedAt": null,
  "decision": null
}
```

`submission` preserves signup information; `user` contains current account information. `applicationSource` is `signup` or `legacy`. `verificationStatus` is `pending`, `verified` or `rejected`. `submittedAt` and `verifiedAt` can be nullable in the response model. `decision` is `null` until a decision exists.

### GET /admin/driver-applications/:applicationId

`applicationId` is the DriverProfile/application ID, not the User ID.

**200** response data: `{ "application": <application object> }`.

Can return pending or previously decided applications. The profile must have a submission and submission date, and its associated driver account must not be deleted. Otherwise returns `404 APPLICATION_NOT_FOUND`.

### POST /admin/driver-applications/:applicationId/decision

Approve body:

```json
{ "decision": "approve" }
```

Reject body:

```json
{ "decision": "reject", "reason": "The submitted license information needs correction." }
```

`reason` is required only for rejection, trimmed, 1–1000 characters. Supplying `reason` with approval is rejected. Additional fields are rejected.

**200** response data: `{ "application": <updated application object> }`.

Approval sets `verificationStatus=verified` and `verifiedAt` to the review time. Rejection sets `verificationStatus=rejected` and `verifiedAt=null`. The application object includes a decision:

```json
{
  "outcome": "approved",
  "reviewedBy": "64b7f0c2a1b2c3d4e5f60718",
  "reviewedAt": "2026-12-05T10:00:00.000Z",
  "rejectionReason": null
}
```

For rejection, `outcome` is `rejected` and `rejectionReason` contains the supplied reason. The action also creates a driver notification.

A final decision cannot be overwritten. With a valid current token, a repeated decision returns `409 APPLICATION_ALREADY_DECIDED`, including the current `data.application`. Refresh the admin access token after a decision as explained in section 3; otherwise a repeated request may fail with `401` before it reaches the decision check.

## 7. Routes

### GET /admin/routes

Returns both active and inactive routes.

| Query parameter | Type / values | Default |
|-----------------|---------------|---------|
| `page` | Integer, 1–100000 | 1 |
| `limit` | Integer, 1–50 | 20 |
| `origin` | Optional trimmed string, 1–120 characters; exact match | Any |
| `destination` | Optional trimmed string, 1–120 characters; exact match | Any |
| `isActive` | Query string `true` or `false` | Both |
| `search` | Optional trimmed string, 1–120 characters | No search |

Search matches literal case-insensitive substrings across `origin`, `destination`, and `lineLabel`. Filters combine with AND. Results sort by `createdAt` descending, then `_id` descending.

Example request: `GET /api/v1/admin/routes?isActive=false&search=Gaza&page=1&limit=20`.

**200** response data: `{ "routes": [<route object below>], "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }`.

Route object example:

```json
{
  "id": "64b7f0c2a1b2c3d4e5f60721",
  "origin": "Gaza",
  "destination": "Rafah",
  "defaultFareMinor": 1200,
  "currency": "ILS",
  "estimatedDurationMinutes": 45,
  "lineLabel": "Line 1",
  "distanceMeters": 30000,
  "isActive": true,
  "bookingFence": 0,
  "createdAt": "2026-12-01T09:00:00.000Z",
  "updatedAt": "2026-12-01T09:00:00.000Z"
}
```

`defaultFareMinor` uses the currency's minor unit: `1200` ILS minor units means ILS 12.00. `lineLabel` and `distanceMeters` can be `null`. `bookingFence` is a server-managed field returned to admin clients; it is not accepted in create/update bodies.

### GET /admin/routes/:routeId

**200** response data: `{ "route": <route object> }`.

Inactive routes are readable. Missing route: `404 ROUTE_NOT_FOUND`.

### POST /admin/routes

Example body:

```json
{
  "origin": "Gaza",
  "destination": "Rafah",
  "defaultFareMinor": 1200,
  "estimatedDurationMinutes": 45,
  "currency": "ILS",
  "lineLabel": "Line 1",
  "distanceMeters": 30000,
  "isActive": true
}
```

| Field | Required | Constraints / default |
|-------|----------|-----------------------|
| `origin` | Yes | Trimmed string, 1–120 characters |
| `destination` | Yes | Trimmed string, 1–120 characters |
| `defaultFareMinor` | Yes | JSON integer, at least 0 |
| `estimatedDurationMinutes` | Yes | JSON integer, at least 1 |
| `currency` | No | `ILS`; defaults to `ILS` |
| `lineLabel` | No | Trimmed string, 1–40 characters, or `null`; defaults to `null` |
| `distanceMeters` | No | Positive safe integer, or `null`; defaults to `null` |
| `isActive` | No | JSON boolean; defaults to `true` |

Body numbers must be JSON numbers, not quoted strings. Origin and destination must differ after trimming and case folding; otherwise `400 INVALID_ROUTE_ENDPOINTS`. An existing origin/destination pair returns `409 ROUTE_ALREADY_EXISTS`.

**201** response data: `{ "route": <created route object> }`.

### PATCH /admin/routes/:routeId

Accepts the same writable fields and constraints as creation, but each is optional. At least one field must be supplied. Omitted fields keep their current values; `null` only clears `lineLabel` or `distanceMeters`.

Example body:

```json
{ "defaultFareMinor": 1500, "isActive": false }
```

**200** response data: `{ "route": <updated route object> }`.

Errors include `404 ROUTE_NOT_FOUND`, `409 ROUTE_ALREADY_EXISTS`, and `400 INVALID_ROUTE_ENDPOINTS`. Use `isActive=false` to deactivate a route; no route deletion endpoint is implemented.

## 8. Pagination and errors

All list responses contain:

```json
{ "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
```

`total` counts matching records before pagination. Empty lists return an empty array and `totalPages=0` when there are no matches.

| HTTP | `data.code` | Meaning / client action |
|------|-------------|-------------------------|
| 400 | `VALIDATION_FAILED` | Correct invalid/missing fields or remove unsupported fields |
| 400 | `INVALID_ROUTE_ENDPOINTS` | Origin and destination cannot be the same |
| 401 | `UNAUTHORIZED` | Access token is absent, expired, invalidated, or its account is unavailable; refresh or sign in |
| 401 | `INVALID_CREDENTIALS` | Admin login failed, or the reviewing admin is unavailable during a decision |
| 401 | `INVALID_REFRESH_TOKEN` | Refresh token is unusable; sign in again |
| 403 | `FORBIDDEN` | Authenticated account has the wrong role |
| 403 | `PHONE_NOT_VERIFIED` | Login account's phone is not verified; contact the account operator |
| 404 | `USER_NOT_FOUND` | User is absent or deleted |
| 404 | `APPLICATION_NOT_FOUND` | Application is absent, lacks required submission information, or belongs to an unavailable/deleted driver |
| 404 | `ROUTE_NOT_FOUND` | Route does not exist |
| 404 | `NOT_FOUND` | Endpoint does not exist |
| 409 | `APPLICATION_ALREADY_DECIDED` | Keep the existing decision; inspect `data.application` |
| 409 | `ROUTE_ALREADY_EXISTS` | Origin/destination pair already exists |
| 500 | `INTERNAL_ERROR` | Unexpected server failure |

Validation error example (`GET /admin/users?limit=51`):

```json
{
  "status": "error",
  "message": "البيانات المدخلة غير صالحة",
  "data": {
    "code": "VALIDATION_FAILED",
    "errors": [
      { "field": "limit", "message": "<validation message>" }
    ]
  }
}
```

`errors[].field` identifies the failing field; it may be empty for object-level validation. Validation message text is illustrative and can change.

## 9. Implementation references

- [Admin read routes](../src/routes/v1/Admin/adminRead.routes.js)
- [Admin auth routes](../src/routes/v1/auth/adminAuth.routes.js)
- [Driver application routes](../src/routes/v1/Admin/driverApplication.routes.js)
- [Route management routes](../src/routes/v1/Admin/route.routes.js)
- [User lookup service](../src/services/Admin/user.service.js)
- [Dashboard service](../src/services/Admin/dashboard.service.js)
- [Application review service](../src/services/Driver/driverApplication.service.js)
- [Session service](../src/services/auth/session.service.js)

The repository currently ignores `docs/` in `.gitignore`; this document is available locally but is not automatically included by normal Git staging.

## Route drawing updates (December 9, 2026)

`POST /admin/routes/preview` accepts `{ origin: [lng, lat], destination: [lng, lat], waypoints?: [[lng, lat], ...] }` with at most eight intermediate points and no duplicate positions. It returns `data: { geometry, distanceMeters, estimatedDurationMinutes, snappedPoints: [{ input, location, offsetMeters }] }`. Only admin tokens are accepted. Preview success sends `Cache-Control: no-store` and never creates or updates a route. Save the accepted drawing using the create/update endpoints below. See the [React Native handoff](react-native-admin-route-drawing-plan.ar.md) for complete examples and error codes (400, 401, 403, 422, 502, 503, 504).

`POST /admin/routes` and `PATCH /admin/routes/:routeId` accept optional `geometry`: a GeoJSON `LineString` with 2–2000 `[longitude, latitude]` positions, or `null` to remove it. The existing simple-line validation applies. Legacy `mapGeometry` input is accepted and normalized to `geometry`; sending both names returns 400. Admin responses include `geometry` and its legacy synonym. Existing fare and lifecycle behavior is preserved. See [the map API contract](route-map-api.ar.md) for examples.
