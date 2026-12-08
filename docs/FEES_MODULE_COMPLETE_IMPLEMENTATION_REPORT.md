# CampusSync — Accounts & Fee Management Module: Complete Implementation Report

**Project**: CampusSync ERP (`SIH25103`)  
**Branch**: `Accounts_and_Fee_Management`  
**Controlling Specification**: `docs/reference/02_Fees_Revised.pdf` (Revision 0.3, 30 November 2026)  
**Inspection Scope**: Read-only codebase inspection (no source code modified)

---

## 1. Fees Module Overview
The Fees module (`backend/src/modules/fees/`) is the sole financial ledger in the CampusSync modular monolith. Currently, **Fee Structure management** (`POST/GET/PATCH /api/fees/structures`) is implemented end-to-end across schema, repository, validation, service, controller, routes, and mocked unit tests, while **Fee Demand, Payment, Webhook, Receipt, Defaulter, and Eligibility** operations remain at the schema/repository/validation/stub stage.

---

## 2. Folder and File Structure
- `backend/prisma/schema/fees.prisma`
- `backend/src/modules/fees/index.js`
- `backend/src/modules/fees/routes/fees.routes.js`
- `backend/src/modules/fees/controllers/fees.controller.js`
- `backend/src/modules/fees/services/fees.service.js`
- `backend/src/modules/fees/repositories/fees.repository.js`
- `backend/src/modules/fees/validations/fees.validation.js`
- `backend/tests/fees.structures.test.js`

---

## 3. Database Schema Implementation (`backend/prisma/schema/fees.prisma`)
- **Enums**: `FeeType` (8 Rev 0.3 values: `TUITION`, `EXAM`, `PLACEMENT`, `HOSTEL_ROOM`, `HOSTEL_MESS`, `HOSTEL_FINE`, `LIBRARY_FINE`, `EXAM_FINE`), `DemandStatus` (`PENDING`, `PARTIAL`, `PAID`, `CANCELLED`), `PaymentMode` (`ONLINE`, `CASH`, `CHEQUE`, `DD`), `PaymentStatus` (`PENDING`, `PAID`, `FAILED`, `EXPIRED`), `WebhookEventStatus` (`RECEIVED`, `PROCESSING`, `PROCESSED`, `FAILED`), `ReconciliationStatus` (`OPEN`, `RESOLVED`).
- **Models**:
  - `FeeStructure` (`fee_structures`): `id`, `courseId`, `academicYearId`, `termId?`, `category`, `feeType`, `amount` (`Decimal(12,2)`), `mandatory`, `dueDate`, `active`, timestamps. Index: `(courseId, academicYearId, termId)`.
  - `FeeDemand` (`fee_demands`): `id`, `studentId`, `structureId?`, `academicYearId`, `termId?`, `feeType`, `description`, `amount`, `paidAmount`, `dueDate`, `mandatory`, `status`, `refType?`, `refId?`, `createdBy?`, `cancelledAt?`, `cancelReason?`, timestamps. Unique: `(studentId, feeType, refType, refId)`. Indexes: `(studentId)`, `(status, dueDate)`, `(academicYearId, termId)`.
  - `Payment` (`payments`): `id`, `studentId`, `amount`, `unappliedCredit`, `mode`, `status`, `idempotencyKey?` (`@unique`), `razorpayOrderId?` (`@unique`), `razorpayPaymentId?` (`@unique`), `referenceNo?`, `failureReason?`, `recordedBy?`, `expiresAt?`, `paidAt?`, timestamps. Indexes: `(studentId)`, `(status, expiresAt)`.
  - `PaymentAllocation` (`payment_allocations`): `id`, `paymentId`, `demandId`, `amount`. Unique: `(paymentId, demandId)`.
  - `Receipt` (`receipts`): `id`, `paymentId` (`@unique`), `receiptNo` (`@unique`), `pdfPath`, `issuedAt`, `emailedAt?`.
  - `FeeSetting` (`fee_settings`): `key` (`@id`), `value`, `description`.
  - `FeeWebhookEvent` (`fee_webhook_events`): `id`, `eventId` (`@unique`), `eventType`, `razorpayOrderId?`, `razorpayPaymentId?`, `status` (default `RECEIVED`), `lastError?`, `processedAt?`, timestamps. Index: `(status, updatedAt)`.
  - `ReconciliationCase` (`reconciliation_cases`): `id`, `paymentId` (`@unique`), `expectedAmount`, `capturedAmount`, `excessAmount`, `status` (default `OPEN`), `resolutionNote?`, `resolvedBy?`, `resolvedAt?`, timestamps. Index: `(status)`.
