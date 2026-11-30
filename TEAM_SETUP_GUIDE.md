# CampusSync — Developer Setup & Team Contribution Guide

**Project:** CampusSync ERP  
**Architecture:** Modular Monolith  
**Backend:** Node.js + Express.js  
**Frontend:** React + Vite  
**Database:** PostgreSQL  
**ORM:** Prisma  
**Authentication:** Clerk  
**Payment Gateway:** Razorpay (Test Mode)

---

# 1. Introduction

CampusSync is a college ERP system developed using a modular monolith architecture.

The project is divided into independent functional modules so that multiple developers can work simultaneously without unnecessarily interfering with each other's code.

## Project Modules

| Module | Responsibility |
|---|---|
| Core | Users, students, courses, departments and academic data |
| Admissions | Student admission and admission documents |
| Portal | Student-facing consolidated portal |
| Fees | Fee demands, payments, receipts and balances |
| Hostel | Hostel rooms, beds and allocations |
| Library | Books, copies, issue, return and reservations |
| Exams | Examination schedules, eligibility, marks and results |

Each developer must work primarily within their assigned module.

---

# 2. Prerequisites

Install the following software before starting.

| Software | Required version |
|---|---|
| Node.js | 24.10.0 (team standard) |
| npm | 11.6.1 (team standard) |
| Git | Installed and configured |
| PostgreSQL | Compatible local installation |
| VS Code / Antigravity | Latest available stable version |
| Postman | Recommended for API testing |

Verify installations:

```bash
node -v
npm -v
git --version
```

Expected Node and npm versions:

```text
v24.10.0
11.6.1
```

Each developer should have their own local PostgreSQL database. Do not share database credentials.

---

# 3. Clone the Repository

Open a terminal and navigate to your preferred working directory.

Clone the GitHub repository:

```bash
git clone <GITHUB_REPOSITORY_URL>
```

Enter the project directory:

```bash
cd CampusSync-Capstone_Project
```

The repository URL will be shared by the project lead.

---

# 4. Understand the Project Structure

The repository has two main applications: backend and frontend.

```text
CampusSync-Capstone_Project/
│
├── backend/
│   ├── prisma/
│   │   ├── schema/
│   │   │   ├── core.prisma
│   │   │   ├── admissions.prisma
│   │   │   ├── fees.prisma
│   │   │   ├── hostel.prisma
│   │   │   ├── library.prisma
│   │   │   └── exams.prisma
│   │   │
│   │   └── migrations/
│   │
│   ├── src/
│   │   ├── common/
│   │   ├── config/
│   │   ├── infrastructure/
│   │   └── modules/
│   │
│   ├── tests/
│   ├── package.json
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── routes/
│   │   └── services/
│   │
│   ├── package.json
│   └── .env.example
│
├── docs/
├── .gitignore
└── README.md
```

### Backend module structure

Each module follows this structure:

```text
modules/
└── fees/
    ├── routes/
    ├── controllers/
    ├── services/
    ├── repositories/
    ├── validations/
    └── index.js
```

Responsibilities:

- **Routes:** Define API endpoints.
- **Controllers:** Handle HTTP requests and responses.
- **Services:** Contain business logic.
- **Repositories:** Handle database queries.
- **Validations:** Validate incoming data.
- **index.js:** Expose approved public module services.

---

# 5. Backend Setup

Open a terminal in the project root.

Navigate to the backend:

```bash
cd backend
```

Install dependencies:

```bash
npm install
```

This installs the packages listed in `backend/package.json`.

Important packages:

| Package | Purpose |
|---|---|
| express | Backend API framework |
| prisma | Database ORM and schema tools |
| @prisma/client | Database query client |
| @clerk/express | Authentication |
| zod | Data validation |
| razorpay | Payment integration |
| cors | Cross-origin communication |
| helmet | HTTP security headers |
| morgan | HTTP request logging |
| nodemon | Automatic server restart |
| supertest | API testing |

Verify installation:

