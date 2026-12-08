# Student Portal and Admissions Phase 2 schema

Status: INITIAL MIGRATION APPLIED LOCALLY — DATABASE INTEGRATION VERIFIED.

## Post-migration verification

Pre-Phase 7 checkpoint: Prisma migration status exited 0 and reported the schema up to date with one migration. The catalog comparison reconfirmed all 40 tables, 24 enum definitions, 56 secondary indexes and 37 foreign keys, including all seven approved Core–Admissions actions. A fresh run of 14 focused PostgreSQL checks on the existing isolated database passed with zero remaining fixture rows. Singleton connectivity, both HTTP health probes and all 43 repository regression tests passed again. The development database was read-only during the checkpoint.

The development target was confirmed as `campussync_dev.public`. A read-only catalog comparison found exactly 40 application tables, 24 enums with matching ordered labels, 40 primary keys, 56 non-primary indexes (33 unique and 23 nonunique), and 37 validated foreign keys. Index key order and uniqueness and FK source/target columns and actions matched the SQL. All seven approved Core–Admissions foreign keys are validated with ON DELETE RESTRICT and ON UPDATE CASCADE. Prisma migration history contains one completed, non-rolled-back record and its checksum matches `20261130203919_init_campussync/migration.sql`. The migration-history table and its index are excluded from application totals.

The existing migration was deployed only to a separate disposable local database, `campussync_verify_5856d05f8f60`, for write-based verification. Seventeen PostgreSQL checks passed across the isolated probes. They covered default and incomplete drafts, document and status history relationships, duplicate applicant/course/year admissions, public student number uniqueness, unique user-to-student links, one document per type, all seven invalid Core–Admissions references, invalid document parent, restrictive deletes, cascading year-ID update, and rollback of a review status, history entry and audit entry after a database constraint failure. Each fixture transaction rolled back and zero fixture rows remained. The isolated database is retained with its test schema. No application records or schema were written to `campussync_dev` during verification.

The existing singleton passed connectivity and both live health endpoints returned HTTP 200. All 43 existing regression tests passed. These results establish local database behavior. They do not establish live Clerk login, HTTP workflow persistence under concurrent officer requests, or approved production policy integration. See the [Phase 6 review report](student-admissions-phase-6-review.md) for the outstanding gates.

## Implemented shared contract

The approved seven-relation patch is implemented in `core.prisma` and `admissions.prisma`. The diagram shows the declared Prisma model. The matching PostgreSQL schema and foreign keys are now verified locally. Shared changes still require pre-merge coordination.

Each row points to the target's existing auto-incremented Int primary key. All seven declarations specify ON DELETE RESTRICT and ON UPDATE CASCADE for the eventual constraints. The update action propagates a change to an internal primary key, which normal application operations must treat as immutable.

| Source | Scalar FK → target PK | Explicit relation | Source relation and cardinality | Reciprocal Core field | Cross-module impact |
| --- | --- | --- | --- | --- | --- |
| Admission | applicantUserId → User.id | AdmissionApplicant | applicant: one required | applications: many | Prevent deleting a referenced applicant. Reject orphan applications. |
| Admission | reviewedBy → User.id | AdmissionReviewer | reviewer: zero or one | reviewedAdmissions: many | Preserve officer attribution. Drafts can omit it. |
| Admission | courseId → Course.id | AdmissionCourse | course: one required | admissions: many | Core course removal is restricted once referenced. |
| Admission | academicYearId → AcademicYear.id | AdmissionAcademicYear | academicYear: one required | admissions: many | Core year cleanup must retain referenced years. |
| Admission | studentId → Student.id | AdmissionStudent | student: zero or one | originatingAdmission: zero or one | Existing unique scalar permits one originating admission per student. Restricts deletion of linked master records. |
| AdmissionDocument | verifiedBy → User.id | AdmissionDocumentVerifier | verifier: zero or one | verifiedAdmissionDocuments: many | Preserve existing verifier attribution. Unverified documents can omit it. |
| AdmissionStatusHistory | changedBy → User.id | AdmissionHistoryActor | actor: one required | admissionStatusChanges: many | Preserve required actor and audit history. Automated actors still require policy approval. |

