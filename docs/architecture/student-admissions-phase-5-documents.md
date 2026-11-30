# Phase 5 private Admissions documents

Status: PHASE 5 IMPLEMENTATION COMPLETE — LIVE INTEGRATION BLOCKED.

Pre-Phase 7 checkpoint: the initial migration is verified locally. The isolated PostgreSQL checks reconfirmed the document uniqueness slot, valid metadata relations, and rollback on a duplicate document. See the [schema report](student-admissions-phase-2-schema.md#post-migration-verification). Real multipart and temporary-file regressions passed. Live Clerk document requests, PostgreSQL-plus-storage contention, and approved malware clearance and orphan reconciliation remain unverified.

## API contract

| Method and route | Access | Success |
| --- | --- | --- |
| POST /api/admissions/:id/documents | Owning STUDENT in DRAFT or CHANGES_REQUESTED | 201 with document metadata, or 200 for replacement of the same type. |
| GET /api/admissions/:id/documents | Owning STUDENT, ADMISSION_OFFICER, read-only ADMIN | 200 with metadata ordered by uploadedAt and ID. |
| GET /api/admissions/:id/documents/:docId/download | Same readers, with document-to-application check | 200 private attachment streamed over the authenticated request. |
| DELETE /api/admissions/:id/documents/:docId | Owning STUDENT in an editable state | 200 with removed metadata ID and cleanup status. |

Supported values are PHOTO, ID_PROOF, LAST_MARKSHEET, CATEGORY_CERT and TRANSFER_CERT. Revision 0.3 uses `docType` as the multipart field and Prisma uses the same name. The approved Phase 5 limit of 2 MiB takes precedence over the report default.

```sh
curl -X POST "$API/api/admissions/1/documents" \
  -H "Authorization: Bearer $SESSION_TOKEN" \
  -F 'docType=PHOTO' -F 'file=@example.png;type=image/png'
```

The upload response contains `data.document` with ID, type, sanitized filename, MIME type, byte size, verification status, timestamps and applicant-visible remark. It also contains `replaced` and `cleanupPending`. Private object keys, paths, and verifier identity are excluded. The download sends a sanitized attachment name, validated MIME type, `nosniff` and `Cache-Control: private, no-store`. It does not issue a public URL. Metadata endpoints also send no-store.

Authentication, role, owner and application-state checks run before Multer. Cross-user requests are 403. An independently accessible admission with a missing document or incorrect parent/document pair returns 404. Invalid fields or malformed multipart are 400, status conflicts are 409, oversized files 413, unsupported media or signature mismatch 415, unavailable infrastructure 503, and unexpected failures generic 500.

## Storage and validation

Reuses the shared private storage adapter with `saveFile(buffer, extension)`, `getFileStream(key)`, `hasFile(key, expectedBytes)` and `deleteFile(key)`. An absent object yields a null stream, and deletion handles an already missing key. Local files live under the existing PRIVATE_STORAGE_PATH, resolved from the backend directory for relative paths. Within the repository only the already ignored storage/private trees are accepted. There is no Express static mount. Keep the storage directory outside any external web server's static roots, and restrict access to the service account. The adapter uses exclusive file creation, generated UUID keys, strict key syntax, canonical root checks, regular-file checks, and no-follow opens where supported. POSIX modes are 0700 for directories and 0600 for files. On Windows configure equivalent ACLs. The root and ancestors must be trusted and must not be writable by an unrelated local process. An approved future object provider can implement the same interface.

Multer is route-scoped with one file, one short field, bounded parts, and memory buffering. A sentinel byte lets exactly 2 MiB pass while the parser rejects larger uploads. No parsing-stage temporary files are created on abort. MIME filtering is synchronous and service validation independently checks PDF, JPEG or PNG magic bytes. Extension comes from accepted content, and the original name is reduced to a safe attachment label. Signature checks do not establish full format validity, prevent polyglots, or detect malware. Before production, approve quarantine and malware scanning before download or submission, edge request/time/concurrency limits, private storage ACLs, and retention/reconciliation operations.

## Consistency and workflow

Store a new random object before opening the transaction. The repository locks the owned admission row using the same strategy as Phase 4 submission, then rechecks DRAFT or CHANGES_REQUESTED status. Within one Prisma transaction, persist metadata and write a redacted AuditLog entry via the existing Core service. A replacement preserves the document ID and uniqueness slot, refreshes upload time, resets verification to PENDING and clears prior verifier, timestamp and remark. Audit entries retain actor, action, object ID, document type and status. They omit keys, original filenames and content.

After commit, remove the superseded or deleted object. A cleanup failure returns `cleanupPending: true` and emits a structured event without paths, keys or identity data. A confirmed pre-commit failure compensates by removing the newly written object. If the commit outcome is unknown, retain the object and report an orphan risk to avoid deleting a potentially referenced file. No transaction spans the upload or download stream. There is no distributed atomicity, durable cleanup queue or automatic sweep. Until an approved reconciler exists, operators need a metadata-aware orphan cleanup procedure with a grace period and safeguards against active uploads. Physical deletion and retained audit history follow the current Phase 5 rule, subject to institutional retention review before production.

Phase 4 completeness now checks the required records in the current transaction and verifies referenced files exist with the recorded byte length. It retains the owned-application, required-type, valid metadata, and PENDING/VERIFIED checks. Rejected or absent required files still block submission. Optional files do not participate. The required matrix remains gated and the existing cross-review retry limitation remains. Phase 6 should capture a verified officer identity, timestamp and applicant-visible rejection reason, and require all applicable required documents to be VERIFIED before approval.

## Dependency, files and verification

- Approved exact runtime dependency: `multer@2.5.0` in backend/package.json and package-lock.json. Added append-field, busboy and streamsearch transitively. Existing versions were preserved and Formidable remains dev-transitive. [Upstream release and security fix](https://github.com/expressjs/multer/releases/tag/v2.5.0).
- `npm ls multer` confirmed 2.5.0. Full and production audits found the same ten pre-existing affected packages as Phase 1.2 (seven high, two moderate, one low), with no findings attributed to the added packages. No audit fixes were run.
- Updated shared `backend/src/infrastructure/storage/privateStorage.js`, `backend/src/common/middleware/errorHandler.js` for safe 415 handling, and Core `services/core.service.js` to implement the existing transaction-first audit interface. Review these shared files and the lockfile before merging.
- Updated the Admissions controller, routes, repository, application service and application validation. Added `middleware/documentUpload.js`, `services/admissionDocuments.service.js`, and `validations/document.validation.js`. Added `backend/tests/admissions-documents.test.js` and this report.
- Prisma 6.1.0 validation and client generation passed. All 37 tests passed, including 32 regressions and five new tests. New tests used actual Multer request parsing and temporary private filesystem IO, with mocked identity, database, audit and transaction dependencies. Live liveness and readiness returned 200, anonymous upload returned 401, and singleton identity and `git diff --check` passed. Existing Razorpay raw bytes stayed intact. Git tracks no uploads. No schema, migration, or environment changes were made in this phase.

After migration on an authorized isolated database, verify real Clerk requests, Prisma document/audit persistence and rollback, concurrent replace/delete/submit under real locks, missing storage and permission handling under the deployment service identity, and the approved document availability and retention workflow. Merge overlap is most likely in the shared audit service, storage adapter, error handler and Admissions routes. Phase 6 was not started.

Suggested commit: `feat(admissions): add private document upload and download workflow`.
