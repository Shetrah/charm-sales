# M4 Approval Centre – Review

## Branch
`m4-approval-centre` — 2 commits ahead of `main`
- `6560c35` fix: revert AdminDashboard.tsx + add shortcut link only
- `4de0e52` feat: M4 Central Approval Centre

## Build/Test Evidence
Both commits record `tsc --noEmit exit 0` and `npm run build exit 0` (2434 modules). Accepted.

---

## Checks

### Critical constraints

| Constraint | Result |
|---|---|
| `approve_order` never called | ✓ Not referenced anywhere in new code |
| `order_view_only` throws in `executeApproval` | ✓ `adminApprovals.ts` throws with the prescribed message |
| `order_view_only` items: `canApprove/canReject/canReturn` all false | ✓ Confirmed |
| `review_record` for plans/reports | ✓ Both map to `review_record` with `p_kind` |
| `decide_travel_request` for expenses | ✓ Maps approve/reject/return correctly |
| `review_payment` for payments | ✓ Uses `p_verify: boolean` |
| `finance_review_request` for finance_requests | ✓ Correct decision strings |
| `finance_review_request` requires `p_amount` when approving | ✓ UI enforces `needsAmount`; RPC receives `parseFloat(amount)` |
| `decide_travel_request` supports 'return' | ✓ `canReturn: true`; maps to `p_decision: 'return'` |
| `decide_leave_request` does NOT support 'return' | ✓ `canReturn: false` for leave_request; button never shown |
| `commission_decide` for commission | ✓ Uses `p_status: 'approved'|'reversed'` |
| `commission_entries` fetched with try/catch | ✓ Both in `fetchApprovalItems` and `fetchApprovalCounts` |
| No direct table updates | ✓ All decisions go through RPCs |
| Route guarded to admin role | ✓ `profile.role==='admin'` before `AdminApprovalCentre` route |
| App.tsx: 1 lazy import + 1 route only | ✓ Exactly one `const AdminApprovalCentre=lazy(...)` and one `<Route path="/admin/approvals" ...>` added |
| AdminDashboard.tsx: shortcut link only | ✓ Diff shows exactly 3 added lines (the Link element) with no other modifications |
| Milestones 1–3 files otherwise unmodified | ✓ Only `src/App.tsx`, `src/AdminDashboard.tsx`, `src/admin-executive.css` touched; CSS is append-only |

### Blocker: Date range filter ignored for `leave_requests` and `commission_entries`

**File:** `src/lib/adminApprovals.ts`

**Leave requests fetch (lines ~270–280):**
```ts
const { data } = await sb
  .from('leave_requests')
  .select('id,salesperson_id,start_date,end_date,days,reason,status,leave_type_id')
  .eq('status', statusFilter || 'pending')
  .order('id', { ascending: false })
  .limit(100);
// No .gte('start_date', from) / .lte('start_date', to)
```

**Commission entries fetch (lines ~295–305):**
```ts
const { data } = await sb
  .from('commission_entries')
  .select('id,salesperson_id,amount,status,reason,created_at')
  .in('status', statuses)
  .order('id', { ascending: false })
  .limit(100);
// No .gte('created_at', from) / .lte('created_at', to)
```

Every other workflow applies `from`/`to` date bounds (plans, expenses, reports, payments use `.gte('date'/'received_at', from)/.lte(...)`, finance_requests pass `p_from`/`p_to` to the RPC, orders use `confirmed_at`). These two omissions mean the period selector is silently ignored for leave requests and commission entries, returning all matching-status records regardless of submission date.

**User-visible consequence:** When "This Week" or "Last Month" is selected, leave requests and commission entries from any date appear in the queue alongside correctly-filtered records from other departments. The HR count in the period view is inflated and inconsistent.

**Required feature:** The task specifies "Custom date range" as a required filter and requires consistent date handling across all workflows.

**Correction:**
```ts
// leave_requests — add after .eq('status', ...)
.gte('start_date', from)
.lte('start_date', to)

// commission_entries — add after .in('status', statuses)
.gte('created_at', from)
.lte('created_at', to)
```

---

## Summary

One blocker: `leave_requests` and `commission_entries` fetches do not apply the `from`/`to` period bounds, causing the period selector to be silently ineffective for those two workflow types. All RPC routing, security, action constraints, and scope-change constraints are correct.