Before implementation, Prisma validated the fields as scalar Int references without declared relations. The implemented patch adds Prisma navigation metadata while preserving scalar columns, nullability, primary keys, public Student IDs and uniqueness. The applied migration enforces the seven physical PostgreSQL foreign keys. The FK definitions do not create additional indexes. Review query plans and FK-side indexes against representative workloads.

### Applied seven-relation diff

```diff
diff --git a/backend/prisma/schema/core.prisma b/backend/prisma/schema/core.prisma
--- a/backend/prisma/schema/core.prisma
+++ b/backend/prisma/schema/core.prisma
@@ -47,1 +47,6 @@
-  // TODO (DB Lead): Add reverse relations for admissions, fees, hostel, library, exams.
+  applications         Admission[]              @relation("AdmissionApplicant")
+  reviewedAdmissions   Admission[]              @relation("AdmissionReviewer")
+  verifiedAdmissionDocuments AdmissionDocument[] @relation("AdmissionDocumentVerifier")
+  admissionStatusChanges AdmissionStatusHistory[] @relation("AdmissionHistoryActor")
+
+  // TODO (DB Lead): Add reverse relations for fees, hostel, library, exams.
@@ -80,1 +85,3 @@
-  // TODO (DB Lead): Add reverse relations for admissions, fee_structures, exams.
+  admissions Admission[] @relation("AdmissionCourse")
+
+  // TODO (DB Lead): Add reverse relations for fee_structures, exams.
@@ -120,1 +127,3 @@
-  @@map("academic_years")
+  admissions Admission[] @relation("AdmissionAcademicYear")
+
+  @@map("academic_years")
@@ -161,1 +170,3 @@
-  // TODO (DB Lead): Add reverse relations for admissions, fee_demands, payments, hostel, library, exams.
+  originatingAdmission Admission? @relation("AdmissionStudent")
+
+  // TODO (DB Lead): Add reverse relations for fee_demands, payments, hostel, library, exams.
diff --git a/backend/prisma/schema/admissions.prisma b/backend/prisma/schema/admissions.prisma
--- a/backend/prisma/schema/admissions.prisma
+++ b/backend/prisma/schema/admissions.prisma
@@ -2,1 +1,0 @@
-// TODO (DB Lead): Wire cross-file relations to User, Course, AcademicYear, Student in core.prisma.
@@ -57,1 +56,6 @@
-  documents     AdmissionDocument[]
+  applicant User         @relation("AdmissionApplicant", fields: [applicantUserId], references: [id], onDelete: Restrict, onUpdate: Cascade)
+  reviewer  User?        @relation("AdmissionReviewer", fields: [reviewedBy], references: [id], onDelete: Restrict, onUpdate: Cascade)
+  course    Course       @relation("AdmissionCourse", fields: [courseId], references: [id], onDelete: Restrict, onUpdate: Cascade)
+  academicYear AcademicYear @relation("AdmissionAcademicYear", fields: [academicYearId], references: [id], onDelete: Restrict, onUpdate: Cascade)
+  student   Student?     @relation("AdmissionStudent", fields: [studentId], references: [id], onDelete: Restrict, onUpdate: Cascade)
+  documents     AdmissionDocument[]
@@ -83,1 +87,3 @@
-  @@unique([admissionId, docType])
+  verifier User? @relation("AdmissionDocumentVerifier", fields: [verifiedBy], references: [id], onDelete: Restrict, onUpdate: Cascade)
+
+  @@unique([admissionId, docType])
@@ -98,1 +104,3 @@
-  @@index([admissionId, changedAt, id])
+  actor User @relation("AdmissionHistoryActor", fields: [changedBy], references: [id], onDelete: Restrict, onUpdate: Cascade)
+
+  @@index([admissionId, changedAt, id])
```

### Historical runner and baseline planning

This section records the pre-migration state. The successful local migration and latest verification are documented above.

