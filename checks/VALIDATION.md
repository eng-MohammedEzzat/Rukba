# Validation — 2026-12-08

Compared the working changes with GitHub `main` at `deab71e`. All database checks used disposable MongoDB replica sets, with no operational database or live Cloudinary calls.

## Passing checks

- `npm run test:regression`: 14 passed, 0 failed. Covers multi-device access, refresh rotation, logout-all, OTP verification/reset, password changes, legacy access tokens, admin application decisions, and driver trip completion.
- Focused Playwright API run: 36 passed, 0 failed. Suites: `adminRead`, `adminRoutes`, `roleSessions`, `sessionConcurrency`, `driverTripCreateConcurrency`, `driverTripCreate`, `driverTripComplete`, `driverTripAuthorization`, `wallet`, and `driverHome`.
- Syntax checks: all 137 JavaScript files under `src` and `checks` passed `node --check`.
- `git diff --check` passed.

The new regression suite reproduced three failures before the session-counter fix: Driver multi-device access, admin multi-device access, and admin access after reviewing an application. All three pass after separating `sessionGuard` from token-invalidating `authRevision`.

## Existing local suite limitations

The legacy `tests/` directory is ignored by this repository and is not included in this commit. Its token/QR fixtures were locally updated to read `process.env` after removal of `src/config/env.js`.

- GitHub baseline unit run: 43 suites passed, 8 failed; 278 tests passed, 12 failed.
- Current `npm test`: 42 unit suites passed, 9 failed; 275 tests passed, 12 failed. The same eight baseline suites fail, plus the obsolete `authThrottle.test.js`, which imports the intentionally removed throttle service. `npm test` stops before E2E because the unit step fails.
- Baseline failing unit suites: `toDriverActivity`, `driverValidators`, `driverModels`, `driverTripMigration`, `auth.validator`, `wallet.validator`, `journeyDisplay`, and `roleAuth.validator`.
- The full E2E command cannot collect migration suites because the repository lacks `scripts/migrations/backfill-driver-earnings`, `scripts/migrate-driver-access`, `scripts/migrate-driver-ticket-validation`, and `scripts/migrate-driver-trip-operation`.
- A broader run of available API suites stopped at its configured 20-failure limit: 64 passed, 20 failed, 110 did not run. Separate baseline runs reproduced 15 of those failures in `auth`, `driverAccess`, `driverEarningAccrualTransaction`, and `driverEarningConcurrency`. The other five concern intentionally removed throttling (four) and a manually signed legacy access token without `arv` (one).

These checks do not establish that the complete legacy suite passes. Live image-provider integration and deployment infrastructure were not exercised.

## Upgrade behavior

Access tokens issued before the `arv` claim was introduced receive HTTP 401. Clients can renew using a valid refresh token or sign in again. New coordination counters default to zero for existing accounts. Login, refresh and ordinary family logout preserve other devices' access; logout-all and password changes invalidate old access immediately.
