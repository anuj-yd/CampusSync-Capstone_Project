# Exams module

## Purpose

The Exams module is intended to manage examination setup, schedules, student
eligibility, hall tickets, marks, result processing, publication, and student
report cards. The current implementation is a partial vertical slice: students
can securely view results that have already been published. The staff
workflows listed below are represented by schema fields or enums, but their
routes, screens, and business logic are not implemented yet.

## Feature status

| Feature | Schema support | Application status |
| --- | --- | --- |
| Exam setup | `Exam` stores name, course, year, term, type, status, and creator | Create/edit screens and APIs are not implemented |
| Subject schedule | `ExamSchedule` stores subject, venue, start/end time, and schedule version | Schedule management is not implemented |
| Eligibility | `ExamEligibilityCheck` stores a student's decision, reason, time, and checker | Eligibility rules and checks are not implemented |
| Hall tickets | `HallTicket` stores ticket number, schedule version, file path, issue time, and status | Issuing, downloading, and revoking tickets are not implemented |
| Marks entry | `ExamMark` stores marks or absence, attempt, version, and entering user | Staff entry, validation, editing, and submission are not implemented |
| Result processing | `ExamResult` stores totals, percentage, grade, status, and result version | Calculation and approval workflow are not implemented |
| Result publication | `ExamResult.publishedAt` records when a result becomes visible | Staff publishing controls are not implemented; student reads filter on this field |
| Student report card | Published result and subject marks are read from the Exams data | Implemented at `/portal/exams` and `/portal/exams/results/:resultId` |

`ExamStatus` defines `DRAFT`, `SCHEDULED`, `MARKS_ENTRY`, `PROCESSED`,
`PUBLISHED`, and `CANCELLED`. These are available status values only; transition
rules are not enforced by the current application. In particular, student
visibility is determined by `ExamResult.publishedAt`, not by `Exam.status`.

## Remaining work / roadmap

The following items are planned work, not implemented features. Suggested API
names below are illustrative and must be agreed with the team before coding.

### 1. Confirm eligibility rules and permissions

- Confirm the attendance minimum and the date range/term used for the check.
  A 75% threshold was discussed as a possible value, not approved policy.
- Decide what “fee cleared” means (for example, exam fee only or all overdue
  installments), the check date, and how disputes or waivers are handled.
- Confirm which enrollment statuses are eligible and how approved leave,
  attendance corrections, transfers, and late admissions affect a decision.
- The current `Role` enum includes `ADMIN`, `EXAM_CELL`, and `STUDENT` (among
  other system roles), but no separate `TEACHER`, `PRINCIPAL`, or `PARENT`
  role. Agree the permission mapping before adding endpoints; do not assume a
  role that the schema does not define.

### 2. Implement eligibility checks

- Use the approved exam roster and academic period to calculate each student's
  attendance using the Attendance module's public contract.
- If fee clearance is approved as a rule, ask the Fees module's public service
  for the student's status; do not read another module's internal repository.
- Persist a per-exam, per-student decision with its reason, check time,
  checker, and enough input/policy information to explain or reproduce it.
- Define when checks run again after an attendance or fee correction, and how
  an authorized staff member records an override and its reason.
- Add staff endpoints/UI to run and review checks, plus an authenticated
  student endpoint/UI that exposes only that student's status and reason.

### 3. Add hall-ticket lifecycle

- Issue a ticket only for a student who passes the approved eligibility policy.
- Tie each ticket to the exam's schedule version; define revoke/reissue rules
  when the timetable changes.
- Store documents in private storage and authorize every download.
- Add staff issue/revoke actions and a student-facing ticket view/download.

### 4. Complete exam operations and results

- Add staff APIs/screens for creating exams, configuring subjects and
  schedules, and enforcing valid status transitions.
- Add assigned-staff marks entry, absent handling, maximum/pass-mark
  validation, bulk entry, submission, and audited corrections.
- Implement result calculation, approval, and publication as a controlled,
  auditable workflow. Define grading and result-version rules before exposing
  the result to students.
- Add notifications for schedule, eligibility/hall-ticket status, and result
  publication where approved by the team.