- **Missing SQL Constraints (Pending DB Lead Migration)**:
  - Partial unique indexes on `fee_structures` (`WHERE term_id IS NULL` and `WHERE term_id IS NOT NULL`).
  - `CHECK` constraints for `fee_demands` `(ref_type, ref_id)` null-pair and monetary bounds.
- **Cross-Module Dependencies**: Reverse relations in `core.prisma` (`User`, `Student`, `Course`, `AcademicYear`, `AcademicTerm`) are pending DB Lead integration.

---

## 4. Repository Implementation (`fees.repository.js`)
All functions use `getDb(tx)` (`tx ?? getPrismaClient()`) and support optional `tx`:
- `feeStructure`: `create`, `findById`, `list`, `update`, `count` — **Complete**, used by `fees.service.js`.
- `feeDemand`: `create`, `findById`, `listByStudent` — **Partially complete** (missing `findByRef`, `update`, `listDefaulters`, row-locking queries), **not yet used by service**.
- `payment`: `create`, `findById`, `findByIdempotencyKey` — **Partially complete** (missing `findByRazorpayOrderId`, `update`), **not yet used by service**.
- `paymentAllocation`: `create`, `listByPayment` — **Complete**, **not yet used by service**.
- `receipt`: `create`, `findByPaymentId` — **Complete**, **not yet used by service**.
- `feeWebhookEvent`: `findByEventId`, `create` — **Partially complete** (missing atomic claim/status update), **not yet used by service**.
- `reconciliationCase`: `create`, `findByPaymentId` — **Complete**, **not yet used by service**.
- `feeSetting`: `findByKey`, `upsert` — **Complete**, **not yet used by service**.

---

## 5. Validation Implementation (`fees.validation.js`)
- `idParam`, `studentIdParam`: Coerced positive integer params.
- `createStructureBody`, `listStructuresQuery`, `updateStructureBody`: Used by `fees.routes.js`.
- `listMyDemandsQuery`, `createOnlinePaymentBody`, `createCounterPaymentBody`, `createManualDemandBody`, `cancelDemandBody`, `listDefaultersQuery`: Implemented and ready; **not yet wired to routes**.
- `isoDateString` validates `YYYY-MM-DD` and calendar validity; `allocationsArraySchema` rejects duplicate `demandId`s.

---

## 6. Service Implementation — Function by Function (`fees.service.js`)
- `createFeeStructure(data, tx?)`: **Fully implemented** — validates term/year scope, creates `FeeStructure`, calls `coreService.writeAuditLog`.
- `listFeeStructures(filters, tx?)`: **Fully implemented** — paginates and returns `{ items, page, limit, total }`.
- `updateFeeStructure(id, data, tx?)`: **Fully implemented** — validates scope, updates `FeeStructure` only, calls `coreService.writeAuditLog`.
- `createDemand`, `cancelDemand`, `generateDemands`, `getDemandByRef`, `previewFees`, `getBalance`, `getStatement`, `isTypeCleared`, `checkEligibility`: **Stubbed** (throw `"not implemented in Phase 1 skeleton"`).
- Online payment initiation, Razorpay webhook capture/reconciliation, counter payment, receipt PDF, defaulters: **Not implemented**.

---

