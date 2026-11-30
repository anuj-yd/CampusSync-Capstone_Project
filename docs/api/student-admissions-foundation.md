# Student Portal and Admissions foundation

`GET /api/admissions/health` and `GET /api/portal/health` retain their existing responses. Example Admissions response:

```json
{"success":true,"data":{"module":"admissions","status":"skeleton"},"message":"Admissions module ready"}
```

The shared `GET /api/health` reports process liveness. `GET /api/health/db` queries PostgreSQL and uses 503 when the database is unavailable. The existing correlation header is preserved. Admissions and Portal responses that reach their routers include a generated `x-request-id` matching the structured completion log. Router logs omit URL, query, request body, credentials and student data. The app still runs the existing Morgan logger outside test mode and shared parsing precedes the module routers.

Admissions and Portal apply independent per-process fixed-window limits of 120 requests per socket IP per minute beyond their health endpoints. A 429 includes `Retry-After` and the standard error envelope:

```json
{"success":false,"data":null,"message":"Too many requests","error":{"code":"RATE_LIMITED"}}
```

Clients behind a reverse proxy share the proxy's bucket. Review trusted proxy and distributed throttling with the deployment owner before rollout. These limits execute after shared parsing. Keep edge controls for traffic and body size.

The app retains existing Helmet defaults, configured CORS origin, 1 MB JSON cap and raw Razorpay webhook ordering. Parser errors return 400 or 413 with safe messages. The shared utilities provide 401 for missing or invalid authentication, 403 for forbidden access, 404 for missing resources, and 422 for policy validation. The existing shared request validator uses 400 for malformed input. Module error helpers provide 409 for duplicates or invalid state changes. Unexpected 500 errors use a generic message.

Startup requires an integer port from 1 to 65535 and a canonical HTTP(S) frontend origin. Production still requires the existing database and Clerk variables. SIGINT and SIGTERM stop the listener, drain requests and disconnect the existing Prisma client, with a ten-second deadline. No environment keys were added.

Run unit tests with `npm.cmd --prefix backend test`. After installing the locked backend dependencies and generating the Prisma client, run HTTP smoke tests with `node --test backend/tests/http-foundation.integration.js`. They do not require a database connection. Verify positive database readiness separately against the team's isolated development database.
