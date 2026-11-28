import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowUpRight, BellRing, CalendarDays, CheckCircle2, ClipboardCheck,
  Clock3, Factory, FileText, FlaskConical, Package, RefreshCw, ShieldCheck,
  ShoppingBag, Users, Wallet,
} from 'lucide-react';
import { usePreferences } from './i18n';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatBusinessTime, formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { workload } from './lib/insights';
import { ErrorNotice, Loading } from './components';
import { DynamicButton } from './DynamicButton';
import {
  periodPresets,
  fetchAdminSales,
  fetchAdminFinance,
  fetchAdminProduction,
  fetchAdminInventory,
  fetchAdminHR,
  fetchAdminOutstanding,
  type AdminPeriod,
} from './lib/adminOverview';

// ─── Period bar ────────────────────────────────────────────────────────────

function PeriodBar({
  period,
  onSelect,
  customFrom,
  customTo,
  onCustomFrom,
  onCustomTo,
  today,
}: {
  period: AdminPeriod;
  onSelect: (p: AdminPeriod) => void;
  customFrom: string;
  customTo: string;
  onCustomFrom: (v: string) => void;
  onCustomTo: (v: string) => void;
  today: string;
}) {
  const presets = useMemo(() => periodPresets(today), [today]);
  const isCustom = !presets.some(p => p.from === period.from && p.to === period.to);

  return (
    <>
      <div className="admin-period-bar">
        {presets.map(p => (
          <button
            key={p.label}
            type="button"
            className={`admin-period-btn${!isCustom && period.label === p.label ? ' active' : ''}`}
            onClick={() => onSelect(p)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`admin-period-btn${isCustom ? ' active' : ''}`}
          onClick={() => onSelect({ from: customFrom, to: customTo, label: 'Custom' })}
        >
          Custom
        </button>
      </div>
      {isCustom && (
        <div className="admin-period-custom">
          <label htmlFor="admin-period-from">From</label>
          <input
            id="admin-period-from"
            type="date"
            value={customFrom}
            max={customTo}
            onChange={e => {
              if (e.target.value) {
                onCustomFrom(e.target.value);
                onSelect({ from: e.target.value, to: customTo, label: 'Custom' });
              }
            }}
          />
          <label htmlFor="admin-period-to">To</label>
          <input
            id="admin-period-to"
            type="date"
            value={customTo}
            min={customFrom}
            max={today}
            onChange={e => {
              if (e.target.value) {
                onCustomTo(e.target.value);
                onSelect({ from: customFrom, to: e.target.value, label: 'Custom' });
              }
            }}
          />
        </div>
      )}
    </>
  );
}

// ─── KPI card ─────────────────────────────────────────────────────────────

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  to,
  periodLabel,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof Activity;
  tone: 'violet' | 'teal' | 'amber' | 'blue';
  to: string;
  periodLabel: string;
}) {
  return (
    <Link to={to} className={`admin-kpi-card admin-kpi-${tone}`}>
      <div className="admin-kpi-card-top">
        <span className="admin-kpi-label">{label}</span>
        <span className="admin-kpi-icon"><Icon size={17} /></span>
      </div>
      <div className="admin-kpi-value">{value}</div>
      <div className="admin-kpi-footer">
        <span className="admin-kpi-period-tag">{periodLabel}</span>
        <span className="admin-kpi-hint-row"><span>{hint}</span><ArrowUpRight size={12} /></span>
      </div>
    </Link>
  );
}

// ─── Snapshot item (reused from M1) ───────────────────────────────────────

function SnapshotItem({ label, value, to, note }: { label: string; value: string | number; to: string; note?: string }) {
  return (
    <Link className="admin-snapshot-item" to={to}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
      <ArrowUpRight size={14} />
    </Link>
  );
}

// ─── Department section heading ────────────────────────────────────────────

function DeptHeading({ icon: Icon, dept, number, title, to }: {
  icon: typeof Activity; dept: string; number: string; title: string; to: string;
}) {
  return (
    <div className="admin-section-heading">
      <div className={`admin-department-mark admin-department-${dept}`}><Icon size={17} /></div>
      <div>
        <span className="eyebrow">{number}</span>
        <h2>{title}</h2>
      </div>
      <Link to={to} className="admin-open-link">Open <ArrowUpRight size={14} /></Link>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

export default function AdminDashboard({ scope, profile }: { scope: string; profile: Profile }) {
  const { language } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);

  const [period, setPeriod] = useState<AdminPeriod>(presets[0]);
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);

  const queryClient = useQueryClient();
  const { from, to } = period;

  // ── Queries ──────────────────────────────────────────────────────────────

  const salesQ = useQuery({
    queryKey: [scope, 'admin-exec-v2', 'sales', from, to],
    queryFn: () => fetchAdminSales(from, to),
    refetchInterval: 60000,
  });

  const financeQ = useQuery({
    queryKey: [scope, 'admin-exec-v2', 'finance', from, to],
    queryFn: () => fetchAdminFinance(from, to),
    refetchInterval: 60000,
  });

  const productionQ = useQuery({
    queryKey: [scope, 'admin-exec-v2', 'production', from, to],
    queryFn: () => fetchAdminProduction(from, to),
    refetchInterval: 120000,
  });

  const inventoryQ = useQuery({
    queryKey: [scope, 'admin-exec-snapshot', 'inventory'],
    queryFn: fetchAdminInventory,
    refetchInterval: 120000,
  });

  const hrQ = useQuery({
    queryKey: [scope, 'admin-exec-snapshot', 'hr'],
    queryFn: fetchAdminHR,
    refetchInterval: 120000,
  });

  const outstandingQ = useQuery({
    queryKey: [scope, 'admin-exec-snapshot', 'outstanding'],
    queryFn: fetchAdminOutstanding,
    refetchInterval: 120000,
  });

  const operationsQ = useQuery({
    queryKey: [scope, 'admin-exec-snapshot', 'operations'],
    queryFn: workload,
    refetchInterval: 60000,
  });

  // ── Derived display helpers ───────────────────────────────────────────────

  function saleMoney(value: string | undefined, q: { isPending: boolean; isError: boolean }) {
    if (q.isPending) return '—';
    if (q.isError) return 'Unavailable';
    return formatMoney(value ?? '0', language);
  }

  function snapNum(value: number | undefined, q: { isPending: boolean; isError: boolean }) {
    if (q.isPending) return '—';
    if (q.isError) return 'Unavailable';
    return value ?? 0;
  }

  const lastUpdated = useMemo(() => {
    const timestamps = [
      salesQ.dataUpdatedAt,
      financeQ.dataUpdatedAt,
      productionQ.dataUpdatedAt,
      inventoryQ.dataUpdatedAt,
      hrQ.dataUpdatedAt,
      outstandingQ.dataUpdatedAt,
      operationsQ.dataUpdatedAt,
    ].filter(Boolean);
    return timestamps.length ? formatBusinessTime(Math.max(...timestamps)) : '—';
  }, [salesQ.dataUpdatedAt, financeQ.dataUpdatedAt, productionQ.dataUpdatedAt, inventoryQ.dataUpdatedAt, hrQ.dataUpdatedAt, outstandingQ.dataUpdatedAt, operationsQ.dataUpdatedAt]);

  function handleRefresh() {
    void queryClient.invalidateQueries({
      predicate: q =>
        q.queryKey[0] === scope &&
        typeof q.queryKey[1] === 'string' &&
        (q.queryKey[1].startsWith('admin-exec-v2') || q.queryKey[1].startsWith('admin-exec-snapshot')),
    });
  }

  // ── Attention panel rows (preserved from M1) ──────────────────────────────

  const pendingRows = [
    { key: 'orders', label: 'Order applications / review', count: operationsQ.data?.counts.orders, to: '/orders?status=pending', icon: ShoppingBag },
    { key: 'payments', label: 'Payment verification', count: operationsQ.data?.counts.payments, to: '/finance/payments?status=pending', icon: Wallet },
    { key: 'plans', label: 'Itinerary reviews', count: operationsQ.data?.counts.plans, to: '/field?tab=approvals', icon: CalendarDays },
    { key: 'expenses', label: 'Travel / expense requests', count: operationsQ.data?.counts.expenses, to: '/field?tab=approvals', icon: ClipboardCheck },
    { key: 'reports', label: 'Work report reviews', count: operationsQ.data?.counts.reports, to: '/reports?status=pending', icon: FileText },
  ];

  const periodQualifier = period.label === 'Custom'
    ? `${from} → ${to}`
    : period.label;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <main className="content admin-executive">

      {/* Compact executive header */}
      <div className="admin-exec-header">
        <span className="eyebrow">CHARM COMPANY HUB · CENTRAL ADMINISTRATION</span>
        <div className="admin-exec-title-row">
          <h1>Executive Dashboard</h1>
          <div className="admin-exec-meta">
            <span className="admin-live-dot" />
            <span>Live data</span>
            <span className="admin-meta-separator">·</span>
            <span>Updated {lastUpdated}</span>
          </div>
        </div>
      </div>

      {/* Period selector + Refresh in one row */}
      <div className="admin-controls-row">
        <PeriodBar
          period={period}
          onSelect={setPeriod}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFrom={setCustomFrom}
          onCustomTo={setCustomTo}
          today={today}
        />
        <DynamicButton
          className="admin-refresh-button"
          aria-label="Refresh dashboard data"
          onClick={handleRefresh}
        >
          <RefreshCw size={15} /> Refresh
        </DynamicButton>
      </div>

      {/* KPI strip */}
      <section className="admin-kpi-strip" aria-label="Executive KPIs">
        <KpiCard
          label="Confirmed sales"
          value={saleMoney(salesQ.data?.confirmedSales, salesQ)}
          hint="Orders confirmed in this period"
          icon={ShoppingBag}
          tone="violet"
          to="/reporting"
          periodLabel={periodQualifier}
        />
        <KpiCard
          label="Verified collections"
          value={saleMoney(salesQ.data?.verifiedCollections, salesQ)}
          hint="Payments verified in this period"
          icon={Wallet}
          tone="teal"
          to="/finance/payments"
          periodLabel={periodQualifier}
        />
        <KpiCard
          label="Customer outstanding"
          value={saleMoney(outstandingQ.data?.customerOutstanding, outstandingQ)}
          hint="Invoices minus payments and credits"
          icon={Wallet}
          tone="amber"
          to="/balances"
          periodLabel="Current snapshot"
        />
        <KpiCard
          label="Pending orders"
          value={snapNum(salesQ.data?.pendingOrders, salesQ)}
          hint="Orders awaiting review"
          icon={ClipboardCheck}
          tone="blue"
          to="/orders?status=pending"
          periodLabel="Current snapshot"
        />
      </section>

      {/* Department grid */}
      <section className="admin-department-grid" aria-label="Department overview">

        {/* Production */}
        <article className="card admin-department-card admin-department-production">
          <DeptHeading icon={Factory} dept="production" number="DEPARTMENT 01" title="Production" to="/production" />
          {productionQ.isPending ? <Loading /> : productionQ.isError ? (
            <ErrorNotice error={productionQ.error} retry={() => productionQ.refetch()} />
          ) : (
            <div className="admin-snapshot-grid">
              <SnapshotItem label="Batches mixing" value={productionQ.data.batchesMixing} to="/production" />
              <SnapshotItem label="Batches in QC hold" value={productionQ.data.batchesQcHold} to="/production" />
              <SnapshotItem label="Released this period" value={productionQ.data.releasedThisPeriod} to="/production" note={periodQualifier} />
              <SnapshotItem label="Output this period (L)" value={productionQ.data.outputLitersThisPeriod} to="/production" note={periodQualifier} />
              <SnapshotItem label="Raw material types" value={productionQ.data.rawMaterialTypes} to="/production" />
              <SnapshotItem label="Below reorder level" value={productionQ.data.belowReorderLevel} to="/production" />
            </div>
          )}
          <p className="admin-data-source">production_batches · production_materials · production_inventory_balances()</p>
        </article>

        {/* Finance */}
        <article className="card admin-department-card admin-department-finance">
          <DeptHeading icon={Wallet} dept="finance" number="DEPARTMENT 02" title="Finance" to="/finance" />
          {financeQ.isPending ? <Loading /> : financeQ.isError ? (
            <ErrorNotice error={financeQ.error} retry={() => financeQ.refetch()} />
          ) : (
            <div className="admin-snapshot-grid">
              <SnapshotItem
                label="Operating expenses"
                value={formatMoney(financeQ.data.operatingExpenses, language)}
                to="/finance/expenses"
                note={periodQualifier}
              />
              <SnapshotItem
                label="Payroll paid"
                value={formatMoney(financeQ.data.payrollPaid, language)}
                to="/finance/payroll"
                note={periodQualifier}
              />
              <SnapshotItem
                label="Disbursed"
                value={formatMoney(financeQ.data.disbursed, language)}
                to="/finance/disbursements"
                note={periodQualifier}
              />
              <SnapshotItem
                label="Requests pending"
                value={financeQ.data.requestsPending}
                to="/finance/requests"
              />
              <SnapshotItem
                label="Request balances outstanding"
                value={formatMoney(financeQ.data.requestsOutstanding, language)}
                to="/finance/requests"
                note="Finance advances only"
              />
            </div>
          )}
          <p className="admin-data-source">finance_summary · payroll_slips · Finance request balances ≠ customer outstanding</p>
        </article>

        {/* Inventory */}
        <article className="card admin-department-card admin-department-inventory">
          <DeptHeading icon={Package} dept="sales" number="DEPARTMENT 03" title="Inventory" to="/inventory" />
          {inventoryQ.isPending ? <Loading /> : inventoryQ.isError ? (
            <ErrorNotice error={inventoryQ.error} retry={() => inventoryQ.refetch()} />
          ) : (
            <div className="admin-inventory-grid">
              <div className="admin-inventory-stat">
                <span>Active variants</span>
                <strong>{inventoryQ.data.activeVariants}</strong>
              </div>
              <div className="admin-inventory-stat">
                <span>On-hand units</span>
                <strong>{inventoryQ.data.totalOnHand.toLocaleString()}</strong>
              </div>
              <div className="admin-inventory-stat">
                <span>Available units</span>
                <strong>{inventoryQ.data.totalAvailable.toLocaleString()}</strong>
              </div>
              <div className="admin-inventory-stat">
                <span>Reserved</span>
                <strong>{inventoryQ.data.totalReserved.toLocaleString()}</strong>
              </div>
              <div className="admin-inventory-stat">
                <span>Scheduled</span>
                <strong>{inventoryQ.data.totalScheduled.toLocaleString()}</strong>
              </div>
            </div>
          )}
          <p className="admin-data-source">logistics_inventory_summary() · Current snapshot · Units are pieces/bottles</p>
        </article>

        {/* Sales + HR split */}
        <article className="card admin-department-card">
          <div className="admin-two-col">

            {/* Sales */}
            <div>
              <DeptHeading icon={ShoppingBag} dept="sales" number="DEPT 04" title="Sales" to="/sales" />
              {salesQ.isPending ? <Loading /> : salesQ.isError ? (
                <ErrorNotice error={salesQ.error} retry={() => salesQ.refetch()} />
              ) : (
                <div className="admin-snapshot-grid">
                  <SnapshotItem label="Registered customers" value={salesQ.data.registeredCustomers} to="/clients" />
                  <SnapshotItem label="Pending orders" value={salesQ.data.pendingOrders} to="/orders?status=pending" />
                  <SnapshotItem label="Overdue orders" value={salesQ.data.overdueOrders} to="/balances" />
                  <SnapshotItem label="Follow-ups due" value={salesQ.data.followupsDue} to="/visits" />
                </div>
              )}
            </div>

            {/* HR */}
            <div>
              <DeptHeading icon={Users} dept="hr" number="DEPT 05" title="HR" to="/staffs?tab=team" />
              {hrQ.isPending ? <Loading /> : hrQ.isError ? (
                <ErrorNotice error={hrQ.error} retry={() => hrQ.refetch()} />
              ) : (
                <>
                  <div className="admin-snapshot-grid">
                    <SnapshotItem label="Active employees" value={hrQ.data.activeEmployees} to="/staffs?tab=team" />
                    <SnapshotItem label="Inactive employees" value={hrQ.data.inactiveEmployees} to="/staffs?tab=team" />
                  </div>
                  <div className="admin-hr-attendance-note">
                    <FlaskConical size={13} />
                    <span>Attendance covers salesperson check-ins only</span>
                  </div>
                </>
              )}
              <div className="admin-inline-links">
                <Link to="/staffs?tab=team">Personnel files</Link>
                <Link to="/staffs?tab=attendance">Attendance</Link>
              </div>
            </div>

          </div>
        </article>

      </section>

      {/* Lower grid — attention + activity feed */}
      <section className="admin-lower-grid">
        <article className="card admin-attention-card">
          <div className="admin-panel-heading">
            <div>
              <span className="eyebrow">CENTRAL OVERSIGHT</span>
              <h2>Items requiring attention</h2>
            </div>
            <Link to="/admin/approvals" className="admin-approvals-shortcut">
              <ShieldCheck size={16}/> Open Approval Centre <ArrowUpRight size={14}/>
            </Link>
            <BellRing size={19} />
          </div>
          {operationsQ.isPending ? <Loading /> : operationsQ.isError ? (
            <ErrorNotice error={operationsQ.error} retry={() => operationsQ.refetch()} />
          ) : (
            <div className="admin-queue-list">
              {pendingRows.map(item => (
                <Link key={item.key} to={item.to} className="admin-queue-row">
                  <span className={`admin-queue-icon queue-${item.key}`}><item.icon size={16} /></span>
                  <span className="admin-queue-label">{item.label}</span>
                  <strong>{item.count ?? 0}</strong>
                  <ArrowUpRight size={14} />
                </Link>
              ))}
              <Link to="/finance/requests" className="admin-queue-row">
                <span className="admin-queue-icon queue-finance"><Wallet size={16} /></span>
                <span className="admin-queue-label">Finance requests pending</span>
                <strong>{financeQ.data?.requestsPending ?? '—'}</strong>
                <ArrowUpRight size={14} />
              </Link>
            </div>
          )}
        </article>

        <article className="card admin-activity-card">
          <div className="admin-panel-heading">
            <div>
              <span className="eyebrow">CROSS-DEPARTMENT FEED</span>
              <h2>Recent activity</h2>
            </div>
            <Activity size={19} />
          </div>
          {operationsQ.isPending ? <Loading /> : operationsQ.isError ? (
            <ErrorNotice error={operationsQ.error} retry={() => operationsQ.refetch()} />
          ) : operationsQ.data.activity.length === 0 ? (
            <div className="admin-empty-state"><CheckCircle2 size={20} /><span>No recent activity.</span></div>
          ) : (
            <div className="admin-activity-list">
              {operationsQ.data.activity.slice(0, 7).map((row: Row) => (
                <Link key={`${row._section}-${row.id}`} to={`/${row._section}?record=${row.id}`} className="admin-activity-row">
                  <span className="admin-activity-marker" />
                  <span className="admin-activity-copy">
                    <strong>{row._people?.[row.submitted_by ?? row.salesperson_id] ?? `Record #${row.id}`}</strong>
                    <small>{row._section} · #{row.id}{row._client ? ` · ${row._client}` : ''}</small>
                  </span>
                  <time>{formatBusinessDateTime(row.updated_at ?? row.created_at, language)}</time>
                  <ArrowUpRight size={13} />
                </Link>
              ))}
            </div>
          )}
        </article>
      </section>

      {/* Framework note */}
      <section className="admin-framework-note">
        <div>
          <ShieldCheck size={18} />
          <span>
            <strong>Administrator framework retained</strong>
            <small>Settings · Production · Finance · Sales · HR</small>
          </span>
        </div>
        <Link to="/admin/modules/permission-start-stop">Review settings <ArrowUpRight size={14} /></Link>
      </section>

      <div className="admin-exec-footnote">
        <Clock3 size={13} /> Business date: {today} · Africa/Nairobi time
      </div>
    </main>
  );
}