## 7. Controller Implementation (`fees.controller.js`)
- `health`: Implemented (returns `{ module: 'fees', status: 'skeleton' }`).
- `razorpayWebhook`: Placeholder (returns `{ received: true }`).
- `createStructure`, `listStructures`, `updateStructure`: **Implemented** — pass `actorUserId: req.user.id` (for mutations) and `req.validatedQuery` (for list), return `sendSuccess` (`201`/`200`), forward errors via `next(err)`.

---

## 8. Routes and RBAC (`fees.routes.js`)
- `GET /api/fees/health` → Public → `feesController.health` (**Implemented**).
- `POST /api/fees/structures` → `requireAccountant` → `validateRequest(createStructureBody, 'body')` → `feesController.createStructure` (**Implemented**).
- `GET /api/fees/structures` → `requireFeesAuth` + `requireRole(ACCOUNTANT, ADMIN)` → `validateRequest(listStructuresQuery, 'query')` → `feesController.listStructures` (**Implemented**).
- `PATCH /api/fees/structures/:id` → `requireAccountant` → `validateRequest(idParam, 'params')` + `validateRequest(updateStructureBody, 'body')` → `feesController.updateStructure` (**Implemented**).
- `POST /api/webhooks/razorpay` (mounted in `app.js` with `express.raw`) → `feesController.razorpayWebhook` (**Placeholder**).

---

## 9. API-by-API Status (vs. `02_Fees_Revised.pdf` Rev 0.3)
| Endpoint | Status |
|---|---|
| `POST /api/fees/structures` | **Implemented** |
| `GET /api/fees/structures` | **Implemented** |
| `PATCH /api/fees/structures/:id` | **Implemented** |
| `GET /api/fees/me/demands` | **Not implemented** |
| `GET /api/fees/me/statement` | **Not implemented** |
| `GET /api/fees/students/:studentId/statement` | **Not implemented** |
| `POST /api/fees/payments` | **Not implemented** |
| `GET /api/fees/payments/:id` | **Not implemented** |
| `POST /api/fees/payments/counter` | **Not implemented** |
| `POST /api/fees/demands` | **Not implemented** |
| `PATCH /api/fees/demands/:id/cancel` | **Not implemented** |
| `GET /api/fees/receipts/:id/pdf` | **Not implemented** |
| `GET /api/fees/defaulters` | **Not implemented** |
| `POST /api/webhooks/razorpay` | **Placeholder** |
| `GET /api/fees/summary` | **Not implemented** |

---

## 10. Business Logic Comparison with Revision 0.3
- **Fee type & scope rules**: Implemented in `validateStructureScope` (`fees.service.js`).
- **Amount freezing**: Implemented (`updateFeeStructure` only updates `FeeStructure`).
- **Audit logging**: Implemented for `FeeStructure` create/update via `coreService.writeAuditLog`.
- **Demand generation, duplicate demand prevention, partial payments, allocation reservations, demand cancellation, Razorpay order/webhook signature verification, idempotency, concurrent payment locking, counter payments, receipt PDF generation, defaulter calculation, hostel/exam eligibility, reconciliation**: **Not implemented** (schema & validations exist; service/controller/route logic pending).

---

