# Phase 1.2 foundation verification

Status: READY FOR PHASE 2. The application connects using the saved local configuration and all development verification passed except the Windows Prisma migration-status CLI, which remains a tooling limitation. The read-only migration metadata check found no existing migration history. The shared diff requires team review before merging.

## Final database verification

- Confirmed that Git ignores `backend/.env` and does not track it. The corrected saved value loaded without an override. Singleton identity, authenticated SELECT 1, readiness 200 and liveness 200 all passed. Prisma Client generation with the installed 6.1.0 CLI and multi-file schema validation both passed using the saved configuration.
- The isolated Windows child used the real Express app, HTTP listener and connected Prisma singleton. IPC-triggered SIGINT and SIGTERM handlers drained an active request, disconnected Prisma once and exited 0. This exercised the real disconnect callback without claiming native OS signal delivery. Verify native signal delivery in Linux CI.
- `prisma migrate status` still fails at the Windows schema-engine launch with `spawn UNKNOWN`. The previous escalated retry produced the same result. The repository migration directory contains only `.gitkeep`, and a read-only database lookup found no visible `_prisma_migrations` table in the current search path. These checks establish the observed local migration baseline, while CLI status remains unverified. Run it on a supported runner before migration work. No migrations were applied and no database records were modified.
- All 19 tests passed, comprising 13 unit tests and six integration checks. `git diff --check` passed. Dependency manifests, schema files and migrations have no changes from this verification.

## Remaining production limitations

Verify native signal delivery on Linux, coordinate finite database driver and statement budgets, address the package audit findings below, and obtain shared infrastructure review before merge. The Windows CLI limitation also requires a supported migration runner before deployment. This follow-up changed only this report.

## Approved blocker resolution

- Created `backend/src/infrastructure/database/readiness.js`. Updated `backend/src/app.js`, `backend/src/config/env.js`, `backend/src/common/middleware/errorHandler.js`, `backend/src/common/middleware/notFoundHandler.js`, and `backend/tests/http-foundation.integration.js). Updated this report in place.
- The shared readiness guard issues at most one SELECT 1 through the existing Prisma singleton per process. Pending callers share the same result and three-second deadline. Once the deadline expires they receive the existing 503/DB_UNAVAILABLE response. Later callers receive the settled 503 immediately until the underlying operation finishes, then the next call may start a new probe. The guard clears the timer on settlement and absorbs late rejections. A permanently stalled operation holds the slot for the rest of that process lifetime and keeps readiness unavailable while liveness stays independent. The HTTP deadline does not cancel Prisma. Coordinate finite connection, pool, and statement budgets and recovery policy with the database owner before production.
- Morgan logs the static matched route pattern or an unmatched label, method, status and timing. Mounted router patterns may be relative. The 404 response uses a fixed message in every environment. Known public AppErrors retain their messages and codes. Unknown exceptions are mapped to safe responses without forwarding their messages, codes or stacks. Parser errors and response envelopes are preserved. Shared owners should review any consumers of exact 404 message text, log formatting or undocumented error codes. Public AppError messages must remain free of private data.
- Env loading resolves `backend/.env` from the config module, independent of the working directory. Process environment variables still take precedence. Git confirmed the file is ignored and untracked. The current local value is present, but Prisma rejects its scheme with P1012. Replace the local value with the actual developer-provided URL beginning with `postgresql://` or `postgres://`. Keep credentials in the ignored file. No credentials were printed or changed.
- PostgreSQL reported that it accepts connections on port 5432. The authenticated SELECT 1 attempt failed during Prisma initialization because of the invalid configuration. With the current config the real route returned 503/DB_UNAVAILABLE, while liveness returned 200. Successful readiness 200 was verified using an injected successful probe. Live 200 and live Prisma shutdown remain blocked on the valid URL. Prior IPC shutdown evidence remains below. Native signal verification with connected Prisma remains a Linux CI task.
- Prisma CLI 6.1.0 executed its Windows schema engine and validated the existing multi-file schema with a credential-free validation-only URL. The earlier spawn UNKNOWN error did not reproduce. No dependency version, schema or migration changes were made.
- Verification passed 13 unit tests and six integration checks. The latter covered success/failure envelopes, the approximately three-second shared timeout, concurrent callers, late rejection and recovery, production redaction, prior routes and exact raw Razorpay bytes. `git diff --check` passed.
- The shared merge-sensitive paths are app/bootstrap routing, environment configuration and the global error/404 middleware. Have the infrastructure owners review them and the readiness budget. Locally known integration refs do not show committed divergence. Razorpay signature verification and Admin routing remain with their owners.

### Dependency audit

Both `npm audit` and `npm audit --omit=dev` reported 10 affected packages, with 7 high, 2 moderate and 1 low. All were included in the production dependency tree. Package presence does not establish that every affected code path is enabled.

| Affected packages | Exposure and proposed team action |
| --- | --- |
| `express`, `body-parser`, `path-to-regexp` (high), `qs` (moderate) | Shared routing, parsing and query handling are runtime paths. Audit recommends Express 4.22.3. Approve a coordinated update and rerun parsing, raw webhook, route and CORS checks. |
| `@clerk/express`, `@clerk/shared`, `js-cookie` (high) | In the production tree. The current backend uses Clerk-related scaffolding and does not wire the SDK session verifier. Audit recommends Clerk Express 1.7.86. Review actual SDK usage and retest auth and cookies before enabling Clerk. |
| `zod` (high) | Runtime input validation dependency. Audit recommends 4.6.7, a major upgrade from the current pin. Review schema/error compatibility in a separate PR. |
| `morgan` (moderate), `on-headers` (low) | Shared HTTP logging runs outside test mode. Audit recommends Morgan 1.12.1. Retest shared logging and redaction after an approved update. |

