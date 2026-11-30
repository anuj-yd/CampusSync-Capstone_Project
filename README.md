# CampusSync — Integrated Student Management ERP

CampusSync is a modular monolith ERP system for B.Tech capstone project **SIH25103**, consolidating Admissions, Student Portal, Accounts & Fees, Hostel, Library, and Examinations on a shared PostgreSQL database.

## Technology Stack

- **Frontend**: React 18 + Vite (JavaScript ES Modules)
- **Backend**: Node.js + Express (JavaScript ES Modules)
- **Database & ORM**: PostgreSQL + Prisma (multi-file schema)
- **Authentication**: Clerk (session JWT verification + locally managed RBAC)
- **Payments**: Razorpay (Test Mode)

## Repository Structure

- `backend/` — Express modular monolith (`core`, `admissions`, `portal`, `fees`, `hostel`, `library`, `exams`), Prisma multi-file schema, shared auth/middleware, and tests.
- `frontend/` — React + Vite application with feature folders mirroring backend modules.
- `docs/reference/` — Controlling Revision 0.3 specifications and reference reports.
- `docs/architecture/` — Architecture notes and DB Lead schema review items.
- `docs/api/` — Shared API and service contract placeholders.

## Current Skeleton Status

Phase 1 foundational skeleton is in place:
- No `npm install` has been executed yet.
- No Prisma migrations have been generated or applied.
- Proposed modules (`dashboard`, `notifications`, `reports`, `outbox`, `scheduler`) are **excluded** pending team approval.

## Pending Setup Decisions

1. Confirm pinned dependency versions and run `npm install` in `backend/` and `frontend/`.
2. Provision local PostgreSQL databases and configure `.env` from `.env.example`.
3. Configure Clerk tenant keys, Razorpay test-mode keys, and private file storage adapter.
4. DB Lead review of Prisma multi-file schema relations and raw SQL partial unique indexes.
