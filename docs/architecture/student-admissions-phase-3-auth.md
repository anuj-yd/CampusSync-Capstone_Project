# Phase 3 Clerk identity and authorization

Status: CLERK CORE 3 UPGRADE COMPLETE — LIVE INTERACTIVE SIGN-IN PENDING.

## Clerk Core 3 SDK upgrade

Both frontend and backend have been upgraded to the latest stable Clerk Core 3 SDKs with exact version pins and `engines.node >= 20.9.0`:

- **Frontend**: Migrated from `@clerk/clerk-react@5.21.0` to `@clerk/react@6.19.7` (compatible with React `18.3.1`, Vite `6.0.6`, Node `v24.22.1`).
- **Backend**: Upgraded `@clerk/express` from `1.3.43` to `2.1.100` (compatible with Express `4.21.2`, Node `v24.22.1`).
- **Implementation changes**:
  - Updated Clerk imports from `@clerk/clerk-react` to `@clerk/react` across `frontend/src/main.jsx`, `frontend/src/routes/ProtectedRoute.jsx`, `frontend/src/features/auth/AuthPages.jsx`, and `frontend/src/features/auth/SessionProfile.jsx`.
  - Configured `ClerkProvider` in `frontend/src/main.jsx` with Core 3 redirect props (`signInUrl`, `signUpUrl`, `signInForceRedirectUrl`, `signUpForceRedirectUrl`) and `<ClerkFailed>` fallback rendering.
  - Preserved `/sign-in/*`, `/sign-up/*`, `/unauthorized`, and `/portal` routes (`AppRoutes.jsx`, `ProtectedRoute.jsx`, `AuthPages.jsx`), `ClerkOfflineError` handling in `frontend/src/services/sessionApi.js`, and `signOut({ redirectUrl: '/sign-in' })` in `clerkConfig.js`.
  - Verified `backend/src/common/auth/clerkProvider.js` against `@clerk/express@2.1.100` (`verifyToken` and `createClerkClient`), preserving `GET /api/core/me`, on-demand `STUDENT` provisioning, PostgreSQL-authoritative roles, RBAC, and ownership guards without schema or migration changes.
- **Verification results**:
  - Frontend build (`npm --prefix frontend run build`): passed (`vite v6.0.6`, 166 modules).
  - Frontend tests (`node --test frontend/tests/*.test.js`): 6/6 passed.
  - Backend regression tests (`npm --prefix backend test` + `node --test backend/tests/http-foundation.integration.js`): 43/43 passed (37 unit/module + 6 HTTP integration; `admissions-documents.test.js` symlink check requires unsandboxed Windows permissions).
  - Prisma & PostgreSQL: `prisma validate` passed; live PostgreSQL `SELECT 1`, on-demand `STUDENT` provisioning idempotency, and `requireAuth`/`requireRole` enforcement verified (synthetic test user cleaned up).
  - Clerk Backend API & env check: `CLERK_PUBLISHABLE_KEY` matches `frontend/.env.local` `VITE_CLERK_PUBLISHABLE_KEY`, `FRONTEND_URL` is `http://localhost:5173`, and `@clerk/express@2.1.100` successfully connected to Clerk's live Backend API (`CLERK_USER_COUNT: 0`).
  - `npm audit`: backend reported 7 vulnerabilities (1 low, 2 moderate, 4 high, 0 critical; 0 Clerk vulnerabilities); frontend (audited via temporary lockfile) reported 7 vulnerabilities (1 moderate, 6 high, 0 critical; 0 Clerk vulnerabilities).
  - `git diff --check`: passed.
- **Remaining blockers**:
  - Live Clerk sign-in and PostgreSQL user provisioning have been verified in the browser and pgAdmin:
    - Authenticated Student Portal displays the user's identity and `STUDENT` role.
    - The `users` table contains exactly one user.
    - The `students` table contains zero records, confirming registration does not prematurely create a `Student` master record.
  - Untested authentication scenarios remain explicitly pending: both Google and email registration/sign-in flows end-to-end (if only one was exercised), session persistence across page refresh, sign-out and repeat sign-in, privileged/staff role verification (`ADMISSION_OFFICER`, `ADMIN`), expired/invalid/wrong-origin token rejection, and inactive/conflicting account handling.

## Phase 3.1 frontend checkpoint

Status: FRONTEND CLERK IMPLEMENTATION COMPLETE — INTERACTIVE SIGN-IN PENDING.

The React app validates the public Clerk key before mounting ClerkProvider. It now uses Clerk session loading and signed-in state for the protected `/portal` route, and provides Clerk-hosted UI components on the local `/sign-in` and `/sign-up` routes. Google and email choices are controlled by the configured Clerk tenant. Reuse of an existing session and sign-out are managed by Clerk. The existing app layout and other modules are preserved.

