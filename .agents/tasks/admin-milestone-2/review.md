# Milestone 2 Executive Dashboard – Review Report

## Evidence summary

Build evidence from commit `d5a1dd3`: `tsc --noEmit exit 0`, `npm run build exit 0` (12.73 s, 2428 modules). No TypeScript errors reported.

---

## Requirement-by-requirement findings

### REQ 1 – Customer outstanding uses `finance_client_account_statements`
**PASS.**  
`fetchAdminOutstanding` in `adminOverview.ts` lines 247–269 calls `rpc('finance_client_account_statements', { p_from: '2000-01-01', p_to: today, p_page: 0 })`, unpacks the `rows` array (handling both the `{rows:[]}` and plain-array shapes), and sums only `closing_balance > 0` values. The older `monthly_summary.outstanding` field is not used for this KPI.

### REQ 2 – Customer count labelled "Registered customers", NOT "Active customers"
**PASS.**  
`AdminDashboard.tsx` line 474: `label="Registered customers"` with note `"(Current snapshot · all registered)"`. No "Active customers" label appears anywhere near the customer count.

### REQ 3 – Finance card label clearly indicates Finance Request balances, not customer balances
**PASS.**  
`AdminDashboard.tsx` line 413: label is `"Finance request balances"`, note is `"(Current snapshot · finance advances only)"`. The data-source footnote at line 422 explicitly states "Finance request balances are distinct from customer outstanding." The requirement gives the example phrase ("Finance request balances outstanding") as a guideline ("E.g."), not a mandatory exact string; the label plus note unambiguously distinguish this from customer outstanding.

### REQ 4 – Production shows "Raw material types tracked" and "Below reorder level"
**PASS.**  
`AdminDashboard.tsx` lines 371–372:  
- `label="Raw material types tracked"` — counts active `production_materials` records (not "Raw stock records").  
- `label="Below reorder level"` — derived from `production_inventory_balances()` rows where `below_reorder === true`.

### REQ 5 – Inventory shows total available units from `available` column of `logistics_inventory_summary`
**PASS.**  
`fetchAdminInventory` (`adminOverview.ts` lines 203–226) sums `row.available` across all rows; `AdminDashboard.tsx` line 447 displays `inventoryQ.data.totalAvailable.toLocaleString()` with label "Total available units".

### REQ 6 – Attendance label states salesperson check-ins only, NOT company-wide
**PASS.**  
`AdminDashboard.tsx` lines 522–525 render: *"Attendance data covers salesperson check-ins only — not company-wide employee attendance."* inside the HR section.

### REQ 7 – TypeScript build passed
**PASS.**  
Commit message records: `tsc --noEmit exit 0`, `npm run build exit 0`.

### REQ 8 – Errored metrics show 'Unavailable', not 0 or empty
**PASS.**  
KPI strip uses `saleMoney()` and `snapNum()` helpers (lines 228–237) which return `'Unavailable'` when `q.isError` is true. Department sections use `<ErrorNotice>` component, which prevents raw 0 values being displayed on error. No metric falls through to a bare 0 on query failure.

### REQ 9 – `AdminDashboard.tsx` must NOT import from `adminFramework.ts`
**PASS.**  
All imports inspected; none reference `adminFramework`. Commit message explicitly states "No dependency on adminFramework.ts." Grep for `adminFramework` in `AdminDashboard.tsx` returns no results.

### REQ 10 – Query key format: period queries use `[scope, 'admin-exec-v2', ...]`, snapshot queries use `[scope, 'admin-exec-snapshot', ...]`
**PASS.**  
Period-bound queries (`salesQ`, `financeQ`, `productionQ`) all use `[scope, 'admin-exec-v2', name, from, to]`.  
Snapshot queries (`inventoryQ`, `hrQ`, `outstandingQ`, `operationsQ`) all use `[scope, 'admin-exec-snapshot', name]`.

### REQ 11 – Period selector offers at least This Month, Last Month, This Quarter, This Year, and Custom
**PASS.**  
`periodPresets()` returns five labelled presets: This Month, Last Month, This Quarter, This Year, All Time. `PeriodBar` renders a sixth "Custom" button separately. All five required presets plus Custom are present.

### REQ 12 – `fetchAdminInventory` handles `{rows: [...], updated_at}` shape
**PASS.**  
`adminOverview.ts` line 207: `const rows: Row[] = Array.isArray(data?.rows) ? data.rows : (Array.isArray(data) ? data : []);`  
This correctly unwraps the `{rows: [...]}` envelope when present, and falls back to treating `data` as a plain array, then to an empty array.

### REQ 13 – `docs/ADMIN_EXECUTIVE_METRICS.md` covers all required metrics
**PASS.**  
The document contains a 26-row table. All required metrics are present: Confirmed Sales (#1), Verified Collections (#2), Customer Outstanding (#3), Operating Expenses (#5), Payroll Paid (#6), Finance Request Balances Outstanding (#9), Raw Material Types Tracked (#14), Below Reorder Level (#15), Total Available Units (#18), Registered Customers (#23), and the salesperson-only attendance caveat (#26 with explicit note "Do not present as company-wide attendance data").

---

## Verdict

No blockers identified. All 13 requirements pass.
