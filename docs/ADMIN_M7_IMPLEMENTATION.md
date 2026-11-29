# Milestone 7 Implementation Notes

## What was implemented

### Sidebar layout fix
- `charm-redesign.css`: added `position: fixed; top: 0; left: 0; height: 100vh; overflow-y: auto; overflow-x: hidden` to `.sidebar` so the desktop sidebar stays pinned.
- `admin-executive.css`: removed the `@media (min-width: 761px)` block that overrode the sidebar with `position: sticky`, which conflicted with the fix above. Mobile `position: fixed` is preserved.

### Sales trend charts (AdminDashboard)
- `AdminDashboard.tsx`: added `TrendLine` SVG component that draws a filled area chart from an array of values. Uses inline SVG matching the pattern in `Dashboard.tsx`.
- Added `trendsQ` query that calls `salesTrend(currentMonth)` from `src/lib/insights.ts` (already exported). Renders a 6-month grid of monthly sales tiles and the trend line between the department grid and the lower grid.
- `admin-executive.css`: added `.admin-trends-section`, `.admin-trends-grid`, `.admin-trend-item`, `.admin-trend-svg`, and `.admin-chart-empty` CSS classes.

### Employment classification
- **Migration** `202502010092_salesperson_employment_type.sql`: adds `employment_type text check (in ('full_time','part_time'))` to `charm.users`; defaults all existing salespersons to `full_time`; adds a `payroll_employment_guard` trigger that blocks payroll slip inserts for part-time salespersons; replaces `update_staff` RPC to accept and persist `p_employment_type`.
- `AdminUserManagement.tsx`: edit dialog shows an employment type selector when role is `salesperson`; passes `p_employment_type` to `update_staff`; team directory query includes `employment_type`; role column shows an `.emp-badge` for salespersons.
- `AdminHROverview.tsx`: directory query includes `employment_type`; directory table shows employment badge on salesperson rows; added All / Full-time / Part-time filter buttons that filter client-side via `empFilter` state.
- `admin-executive.css`: added `.emp-badge`, `.emp-badge.full_time`, `.emp-badge.part_time`.
- `i18n.tsx`: added `employmentType`, `fullTime`, `partTime`, `fullTimeSalesperson`, `partTimeSalesperson`, `employmentClassification`, `partTimeSalespersonPayrollIneligible` keys.

### Mandatory password change
- **Migration** `202502010093_mandatory_password_change.sql`: adds `must_change_password boolean not null default false` to `charm.users`; adds `clear_password_change_flag()` RPC (called after the user sets their password); adds `get_user_password_flag(p_id)` for future admin use.
- `supabase/functions/add-staff/index.ts`: after `link_staff` succeeds, sets `must_change_password = true` on the new user row so newly added staff are forced to set a personal password on first login.
- `src/lib/data.ts`: `Profile` type gains `must_change_password?: boolean`.
- `App.tsx`: profile select query includes `must_change_password`; added `MandatoryPasswordChange` component that prompts the user to set a new password; `Workspace` function short-circuits to this component when `profile.must_change_password` is true (unless already on `/account/password`).
- `i18n.tsx`: added `mandatoryPasswordChangeTitle`, `mandatoryPasswordChangeHint`, `passwordConfirm`, `passwordMismatch`, `passwordTooShort`, `mustChangePassword` keys.

## Migration files

| File | Purpose |
|---|---|
| `202502010092_salesperson_employment_type.sql` | Adds `employment_type` column and updates `update_staff` RPC |
| `202502010093_mandatory_password_change.sql` | Adds `must_change_password` column and supporting RPCs |

Apply in numeric order after all prior migrations.

## Security notes

- `clear_password_change_flag` uses `security definer` and `require_actor()` — only the authenticated user can clear their own flag.
- `get_user_password_flag` uses `require_admin()` — only admins can read another user's flag.
- `payroll_employment_guard` fires `before insert` on `payroll_slips` and blocks part-time salespersons from being added to payroll.
- `update_staff` validates `p_employment_type` against the allowed enum before persisting.
- The `add-staff` Edge Function sets `must_change_password = true` using the service role client after the staff row is successfully linked.

## What was deferred

- `hr_officer` role: not in scope for M7.
- Chinese PDF fonts: not in scope.
- Full i18n audit of existing keys: not in scope; only the 13 new M7 keys were added.
