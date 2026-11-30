# Phase 4 admission application management

Status: PHASE 4 IMPLEMENTATION COMPLETE — LIVE INTEGRATION BLOCKED.

Pre-Phase 7 checkpoint: the initial migration and its catalog are verified locally. Fresh real PostgreSQL checks confirmed duplicate application prevention and rollback in the isolated database. See the [schema report](student-admissions-phase-2-schema.md#post-migration-verification). End-to-end draft creation still needs approved Core course/year availability, and submission needs the approved document matrix and category allowlist. Live Clerk and cross-cycle student retry behavior remain separate verification items.

The student-side application routes are mounted in the existing Admissions router. They reuse Clerk identity, local RBAC, ownership guards, the shared response envelope, the request logger, rate limiting and Prisma singleton.

## API

| Request | Authorization | Result |
| --- | --- | --- |
| POST /api/admissions | STUDENT | 201 creates a DRAFT and initial history atomically. Requires the Core availability provider. |
| GET /api/admissions/me | STUDENT | 200 paginated owned summaries. Filters: status and academicYearId. |
| GET /api/admissions/:id | Owning STUDENT, ADMISSION_OFFICER, ADMIN | 200 safe detail projection. |
| PATCH /api/admissions/:id | Owning STUDENT | 200 edits supplied fields in DRAFT and CHANGES_REQUESTED only. |
| POST /api/admissions/:id/submit | Owning STUDENT | 200 submits a complete application or returns the current SUBMITTED record summary. Requires approved document policy for a new transition. |
| POST /api/admissions/:id/withdraw | Owning STUDENT | 200 withdraws a DRAFT or CHANGES_REQUESTED application. Accepts an optional reason. |
| GET /api/admissions/:id/history | Owning STUDENT, ADMISSION_OFFICER, ADMIN | 200 chronological fromStatus, toStatus, changedAt and remark. Actor IDs are omitted. |

Other roles have no Admissions access. Staff are read-only in this phase. The owner comes from the verified local user. A missing supported resource is 404, an existing resource inaccessible to the caller is 403, and missing authentication is 401. Keep this distinction consistent with the approved route contract when adding Phase 5. The status transition service verifies the owner again under the row lock. Staff workflow routes are outside scope.

Example with the Core availability provider configured:

```http
POST /api/admissions
Authorization: Bearer <Clerk session token>
Content-Type: application/json

{"courseId":3,"academicYearId":4}
```

The 201 response carries a draft detail in `data`, including nullable fields. Example excerpt:

```json
{"success":true,"data":{"id":1,"courseId":3,"academicYearId":4,"status":"DRAFT","dob":null,"lastPercentage":null},"message":"Application created"}
```

`PATCH /api/admissions/1` can send `{"fullName":"Example Student","lastPercentage":85.25}`. `GET /api/admissions/me?status=DRAFT&academicYearId=4&page=1&limit=20` returns `{items,page,limit,total}` inside the envelope. `POST /api/admissions/1/submit` uses an empty body. A missing required document yields:

```json
{"success":false,"data":null,"message":"Missing or invalid required documents: PHOTO","error":{"code":"VALIDATION_ERROR"}}
```

## Validation and policy

- Draft creation requires positive Int course and year IDs. The allowlist for optional draft fields and PATCH is fullName, dob, gender, phone, email, address, category, guardianName, guardianPhone, lastQualification, lastBoard, lastYear and lastPercentage. Drafts may clear a field with null. Zod rejects unknown keys, empty patches, malformed dates and emails, future dates/years, overlong strings and scores outside 0–100 or with more than two decimals. List defaults are page 1 and limit 20, with limit 100 and a bounded offset. History and listing order have ID tie-breakers.
- Course and year fields are excluded from PATCH pending authorization of a change policy. Identity, status, review and enrollment metadata are never client-editable. Submission requires the report-listed snapshot fields. Responses omit private object keys, reviewer IDs, student linkage IDs and applicant user IDs. List summaries omit the application snapshot. Protected fields and malformed inputs return 400, duplicates and invalid transitions 409, unavailable dependencies 503, and unexpected failures a generic 500.
- The selection adapter expects `getAdmissionAvailability(courseId, academicYearId)` from an approved public Core contract. It distinguishes available, missing/inactive course, unavailable year and infrastructure unavailability. The production adapter intentionally fails closed with 503. The existing Core course service is a stub and no authoritative Admissions-specific year availability contract exists. Core/DB Lead approval is needed before adding the lookup or changing the schema. No year is inferred from the calendar or the general active flag.
- The centralized document policy takes an approved category allowlist and can extend requirements by course. The MVP rule is PHOTO, ID_PROOF and LAST_MARKSHEET for every supported category, plus CATEGORY_CERT for non-General applicants. TRANSFER_CERT and General CATEGORY_CERT are optional. Unknown categories fail validation. No production category allowlist was assumed. Faculty/project-owner approval of the matrix and category values is still needed. The default fails closed with 503.
- The submission check reads document metadata in the transaction via an injectable adapter. Required records must belong to the current admission, have a private key, positive size, supported PDF/JPEG/PNG MIME type and PENDING or VERIFIED status. REJECTED records do not count. Initial submission does not require officer verification. Metadata cannot prove object existence or content quality. Phase 5 must supply the trusted upload/availability guarantee, and Phase 6 must require all applicable documents to be VERIFIED before approval. No uploaded object was read or written.

## Lifecycle and transactions

```mermaid
stateDiagram-v2
    [*] --> DRAFT: create
    DRAFT --> SUBMITTED: submit
    CHANGES_REQUESTED --> SUBMITTED: resubmit
    SUBMITTED --> SUBMITTED: retry without new write
    DRAFT --> WITHDRAWN: withdraw
    CHANGES_REQUESTED --> WITHDRAWN: withdraw
    WITHDRAWN --> [*]
```

Future officer activity remains out of scope. The revised lifecycle continues through under-review, changes requested, approved or rejected, and enrollment. Withdrawal is deliberately limited to the two approved student-editable states. REJECTED, ENROLLED and WITHDRAWN cannot be resubmitted.

Controllers translate HTTP input/output. The service owns completeness and state validation. The repository uses the single Prisma client. Draft creation and its initial history write are one transaction. The existing applicant/course/year unique key maps duplicate creates to 409. Applicant writes acquire a parameterized `SELECT … FOR UPDATE` lock on the owned admission, then re-read and validate current state. The transaction writes status, submission timestamp and history together. History failure aborts the WRITE. Future document/review mutations must take the same parent lock where they affect submission inputs. History is append-only at the service level.

The latest successful submission sets submittedAt from the injected clock, also used on that SUBMITTED history event. Earlier submissions remain in history. A repeat while SUBMITTED returns the locked current summary without timestamp refresh, history or events. An in-flight request that observed an earlier state and sees a later editable state at the lock returns 409. A fresh HTTP retry delivered only after a later review cycle has started is still indistinguishable from an intentional resubmission under the empty-body contract. Before claiming cross-cycle retry safety, approve a review-cycle/application version precondition (for example If-Match) or an idempotency key stored transactionally with the response. No event bus was added. Submission event publication awaits the approved outbox/integration and must happen only after commit.

## Changes and verification

- Updated Admissions routes, controller, service, repository and Zod validations under `backend/src/modules/admissions`. Added `constants/transitions.js`, `integrations/courseSelection.js`, and `services/documentPolicy.js`.
- Updated the Core router and public barrel to expose the existing default authentication chain for reuse. No Core availability service, model or table was added. Changes to this export and route ordering should be reviewed for merge overlap.
- Added `backend/tests/admissions-applications.test.js` with mocked repository, auth, policy and transaction coverage, and this architecture report. No schema, migration, dependency or environment changes were made during Phase 4.

The mock tests exercise role/owner isolation, pagination, duplicate applications, course/year validation, document policy, initial and repeat submission, late review-cycle state changes, withdrawal, history projection, and transaction failure. The serialized in-memory transaction fixture does not verify PostgreSQL locking, uniqueness, or rollback. After the authorized migration, rerun all these paths against an isolated database, including actual contention, history-write rollback and stale retry protection under the eventual version contract. Verify live Clerk before end-to-end auth claims. No Phase 5 uploads, officer workflows, enrollment or fee operations were implemented.

Prisma 6.1.0 schema validation and client generation passed. All 32 tests passed, including the 24 existing checks and eight new Admissions checks. The six separately invoked foundation HTTP checks included module compatibility and raw Razorpay body handling. Live probes returned 200 from liveness, PostgreSQL readiness and Admissions health, and 401 from the anonymous application list. The singleton identity and `git diff --check` also passed. These live probes did not touch application tables.

Suggested commit: `feat(admissions): add student application lifecycle and history`.