```bash
npm ls --depth=0
```

Do not manually change dependency versions without discussing them with the project lead.

---

# 6. Backend Environment Configuration

Inside the backend folder, create a `.env` file by copying `.env.example`.

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

The `.env` file contains local configuration.

Variables include:

```env
PORT=5000
NODE_ENV=development

DATABASE_URL="postgresql://USERNAME:PASSWORD@localhost:5432/campussync?schema=public"

CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
CLERK_WEBHOOK_SECRET=

RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

STORAGE_DRIVER=local
PRIVATE_STORAGE_PATH=./private-storage
```

Replace placeholders with your own local configuration and credentials where applicable.

Important:

- Never commit `.env`.
- Never share secret keys in GitHub.
- Never put private credentials in source code.
- Clerk and Razorpay credentials must be obtained through the project lead's approved setup process.
- Use Razorpay test credentials during development.

**Note:** Some integrations may not be required to begin working on a module. Do not block module development waiting for production credentials.

---

# 7. Frontend Setup

Open a second terminal.

Navigate to the frontend:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Verify:

```bash
npm ls --depth=0
```

Create the frontend environment file:

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configure:

```env
VITE_API_BASE_URL=http://localhost:5000/api
VITE_CLERK_PUBLISHABLE_KEY=
VITE_RAZORPAY_KEY_ID=
```

Only public frontend configuration should use the `VITE_` prefix. Never put private keys or secrets in frontend environment variables.

---

# 8. PostgreSQL Setup

Each developer should use an independent local PostgreSQL database.

Example database name:

```text
campussync_dev
```

Create the database using pgAdmin or PostgreSQL tools.

Example SQL:

```sql
CREATE DATABASE campussync_dev;
```

Update your backend `.env`:

```env
DATABASE_URL="postgresql://USERNAME:PASSWORD@localhost:5432/campussync_dev?schema=public"
```

### Important database rules

1. Do not use another developer's local database.
2. Do not independently create or modify shared Prisma models.
3. Do not run `prisma migrate dev`, `db push`, reset or seed commands without DB Lead approval.
4. Database migrations must be reviewed and coordinated centrally.
5. Do not manually change shared database structures without communicating with the DB Lead.

The initial schema is a foundation and may require approval before database initialization.

---

# 9. Git Workflow

We use a branch-based Git workflow to avoid conflicts.

## Main branches

