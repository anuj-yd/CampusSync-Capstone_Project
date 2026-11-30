# Student Portal and Admissions backend plan

Phase 0 baseline: clean local `main` tracking `origin/main` at inspection, then local branch `feature/student-admissions-phase-0` created from that checkout. The report calls for future branches from `develop`; confirm the team integration target before opening a PR. No local `develop` was listed.

Primary source: [Admissions Revision 0.3 and historical appendix](../reference/01_Admissions_Revised.pdf), controlling pages 1–3, legacy §§3, 7 and 9. See the [decision register](student-admissions-decisions.md) and [API contracts](../api/student-admissions-contracts.md).

## Repository baseline

- Modular monolith. `backend/src/app.js` exports the shared Express factory, mounts all seven routers, applies Helmet, CORS, correlation IDs and Morgan, and registers the raw Razorpay webhook before the 1 MB JSON parser. `server.js` validates environment and listens. `infrastructure/database/prisma.js` lazily creates one client and checks connectivity with SELECT 1.
- `config/env.js` loads dotenv, requires database and Clerk keys in production, and defines frontend origin, business timezone, Razorpay and storage settings. Use `backend/.env.example` for setup. Shared errors use `common/errors/AppError.js`, `common/middleware/errorHandler.js` and `notFoundHandler.js`; validation and envelopes live under `common`.
- Both packages use JavaScript ESM. Backend uses explicit file extensions, named exports and module-local routes/controllers/services/repositories/validations with public `index.js` exports. JSON uses camelCase, mapped DB names snake_case and enums uppercase. Frontend is a React/Vite shell with mirrored feature directories and Clerk provider scaffolding.
- Backend pins Express 4.21.2, Prisma CLI/client 6.1.0, Clerk Express 1.3.43, Zod 3.24.1, Helmet 8.0.0, Morgan 1.10.0, CORS 2.8.5, dotenv 16.4.7, Razorpay 2.9.5, Nodemon 3.1.9 and Supertest 7.0.0. Existing runner is `node:test`. Multer, Pino and Swagger tooling are absent. Keep existing runner and seek shared dependency review before adding upload tooling, changing logging or mounting Swagger. Use a module-local OpenAPI document initially. Frontend pins React/React DOM 18.3.1, Vite 6.0.6, Clerk React 5.21.0, Axios 1.7.9, React Router DOM 7.1.1, Vite React plugin 4.3.4, Tailwind 3.4.17, PostCSS 8.4.49 and Autoprefixer 10.4.20.
- Clerk is the selected provider. `common/auth/clerkAuth.js` accepts an injected verifier and local user loader, and exposes role and ownership guards. The SDK verifier and provisioning are unwired. `GET /api/core/me` is an unprotected placeholder returning a nullable user. The repo has no custom password/token issuer. Confirm Google provider settings with the Clerk tenant owner.

## Module and database ownership

| Owner | Files and data |
| --- | --- |
| Student Portal and Admissions developer | `backend/src/modules/{admissions,portal}/`, `backend/prisma/schema/admissions.prisma`, corresponding frontend feature folders, module-specific tests and docs. Admissions writes Admission, AdmissionDocument and AdmissionStatusHistory. Portal composes reads and owns zero tables. |
| Core, coordinated with DB and auth leads | `backend/src/modules/core/`, `core.prisma`. Owns User, Student, Department, Course, Subject, CourseSubject, AcademicYear, AcademicTerm, StudentEnrollment, IdSequence and AuditLog. Revision 0.3 assigns the Admissions developer as Core owner, with team confirmation of shared change authority. Admissions calls Core even if the same person owns both. |
| Fees | FeeStructure, FeeDemand, Payment, PaymentAllocation, Receipt, FeeSetting. Fees owns all accounting, payments, demands and receipts. |
| Hostel | HostelBlock, HostelRoomType, HostelRoom, HostelBed, HostelRequest, HostelAllocation, HostelFine, HostelSetting. Fines may describe operational assessments, with Fees holding the collectible demand. |
| Library | BookCategory, Book, BookCopy, LibraryTransaction, Reservation, LibrarySetting. Fine components are source assessments, with balances and collections owned by Fees. |
| Exams | Exam, ExamSchedule, ExamEligibilityCheck, HallTicket, ExamMark, ExamResult. Portal consumes scheduled exams and published results only. |
| Team decision | Transactional outbox table, writer/dispatcher and Notifications consumer. No model, migration or executable module exists. |

Shared coordination is required for app/server, shared auth and middleware, infrastructure, env examples, manifests/lockfiles, Prisma migration history, Core relations/enums, common docs and frontend root routing. Foreign module repositories and schema slices remain with their owners.

## Prisma and integration gaps

Six schema files describe PostgreSQL models. `migrations/` has only .gitkeep. These are declared Prisma relationships, with Restrict on all explicit foreign keys. There is no migration replay evidence or inspection of a live database.

