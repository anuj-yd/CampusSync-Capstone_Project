# Phase 6 Admissions review

Status: PHASE 6 & ADMISSIONS FRONTEND COMPLETE — LIVE INTERACTIVE BROWSER E2E PENDING STAFF SIGN-IN.

## Local database integration update

Pre-Phase 7 update: Core catalog endpoints (`GET /api/core/courses`, `GET /api/core/academic-years`), `coreService.nextSequence`, configurable Core availability and MVP document policies, native Windows Defender malware scanning (`MpCmdRun.exe`), Student Admissions frontend (`/admissions`, `/admissions/:id`), Officer Review frontend (`/admissions/officer`, `/admissions/officer/:id`), and `assign:staff-role` script are implemented. Isolated PostgreSQL E2E tests verified the full `DRAFT -> SUBMITTED -> UNDER_REVIEW -> APPROVED` lifecycle, `CHANGES_REQUESTED`, document rejection/replacement, `WITHDRAWN`, `403`/`412`/`413`/`415` enforcement, concurrent `start-review` locking, status history, and audit logging. Phase 7 (`feesService.generateDemands` and enrolment) has not started.

The shared initial migration is applied and verified on `campussync_dev`. Live readiness and liveness returned 200. A separate migrated database passed 17 real PostgreSQL constraint and rollback checks, including rollback of status, history and audit writes after a duplicate-document failure. See the [Phase 2 catalog and constraint results](student-admissions-phase-2-schema.md#post-migration-verification). All 43 existing tests still pass. The review workflow tests continue to use mocked authorization, document policies, and lock contention.

Remaining gates are live Clerk tenant verification (token, allowed origin, frontend bearer transport, Google/email sign-in and real local provisioning), an approved Core course/year availability provider for new drafts, faculty/project-owner approval of the document matrix and category allowlist, and an approved malware-clearance provider for staff file access, verification and approval. Verify real version contention through the officer service and storage integration on an isolated database. No policy gates were changed and Phase 7 has not started.

## API and permissions

| Route | Admission Officer | Admin | Student |
| --- | --- | --- | --- |
| GET /api/admissions | Read | Read | Denied |
| GET /api/admissions/:id and /:id/history | Read | Read | Own only |
| GET /api/admissions/:id/documents | Read | Read | Own only |
| GET /api/admissions/:id/documents/:docId/download | Read if clearance is approved | Read if clearance is approved | Existing own-file policy |
| POST /api/admissions/:id/start-review | Write | Denied | Denied |
| PATCH /api/admissions/:id/documents/:docId/verify | Write | Denied | Denied |
| POST /api/admissions/:id/request-changes | Write | Denied | Denied |
| POST /api/admissions/:id/approve | Write | Denied | Denied |
| POST /api/admissions/:id/reject | Write | Denied | Denied |

The queue supports status, courseId, academicYearId, inclusive submittedFrom/submittedTo UTC ISO timestamps and the shared bounded page/limit. It uses createdAt descending, ID descending and a repeatable-read count/list snapshot. It returns identifiers, status and timestamps. No unapproved text-search fields or GET-triggered writes were added. Admissions reads use private, no-store caching.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED: student submits
    DRAFT --> WITHDRAWN: student withdraws
    SUBMITTED --> UNDER_REVIEW: officer starts review
    UNDER_REVIEW --> CHANGES_REQUESTED: officer gives reason
    CHANGES_REQUESTED --> SUBMITTED: student resubmits
    CHANGES_REQUESTED --> WITHDRAWN: student withdraws
    UNDER_REVIEW --> APPROVED: approved checks pass
    UNDER_REVIEW --> REJECTED: officer gives reason
```

Verification changes only the document while the application is UNDER_REVIEW. A rejection or request for corrections requires a trimmed nonempty reason up to 1,000 characters. A verification rejection requires a reason with the same bounds, and a positive verification may include an optional remark. The actor is the authenticated officer. The application reviewedBy/reviewedAt fields reflect the latest review action and approvedAt records approval time. Prior actors and decisions remain in history and audit. No exclusive reviewer assignment or reassignment rule is introduced. Enrollment is deferred.

## Strong review versions

Authorized application detail returns a strong ETag. Authorized document listing includes `reviewVersion` per element, and a cleared authorized download returns the corresponding ETag for the opened generation. Tokens are scoped to the resource type, application ID, latest SUBMITTED history ID and canonical application revision. Document tokens also include the exact document row and identity. Application tokens include the sorted document revisions, so a verification or replacement invalidates an earlier approval token. Canonical input is hashed with SHA-256 to an opaque base64url value. Private keys and metadata are never sent as token fields.

New submissions get unique history IDs, and document replacement changes the server-generated object key. Verification advances the document's existing updatedAt by at least one millisecond even if two requests share a clock tick. verifiedAt remains the actual server time. Officer writes require real submission history, and a row without it cannot be reviewed. No revision column was required. The token is a concurrency precondition and grants no access.

```http
GET /api/admissions/12
Authorization: Bearer <session>

HTTP/1.1 200 OK
ETag: "rv1-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
Cache-Control: private, no-store

POST /api/admissions/12/request-changes
Authorization: Bearer <session>
If-Match: "rv1-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
Content-Type: application/json

{"reason":"Please provide a readable marksheet."}
```

The illustrative success returns `{"success":true,"data":{"id":12,"status":"CHANGES_REQUESTED","approvedAt":null,"decisionReason":"Please provide a readable marksheet."},"message":"Application review updated"}`. In real requests copy the returned tag including quotes. Verification uses the document's tag and body such as `{"status":"REJECTED","reason":"Unreadable"}`. Wildcard, weak, list and malformed preconditions return 400. Authentication/authorization run first. Missing If-Match returns 428/PRECONDITION_REQUIRED, stale or wrong-resource versions return 412/PRECONDITION_FAILED, and invalid transitions with a current tag return 409. A known but missing resource returns 404 within the existing disclosure policy.

The frontend should fetch the resource, apply the precise tag, and refresh on 412. The officer should review the newly fetched resource before deciding again. Treat 428 as missing client precondition handling. Do not blindly reuse decisions after a conflict. CORS exposes ETag through the existing restricted frontend origin and reflects If-Match in preflight. The change and shared 412/428 error mappings require pre-merge review. Optimistic concurrency does not prove exactly-once execution. After a lost response, inspect current state.

## Locking, audit and quarantine

The review service uses the existing Prisma singleton and Admission row as the common first lock. It recomputes the view and compares the version under that lock before mutation. Status changes, actor and timestamp, status history and redacted Core AuditLog entries commit together. Document decisions update metadata and audit in the same transaction. The audit records before/after state, optional reason, server-generated request ID and timestamp. Internal keys and file contents are excluded. Two requests using the same tag cannot both change the record. Failed audit or history writes roll back with the associated change under the transaction contract.

Verification and approval check exact private-object existence and malware clearance outside the transaction. The locked version must match the preflight snapshot, so later application or document changes invalidate the result. This does not make object storage and PostgreSQL atomic. A production provider must bind clearance to the immutable file generation, deny missing or quarantined content, define a freshness/revocation policy with the storage owner and reconcile out-of-band file removal. No scan service or external transfer was introduced.

The injected clearance policy recognizes CLEARED, PENDING, INFECTED, SCAN_FAILED and unknown/unavailable outcomes. Only CLEARED permits staff download, verification or approval. Pending and infected are blocked with 409. Scan failure or unavailable knowledge returns 503. The production default is unavailable. Applicant own-file behavior remains as in Phase 5 and should be reviewed alongside the full deployment quarantine policy.

Approval also requires the existing mandatory application snapshot checks, an approved course/category matrix, and every required document VERIFIED, available and cleared. The MVP matrix and category allowlist are still unapproved, so the default approval policy fails closed. Unknown approved-provider categories fail validation. No student, studentNo, enrollment or fee records are created. The repository has no approved notification or outbox implementation. Phase 10 must coordinate durable post-commit delivery for admission.status_changed, without duplicate events on retries.

## Files, verification and pending integration

- Admissions changes are in constants/transitions, validators, routes, controllers, repository, and the application/document services. Added `services/admissionReview.service.js` and `utils/reviewVersion.js`.
- Shared app CORS and error-handler mappings were extended. Review these files, the Core audit contract and Admissions router/repository changes for merge overlap.
- Added `backend/tests/admissions-review.test.js`. Updated existing application/document fixtures for versioned authorized reads and extended the HTTP foundation CORS check. Added this report.

Prisma 6.1.0 validation and generation passed. All 43 tests passed, including the original 37 and six mocked review checks. The added approval race test changes a required document after clearance preflight and before the row lock. It verifies HTTP 412 with no approval timestamp, history entry, or audit entry. Existing multipart tests still use real Multer and temporary files. The new review tests use mocked roles, snapshots, storage/clearance, locking and transaction rollback. Live readiness and liveness returned 200, anonymous review queue returned 401, and singleton identity and git diff --check passed. The production audit reported the existing ten findings (seven high, two moderate, one low). No dependencies, schemas or migrations changed during Phase 6.

The migration prerequisite is resolved locally. End-to-end Clerk, real officer duplicate-version contention, and storage/clearance verification remain pending. Coordinate API/CORS review before deployment. Existing student submission cross-review-cycle retry behavior remains outside this officer contract.

Suggested commit: `feat(admissions): add versioned officer review workflow`.