## 11. Testing Status
- [`backend/tests/fees.structures.test.js`](file:///c:/Users/anush/capstone/CampusSync-Capstone_Project/backend/tests/fees.structures.test.js): **13 unit tests** (validation, RBAC, mocked repository/audit service, controller).
- [`backend/tests/foundation.test.js`](file:///c:/Users/anush/capstone/CampusSync-Capstone_Project/backend/tests/foundation.test.js): **9 unit tests** (response helpers, error/404 handlers, Clerk auth middleware mocks).
- **Real database / HTTP integration tests**: **0** (all DB/audit calls are mocked; `supertest` HTTP tests and PostgreSQL concurrency tests have not been executed).

---

## 12. Database and Migration Status
- `npx prisma validate` passes (`The schemas at prisma\schema are valid 🚀`).
- `backend/prisma/migrations/` contains only `.gitkeep` — **no migrations have been generated or applied**.
- Database integration status: **Not verified** against live PostgreSQL.

---

## 13. Shared Module Dependencies
- **`coreService.writeAuditLog(tx, entry)`**: Implemented in `core.service.js`, called by `fees.service.js`, tested with mocks.
- **`coreService.getUserByClerkId(clerkUserId)`**: Implemented in `core.service.js`, wired into `fees.routes.js`.
- **`coreService.getStudent`, `getStudentByUserId`, `searchStudents`, `listCourses`, `listSubjects`, `getAcademicTerm`, `nextSequence`**: **Stubbed** in `core.service.js`; not yet called by `fees.service.js`.
- **Hostel / Library / Exams / Admissions**: Fees has zero imports from them (correct per dependency DAG).

---

## 14. Completed Implementation
- `fees.prisma` V1 schema (models & enums).
- `fees.validation.js` Zod schemas for all Fees endpoints.
- `fees.repository.js` base CRUD + `feeStructure` `update`/`count`.
- `FeeStructure` APIs (`POST`, `GET`, `PATCH`) end-to-end with Clerk/RBAC wiring and 13 mocked unit tests.

## 15. Partially Completed Implementation
- `fees.repository.js` (missing specialized query/locking methods for demands, payments, webhooks).
- `core.service.js` (`writeAuditLog` and `getUserByClerkId` implemented; `nextSequence` and student/academic lookups stubbed).

## 16. Pending Implementation
- Demand lifecycle (`createDemand`, `cancelDemand`, `generateDemands`, `getDemandByRef`, `previewFees`).
- Student/Accountant read APIs (`me/demands`, `me/statement`, `students/:studentId/statement`, `defaulters`).
- Eligibility & clearance (`isTypeCleared`, `checkEligibility`).
- Online payment reservation, Razorpay order creation, raw-body HMAC webhook processing, stale intent reconciliation, counter payments, and receipt PDF generation.
- DB Lead initial migration + raw SQL constraints.

## 17. Blockers
1. **Core `nextSequence` & `getStudent` stubs**: Needed for receipt numbering (`RCT-YEAR-NNNNNN`) and student/category validation.
2. **DB Lead migration**: Initial migration with `core.prisma` reverse relations and raw SQL partial unique indexes/`CHECK` constraints has not been generated.

## 18. Exact Recommended Next Implementation Task
Implement **Fee Demand & Eligibility Services** (`createDemand`, `cancelDemand`, `generateDemands`, `getDemandByRef`, `previewFees`, `isTypeCleared`, `checkEligibility`) and their corresponding repository queries in `fees.repository.js` and `fees.service.js`.

---

## Implementation Tracker

| No. | Feature | Files | Actual Implementation | Test Status | Final Status |
|---|---|---|---|---|---|
| 1 | Fees Prisma Schema | `backend/prisma/schema/fees.prisma` | All 8 models & 6 enums defined | `prisma validate` passed | **Implemented** (migration pending) |
| 2 | Fees Zod Validations | `fees.validation.js` | All 11 schemas implemented | Tested for `FeeStructure` | **Implemented** |
| 3 | FeeStructure APIs (`POST/GET/PATCH`) | `fees.repository.js`, `fees.service.js`, `fees.controller.js`, `fees.routes.js` | Full CRUD + scope validation + audit + RBAC | 13 mocked unit tests pass | **Implemented** |
| 4 | Demand & Eligibility Services | `fees.service.js`, `fees.repository.js` | Stubbed | Not tested | **Not implemented** |
| 5 | Student/Defaulter Read APIs | `fees.service.js`, `fees.controller.js`, `fees.routes.js` | Not implemented | Not tested | **Not implemented** |
| 6 | Online Payment & Razorpay Webhook | `fees.service.js`, `fees.controller.js`, `fees.routes.js` | Webhook placeholder only | Not tested | **Not implemented** |
| 7 | Counter Payment & Receipt PDF | `fees.service.js`, `fees.controller.js`, `fees.routes.js` | Not implemented | Not tested | **Not implemented** |