The protected subtree loads `GET /api/core/me` using a fresh SDK token lookup through the shared Axios client. The wrapper accepts relative API paths only and uses per-request bearer headers. No application-managed token storage is used. The backend response supplies the authoritative identity and role. A session switch remounts the profile provider, and unmounted requests are aborted. Expiry, access denial, account conflict and outage have separate safe states. No frontend role grants backend authorization.

Changed frontend files: `src/main.jsx`, `src/routes/AppRoutes.jsx`, `src/routes/ProtectedRoute.jsx`, new `src/features/auth/{AuthPages.jsx,SessionProfile.jsx,clerkConfig.js}`, `src/services/sessionApi.js`, and `tests/session.test.js`. Backend application code, schema and migrations were unchanged.

Build and six frontend tests passed, as did all 43 backend regressions and `git diff --check`. Frontend has no configured lint script. A local HTTP probe used the real Axios-to-Express path with mocked Clerk/identity dependencies and verified the profile envelope and 401/403 translation. An isolated PostgreSQL fixture exercised the real identity resolver and repository with a synthetic Clerk profile. Concurrent and repeated provisioning returned one STUDENT user, ignored role metadata, created no linked Student or public number, and preserved a separate staff role. Fixture users were removed. These checks do not prove live Google/email or Clerk session behavior.

The installed frontend version is @clerk/clerk-react 5.21.0. No frontend project lockfile existed, so installation preserved the existing exact manifest pins and used no repository lockfile. The plain npm audit command reported ENOLOCK. An audit against a temporary lock snapshot of the installed tree reported 10 affected packages (9 high, 1 moderate). Direct findings were @clerk/clerk-react, Axios, PostCSS, React Router DOM and Vite. Transitive findings were @clerk/shared, esbuild, js-cookie, react-router and turbo-stream. No package upgrade or audit fix was applied. The built assets did not contain the configured backend Clerk secret.

### Interactive verification

1. Put the matching Clerk development **publishable** key in ignored `frontend/.env.local` as `VITE_CLERK_PUBLISHABLE_KEY`. The local frontend had no usable key at this checkpoint. Keep the secret key backend-only. In Clerk Dashboard confirm Google and the approved email sign-in/registration method are enabled. See [Clerk Google setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google).
2. From repository root, start or reuse the backend on port 5000 with `npm.cmd --prefix backend start`. Start the frontend with `npm.cmd --prefix frontend run dev -- --strictPort`. Use the exact origin `http://localhost:5173` to match the backend allowlist.
3. Open `http://localhost:5173/portal` while signed out. It should redirect to `http://localhost:5173/sign-in`. Choose Google or the enabled email flow. For a new email user use `http://localhost:5173/sign-up` and finish verification.
4. On the portal, confirm the backend name and role appear and `GET /api/core/me` returns 200 in DevTools Network. Avoid sharing request headers. Refresh and verify the session persists, then sign out and confirm visiting the portal redirects again. Repeat sign-in. Use an approved staff fixture to verify the existing role separately. Report statuses only.