These are audit remediation candidates, subject to separate dependency approval and a fresh production audit after updating. No automated fixes were applied.

## Original verification baseline

The sections below record findings from before blocker resolution. The results above supersede earlier configuration and implementation status.

## Repository and database

Reviewed the existing Phase 0, 1 and 1.1 worktree on `feature/student-admissions-phase-0`. Phase 1.2 adds only this verification report. No branch operations, database writes, migrations or dependency changes were made. The shared paths that would need review are `backend/src/app.js`, `backend/src/infrastructure/database/prisma.js`, `backend/src/common/middleware/notFoundHandler.js` and `backend/src/common/middleware/errorHandler.js`. Confirm deployment driver settings with the database owner before changing them.

PostgreSQL answered `pg_isready` at `127.0.0.1:5432`. This checks the server listener. Neither the process nor the repository's root or backend `.env` had a configured DATABASE_URL. Root and backend `.env` paths are ignored by Git and are untracked. Authenticated SELECT 1 and readiness 200 were blocked by missing configuration.

To enable verification, copy `backend/.env.example` to `backend/.env` if it does not exist. In the ignored file, set `DATABASE_URL` to the developer-provided PostgreSQL URL for the existing local development database on port 5432. Use the assigned database and role, and percent-encode special characters in URL credentials. Start from `backend` so dotenv loads that file. Keep the URL in the local environment and share only the HTTP status or redacted error code. Then send `GET /api/health/db` to the local server. Expected HTTP 200 is `{"success":true,"data":{"status":"ok","database":"connected"},"message":"Database healthy"}`. That endpoint uses the singleton to execute SELECT 1.

The isolated missing-configuration probe verified singleton identity and returned HTTP 503 with DB_UNAVAILABLE in approximately 145 ms measured from the test client. Liveness still returned 200. The Phase 1.1 isolated unreachable DSN also returned 503. Neither result establishes a general readiness deadline.

## Shared changes proposed for approval

### Readiness

Use a three-second application response deadline in the existing readiness path and preserve 200 and 503 response bodies. Allow one in-flight probe per process using the existing Prisma singleton. Concurrent requests can share the same bounded outcome, including the initial probe's deadline. After a timeout, return 503 immediately to new callers until the underlying query settles. Attach rejection handling when launching the operation, clear the deadline timer on either outcome, and clear the in-flight marker only when the underlying operation settles. A late result cannot change a sent response. A race bounds the HTTP response and cannot cancel a running Prisma query.

Coordinate finite connection, pool acquisition and query execution budgets with the database owner. Avoid tuning business-query timeouts implicitly. Verify with a fast success, connection failure, stalled probe, late resolve/reject and concurrent callers. Assert one underlying query, no leftover deadline timer and independent liveness. This design remains a proposal, so application-level deadline behavior was not verified.

### Redaction

A synthetic production request confirmed that Morgan logs the query string and the 404 response echoes it. Current log formats do not emit authorization headers or cookies directly. Tokens, student data and private paths can nevertheless appear in URLs or exception messages. Unexpected 500 responses already return a generic message. Unknown 4xx errors and explicit non-500 AppErrors can forward their message, and unknown 4xx errors can forward internal codes. Tests did not use real secrets.

Use a Morgan token for the matched route template or a fixed label for unmatched requests and avoid raw paths that can contain student IDs or document keys. Preserve status, method and latency. Use a fixed production 404 message while keeping NOT_FOUND and the envelope. Keep explicitly public, approved AppError codes and messages. For unexpected exceptions, map recognized HTTP statuses to safe messages and codes and default to generic 500. Preserve safe parser and readiness responses and continue delegating when headers were already sent. Add production-mode tests with synthetic markers in path, query, headers, body and exceptions once the shared owners approve these changes.

## Shutdown, limits and regressions

Live Prisma shutdown could not be repeated without an authenticated URL. The Phase 1.1 Windows child-process probe exercised IPC-triggered SIGINT/SIGTERM handlers, in-flight request draining, a single disconnect callback across repeated requests, clean exit 0 and forced exit 1 around ten seconds. Verify native SIGINT and SIGTERM against an isolated app child with a real PostgreSQL connection in Linux CI. No existing process or PostgreSQL service was stopped.

Each Admissions and Portal limiter stores at most 10,000 socket-IP entries independently per process. A synthetic test filled the cap, confirmed a 429 for a new peer and confirmed acceptance after the next window began. The map is cleared lazily by the first request after expiry, and memory remains capped during idle periods. Restart clears counts, replicas have separate counts, and clients behind one proxy share its socket IP. No trust-proxy or distributed limiter changes are proposed for this phase.

All 13 unit tests and two HTTP smoke tests passed. Smoke tests covered Fees, Hostel, Library, Exams, Core identity, Admissions, Portal, shared liveness, Helmet, CORS and parser errors. An isolated probe asserted the Razorpay controller receives the unchanged raw Buffer. Signature verification is a Fees dependency and Admin routes are an Admin owner dependency. Prisma schema validation passed with a credential-free validation-only URL and did not connect to a database. Validation with the unconfigured environment initially reported P1012 for missing DATABASE_URL. `git diff --check` passed. No credentials were added.
