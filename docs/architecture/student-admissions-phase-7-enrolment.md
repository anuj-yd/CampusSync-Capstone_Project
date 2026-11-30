# Phase 7 Student Enrolment and Automatic Student ID Generation

Status: PHASE 7 IMPLEMENTED — LIVE ENROLMENT BLOCKED BY FEES DEPENDENCY.

## 1. Implemented API Contract

| Endpoint | Authorization | Preconditions | Response |
| --- | --- | --- | --- |
| `POST /api/admissions/:id/enrol` | `ADMISSION_OFFICER` only (`STUDENT` and `ADMIN` receive `403`) | `If-Match` review version (`412` on stale/missing), `APPROVED` status (or `ENROLLED` for idempotent retry), complete fields, all required documents `VERIFIED` and cleared by malware scanner | `200` `{ success: true, data: { id, status: "ENROLLED", studentNo, demandIds, total, idempotent }, message }` |

- `GET /api/admissions/:id` and `GET /api/admissions/me` / `GET /api/admissions` include public `studentNo` when `ENROLLED`, never exposing internal `Student.id` as a public Student ID.

## 2. Transaction Flow & Sequence Diagram

```mermaid
sequenceDiagram
    participant Officer as ADMISSION_OFFICER (UI)
    participant API as Admissions Controller/Service
    participant Malware as Defender Scanner
    participant Core as Core Service
    participant Fees as Fees Service (tx)
    participant DB as PostgreSQL (Single Tx)

    Officer->>API: POST /api/admissions/:id/enrol (If-Match)
    API->>Malware: Verify cleared document revisions (outside tx)
    API->>DB: BEGIN + SELECT ... FOR UPDATE (admissions)
    API->>Core: createStudentFromAdmission(tx, ...)
    Core->>DB: INSERT/UPSERT id_sequences (atomic)
    Core->>DB: INSERT students + student_enrollments
    API->>Fees: generateDemands(tx, { studentId, courseId, academicYearId, termId, category })
    alt Fees stub or failure
        Fees-->>API: 503 FEES_SERVICE_UNAVAILABLE / Error
        API->>DB: ROLLBACK (no Student, no sequence increment, no event)
    else Fees succeeds
        API->>DB: UPDATE admissions (ENROLLED, studentId) + history + audit_logs
        API->>DB: COMMIT
        API-->>Officer: Publish student.enrolled (post-commit) & 200 OK
    end
```

## 3. Student ID Generation Strategy

- Uses `coreService.nextSequence(tx, { key, count: 1 })`, `studentSequenceKey({ year, courseCode })` (`CS-<YEAR>-<COURSECODE>`), and `formatStudentNo({ year, courseCode, sequence })` (`CS-<YEAR>-<COURSECODE>-<NNNN>`, e.g. `CS-2026-BTECH-0001`).
- Backed by `id_sequences` PostgreSQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING value` inside the caller transaction `tx`.
- Internal integer `Student.id` remains the FK primary key; `Student.studentNo` is immutable and unique.

## 4. Module Ownership Boundaries

- **Core**: Owns `User`, `Course`, `AcademicYear`, `AcademicTerm`, `IdSequence`, `Student`, and `StudentEnrollment` via `coreService.getStudent`, `coreService.getStudentByUserId`, `coreService.getAcademicTerm`, `coreService.resolveEnrollmentContext`, `coreService.createStudentFromAdmission`, and `coreService.nextSequence`.
- **Admissions**: Owns `Admission`, `AdmissionDocument`, `AdmissionStatusHistory`, and `enrol` orchestration.
- **Fees**: Owns `FeeStructure` and `FeeDemand` via `feesService.generateDemands(tx, { studentId, courseId, academicYearId, termId, category })`.

## 5. Fees Integration Contract & Current Blocker

- **Contract**: `feesService.generateDemands(tx, { studentId, courseId, academicYearId, termId, category }) -> Promise<{ demandIds: number[], total: string }>`.
- **Current State**: The Accounts & Fee Management developer confirmed `feesService.generateDemands` is still a Phase 1 skeleton stub. [feesProvider.js](../../backend/src/modules/admissions/integrations/feesProvider.js) catches stub/missing implementations and fails closed with HTTP `503` (`FEES_SERVICE_UNAVAILABLE`).
- **Integration Steps When Accounts Finishes**:
  1. Implement `feesService.generateDemands(tx, payload)` in `backend/src/modules/fees/services/fees.service.js` using `tx` (`FeeStructure` lookup + idempotent `FeeDemand` creation).
  2. Return `{ demandIds, total }` (decimal string) and throw typed `AppError` on missing structures/errors.
  3. No changes are required in Admissions (`createFeesDemandGenerator()` already delegates to `feesService.generateDemands`).

## 6. Error Responses, Idempotency & Concurrency

- `401` unauthenticated, `403` non-`ADMISSION_OFFICER` (`STUDENT`/`ADMIN`), `400` missing verified documents, `409` non-`APPROVED` status / duplicate `Student` / quarantined document / revision mismatch under lock, `412` stale or missing `If-Match`, `503` `FEES_SERVICE_UNAVAILABLE` or malware clearance unavailable.
- Retry of an already `ENROLLED` application with matching `If-Match` returns `{ id, status: "ENROLLED", studentNo, demandIds: [], total: null, idempotent: true }` without duplicate IDs, demands, or events.

## 7. Test Results

- **Injected test-only Fees vs. Live Fees**: Successful end-to-end enrolment was verified using an **injected test-only** `generateDemands` implementation in unit tests and isolated PostgreSQL tests. Live enrolment against the real `feesService` stub cleanly fails closed with `503 FEES_SERVICE_UNAVAILABLE` and rolls back all database changes.
- **Backend unit/module tests** (`npm --prefix backend test`): **51/51 passed** (48 baseline + 3 new tests in `backend/tests/admissions-enrolment.test.js`).
- **Backend HTTP foundation integration** (`node --test backend/tests/http-foundation.integration.js`): **6/6 passed** (**57** backend tests total).
- **Isolated PostgreSQL tests** (`campussync_verify_5856d05f8f60`): `PG_ENROL_FEES_STUB_ROLLBACK: PASS`, `PG_ENROL_SAME_APP_CONCURRENCY: PASS`, `PG_ENROL_MULTI_APP_CONCURRENCY: PASS`.
- **Frontend tests** (`node --test frontend/tests/*.test.js`): **9/9 passed**; `vite build` passed; `prisma validate` passed; `git diff --check` passed.
