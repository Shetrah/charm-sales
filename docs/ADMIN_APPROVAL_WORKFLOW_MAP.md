# Admin Approval Workflow Map

This document maps every approval/decision workflow available to the administrator in the Charm Company Hub.

## 1. Field Plans
- **Source table:** `plans`
- **RPC:** `charm.review_record(p_kind='plans', p_id, p_approve boolean)`
- **Role required:** admin (`charm.require_admin()`)
- **Decision options:** approve (p_approve=true), reject (p_approve=false)
- **Reason required:** No
- **Self-approval:** Blocked (raises alreadyReviewed if same user)
- **Status flow:** pending → approved | rejected
- **Constraints:** Cannot re-review already reviewed records.

## 2. Travel / Expense Requests
- **Source table:** `expenses`
- **RPC:** `charm.decide_travel_request(p_id, p_decision='approve'|'reject'|'return', p_reason)`
- **Role required:** admin
- **Decision options:** approve, reject, return
- **Reason required:** Yes for reject and return
- **Status flow:** pending | pending_approval → approved | rejected | returned | finance_review
- **Constraints:** May escalate to finance_review if threshold exceeded. Reason required for reject/return.

## 3. Work Reports
- **Source table:** `reports`
- **RPC:** `charm.review_record(p_kind='reports', p_id, p_approve boolean)`
- **Role required:** admin
- **Decision options:** approve, reject
- **Reason required:** No
- **Self-approval:** Blocked
- **Status flow:** pending → approved | rejected

## 4. Customer Payments
- **Source table:** `payments`
- **RPC:** `charm.review_payment(p_id, p_verify boolean)`
- **Role required:** admin (`charm.require_admin()`)
- **Decision options:** verify (approve), reject
- **Reason required:** No
- **Self-approval:** Blocked. Payment overpayment check included.
- **Status flow:** pending → verified | rejected
- **Constraints:** Parent order must be confirmed before payment can be verified.

## 5. Finance Requests
- **Source table:** `finance_requests` (via `finance_request_balances` view)
- **RPC:** `charm.finance_review_request(p_id, p_decision='approved'|'returned'|'rejected', p_reason, p_amount)`
- **Role required:** admin or finance_officer
- **Decision options:** approved, returned, rejected
- **Reason required:** Yes for returned and rejected
- **Self-approval:** Blocked. Budget check included.
- **Status flow:** pending → approved | returned | rejected
- **Constraints:** p_amount required when approving (approved_amount).

## 6. Leave Requests
- **Source table:** `leave_requests`
- **RPC:** `charm.decide_leave_request(p_id, p_decision='approve'|'reject', p_reason)`
- **Role required:** admin
- **Decision options:** approve, reject
- **Reason required:** Yes for reject
- **Status flow:** pending → approved | rejected

## 7. Commission Entries
- **Source table:** `commission_entries` (may not be present in all deployments)
- **RPC:** `charm.commission_decide(p_entry, p_status='approved'|'paid'|'reversed'|'adjusted', p_amount, p_reason)`
- **Role required:** admin
- **Decision options:** approved, paid, reversed, adjusted
- **Reason required:** Yes for reversed and adjusted
- **p_amount required:** Yes for adjusted
- **Status flow:** pending → approved | paid | reversed | adjusted
- **Constraints:** Table existence uncertain — always fetch with try/catch.

## 8. Orders
- **Source table:** `orders`
- **RPC for approval:** `charm.approve_order` — requires `logistics_manager` or `admin` role (as of migration 202501010091_admin_order_approval.sql)
- **Admin access:** Full approve/reject capability. Both `admin` and `logistics_manager` are authorized.
- **Notes:** As of Milestone 5, the approve_order function accepts both logistics_manager and admin roles. The logistics_manager capability is unchanged.

## Workflows with no approval RPC (view-only)
- **Sales sample requests:** Status updates done via direct table update (admin RLS policy allows), but no authoritative approval RPC exists. Show as view-only.
- **Production items / equipment:** No DB tables found.
