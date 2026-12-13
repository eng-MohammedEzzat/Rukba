# Rukba | Public Transport API for Gaza

Rukba helps passengers in Gaza find a route that serves their journey, book a ticket for one or more riders, and board with a QR code. Drivers use the same system to run trips and validate tickets. Administrators manage the route network and review driver applications.

This repository contains the **REST API** behind those workflows. It covers geographic search, ticketing, wallet accounting, and access control for three user roles.

**Built with** JavaScript · Node.js · Express 5 · MongoDB · Mongoose · Zod · Jest · Playwright

## How a journey works

A passenger books a **route**. A driver starts a **trip**, which is one run of that route. The ticket connects the two when the passenger boards.

| Stage | What happens |
| --- | --- |
| Plan | An administrator previews a route on a map and saves its geometry. Passengers search by pickup point and destination. |
| Book | The passenger selects a route and party size. The API calculates the total fare, debits the wallet, and issues a signed QR ticket. |
| Board | The driver previews the ticket and scans it to confirm boarding. The API checks the driver's current trip, rejects tickets for another route, and prevents reuse. |
| Review | Passengers can retrieve receipts. Drivers can review their activity and earnings. Administrators can look up users and monitor the dashboard. |

## Engineering highlights

### Finding a route that travels in the right direction

Two stops can be close to the same road while the bus travels in the wrong direction. Rukba projects both points onto the route line, including positions between map vertices. It checks that each point is within 500 meters of the line and that the destination is at least 20 meters ahead along the route. It then ranks matches by the combined distance from both points to the line.

[Matching algorithm](src/utils/trip/routeMapMatch.js) · [Search and ranking](src/services/trip/routeMap.service.js) · [Edge-case tests](tests/unit/routeMapMatch.test.js)

### Keeping ticket and wallet records consistent

Booking involves both MongoDB and Cloudinary. On a replica set, the API groups ticket creation and the wallet debit in a database transaction. The QR image lives outside that transaction, so the service also attempts to delete the uploaded image if booking fails. Fares use integer agorot, the smallest unit of the Israeli shekel.

[Booking service](src/services/ticket/ticket.service.js) · [Wallet service](src/services/wallet/wallet.service.js) · [Transaction handling](src/utils/shared/runInTransaction.js)

### Separating ticket preview from boarding

Drivers can inspect a ticket before consuming it. At scan time, the API checks eligibility, the active trip, and the ticket's current state again. A successful scan updates the trip and ticket, records an activity event, and creates a passenger notification. A repeat scan on the same trip returns `TICKET_ALREADY_USED`.

[Validation service](src/services/ticket/ticketValidation.service.js) · [Driver endpoints](src/routes/v1/ticket/ticketValidation.routes.js)

### Managing sessions across devices

The API uses short-lived JWT access tokens and rotating refresh tokens. A user can sign out of all devices by invalidating existing refresh sessions and advancing the account's authentication revision. The API checks that revision on protected requests, so older access tokens lose access before they expire.

[Session service](src/services/auth/session.service.js) · [Authentication middleware](src/middlewares/auth/auth.middleware.js) · [Regression tests](checks/auth-regressions.test.js)

## Run locally

Use Node.js 24 with npm, a MongoDB replica set, and Cloudinary credentials for ticket images. A standalone MongoDB server runs the database operations without multi-document transactions.

1. Install dependencies with `npm ci`.
2. Copy [`.env.example`](.env.example) to `.env`. Set `MONGODB_URI`, separate signing secrets for `JWT_ACCESS_SECRET` and `QR_SECRET`, and the three Cloudinary credentials. Set `ROUTE_ROUTING_BASE_URL` to use your own OSRM-compatible routing service for map previews.
3. Start the development server with `npm run dev`. Use `npm start` to run the server without automatic restarts.
4. Open [the health endpoint](http://127.0.0.1:3000/health) on the default port. It reports process uptime and a timestamp. Check database and provider connectivity separately.

## Tests

| Command | Scope |
| --- | --- |
| `npm run test:unit` | Jest unit tests, including route geometry, direction matching, and routing previews |
| `npm run test:e2e` | Playwright API tests for route management, map search, and trip creation |
| `npm run test:regression` | Authentication, session invalidation, and cross-device behavior |
| `npm run test:logging` | Application logging |

The end-to-end suite starts a temporary MongoDB replica set by default. It clears collections during testing. Only use a disposable database when overriding the default.

## Production considerations

Two integrations still use simulated behavior. Keep these flows isolated from public use until their production replacements are in place.

- **Phone verification and password recovery** share a [fixed verification code](src/services/shared/otp.service.js). Both flows need expiring, single-use codes tied to the phone number and action.
- **Wallet top-ups and payouts** use a [simulated payment provider](src/utils/wallet/simulatedProvider.js). No funds move through a bank or payment network. Set `WALLET_INITIAL_BALANCE_MINOR=0` to prevent demo credits on new passenger wallets.

## API reference

The API is mounted at `/api/v1`. Protected endpoints accept `Authorization: Bearer <accessToken>`.

[Route index](src/routes/index.js) · [Admin API guide](docs/admin-apis.en.md) · [Map search API guide (Arabic)](docs/route-map-api.ar.md)