| Schema | Declared FK edges | Enums |
| --- | --- | --- |
| Core | Course → Department; CourseSubject → Course, Subject; AcademicTerm → AcademicYear; Student → optional User, Course; StudentEnrollment → Student, AcademicTerm, Course; AuditLog → User | Role, StudentStatus, EnrollmentStatus |
| Admissions | Document and StatusHistory → Admission | AdmissionStatus, DocType, VerificationStatus |
| Fees | FeeDemand → optional FeeStructure; PaymentAllocation → Payment, FeeDemand; Receipt → Payment | FeeType, DemandStatus, PaymentMode, PaymentStatus |
| Hostel | Room → Block, RoomType; Bed → Room; Allocation → Bed | HostelGender, HostelRoomStatus, HostelBedStatus, HostelRequestStatus, HostelAllocationStatus, HostelFineStatus |
| Library | Book → BookCategory; BookCopy → Book; LibraryTransaction → BookCopy; Reservation → Book | CopyStatus, CopyCondition, IssueStatus, ReservationStatus |
| Exams | Schedule, EligibilityCheck, HallTicket, Mark and Result → Exam; Mark → Schedule | ExamType, ExamStatus, HallTicketStatus, ResultStatus |

Admissions applicant, reviewer, verifier, history actor, linked student, course and year columns are scalar IDs awaiting FKs. Fees, Hostel, Library and Exams likewise carry scalar Core IDs without cross-module relations. Several internal references are scalar too, such as Reservation.copyId and HostelAllocation.requestId/previousAllocationId. DB Lead should agree exact FK/index coverage, reverse relations and delete rules, including Admissions queue indexing by course/year and the partial unique indexes noted in Fees, Hostel and Library. `FeeType.OTHER` is present beyond the controlling report list. Keep it pending Fees/DB Lead resolution.

Core already uses Clerk user IDs, academic years/terms, enrollment history and the public Student ID field from Revision 0.3. Admissions already declares the eight statuses, compound application uniqueness, a unique nullable student link and one document per type. The schema alone cannot enforce transition/verification rules, immutable history, configured policy or retry-safe enrollment. Required-document configuration, seat/window policy and durable delivery lack a settled implementation. Core current academic scope must come from enrollment semantics, with historical references retained after corrections.

## Subsequent phases, subject to individual approval

1. **Core and auth wiring.** Agree shared approval and initial migration ownership, protect Core identity, implement idempotent Clerk provisioning, scoped student/academic reads, audit and atomic sequence. Test role, provisioning retries and concurrent counters on an isolated DB.
2. **Applicant drafts and submission.** Create/edit/list/read/submit/withdraw/history under the existing Admissions router, validate ownership, allowed fields, policy and transition concurrency. Coordinate document readiness from phase 3 before exposing end-to-end submission. Test uniqueness and cross-student access.
3. **Private documents.** Approve shared storage and Multer dependency; add authorized upload/retrieval/removal, content/size checks, replacement reset and orphan cleanup. Test failures across storage and DB, access and redaction.
4. **Officer review.** Queue/filter, review, verify, request changes, reject, approve, and transactional history/audit. Test role gates, reason validation and races against document replacement.
5. **Atomic enrollment.** Require Fees and Core contract tests. Use one transaction for locks, approved application recheck, sequence/student/term enrollment, fee demands and ENROLLED/history/audit; retries return existing student. Test rollback on missing fee structure, concurrent requests and retries. Durable event publication depends on an approved outbox contract.
6. **Profile and Portal.** Own-profile reads/patches, audited officer corrections and independently loaded cards through owner exports. Test partial failure, unpublished results exclusion and student scoping.
7. **Approved extensions and release verification.** CSV dry-run/import and verified linkage, promotion and optional summary/notifications integration after owner sign-off. Test duplicate import, historical retention and delivery retry if approved. Replay reviewed migrations locally and exercise end-to-end flows before release.

For each phase use shared envelopes, module-local validation, tests with the existing runner and Supertest where useful, API docs and synthetic request/response samples. Report actual test/lint results, changed files and unresolved dependencies before stopping for the next phase approval.

## Merge strategy and verification

Keep PRs phase-sized. Confirm base with the team, coordinate a single shared-file editor and migration owner, have DB Lead review Core reverse relations and order migrations centrally, and agree service signatures at each owner boundary before wiring consumers. Independent module work can test against explicit doubles, with cross-module integration tests required before release. Avoid duplicate app/auth/Prisma instances or writes through foreign repositories.

On Node 24.22.1/npm 11.19.1, `npm.cmd --prefix backend test` passed 9 foundation tests. These use mock responses and injected auth callbacks. Prisma validation could not run because the Prisma executable was unavailable. No lint script is defined. PDF findings were checked via layout-preserving text extraction; a page renderer was unavailable. No database commands were run.
