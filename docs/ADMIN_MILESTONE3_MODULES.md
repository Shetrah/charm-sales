# Charm Company Hub — Admin Milestone 3: Department Overview Modules

## Overview

Milestone 3 adds detailed operational visibility across four departments: Production, Finance, Sales, and HR. These views are accessible to administrators only at `/admin/production`, `/admin/finance`, `/admin/sales`, and `/admin/hr`.

Milestones 1 and 2 (framework navigation and executive dashboard) are unchanged.

---

## Implemented Pages

### AdminProductionOverview (`/admin/production`)

**Tabs:** Materials | Batches | Quality | Finished Goods

| Tab | DB Source |
|-----|----------|
| Materials | `production_materials` table + `production_inventory_balances()` RPC |
| Batches | `production_batches` table |
| Quality | `production_quality_checks` table joined with `production_batches` |
| Finished Goods | `logistics_inventory_summary()` RPC |

KPI strip uses `fetchAdminProduction(from, to)` from `lib/adminOverview.ts`.

### AdminFinanceOverview (`/admin/finance`)

**Tabs:** Customer Accounts | Requests & Expenses | Cashbook | Payroll

| Tab | DB Source |
|-----|----------|
| Customer Accounts | `finance_client_account_statements()` RPC + `finance_customer_payment_register()` RPC |
| Requests & Expenses | `finance_register('requests', ...)` + `finance_register('expenditure', ...)` RPCs |
| Cashbook | `finance_register('cashbook', ...)` RPC |
| Payroll | `payroll_slips()` RPC |

KPI strip reuses `fetchAdminFinance(from, to)` and `fetchAdminOutstanding()` from `lib/adminOverview.ts`.

### AdminSalesOverview (`/admin/sales`)

**Tabs:** Performance | Customers | Orders | Field Activity

| Tab | DB Source |
|-----|----------|
| Performance | `monthly_summary()` RPC |
| Customers | `clients` table |
| Orders | `orders` table |
| Field Activity | `visits` table |

KPI strip reuses `fetchAdminSales(from, to)` from `lib/adminOverview.ts`.

### AdminHROverview (`/admin/hr`)

**Tabs:** Directory | Attendance | Payroll

| Tab | DB Source |
|-----|----------|
| Directory | `team_directory` view |
| Attendance | `attendance_report()` RPC |
| Payroll | `payroll_slips()` RPC |

KPI strip reuses `fetchAdminHR()` from `lib/adminOverview.ts`.

---

## Known Pending Modules

### Equipment Management (Production)
No database tables exist for equipment management. The following framework modules remain as honest pending placeholders:
- **Maintenance / Renovation Application** — completed and unfinished register
- **Periodic Maintenance Registration** — completed and unfinished register
- **Procurement of New Equipment** — approval and completed procurement register

These are shown as pending cards in AdminProductionOverview.

### Full-Time / Part-Time Salesperson Distinction (Sales)
The current data model (`users` table, `team_directory` view) uses a `role` field (e.g. `salesperson`) but does not reliably distinguish full-time from part-time salespeople. AdminSalesOverview notes this clearly. This distinction must wait for agreed business mapping.

### Customer Type Classification (Sales)
The DB uses `lifecycle_status` (`active`/`prospective`/`declined`). The framework's Agent/Wholesaler/Store classification is pending a confirmed business mapping. AdminSalesOverview filters by `lifecycle_status` only.

### Employment Contracts (HR)
A dedicated employment contract register is not present. Shown as a pending card in AdminHROverview.

### Administrative Rank (HR)
An HR administrative rank configuration workflow is not implemented. Shown as a pending card in AdminHROverview.

### Monthly Performance Evaluation (HR)
A dedicated monthly HR performance evaluation form is not present in the current source.

### Rewards and Disciplinary Record Retention (HR)
A rewards and punishments record register is not present in the current source.

---

## Attendance Coverage Note

`charm.attendance_report(p_from, p_to, p_user)` covers salesperson field check-ins only (`attendance_days` uses `salesperson_id` FK). It does not cover all employee roles. This limitation is displayed as a disclaimer in AdminHROverview.

---

## Route Registration

All four routes are registered in `src/App.tsx` as admin-only lazy-loaded routes:
- `/admin/production` → `AdminProductionOverview`
- `/admin/finance` → `AdminFinanceOverview`
- `/admin/sales` → `AdminSalesOverview`
- `/admin/hr` → `AdminHROverview`

Non-admin users are redirected to their home route.

---

## Framework Navigation

`src/adminFramework.ts` top-level department roots now carry a `to` field pointing to their overview pages:
- Production → `/admin/production`
- Finance → `/admin/finance`
- Sales → `/admin/sales`
- HR → `/admin/hr`