Rechecked live catalogs on the configured database using the shared Prisma singleton. The only reported non-system schema was `public`. No non-system tables, partitions, views, sequences, indexes, or constraints were reported, and no Prisma migration history table was found. The authenticated role has database CONNECT and CREATE and schema USAGE and CREATE on public. No credentials or data rows were read into the report. Permissions and catalog observations do not identify an authorized isolated migration target.

Windows Application Control blocked direct execution of the schema engine during the preceding Phase 2 check. WSL enumeration returned `Wsl/E_ACCESSDENIED` in the current environment, and no approved Ubuntu/WSL2 or Linux CI runner was identified. No policy changes, Linux installation, or alternative database exposure were attempted. On an approved runner, use a separate Linux checkout and the team's compatible Linux Node version, install Linux-native packages with `npm ci` from the existing backend lockfile, then run the pinned engine, schema validation, generation, an authenticated SELECT 1 and read-only migration status. Use a runner-local isolated PostgreSQL service or obtain approval for private database connectivity.

The approved baseline strategy assigns ownership to the Core/DB Lead or their delegate and includes all six checked-in schema files. Use a single `YYYYMMDDHHMMSS_initial_shared_schema` migration and the pinned Prisma 6.1.0 migration diff workflow on an authorized Linux runner. Review drift against the named isolated target. Generation and application are separately gated and neither is authorized yet. Review any future SQL with each schema owner for expected objects and indexes, key cardinalities, delete/update actions and unintended DDL. Coordinate future changes through one serialized DB Lead review queue.

After isolated application, run rollback-scoped tests for DRAFT default and incomplete drafts, application and document uniqueness, all seven cross-module FKs, the two existing child-to-admission FKs, unique studentNo, restrict-on-delete behavior and a constraint failure that rolls back earlier writes. Inspect catalog definitions for the expected composite indexes. None of these database constraint tests was run because neither the migration nor the target is approved.

Phase 3 work that can be implemented and unit-tested independently includes the Clerk session-verifier adapter with a test double, bearer-token and claims handling, role and ownership guards with injected resolvers, and HTTP error mappings. Prisma-backed user provisioning, role/identity lookups, ownership queries and end-to-end authenticated persistence require a migrated isolated database to verify. Phase 3 has not started.

Suggested commit: `feat(admissions): declare approved core schema relations`.

Reviewed the Phase 0 and Phase 1 architecture and verification notes and [Admissions Revision 0.3](../reference/01_Admissions_Revised.pdf). Revision 0.3 governs the legacy appendix. The report was extracted with layout-preserving text. A page renderer was unavailable.

## Inventory and ownership

The branch `feature/student-admissions-phase-0` retained its pre-existing Phase 0 and Phase 1 work. The six Prisma schema files share the PostgreSQL datasource and `prisma-client-js` generator in `core.prisma`, with the `prismaSchemaFolder` preview flag and directory `prisma/schema`. Entity primary keys use auto-incremented Int where applicable. Keyed settings and IdSequence use string keys. Prisma fields use camelCase, database mappings use snake_case, and enums use uppercase names.

| Owner | Existing models and enums |
| --- | --- |
| Core, with shared review | User, Department, Course, Subject, CourseSubject, AcademicYear, AcademicTerm, Student, StudentEnrollment, AuditLog, IdSequence. Role, StudentStatus, EnrollmentStatus. |
| Admissions | Admission, AdmissionDocument, AdmissionStatusHistory. AdmissionStatus, DocType, VerificationStatus. |
| Portal | Read-only aggregation. No owned table. |
| Fees | FeeStructure, FeeDemand, Payment, PaymentAllocation, Receipt, FeeSetting. FeeType, DemandStatus, PaymentMode, PaymentStatus. |
| Hostel | HostelBlock, HostelRoomType, HostelRoom, HostelBed, HostelRequest, HostelAllocation, HostelFine, HostelSetting. HostelGender, HostelRoomStatus, HostelBedStatus, HostelRequestStatus, HostelAllocationStatus, HostelFineStatus. |
| Library | BookCategory, Book, BookCopy, LibraryTransaction, Reservation, LibrarySetting. CopyStatus, CopyCondition, IssueStatus, ReservationStatus. |
| Exams | Exam, ExamSchedule, ExamEligibilityCheck, HallTicket, ExamMark, ExamResult. ExamType, ExamStatus, HallTicketStatus, ResultStatus. |
| Admin and Notifications | No existing Prisma model or outbox schema. |