The initial migration is now applied locally and database constraints and rollback passed in a separate isolated database. See [database verification](student-admissions-phase-2-schema.md#post-migration-verification). The remaining identity gate is a configured Clerk tenant and end-to-end sign-in and provisioning verification.

Pre-Phase 7 configuration check: backend Clerk key variables are populated and have plausible formats and matching test/live prefixes. This does not verify that they belong to the same tenant or that Clerk accepts them. No usable frontend `VITE_CLERK_PUBLISHABLE_KEY` was found in the inspected local configuration. The frontend guard still receives a literal false for signed-in state and the API client has no Clerk bearer-token wiring. Configure the matching publishable key, connect the frontend to Clerk session state and token retrieval, and verify an actual session against `GET /api/core/me` using the exact configured frontend origin. Confirm enabled Google and email methods and real local provisioning on an isolated environment. Credentials were not printed.

## Request flow

1. Clerk handles Google and email sign-in. The client sends its Clerk session JWT as `Authorization: Bearer <token>` to the existing `GET /api/core/me` route.
2. The shared verifier calls the installed Clerk Express SDK's `verifyToken` export for signature, time and token validation. It uses the configured secret and the frontend origin as the authorized party. The adapter checks the exact HTTPS issuer derived from the trusted publishable key, the expected authorized party, Clerk user and session claims, and rejects pending session state. The current route uses standard Clerk session tokens without a custom audience. A different approved audience can be supplied in adapter configuration and is passed to the SDK.
3. Verified identity is carried as `req.auth.clerkUserId`. The resolver looks up local identity by unique `User.clerkUserId` using the existing Prisma singleton. The active flag and local role are authoritative. The downstream `req.user` context includes internal user ID and optional linked Student selection. Request headers, body and Clerk metadata cannot choose a role.
4. On a first authenticated request, the resolver reads the Clerk user through the Backend API, checks its ID and verified primary email, then creates a local User with role STUDENT. Email is normalized for new accounts. A same-email different-identity match requires administrator review. Concurrent writes use the existing unique keys and recover from P2002 only by re-reading the same Clerk identity. Existing roles and profile fields are preserved. No Student master row or public Student ID is created.
5. The endpoint exposes only `data.user` with `id`, `name`, `role`, `enrolled`, and nullable `studentNo`. Enrollment here means a linked Student exists. It does not establish active academic eligibility. The former anonymous placeholder now returns 401, while the route and response envelope remain the same.

Revision 0.3 supersedes the report's legacy password, custom JWT issuing and login endpoint design. The server has no Clerk webhook today. On-demand provisioning is sufficient for the identity route. Lifecycle synchronization, account unlinking, and any signed, idempotent Clerk webhook would need a shared design review. The existing raw Razorpay route order is preserved.

## Clerk Dashboard and deployment

Use the existing backend CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY for the same Clerk instance. Keep the secret on the backend. Set FRONTEND_URL to the exact frontend origin used to obtain the session. In the Clerk Dashboard, enable Google as a social connection, register Google credentials and Clerk's redirect URI for production as required, and enable the approved email sign-in method with email verification. The frontend must obtain a Clerk session token and send it to the API. No environment variables were added or local environment files edited.

See [Clerk token verification](https://clerk.com/docs/reference/backend/verify-token) and [Clerk Google setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google). The implementation uses the installed SDK version 1.3.43. The production tenant, frontend token transport, exact claim behavior and live Google/email flows have not been verified. Review the outstanding Phase 1.2 dependency audit with the team before exposing authentication.

## Role and ownership policy

| Role | Own application/document access | Admissions staff access | Enrolled-only portal/profile |
| --- | --- | --- | --- |
| STUDENT with no Student link | Allowed for owned resources | Denied | Denied |
| STUDENT with Student link | Allowed for owned resources | Denied | Allowed for the linked internal Student ID |
| ADMISSION_OFFICER | No applicant-edit privileges | May read and review valid resources as permitted by the review policy | No student self-service bypass |
| ADMIN | No applicant-edit privileges | Read-only for admission resources under this policy | No student self-service bypass |
| ACCOUNTANT, WARDEN, LIBRARIAN, EXAM_CELL | Denied | Denied | Denied |

All known active local roles may use `/api/core/me`. No staff-management endpoints are provided. Staff assignment belongs to the approved Admin workflow. Admissions guards use internal IDs, resolve resources via injected functions and check the actual document parent and applicant owner. Missing, malformed or inaccessible resource identities use the same 403 response inside the ownership guard. An authenticated route may use 404 for an independently disclosable missing resource. Guards are available for later routes and do not introduce Admissions CRUD or document endpoints. Future workflow services must separately enforce state and permissions at write time.

Missing/invalid credentials return 401. Inactive, unsupported-role, unverified-email and unauthorized access cases return 403. Identity conflicts return 409. Known unavailable Clerk, Prisma or identity infrastructure returns 503. Unexpected errors reach the shared handler and return a generic 500. Existing validation can use 400 when a route accepts malformed input. Logs and response projection omit tokens, cookies, Clerk credentials, private email and exception details.

## Files and verification

- Shared auth and mount changes: `backend/src/common/auth/clerkAuth.js`, new `clerkProvider.js`, and `backend/src/app.js`.
- Core identity: updated `controllers/core.controller.js`, `repositories/core.repository.js`, `routes/core.routes.js`, and `index.js` under `backend/src/modules/core`. Added `services/identity.service.js`.
- Reusable module guards: added `backend/src/modules/admissions/middleware/ownership.js` and `backend/src/modules/portal/middleware/ownership.js`.
- Added `backend/tests/identity.test.js` and `identity-http.test.js`. Updated `http-foundation.integration.js` for protected Core identity. Added this report.

Prisma 6.1.0 validation and generation passed. All 24 tests passed, including 19 existing checks and five new mocked identity/authorization checks. Existing public routes and raw Razorpay bytes passed regression tests. Live liveness and readiness separately returned 200 through the existing app and Prisma singleton. `git diff --check` passed. No dependency version, schema, migration or environment file was changed during Phase 3.

After migration on an approved isolated database, verify actual Clerk token signature and claims, wrong-instance and wrong-origin rejection, expired sessions, real first-request provisioning, concurrent uniqueness and same-email conflict, preservation of privileged and inactive accounts, enrolled linkage and user projection. Exercise Google and email sign-in end to end with a configured tenant. Mocked tests demonstrate application behavior without proving live Clerk or PostgreSQL identity persistence.

Shared review should cover the now-protected Core route and frontend callers, authorized-party and audience deployment policies, local email normalization and collision rules, Admin role provisioning, ownership scopes, and the deferred migration runner. Merge overlap is most likely in the shared auth helpers, application router and Core files. Phase 4 was not started.

Suggested commit: `feat(auth): add Clerk identity resolution and admissions access guards`.
