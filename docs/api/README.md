# CampusSync API & Service Contracts

- Response envelope: `{ success: true, data, message }` / `{ success: false, data: null, message, error: { code } }`.
- Pagination: `page=1`, `limit=20` (max `100`), `{ items, page, limit, total }`.
- Cross-module mutations accept caller Prisma `tx` as first parameter.