Core owns the role enum, local identity, student and academic records and sequence. Phase 2 changes `backend/prisma/schema/admissions.prisma`, adds the approved reciprocal fields to `backend/prisma/schema/core.prisma`, and updates this report. Other modules' schema files are unchanged.

## Admissions models

| Model and mapped table | Fields and types |
| --- | --- |
| Admission / admissions | Int primary key; required Int applicantUserId, courseId and academicYearId; AdmissionStatus default DRAFT. Nullable snapshot Strings for fullName, gender, phone, email, address, category, guardianName, guardianPhone, lastQualification and lastBoard. Nullable dob (PostgreSQL DATE), lastYear (Int), lastPercentage (Decimal(5,2)). Nullable DateTime submittedAt, reviewedAt and new approvedAt; nullable Int reviewedBy; nullable String decisionReason; nullable unique Int studentId; createdAt and updatedAt DateTime. |
| AdmissionDocument / admission_documents | Int primary key and required Int admissionId; DocType; required Strings filePath (private key), originalName and mimeType; required Int sizeBytes; VerificationStatus default PENDING; nullable String remark and nullable Int verifiedBy; nullable verifiedAt DateTime; uploadedAt DateTime records creation of the current metadata entry; new updatedAt DateTime uses a database insert default and Prisma-managed updates. Store metadata only. |
| AdmissionStatusHistory / admission_status_history | Int primary key, required admissionId and changedBy (Int); optional fromStatus and required toStatus (AdmissionStatus); nullable String remark; changedAt DateTime is the creation timestamp. Keep the required user actor until the team approves system actor representation. |

AdmissionStatus: DRAFT, SUBMITTED, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, REJECTED, ENROLLED, WITHDRAWN.

DocType: PHOTO, ID_PROOF, LAST_MARKSHEET, CATEGORY_CERT, TRANSFER_CERT. VerificationStatus: PENDING, VERIFIED, REJECTED.

Existing application uniqueness remains applicantUserId/courseId/academicYearId. This matches the revised default against reapplying to the same course in the same year after rejection. Faculty ratification is still needed for exceptions. Existing document uniqueness remains admissionId/docType. The report uses replacement and verification reset, with no version history model. The list of required documents by course and category still needs faculty approval. Draft snapshot fields stay nullable. Future submission checks cover completeness and percentage range, and future document checks cover positive bounded size, content and verification consistency. Review whether database CHECK constraints should back these after rules are approved. A private object key should never appear in a public resource representation.

## Declared relationships

The diagram shows declared Prisma relations, now enforced in the migrated local PostgreSQL schema.

```mermaid
erDiagram
    USER |o--o| STUDENT : "unique optional identity"
    COURSE ||--o{ STUDENT : "course"
    ACADEMIC_YEAR ||--o{ ACADEMIC_TERM : "defines"
    ACADEMIC_TERM ||--o{ STUDENT_ENROLLMENT : "scopes"
    STUDENT ||--o{ STUDENT_ENROLLMENT : "has"
    ADMISSION ||--o{ ADMISSION_DOCUMENT : "has"
    ADMISSION ||--o{ ADMISSION_STATUS_HISTORY : "records"
    USER ||..o{ ADMISSION : "applicant"
    USER |o..o{ ADMISSION : "reviewer"
    COURSE ||..o{ ADMISSION : "course"
    ACADEMIC_YEAR ||..o{ ADMISSION : "academic year"
    STUDENT |o..o| ADMISSION : "originating admission"
    USER |o..o{ ADMISSION_DOCUMENT : "verifier"
    USER ||..o{ ADMISSION_STATUS_HISTORY : "actor"
```

The existing document/history links and the seven approved links specify restrictive deletion. Later services should append history in the same transaction as state changes and expose no update or delete path. Database privilege or trigger enforcement would require a separate reviewed decision. An approved system actor policy is required before allowing automated transitions.

