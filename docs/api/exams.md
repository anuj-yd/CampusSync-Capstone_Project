# Student examination results API

These endpoints provide the student-facing, read-only published-results flow.
Exam creation, marks entry, and result publication are not implemented here.

Both endpoints require a Clerk bearer token for an active local user with the
`STUDENT` role. The API resolves that user's linked Student profile; clients
must not send a student ID.

## `GET /api/exams/results`

Returns the authenticated student's published results. A result is considered
published only when `ExamResult.publishedAt` is set. If multiple published
versions exist for an exam attempt, the latest published version is returned.

Each result includes its exam, course, term, academic year, attempt number,
published date, total, percentage, grade, and result status.

## `GET /api/exams/results/:resultId`

Returns one report card with the student's profile summary and subject marks
for that result's attempt. The lookup is scoped to the authenticated student
and to published results; an unpublished result or another student's result
returns `404`.

The current schema does not record per-subject maximum or passing marks, so
the report card displays marks obtained without inventing those values.

## Database integration

The Prisma relations added for these reads must be included in the DB Lead's
review and migration before deploying against PostgreSQL. Do not run local
migrations or database resets without DB Lead approval.
