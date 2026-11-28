# Admin Executive Dashboard – Metric Reference

Every metric displayed on the executive dashboard with its source, calculation, period behaviour, exclusions, and known limitations.

| # | Display Name | Department | Source | Calculation | Period behaviour | Exclusions | Known Limitations |
|---|---|---|---|---|---|---|---|
| 1 | Confirmed Sales | Sales | `orders` table | `sum(total)` where `status='confirmed'` and `confirmed_at` in period | Period | Pending, rejected, cancelled orders excluded | Gross order total; does not reflect partial deliveries |
| 2 | Verified Collections | Finance/Sales | `payments` table | `sum(amount)` where `status='verified'` and `received_at` in period | Period | Unverified payments excluded | Distinct from Confirmed Sales; reconcile against ledger separately |
| 3 | Customer Outstanding | Finance | `finance_client_account_statements` RPC | `sum(max(closing_balance, 0))` — invoices minus verified payments minus approved credits, all-time history | Snapshot (all time) | Negative (credit) balances clamped to 0 | Does not update until payments/returns are verified; not period-filtered |
| 4 | Pending Orders | Sales | `orders` table | `count(*)` where `status='pending'` | Snapshot | Only status='pending' | Does not distinguish new from long-held orders |
| 5 | Operating Expenses | Finance | `finance_summary` RPC | Sum of expense lines where classification='expense' and kind!='payroll' in period | Period | Cost-of-sales rows excluded; payroll excluded to avoid double-count | Depends on correct expense classification at entry |
| 6 | Payroll Paid | HR/Finance | `payroll_slips` table | `sum(net_pay)` where `status='paid'` and `period` in range | Period | Pending/draft payroll excluded | Covers payroll_slips table only |
| 7 | Disbursed | Finance | `finance_summary` RPC | Sum of disbursed finance requests in period | Period | Defined by finance_summary RPC | Depends on RPC classification |
| 8 | Requests Pending | Finance | `finance_summary` RPC | Count of requests in pending/pending_approval/finance_review | Snapshot | Completed, rejected, cancelled excluded | — |
| 9 | Finance Request Balances Outstanding | Finance | `finance_summary` RPC | Sum of outstanding advance balances | Snapshot | Finance advances only — NOT customer outstanding | Do not confuse with Customer Outstanding (#3) |
| 10 | Batches Mixing | Production | `production_batches` table | `count(*)` where `status='mixing'` | Snapshot | — | — |
| 11 | Batches in QC Hold | Production | `production_batches` table | `count(*)` where `status='qc_hold'` | Snapshot | — | — |
| 12 | Released This Period | Production | `production_batches` table | `count(*)` where `status='released'` and `completed_at` in period | Period | Outside-period batches excluded | — |
| 13 | Output This Period (L) | Production | `production_batches` table | `sum(actual_liters)` where `status='released'` and `completed_at` in period | Period | Uses actual_liters, not target_liters | Null actual_liters rows contribute 0 to sum |
| 14 | Raw Material Types Tracked | Production | `production_materials` table | `count(*)` where `active=true` | Snapshot | Inactive materials excluded | Counts material types (records), not quantity on hand |
| 15 | Below Reorder Level | Production | `production_inventory_balances()` RPC | `count(*)` where `below_reorder=true` | Snapshot | Only materials with recorded movements | — |
| 16 | Active Product Variants | Inventory | `logistics_inventory_summary()` RPC | Count of rows returned | Snapshot | Active variants only | — |
| 17 | Total On-Hand Units | Inventory | `logistics_inventory_summary()` RPC | `sum(on_hand)` across all rows | Snapshot | All units including reserved | Units are pieces/bottles |
| 18 | Total Available Units | Inventory | `logistics_inventory_summary()` RPC | `sum(available)` = sum(saleable minus reserved) | Snapshot | Reserved stock excluded | The figure the sales team can commit against |
| 19 | Reserved | Inventory | `logistics_inventory_summary()` RPC | `sum(reserved)` across all rows | Snapshot | — | — |
| 20 | Scheduled | Inventory | `logistics_inventory_summary()` RPC | `sum(scheduled)` across all rows | Snapshot | — | — |
| 21 | Active Employees | HR | `team_directory` table | `count(*)` where `active=true` | Snapshot | All roles included | Does not distinguish department or employment type |
| 22 | Inactive Employees | HR | `team_directory` table | `count(*)` where `active=false` | Snapshot | — | — |
| 23 | Registered Customers | Sales | `monthly_summary` RPC (`clients` field) | Count of clients accessible to the admin actor | Snapshot | All registered clients regardless of activity level | Label is "Registered customers" — NOT "Active customers" |
| 24 | Overdue Orders | Sales | `order_balances` table | `count(*)` where `balance > 0` and `due_date < today` | Snapshot | — | Reflects balance records, not individual order lines |
| 25 | Follow-ups Due | Sales | `visits` table | `count(*)` where `follow_up_date <= today` | Snapshot | — | — |
| 26 | Salesperson Attendance | HR | `attendance_days` via `attendance_report` RPC | Covers salesperson check-ins only | Period | Not company-wide; only covers records linked via salesperson_id FK | Do not present as company-wide attendance data |