Core Student.id is the internal Int FK. Student.studentNo is the unique immutable public identifier with format CS-YEAR-COURSECODE-NNNN. Student.userId is unique and nullable for unlinked imports; Admission.studentId is unique and nullable prior to enrollment. Core stores enrollment year via StudentEnrollment → AcademicTerm → AcademicYear and retains the original Admission year. Future enrollment must create links atomically and check that the Student and Admission belong to the same applicant. Unique keys alone do not impose this cross-row rule.

Reuse IdSequence.key as the unique scope. Propose a namespaced key derived from the canonical public-ID year and course, with the DB Lead approving how year labels map to the public segment and ensuring course code/key stability. Later work should allocate under a row lock or atomic increment in the caller transaction. For the four-digit suffix, fail atomically above 9999 and surface a capacity error until an approved format extension exists. Counts and max-based ID generation are excluded.

## Indexes

| Index | Purpose |
| --- | --- |
| Existing unique Admission(applicantUserId, courseId, academicYearId) | Duplicate guard and applicant-leading lookups. |
| Existing Admission(status) | Status-wide review filters. |
| New Admission(courseId, academicYearId, createdAt, id) | Scoped officer queues with creation-time order and stable tie-breaker. Does not target year-only searches. |
| Existing unique AdmissionDocument(admissionId, docType) | Lookup and replacement by document slot, also supports admission-only scans. |
| New AdmissionStatusHistory(admissionId, changedAt, id) | Stable per-admission chronology and FK-side lookup. |
| Existing unique Admission(studentId), Student(userId), Student(studentNo), IdSequence(key) | Enrollment cardinality, identity lookup, public ID lookup and one counter per key. |

No standalone timestamp or document verification index was added. Assess real queue shapes and EXPLAIN plans on representative data once the schema is applied to an approved isolated database.

## Historical pre-migration checks

These checks are preserved for context. See the post-migration verification at the top for the current status.

Read-only PostgreSQL catalog checks found no visible base tables, constraints or enum types in the current schema. The non-system relation inventory found no tables, partitions, views, materialized views, sequences or foreign tables, and no Prisma migration history table. This is scoped to the connected development database and the queried catalog objects. It does not authorize a baseline or establish that the target is approved for writes. The repository migration directory contains only `.gitkeep`.

Node 24.22.1 and npm 11.19.1 were present. Prisma and Prisma Client remain 6.1.0. The Windows schema engine executable exists and reports NotSigned in Authenticode inspection. Invoking it with `--version` was explicitly rejected by Windows Application Control, consistent with the previous `spawn UNKNOWN` error. Prior npm install emitted script-approval warnings, but the executable exists and the direct failure identifies the launch restriction. Use a team-approved Linux or WSL2 runner with the existing pins. No local security policy or npm script approval was changed.

Before SQL generation, obtain authorization for the operation and confirm the isolated target. Compare the approved schema to the target catalog for drift on the supported runner. Generate review-only SQL once authorized, confirm that it contains no destructive or unintended foreign-module DDL, and get separate approval before applying on an isolated database. Run FK, uniqueness, draft, default, document/history and restrictive-delete transaction tests there. No migration was generated or applied and no database constraint test was run.

`prisma:validate` and `prisma:generate` passed with Prisma 6.1.0 after applying the approved patch. All 13 unit and six HTTP integration tests passed. A separate probe verified every generated model accessor, matched both generated relation names and scalar-to-primary-key mappings for all seven pairs, confirmed singleton identity, and obtained HTTP 200 for liveness and live database readiness. Readiness verifies connectivity through SELECT 1. It does not verify application table creation or foreign key enforcement. `git diff --check` passed. Git ignores the local environment file. Dependencies and manifests were unchanged.

Potential merge overlap is concentrated in the two changed Prisma files and the shared migration baseline. Review the relation names, cardinalities, referential actions and baseline coordination with the DB Lead before merging. Keep applicant reapplication exceptions, document matrix, automated actor policy, counter overflow policy and any metadata CHECK constraints visible as decisions.
