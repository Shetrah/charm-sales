# CHARM HR, Finance & Cashier Reorganization

## Scope and guardrails

This work reorganizes the existing application. It preserves the established role enum, employee/payroll records, financial calculations, payment approval workflow, audit mechanisms, and central approval centre. New behavior is additive and role checks remain enforced by server functions. Existing compatibility helpers are not a substitute for role-specific authorization.

## M1 — Architecture inspection

### Application structure

- `src/App.tsx` owns authenticated route guards. HR routes are limited to HR; Finance routes use the existing finance access rules; cashier routes are role-gated and live under the Finance route tree.
- `src/AdminNavigation.tsx` builds the administrator’s company hierarchy and central approval/audit entry points.
- HR is implemented in `src/HRPortal.tsx` with overview, employee directory, attendance, performance, HR records, contracts, and payroll. HR employee records are backed by `charm.payroll_employees`, linked to system users by the existing synchronization trigger. Admin accounts are intentionally not auto-created as employees. The existing part-time salesperson payroll eligibility guard remains in force.
- Finance is implemented by `src/FinancePortal.tsx`, `src/finance/FinanceRouter.tsx`, and the finance modules. It already contains customer collections and verification, expenses/disbursements, accounts, payroll, reporting, and audit. Payment verification and accounting allocations are performed by existing transactional RPCs.
- Cashier had been routed into shared payroll and receipt pages without a distinct landing/workspace. It now has a dedicated workspace wrapper that reuses the existing collection and payroll flows; it does not create a parallel ledger or payment process.
- Supabase migrations contain the role helpers, RLS, audited RPCs, HR workspace, finance approvals, customer payment register, and central approval integration. The cashier-to-Finance compatibility alias was allowing unrelated Finance reader/operations RPCs, so the new migration preserves HR compatibility but makes `finance_role()` return the cashier role explicitly; cashier collection and payroll disbursement remain explicitly authorized.

### Existing data and workflow boundaries

- Employee data and payroll eligibility remain HR-owned; Finance uses the existing payroll preparation and payment operations.
- A cashier records customer payment evidence as pending. A different authorized Finance/Admin reviewer verifies it. Outstanding balances continue to derive from verified payments through existing finance logic.
- Travel planning remains on the existing itineraries and expenses records. Admin or HR approval creates/approves the linked Finance request; Cashier then releases approved funds through the existing account and ledger posting path.
- Audit events and central approvals already exist and remain the system of record.
- No cash handover table, submission, or reconciliation workflow exists in the inspected schema. The cashier workspace therefore does not claim or fabricate a handover feature.

### Findings and risks addressed

- The existing shared cashier payment register returned all staff submissions. Cashier history now uses an additive RPC scoped to the current cashier’s own submissions; Finance retains its existing review register.
- The payroll slips RPC returned salary components and account/payment metadata to cashier through legacy finance role mapping. Cashier payroll output is now limited to identity, period, net pay, and payment status; detailed payroll history is Finance/HR/Admin only.
- Shared finance metadata contained broad account/payee fields. Cashier metadata is now limited to active account ID, display name, and method, with no balances, payees, or staff directory.
- Legacy `finance_reader()` policies treat cashier as Finance for compatibility, including direct table reads. The new migration adds restrictive cashier-only RLS policies across finance tables, payroll records, customer/order/payment reads, and employee directory access while retaining access to the cashier’s own profile and notifications. Cashiers use the existing scoped security-definer RPCs for collection and payroll tasks. Existing policies for other roles remain unchanged.

## Milestone status

| Milestone | Status | Notes |
| --- | --- | --- |
| M1 Architecture inspection | Complete | Findings documented above before structural changes. |
| M2 Role and permission boundaries | Complete | Cashier payroll, metadata, own-payment history, profile access, payment proof, direct table access, and Finance reader/operator RPCs are explicitly scoped. The role enum and HR compatibility mapping are preserved; cashier collection and payroll disbursement remain explicit exceptions. |
| M3 HR workspace | Existing capability retained | HR directory, attendance, performance, records, contracts, and payroll already exist. Recruitment, leave, training, disciplinary, and employee relations are not present as complete workflows and are not represented as implemented. |
| M4 Finance workspace | Existing capability retained | Existing collection verification, payables, accounts, payroll and audit flows are reused; calculations and payment RPC logic are unchanged. |
| M5 Cashier workspace | Implemented, with handover dependency | Dedicated dashboard/navigation wrapper, collection reuse, own-payment register, verified receipt printing, and restricted payroll disbursement view. A genuine cash handover workflow requires a reviewed schema and Finance reconciliation design. |
| M6 Cross-department workflow | Existing integration retained | Employee synchronization, payment verification, HR/Admin travel approvals, cashier disbursement and audit integration use canonical records. |
| M7 Verification | Pending | Requires database migration application plus available project build/type checks. |