### 5. Integrate and verify

- Get DB Lead approval for cross-module relations, migrations, and any new
  eligibility or ticket fields before changing the shared database.
- Add tests for role/ownership checks, attendance threshold boundaries, fee
  status rules, rechecks, overrides, timetable-version changes, and unpublished
  result privacy.
- Verify staff and student/parent screens against the agreed permission
  matrix. Parent access requires an approved parent-role/link contract.

## Intended end-to-end dataflow

The following describes the planned lifecycle. Steps 1–6 need staff APIs,
screens, validation, and an approved permission matrix before they are usable.
Step 7 is the part currently implemented.

```text
Exam staff
  -> create exam (DRAFT), assign course / academic year / term / type
  -> add subject schedules, venue, times (schedule version)
  -> record each student's eligibility decision and reason
  -> issue hall tickets for eligible students and the current schedule version
  -> enter marks or absence per student / subject / attempt
  -> process totals, percentage, grade, and result status
  -> approve and publish a result version (set publishedAt)

Student
  -> sign in with Clerk
  -> open Examination & Results
  -> backend resolves the active local User and linked Student profile
  -> list only that student's published result versions
  -> open a report card; backend checks ownership and publication again
  -> display subject marks for the result's matching attempt
```

### Intended operational ownership

The schema records actors through `Exam.createdBy`, eligibility
`checkedBy`, and marks `enteredBy`. The current shared `Role` enum contains
`ADMIN`, `EXAM_CELL`, and `STUDENT` (among other system roles), but the Exams
module does not yet enforce a staff permission matrix. It has no separate
`PRINCIPAL` or `TEACHER` role. Confirm who may create exams, enter marks,
approve, and publish with the project leads before implementing those write
flows; do not infer those permissions from the schema alone.

## Implemented student flow

### Frontend

- `frontend/src/features/exams/StudentResultsPage.jsx` shows the signed-in
  student's published results and links each result to its report card.
- `frontend/src/features/exams/StudentReportCardPage.jsx` displays exam,
  student, subject-mark, total, percentage, grade, and result-status details.
- `frontend/src/routes/AppRoutes.jsx` protects both routes using Clerk.
- `frontend/src/features/exams/examsApi.js` gets a Clerk token and sends it as
  a bearer token to the API.

### Backend endpoints

Both endpoints use the standard `{ success, data, message }` success envelope.

| Method and path | Behavior |
| --- | --- |
| `GET /api/exams/results` | Lists the authenticated student's latest published version per exam attempt |
| `GET /api/exams/results/:resultId` | Returns one published report card and its subject marks |

The router verifies the Clerk token, resolves an active local user, and
requires the local `STUDENT` role. It resolves the student's profile through
the public Core service; clients do not provide a student ID. The detail
lookup filters by result ID, resolved student ID, and non-null `publishedAt`.
Unpublished or another student's result returns `404`.

For marks, the detail query uses the result's `examId`, `studentId`, and
`attemptNo`, so marks from a different student or attempt are not mixed into
the report. The API returns marks obtained and absence status. The current
schema has no per-subject maximum or passing-mark fields, so the UI does not
invent or display those values.

## Data model

The Prisma models are in `backend/prisma/schema/exams.prisma`; shared Core
relations are in `backend/prisma/schema/core.prisma`.

- `Exam` belongs to a course, academic year, term, and creator.
- `ExamSchedule` belongs to an exam and subject; marks refer to a schedule.
- Eligibility checks and hall tickets associate an exam with a student.
- `ExamMark` records one student's subject mark for an exam attempt.
- `ExamResult` stores the calculated result and optional publication time.
- Published-result reads use Core's `Student.userId` link to map the signed-in
  local user to their student profile.

These are schema relations, not evidence that corresponding database tables or
migrations already exist. Have the DB Lead review and migrate the shared
relations before deploying against PostgreSQL. Do not run database migrations,
resets, or seeds without DB Lead approval.

## Local validation

From `backend/`:

```bash
npm test
npx prisma validate --schema prisma/schema
```

From `frontend/`:

```bash
npm run build
```