| Branch | Purpose |
|---|---|
| main | Stable project version |
| develop | Integration branch |
| feature/* | Individual developer work |

## Step 1: Clone and switch to develop

After cloning:

```bash
git checkout develop
git pull origin develop
```

If the `develop` branch has not yet been published, the project lead will create and push it first.

## Step 2: Create your feature branch

Examples:

```bash
git checkout -b feature/fees
```

Other examples:

```text
feature/admissions
feature/hostel
feature/library
feature/exams
feature/portal
```

Always create your feature branch from the latest `develop`.

## Step 3: Work only within your assigned module

Example for Fees:

```text
backend/src/modules/fees/
frontend/src/features/fees/
```

Avoid editing shared files such as:

- backend/src/app.js
- backend/src/server.js
- backend/src/common/
- backend/prisma/schema/core.prisma
- frontend/src/App.jsx
- frontend/src/main.jsx
- frontend/src/routes/

Coordinate with the relevant owner before changing shared files.

## Step 4: Commit your work

```bash
git add .
git commit -m "feat(fees): add fee module foundation"
```

## Step 5: Push your branch

```bash
git push -u origin feature/fees
```

## Step 6: Create a Pull Request

Create a Pull Request from:

```text
feature/fees → develop
```

Wait for review and approval before merging.

Never directly push feature work to `main`.

---

# 10. Module Ownership

| Module | Assigned developer |
|---|---|
| Core + Admissions + Portal | Admissions developer |
| Fees | Fees developer |
| Hostel | Sameer Srivastava |
| Library | Aakash Mishra |
| Exams | Assigned Exams developer |
| Shared integration | Backend / Shared Lead |

Each developer is responsible for:

- Understanding their module's documentation.
- Implementing their module's business logic.
- Following the agreed API contracts.
- Writing validations and tests.
- Keeping their feature branch updated.
- Creating reviewed Pull Requests.

---

# 11. Module Communication Rules

CampusSync uses a modular monolith architecture.

Modules share one application and one PostgreSQL database, but must respect module ownership.

Rules:

1. A module must not directly modify another module's tables.
2. Cross-module communication should use approved public service exports through `index.js`.
3. Do not import another module's internal repositories.
4. Cross-module database writes must follow the agreed transaction contract.
5. Shared authentication, error handling and response formats must remain consistent.
6. Coordinate changes to common contracts before implementation.

Example:

A Hostel service should not directly update Fee tables.

Instead, it should use an approved Fees public service.

---

# 12. API and Coding Conventions

Use the following conventions:

| Area | Convention |
|---|---|
| Backend language | JavaScript ES Modules |
| Database | PostgreSQL |
| ORM | Prisma |
| Database naming | snake_case |
| API naming | camelCase |
| Enum values | UPPER_SNAKE_CASE |
| API prefix | /api |
| Money values | Decimal serialized as string |
| Database timestamps | UTC |
| Business dates | Asia/Kolkata |

### Standard success response

```json
{
  "success": true,
  "data": {},
  "message": "Operation successful"
}
```

### Standard error response

```json
{
  "success": false,
  "data": null,
  "message": "Something went wrong",
  "error": {
    "code": "ERROR_CODE"
  }
}
```

Use consistent HTTP status codes and validation rules.

---

# 13. Running the Applications

After dependencies and environment files are configured, the backend can be started with:

```bash
cd backend
npm run dev
```

The intended backend port is:

```text
http://localhost:5000
```

The frontend can be started in a separate terminal:

```bash
cd frontend
npm run dev
```

The Vite development server uses:

```text
http://localhost:5173
```

Database-dependent functionality will become available after the shared Prisma schema and migration process are approved and configured.

---

# 14. Testing

Backend tests:

```bash
cd backend
npm test
```

Run tests before pushing changes.

Developers should add tests for:

- API endpoints
- Input validation
- Business logic
- Error scenarios
- Authorization and access control
- Database operations, once database setup is approved

---

# 15. Common Mistakes to Avoid

1. Do not commit `.env` files.
2. Do not commit `node_modules`.
3. Do not push directly to `main`.
4. Do not modify another module's internal code.
5. Do not create independent duplicate API contracts.
6. Do not change shared Prisma models without approval.
7. Do not run migrations without DB Lead approval.
8. Do not expose Clerk or Razorpay secret keys.
9. Do not merge unreviewed code into `develop`.
10. Always pull the latest `develop` before starting new feature work.

---

# 16. Developer Onboarding Checklist

Before beginning feature development, every developer should complete:

- [ ] Install Node.js and npm.
- [ ] Install and configure Git.
- [ ] Clone the CampusSync repository.
- [ ] Switch to the `develop` branch.
- [ ] Understand the project folder structure.
- [ ] Install backend dependencies.
- [ ] Install frontend dependencies.
- [ ] Create local `.env` files.
- [ ] Configure local PostgreSQL database.
- [ ] Read the documentation for the assigned module.
- [ ] Confirm API contracts and module ownership.
- [ ] Create a feature branch.
- [ ] Confirm shared database setup with the DB Lead.

---

# 17. Team Communication

Before implementing a feature:

1. Discuss the requirement with the assigned module owner.
2. Confirm request and response formats.
3. Confirm database ownership and dependencies.
4. Identify any shared-file changes.
5. Communicate integration requirements with the Backend Lead.
6. Start implementation only after dependencies and contracts are clear.

**The objective is independent module development with controlled integration, consistent coding standards and minimal merge conflicts.**

---

**CampusSync Development Team**  
*Build independently. Integrate consistently.*