## Workspace and permission map

| Role | Workspace/navigation | Data and actions |
| --- | --- | --- |
| Administrator | Executive dashboard, administration, Finance and central approvals | Existing system-wide visibility, user/role management, approvals and audit access. |
| HR | HR overview, directory, attendance, performance, HR records, contracts and payroll | HR-owned employee and employment records through existing HR guards and RPCs. HR compatibility with legacy Finance remains for existing HR operations. |
| Finance officer | Finance dashboard, receivables, payables, accounts, payroll, reports and audit | Existing Finance verification, financial records and approvals. Calculations and posting RPCs are unchanged. |
| Cashier | Dedicated overview, receive payment, payment register, travel releases and payroll disbursements | Can submit customer payments, read only their own payment register, release approved itinerary-linked travel amounts through Finance accounts, print receipts after independent verification, and pay permitted payroll slips. Cannot approve travel or customer payments or directly read Finance tables. |
| Salesperson | Sales workspace and personal request routes | Existing sales and own-request permissions. |

## Workflow connections

1. HR continues to maintain the canonical employee record in `payroll_employees`; the existing user synchronization keeps linked staff in step without creating a second employee entry.
2. Cashier selects an issued invoice and records a payment using `finance_record_invoice_payment`. It remains pending and existing Finance/Admin verification determines when it affects the balance.
3. Finance verifies the payment through the existing audited review RPC. The cashier can then print the verified receipt for their own submission.
4. HR and Finance continue to use the existing payroll preparation and approval history. Cashier sees only the minimum payroll disbursement projection and uses the existing audited payroll payment RPC.
5. For travel, the salesperson submits a travel expense request linked to the selected itinerary and includes route and amount details. The request remains pending until Admin or HR approves, returns, or rejects it.
6. Approval creates or reuses the linked Finance expense request and commits it against the configured Travel budget. If the budget is missing or exceeded, approval rolls back so no partially approved state is left behind.
7. Cashier sees approved itinerary-linked requests in Travel cash releases, selects the company account, confirms the actual release with a reference and date, and records the disbursement. The existing finance_disburse operation writes the disbursement, ledger/cashbook movement, status, audit event and notification. Partial payments remain available; fully paid requests stay visible as closed history.
8. The same trip, itinerary and employee identity remain linked across Field Travel, Finance and Cashier. The employee number is read from the employment record; no second travel request or payment record is created.
9. Existing non-travel Finance requests and approvals remain in the central approval system.

## Role and database changes

- No role enum, employee table, payment ledger, or payroll calculation was replaced.
- `finance_role()` retains HR's historical Finance compatibility while returning `cashier` explicitly. Finance reader/operator helpers now exclude cashier; cashier payment entry and payroll disbursement are individually allowed.
- A restrictive cashier-only RLS policy is applied to direct reads of Finance tables, payroll tables, clients, orders, payments, and employee rows. A cashier can still read their own profile and own notifications.
- Payment proof access for cashiers is limited to their own submitted payments.
- RPC projections limit payroll metadata and cashier history. No cashier payment approval, payment deletion, or financial edit operation was added.

## Files changed

- `src/CashierWorkspace.tsx`, `src/cashier-workspace.css`
- `src/finance/FinanceRouter.tsx`, `src/FinancePortal.tsx`, `src/FieldTravel.tsx`, `src/Payroll.tsx`, `src/financeWords.ts`
- `src/Team.tsx` and `src/lib/data.ts` now submit and retain the staff employment type when changing roles; self-role edits are disabled in the form.
- `supabase/migrations/202612070001_field_travel_employment_identity.sql`, `supabase/migrations/202612070003_cashier_payroll_scope.sql`, `supabase/migrations/202612070004_admin_staff_role_update.sql`, `supabase/migrations/202612070005_hr_approved_travel_cashier_release.sql`
- `CHARM_HR_FINANCE_CASHIER_REORGANIZATION.md`

## Changes in this implementation

- `src/CashierWorkspace.tsx` and `src/cashier-workspace.css` provide a dedicated cashier entry point while reusing current operations.
- `src/finance/FinanceRouter.tsx` routes existing cashier links through that workspace.
- `src/FinancePortal.tsx` uses the cashier-only own-payment register.
- `src/Payroll.tsx` hides salary components and payslip detail/export controls in cashier mode.
- `supabase/migrations/202612070003_cashier_payroll_scope.sql` limits cashier RPC projections and adds the own-payment register without changing payment calculation or verification behavior.

## Deployment and operational notes

Apply the new migration before deploying the frontend that calls `finance_cashier_payment_register`. Review database function grants and RLS in the target Supabase project. The changes do not migrate or rewrite existing employee, payment, payroll, or financial records.
