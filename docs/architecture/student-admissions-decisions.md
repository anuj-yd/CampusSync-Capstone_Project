# Admissions decision register

Revision 0.3, controlling pages 1–3, governs architecture and resolves conflicting legacy text. The historical R and Q labels below come from appendix §§3.3 and 9. A proposed institutional default still needs policy sign-off.

Confirmed module scope from the report includes applicant access/profile, online applications and documents, officer decisions, enrollment and public Student ID, fee generation by Fees, and role/ownership scoping. Confirmed architectural constraints include Clerk identity, local RBAC, one Core student master, no hard deletion of referenced records, caller transactions and owner services. The revision describes durable event delivery, but ownership and implementation are pending.

| ID | Legacy recommendation | Phase 0 disposition |
| --- | --- | --- |
| R1 | Add draft, changes requested and withdrawn | Incorporated and modeled. Approve exact withdrawal sources and actors where the revised text is broader than the old flow. |
| R2 | One application per applicant/course/year | Incorporated and modeled. Confirm reapplication policy before overriding uniqueness. |
| R3 | Edit forms/documents in draft or changes requested | Retain as compatible workflow detail. |
| R4 | Require mandatory fields and documents at submission | Retain validation; faculty approves matrix. |
| R5 | Approve only with verified required documents | Retain guard and recheck at enrollment. |
| R6 | Applicant-visible reason for rejection/change requests | Incorporated in action payloads. |
| R7 | Enroll approved application in one transaction via Fees | Incorporated. Fees owner must confirm transaction contract. |
| R8 | Store every status change in history | Retain append-only history; model exists. |
| R9 | Student master after enrollment, application frozen as snapshot | Incorporated boundary. |
| R10 | Self-edit contact, address, guardian and photo; staff audit corrections | Incorporated for self edits and officer correction. Confirm Admin correction permission and field list. |
| R11 | Private PDF/JPG/PNG, checked access, 2 MB placeholder | Revision proposes 5 MB, signed access and content checks. Confirm allowlist, size and retention with storage owner. |
| R12 | Warn on matching name/DOB/phone | Legacy recommendation without explicit adoption. If approved, restrict to authorized staff and avoid automatic linkage. |
| R13 | Portal uses only public service functions | Incorporated. |
| R14 | Row-validated CSV import | Revision defines dry-run fields and verified linkage. Confirm import scope, authority and fee side effects. |
| R15 | Admissions developer owns Core and login, lead review | Revision assigns Core ownership to Admissions and delegates sign-in to Clerk. Confirm shared-file approval and tenant ownership. |
| R16 | Applicant self-signup, Admin creates staff | Incorporated with Clerk and server-managed local roles. |

| ID | Legacy question and decision owner | Revision position or remaining decision |
| --- | --- | --- |
| Q1 | Core/login ownership — team and lead | Admissions developer owns Core per revision; confirm review and provisioning responsibilities. |
| Q2 | First payment before enrollment — team and faculty | Approval first, enrollment before payment per revision. Ratify institutional default. |
| Q3 | Seats and application dates — team and faculty | Optional if configured. Decide scope, administrator and capacity concurrency. |
| Q4 | Officer judgment, merit or entrance score — faculty | Officer judgment after verification is the proposed default. |
| Q5 | Required documents by course/category — faculty | Configurable. Confirm matrix and exception authority. |
| Q6 | Reapply after same-year rejection — faculty | No by default. Confirm policy and use existing unique constraint meanwhile. |
| Q7 | Email password reset in v1 — team | Clerk-managed; confirm enabled tenant flows. |
| Q8 | Collect hostel interest — Hostel owner | Optional interest with no allocation side effect. Agree field and sharing. |
| Q9 | Hostel/Library/Exams function names — respective owners | Revision names match stub exports. Confirm result shape, empty state, scope and failure semantics. |
| Q10 | CSV columns — Admission Officer | Revision specifies studentNo, name, courseCode, academicYear, term, category and optional verified email. Confirm format and how missing required Student fields are collected. |
| Q11 | Promotion owner and schedule — team | Create new term enrollment; approve actor, timing and correction rules. |
| Q12 | ID card or profile photo in v1 — team | ID card deferred. Confirm photo requirement independently from profile-edit permission. |

Before shared implementation, obtain approval for the schema/migration and compatibility strategy, Clerk provisioning and signed webhook ownership, Fees transaction and term selection, projection and access rules, outbox producer/consumer ownership, and package/logging decisions. Keep legacy-only proposals such as duplicate warnings and dashboard summaries behind explicit scope decisions.
