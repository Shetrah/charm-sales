# Admin Milestone 5 — Modules Documentation

## Overview

Milestone 5 adds four new admin pages, a database migration extending order approval permissions, targeted changes to the approval workflow library, and removal of the view-only order banner.

---

## 1. New Pages

### AdminExecutiveReports — `/admin/reports`

A tabbed reporting page with four department tabs.

**Finance tab** sub-tabs: Sales Report, Collections, Customer Balances, Expenses, Cashbook, Payroll.
**Production tab** sub-tabs: Output, Materials, Quality, Finished Goods.
**Sales tab** sub-tabs: Summary, Customers, Orders, Field Activity.
**HR tab** sub-tabs: Directory, Attendance, Payroll.

Each sub-tab has an Export CSV button that downloads the displayed data using `csvCell` from `lib/exportCells.ts`. Period selection uses `periodPresets` from `lib/adminOverview.ts`, defaulting to This Month. Query keys include `[scope, 'admin-reports', tab, subTab, from, to]` with a 120-second refetch interval.

### AdminAuditActivity — `/admin/audit`

A searchable, paginated viewer of the `audit_logs` table.

- 50 records per page, ordered by id descending.
- Filters: entity type dropdown, actor dropdown (populated from team_directory), date range from period presets, text search on action (client-side).
- Table columns: Timestamp, Actor, Action, Entity, Record #, Details preview (first 60 chars of JSON).
- Row click opens a Dialog showing the full `details` as formatted JSON in a `.admin-audit-details` pre element.
- Supports `?actor={id}` URL parameter to pre-select the actor filter on mount.
- Query key: `[scope, 'admin-audit', entity, actorId, from, to, page]`, refetchInterval 60000.

### AdminUserManagement — `/admin/users`

User account management for all staff.

- KPI strip: Active Users (teal), Inactive Users (amber), Admins (violet), Salespeople (blue).
- Table with Edit button per row and Activity link to `/admin/audit?actor={id}`.
- Edit Dialog: name, phone, territory, role select, active checkbox. Staff code shown as read-only.
- Calls `rpc('update_staff', ...)` on save.
- Error mapping: `lastAdmin` → cannot deactivate last admin; `selfRoleChange` → cannot change own role; `forbidden` → permission denied.
- Deactivation confirmation via `window.confirm` when active changes from true to false.
- Invalidates `[scope, 'admin-users']` after successful save.

### AdminRoleManagement — `/admin/roles`

Read-only role reference page.

- Role summary table: role name, active user count, description.
- Capability matrix using `.admin-role-matrix` CSS with `.admin-capability-yes`, `.admin-capability-no`, `.admin-capability-partial` classes.
- Order approval governance note documenting the M5 migration.
- No write operations.

---

## 2. Database Migration

**File:** `supabase/migrations/202501010091_admin_order_approval.sql`

This migration extends `charm.approve_order` to allow both `logistics_manager` and `admin` roles to approve orders. Previously only `logistics_manager` was permitted, so admin calls returned `forbidden`.

The migration uses `CREATE OR REPLACE FUNCTION` on the existing `charm.approve_order` function. All existing validation is preserved:
- Self-approval guard (`selfApproval`)
- Already-reviewed guard (`alreadyReviewed`)
- Reason required for rejections (`reasonRequired`)
- Row-level locking (`FOR UPDATE`)
- Status transitions (pending → confirmed | rejected)
- Audit trail via `charm.audit`

The only change is the role check: `not in ('logistics_manager', 'admin')` instead of `not in ('logistics_manager')`.

---

## 3. adminApprovals.ts Changes

Four targeted changes only:

1. **ApprovalWorkflowType union**: `'order_view_only'` replaced with `'order'`.

2. **fetchApprovalItems Orders block**: `workflowType` changed from `'order_view_only'` to `'order'`; `canApprove` and `canReject` changed from `false` to `true`.

3. **executeApproval switch**: The `order_view_only` case (which threw an error) replaced with an `order` case that calls `rpc('approve_order', { p_id, p_confirm, p_reason, p_contract_reviewed })`. The exhaustive `never` default remains valid because `'order'` is now handled.

4. **fetchApprovalCounts Sales Promise**: Added `orders` to the `Promise.all` array, counting pending orders and including them in the Sales department total.

---

## 4. AdminApprovalCentre.tsx Changes

Two targeted changes:

1. **View-only banner removal**: Removed the `isViewOnly` constant, the `.admin-viewonly-banner` JSX block, and the `!isViewOnly &&` guard on the action buttons block.

2. **Table row button**: Changed from `item.workflowType === 'order_view_only' ? 'View' : 'Review'` to just `'Review'`. Removed all remaining references to `'order_view_only'`.

---

## 5. Known Limitations

- Data is paged at RPC defaults (page 1 only). Large datasets require scrolling or future pagination support.
- HR Attendance covers salesperson check-ins only (sourced from the `visits` table via the `attendance_report` RPC).
- `payroll_slips` RPC takes period as first-of-month (computed by `firstOfMonth(from)`). Selecting a mid-month date as the period start will still query the first of that month.
- Production Materials snapshot is not date-filtered — it shows current inventory balances regardless of the selected period.
- Production Finished Goods snapshot is also not date-filtered (live inventory state from `logistics_inventory_summary`).
