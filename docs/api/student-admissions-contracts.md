# Student Portal and Admissions contract inventory

## Checked-in surface

The shared app mounts Core, Admissions, Portal, Fees, Hostel, Library and Exams at their respective `/api/<module>` prefixes. Each except Core exposes a module health endpoint. Core has the `/me` placeholder. App exposes service/database health and the raw-body Razorpay webhook entry point. The cross-module public service signatures below are stubs that throw. Admissions and Portal export empty service objects. Notifications and Dashboard have no mounted routes or service exports.

| Owner | Public service surface and planned consumption |
| --- | --- |
| Core | `getStudent(id,tx?)`, `getStudentByUserId(userId,tx?)`, `searchStudents(filters)`, `listCourses()`, `listSubjects(filters)`, `getAcademicTerm(id)`, `writeAuditLog(tx,entry)`, `nextSequence(tx,{key,count}) → {start,end}`. Enrollment also needs an approved Core write function accepting caller tx. |
| Fees | `generateDemands(tx,{studentId,courseId,academicYearId,termId,category}) → {demandIds,total}`, `previewFees({courseId,academicYearId,termId,category})`, `getBalance(studentId)`, `getStatement(studentId)`. Other exported stubs are `createDemand(tx,payload)`, `cancelDemand(tx,payload)`, `getDemandByRef(params,tx?)`, `isTypeCleared(studentId,type,scope?,tx?)`, `checkEligibility(studentId,purpose,scope,tx?)`. The latter contracts support owner workflows and are outside direct Admissions writes. |
| Hostel | `getAllocation(studentId)` for the student's allocation card. |
| Library | `getIssuedBooks(studentId)` for the student card; `getNoDuesStatus(studentId)` also exported. |
| Exams | `getUpcomingExams(studentId)`, `getResults(studentId)`, with only published results for Portal. |
| Notifications | Provisional ID-only names `admission.submitted`, `admission.status_changed`, `student.enrolled`, `student.profile_updated`. Agree event schema, deduplication, retry, retention and ownership. Schedule external delivery after commit via a durable outbox once approved. |

## Identifiers and interoperability

- `Student.id` is the internal integer referenced by database FKs and existing service parameters named `studentId`. `studentNo` is the immutable public string, e.g. `CS-2026-BTECH-0042`. The legacy enrollment response says `studentId` for the displayed identifier, and `/api/students/:id` leaves scope ambiguous. Use explicit `studentNo` for display/public lookup and integer `id` or documented `studentId` for internal contracts. Approve external DTO and lookup paths before freezing, and avoid overloading a field with both types.
- Keep local `User.id` distinct from Clerk's external `clerkUserId`. Resolve self-service users and students through the authenticated session. A STUDENT-role applicant may have no Student row. Imports link only after verified identity and officer approval.
- Use integer `academicYearId` and `termId` in service contracts. Resolve the initial term and current enrollment by approved policy. Keep past enrollments intact on course correction. Core's proposed read projection includes id, userId, studentNo, name, courseId, courseCode, status, gender, academicYearId and termId. Apply endpoint-specific allowlists.
- All cross-module writes take the caller transaction first through public exports. Money is serialized as decimal strings and Razorpay receives integer paise. Confirm Fees idempotency keys, fee structure availability and lock order. Portal should isolate unavailable cards and distinguish them from successful empty results.

## Proposed HTTP surface

Preserve mounted routers and envelope conventions. Use `GET /api/core/me` for identity. Clerk owns registration, login and password reset. Admissions under `/api/admissions` covers create/list/own detail/edit, documents and authorization-checked retrieval, submit/withdraw/history, officer queue, start review, verify, approve/reject/request-changes and enroll. Confirm protected download route, exact review action naming, and role permissions. Profile endpoints and student search/correction keep legacy routes subject to the Core routing decision. Portal uses `GET /api/portal/me/overview` for the student's scoped profile and independent module cards. Track CSV import and admission summary as approval-gated endpoints.

Existing success envelope is `{success:true,data,message}`; failure is `{success:false,data:null,message,error:{code}}`. Use 400 malformed, 401 unauthenticated, 403 unauthorized, 404 missing, 409 state conflict, 422 policy validation, 429 throttled and 503 unavailable. Lists use page 1, limit 20, max 100, stable sorting and `{items,page,limit,total}`.

Illustrative future request: `POST /api/admissions` with `{"courseId":12,"academicYearId":3}`. Illustrative success: `{"success":true,"data":{"id":27,"status":"DRAFT"},"message":"Application created"}`. These examples describe planned behavior and are not callable contracts today.

## Phase 7 Fees integration contract (`feesService.generateDemands`)

- **Transaction-aware signature**: `feesService.generateDemands(tx, { studentId, courseId, academicYearId, termId, category }) -> Promise<{ demandIds: number[], total: string }>`.
- **Required inputs & Student fields**: `studentId` (internal `Student.id` integer), `courseId` (integer matching `Course.id`), `academicYearId` (integer matching `AcademicYear.id`), `termId` (integer or `null` matching `AcademicTerm.id` / `FeeStructure.termId`), and `category` (string matching `Student.category` and `FeeStructure.category`).
- **Demand generation rules**: Inside `tx`, look up `active: true` `FeeStructure` rows for `(courseId, academicYearId, termId, category)`. Create `FeeDemand` rows with `status: 'PENDING'`, `paidAmount: 0`, `amount`, `dueDate`, `mandatory`, `feeType`, `structureId`, and enrollment reference (`refType`, `refId`). Return `{ demandIds, total }` where `total` is a decimal string.
- **Idempotency contract**: Enforce uniqueness/lookup by `(studentId, structureId, academicYearId, termId)` (or `(refType, refId)`) so retries do not duplicate `FeeDemand` records.
- **Transaction rollback behavior**: All reads/writes must use the caller's Prisma `tx`. Any error in `generateDemands` or subsequent enrollment steps must roll back `IdSequence`, `Student`, `StudentEnrollment`, `Admission`, and `FeeDemand` together.
- **Error handling**: Missing active `FeeStructure` configuration or invalid parameters must throw a typed `AppError` (`422`/`503`), failing closed without partial writes.
