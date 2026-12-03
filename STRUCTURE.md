# CHARM Company Hub - Complete Module Structure

## Finance Module Architecture

### Level 1: Main Dashboard
```
/finance
  └─ FinanceDashboard (KPIs, summaries, cash flow)
```

### Level 2: Subsystems (Lazy-loaded routers)
```
/finance/sales-management     → SalesManagementRouter
/finance/warehousing          → WarehousingRouter
/finance/purchasing           → PurchasingRouter
/finance/payroll-expenses     → PayrollExpensesRouter
```

### Level 3A: Sales Management Pages
```
/finance/sales-management
  ├─ /                        → SalesManagementHome (hub nav grid)
  ├─ /orders                  → Orders (order entry & tracking)
  ├─ /invoicing               → Invoicing (customer invoices)
  ├─ /statements              → CustomerStatements (payment history)
  │
  ├─ /store                   → StoreHub (nav grid)
  │   ├─ /delivery-note       → OriginalDeliveryNote (Store)
  │   └─ /receipt-filing      → ReceiptFiling (Store)
  │
  ├─ /wholesaler              → WholesalerHub (nav grid)
  │   ├─ /delivery-note       → OriginalDeliveryNote (Wholesaler)
  │   └─ /receipt-filing      → ReceiptFiling (Wholesaler)
  │
  └─ /agent                   → AgentHub (nav grid)
      ├─ /delivery-note       → OriginalDeliveryNote (Agent)
      └─ /receipt-filing      → ReceiptFiling (Agent)
```

### Level 3B: Warehousing & Outbound Pages
```
/finance/warehousing
  ├─ /                        → WarehousingHub (nav grid)
  ├─ /goods-receipt           → GoodsReceipt (QC & receipt)
  ├─ /inventory               → Inventory (stock management)
  ├─ /dispatch                → Dispatch (pick & pack)
  └─ /delivery-tracking       → DeliveryTracking (POD tracking)
```

### Level 3C: Purchasing & AP Pages
```
/finance/purchasing
  ├─ /                        → PurchasingHub (nav grid)
  ├─ /suppliers               → Suppliers (vendor master)
  ├─ /purchase-orders         → PurchaseOrders (PO creation)
  ├─ /supplier-invoices       → SupplierInvoices (invoice matching)
  └─ /payments                → VendorPayments (payment processing)
```

### Level 3D: Payroll & Expenses Pages
```
/finance/payroll-expenses
  ├─ /                        → PayrollExpensesHub (nav grid)
  ├─ /payroll                 → Payroll (salary & deductions)
  ├─ /travel                  → TravelRequests (travel auth)
  ├─ /expenses                → Expenses (expense submission)
  └─ /reimbursement           → Reimbursement (payment processing)
```

---

## Admin Framework Module

### Full-Time & Part-Time Salesperson Pages
```
/admin/sales/application/full-time      → FullTimeApplicationApproval
/admin/sales/application/part-time      → PartTimeApplicationApproval
```

**Shared Component:** `SalespersonApplicationApproval.tsx`
- Filtered by `employment_type = 'full_time'` or `'part_time'`
- KPI cards, search, filters, sorting, edit dialog
- Bilingual (EN/ZH)

---

## Directory Tree (Actual File Structure)

```
src/finance/
├── Dashboard.tsx
├── FinanceRouter.tsx
├── lib/
│   └── financeNavigation.ts
├── README.md
│
├── sales-management/
│   ├── SalesManagementHome.tsx          (Router for all sales pages)
│   ├── Orders.tsx
│   ├── Invoicing.tsx
│   ├── CustomerStatements.tsx
│   ├── README.md
│   │
│   ├── store/
│   │   ├── StoreHub.tsx
│   │   ├── OriginalDeliveryNote.tsx
│   │   ├── ReceiptFiling.tsx
│   │   └── README.md
│   │
│   ├── wholesaler/
│   │   ├── WholesalerHub.tsx
│   │   ├── OriginalDeliveryNote.tsx
│   │   ├── ReceiptFiling.tsx
│   │   └── README.md
│   │
│   └── agent/
│       ├── AgentHub.tsx
│       ├── OriginalDeliveryNote.tsx
│       ├── ReceiptFiling.tsx
│       └── README.md
│
├── warehousing-outbound/
│   ├── WarehousingHub.tsx
│   ├── GoodsReceipt.tsx
│   ├── Inventory.tsx
│   ├── Dispatch.tsx
│   ├── DeliveryTracking.tsx
│   └── README.md
│
├── purchasing-ap/
│   ├── PurchasingHub.tsx
│   ├── Suppliers.tsx
│   ├── PurchaseOrders.tsx
│   ├── SupplierInvoices.tsx
│   ├── VendorPayments.tsx
│   └── README.md
│
└── payroll-expenses/
    ├── PayrollExpensesHub.tsx
    ├── Payroll.tsx
    ├── TravelRequests.tsx
    ├── Expenses.tsx
    ├── Reimbursement.tsx
    └── README.md

src/
├── FullTimeApplicationApproval.tsx       (Wrapper)
├── PartTimeApplicationApproval.tsx       (Wrapper)
├── SalespersonApplicationApproval.tsx    (Shared component)
└── ... (other modules)
```

---

## Navigation Patterns

### Main Finance Navigation (Top level)
- Dashboard (home)
- Sales Management
- Warehousing & Outbound
- Purchasing & Accounts Payable
- Payroll & Employee Expenses

### Sales Management Navigation
- Orders
- Store Deliveries
- Wholesaler Deliveries
- Agent Deliveries
- Invoicing
- Customer Statements

### Hub Pages (Customer Types)
Each hub has a nav grid showing:
- Original Delivery Note
- Delivery Receipt Filing

---

## Component Loading Strategy

| Component | Load Type | When Loaded |
|-----------|-----------|-------------|
| FinanceRouter | Lazy | When `/finance/*` route accessed |
| SalesManagementRouter | Lazy | When `/finance/sales-management/*` accessed |
| All Hub pages | Lazy | When their route accessed |
| All detail pages | Lazy | When their route accessed |

**Result:** Minimum initial load; each subsystem loads on-demand

---

## Subsystem Independence

Each subsystem can operate independently:

### Sales Management
- Standalone order/delivery/invoice workflow
- Not blocked by Warehousing delays
- Uses: orders, delivery_notes, customers, invoices

### Warehousing & Outbound
- Independent goods receipt and inventory
- Not blocked by Sales delays
- Uses: products, inventory, production_batches

### Purchasing & AP
- Standalone supplier and PO workflow
- Not blocked by other modules
- Uses: suppliers, purchase_orders, payables

### Payroll & Expenses
- Independent salary and travel workflows
- Not blocked by other modules
- Uses: users, payroll_slips, expenses

---

## Missing Pages (Ready to Implement)

All pages are scaffolded with:
- Correct file structure
- Proper imports and types
- Bilingual support structure (ready for translations)
- Loading state placeholders
- Ready for business logic

**To implement:** Replace `<Loading />` with actual components

---

## Notes

- All pages are **lazy-loaded** (improves initial bundle size)
- All pages are **TypeScript-safe** (strict types)
- All pages support **bilingual display** (EN/ZH)
- All pages follow the **CHARM design system** (12px base font, component library)
- All routes are **secured** via role-based access in App.tsx
- All navigation is **responsive** (desktop + mobile menu)

---

## Related Files

- `REFACTORING_SUMMARY.md` — Detailed improvements and metrics
- `src/finance/README.md` — Finance module overview
- `src/finance/sales-management/README.md` — Sales Management details
- `src/finance/*/README.md` — Individual subsystem READMEs
