import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowUpRight, BarChart3, BellRing, CalendarDays, CheckCircle2, ClipboardCheck,
  Clock3, Factory, FileText, FlaskConical, History, Package, RefreshCw, ShieldCheck,
  ShoppingBag, Users, Wallet,
} from 'lucide-react';
import { usePreferences } from './i18n';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatBusinessTime, formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { workload } from './lib/insights';
import { salesTrend } from './lib/insights';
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
        <span>{label}</span>
        <span className="admin-kpi-icon"><Icon size={18} /></span>
      </div>
      <div className="admin-kpi-value">{value}</div>
      <div className="admin-kpi-period-label">{periodLabel}</div>
      <div className="admin-kpi-hint"><span>{hint}</span><ArrowUpRight size={13} /></div>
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
      <div className={`admin-department-mark admin-department-${dept}`}><Icon size={18} /></div>
      <div>
        <span className="eyebrow">{number}</span>
        <h2>{title}</h2>
      </div>
      <Link to={to} className="admin-open-link">Open <ArrowUpRight size={15} /></Link>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

function TrendLine({ values, label }: { values: number[]; label: string }) {
  if (!values.length || values.every(v => v === 0)) return <div className="admin-chart-empty">{label}</div>;
  const max = Math.max(1, ...values);
  const n = values.length;
  const pts = values.map((v, i) => [8 + i * (184 / Math.max(1, n - 1)), 50 - (v / max) * 44]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${d} L${pts[n-1][0].toFixed(1)},56 L8,56 Z`;
  return (
    <svg viewBox="0 0 200 60" className="admin-trend-svg" role="img" aria-label={label}>
      <defs><linearGradient id="tl-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--cm-violet)" stopOpacity=".18"/><stop offset="100%" stopColor="var(--cm-violet)" stopOpacity="0"/></linearGradient></defs>
      <path d={area} fill="url(#tl-fill)"/>
      <path d={d} fill="none" stroke="var(--cm-violet)" strokeWidth="2" strokeLinejoin="round"/>
      {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.5" fill="var(--cm-violet)" opacity=".85"/>)}
    </svg>
  );
}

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

  const trendsQ = useQuery({
    queryKey: [scope, 'admin-exec-snapshot', 'trends'],
    queryFn: () => salesTrend(today.slice(0, 7)),
    refetchInterval: 300000,
    refetchIntervalInBackground: false,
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
      {/* Header */}
      <div className="admin-exec-header">
        <div className="page-heading">
          <div>
            <span className="eyebrow">CHARM COMPANY HUB · CENTRAL ADMINISTRATION</span>
            <h1>Executive Dashboard</h1>
            <p>Company-wide visibility drawn from the records maintained by each department.</p>
            <div className="admin-exec-meta">
              <span className="admin-live-dot" />
              Auto-refreshed departmental data
              <span className="admin-meta-separator">·</span>
              Last updated {lastUpdated}
            </div>
          </div>
          <div className="admin-exec-controls">
            <DynamicButton
              className="admin-refresh-button"
              aria-label="Refresh dashboard data"
              onClick={handleRefresh}
            >
              <RefreshCw size={16} /> Refresh
            </DynamicButton>
          </div>
        </div>
      </div>

      {/* Period selector */}
      <PeriodBar
        period={period}
        onSelect={setPeriod}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFrom={setCustomFrom}
        onCustomTo={setCustomTo}
        today={today}
      />

      {/* KPI strip */}
      <section className="admin-kpi-strip" aria-label="Executive KPIs">
        <KpiCard
          label="Confirmed sales"
          value={saleMoney(salesQ.data?.confirmedSales, salesQ)}
          hint="Orders confirmed in this period"
          icon={ShoppingBag}
          tone="violet"
          to="/reporting"
          periodLabel={`(${periodQualifier})`}
        />
        <KpiCard
          label="Verified collections"
          value={saleMoney(salesQ.data?.verifiedCollections, salesQ)}
          hint="Payments verified in this period"
          icon={Wallet}
          tone="teal"
          to="/finance/payments"
          periodLabel={`(${periodQualifier})`}
        />
        <KpiCard
          label="Customer outstanding"
          value={saleMoney(outstandingQ.data?.customerOutstanding, outstandingQ)}
          hint="Invoices minus verified payments and credits"
          icon={Wallet}
          tone="amber"
          to="/balances"
          periodLabel="(Current snapshot · all time)"
        />
        <KpiCard
          label="Pending orders"
          value={snapNum(salesQ.data?.pendingOrders, salesQ)}
          hint="Orders awaiting review"
          icon={ClipboardCheck}
          tone="blue"
          to="/orders?status=pending"
          periodLabel="(Current snapshot)"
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
              <SnapshotItem label="Batches mixing" value={productionQ.data.batchesMixing} to="/production" note="(Current snapshot)" />
              <SnapshotItem label="Batches in QC hold" value={productionQ.data.batchesQcHold} to="/production" note="(Current snapshot)" />
              <SnapshotItem label="Released this period" value={productionQ.data.releasedThisPeriod} to="/production" note={`(${periodQualifier})`} />
              <SnapshotItem label="Output this period (L)" value={productionQ.data.outputLitersThisPeriod} to="/production" note={`(${periodQualifier})`} />
              <SnapshotItem label="Raw material types tracked" value={productionQ.data.rawMaterialTypes} to="/production" note="(Current snapshot)" />
              <SnapshotItem label="Below reorder level" value={productionQ.data.belowReorderLevel} to="/production" note="(Current snapshot)" />
            </div>
          )}
          <p className="admin-data-source">
            Sources: production_batches (status/completed_at), production_materials (active), production_inventory_balances().
            Period: {from} to {to}. Snapshots reflect current state.
          </p>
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
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label="Payroll paid"
                value={formatMoney(financeQ.data.payrollPaid, language)}
                to="/finance/payroll"
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label="Disbursed"
                value={formatMoney(financeQ.data.disbursed, language)}
                to="/finance/disbursements"
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label="Requests pending"
                value={financeQ.data.requestsPending}
                to="/finance/requests"
                note="(Current snapshot)"
              />
              <SnapshotItem
                label="Finance request balances"
                value={formatMoney(financeQ.data.requestsOutstanding, language)}
                to="/finance/requests"
                note="(Current snapshot · finance advances only)"
              />
            </div>
          )}
          <p className="admin-data-source">
            Sources: finance_summary RPC, payroll_slips. Period: {from} to {to}.
            Payroll reported separately to avoid double-count. Finance request balances are distinct from customer outstanding.
          </p>
        </article>

        {/* Inventory */}
        <article className="card admin-department-card admin-department-sales">
          <DeptHeading icon={Package} dept="sales" number="DEPARTMENT 03" title="Inventory" to="/inventory" />
          {inventoryQ.isPending ? <Loading /> : inventoryQ.isError ? (
            <ErrorNotice error={inventoryQ.error} retry={() => inventoryQ.refetch()} />
          ) : (
            <div className="admin-inventory-grid">
              <div className="admin-inventory-stat">
                <span>Active product variants</span>
                <strong>{inventoryQ.data.activeVariants}</strong>
                <small>(Current snapshot)</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Total on-hand units</span>
                <strong>{inventoryQ.data.totalOnHand.toLocaleString()}</strong>
                <small>(Current snapshot)</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Total available units</span>
                <strong>{inventoryQ.data.totalAvailable.toLocaleString()}</strong>
                <small>(Saleable · current snapshot)</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Reserved</span>
                <strong>{inventoryQ.data.totalReserved.toLocaleString()}</strong>
                <small>(Current snapshot)</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Scheduled</span>
                <strong>{inventoryQ.data.totalScheduled.toLocaleString()}</strong>
                <small>(Current snapshot)</small>
              </div>
            </div>
          )}
          <p className="admin-data-source">Source: logistics_inventory_summary(). All figures are current snapshots. Units are pieces/bottles.</p>
        </article>

        {/* Sales + HR split */}
        <article className="card admin-department-card">
          <div className="admin-two-col">
            {/* Sales sub-section */}
            <div>
              <DeptHeading icon={ShoppingBag} dept="sales" number="DEPARTMENT 04" title="Sales" to="/sales" />
              {salesQ.isPending ? <Loading /> : salesQ.isError ? (
                <ErrorNotice error={salesQ.error} retry={() => salesQ.refetch()} />
              ) : (
                <div className="admin-snapshot-grid">
                  <SnapshotItem
                    label="Registered customers"
                    value={salesQ.data.registeredCustomers}
                    to="/clients"
                    note="(Current snapshot · all registered)"
                  />
                  <SnapshotItem
                    label="Pending orders"
                    value={salesQ.data.pendingOrders}
                    to="/orders?status=pending"
                    note="(Current snapshot)"
                  />
                  <SnapshotItem
                    label="Overdue orders"
                    value={salesQ.data.overdueOrders}
                    to="/balances"
                    note="(Current snapshot)"
                  />
                  <SnapshotItem
                    label="Follow-ups due"
                    value={salesQ.data.followupsDue}
                    to="/visits"
                    note="(Current snapshot)"
                  />
                </div>
              )}
            </div>

            {/* HR sub-section */}
            <div>
              <DeptHeading icon={Users} dept="hr" number="DEPARTMENT 05" title="HR" to="/staffs?tab=team" />
              {hrQ.isPending ? <Loading /> : hrQ.isError ? (
                <ErrorNotice error={hrQ.error} retry={() => hrQ.refetch()} />
              ) : (
                <>
                  <div className="admin-snapshot-grid">
                    <SnapshotItem
                      label="Active employees"
                      value={hrQ.data.activeEmployees}
                      to="/staffs?tab=team"
                      note="(Current snapshot)"
                    />
                    <SnapshotItem
                      label="Inactive employees"
                      value={hrQ.data.inactiveEmployees}
                      to="/staffs?tab=team"
                      note="(Current snapshot)"
                    />
                  </div>
                  <div className="admin-module-preservation-note" style={{ marginTop: 10 }}>
                    <FlaskConical size={14} />
                    <span>Attendance data covers salesperson check-ins only — not company-wide employee attendance.</span>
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

      {!trendsQ.isError && trendsQ.data && trendsQ.data.length > 0 && (
        <section className="admin-trends-section">
          <div className="admin-section-divider">
            <h2>Sales trend</h2>
            <p>6-month confirmed sales · {from} to {to}</p>
          </div>
          <div className="admin-trends-grid">
            {trendsQ.data.map((row: Row) => (
              <div key={row.month} className="admin-trend-item">
                <span>{row.month}</span>
                <strong>{formatMoney(row.monthly_sales, language)}</strong>
              </div>
            ))}
          </div>
          <TrendLine values={trendsQ.data.map((r: Row) => Number(r.monthly_sales || 0))} label="6-month sales trend" />
        </section>
      )}

      {/* Lower grid (preserved from M1) */}
      <section className="admin-lower-grid">
        <article className="card admin-attention-card">
          <div className="admin-panel-heading">
            <div>
              <span className="eyebrow">CENTRAL OVERSIGHT</span>
              <h2>Items requiring attention</h2>
              <p>Open the originating department record to review the request.</p>
            </div>
            <Link to="/admin/approvals" className="admin-approvals-shortcut">
              <ShieldCheck size={16}/> Open Approval Centre <ArrowUpRight size={14}/>
            </Link>
            <BellRing size={20} />
          </div>
          {operationsQ.isPending ? <Loading /> : operationsQ.isError ? (
            <ErrorNotice error={operationsQ.error} retry={() => operationsQ.refetch()} />
          ) : (
            <div className="admin-queue-list">
              {pendingRows.map(item => (
                <Link key={item.key} to={item.to} className="admin-queue-row">
                  <span className={`admin-queue-icon queue-${item.key}`}><item.icon size={17} /></span>
                  <span className="admin-queue-label">{item.label}</span>
                  <strong>{item.count ?? 0}</strong>
                  <ArrowUpRight size={15} />
                </Link>
              ))}
              <Link to="/finance/requests" className="admin-queue-row">
                <span className="admin-queue-icon queue-finance"><Wallet size={17} /></span>
                <span className="admin-queue-label">Finance requests pending</span>
                <strong>{financeQ.data?.requestsPending ?? '—'}</strong>
                <ArrowUpRight size={15} />
              </Link>
            </div>
          )}
        </article>

        <article className="card admin-activity-card">
          <div className="admin-panel-heading">
            <div>
              <span className="eyebrow">CROSS-DEPARTMENT FEED</span>
              <h2>Recent activity</h2>
              <p>Latest updates returned by the existing activity workload.</p>
            </div>
            <Activity size={20} />
          </div>
          {operationsQ.isPending ? <Loading /> : operationsQ.isError ? (
            <ErrorNotice error={operationsQ.error} retry={() => operationsQ.refetch()} />
          ) : operationsQ.data.activity.length === 0 ? (
            <div className="admin-empty-state">
              <CheckCircle2 size={22} />
              <span>No recent activity records.</span>
            </div>
          ) : (
            <div className="admin-activity-list">
              {operationsQ.data.activity.slice(0, 7).map((row: Row) => (
                <Link
                  key={`${row._section}-${row.id}`}
                  to={`/${row._section}?record=${row.id}`}
                  className="admin-activity-row"
                >
                  <span className="admin-activity-marker" />
                  <span className="admin-activity-copy">
                    <strong>{row._people?.[row.submitted_by ?? row.salesperson_id] ?? `Record #${row.id}`}</strong>
                    <small>{row._section} · #{row.id}{row._client ? ` · ${row._client}` : ''}</small>
                  </span>
                  <time>{formatBusinessDateTime(row.updated_at ?? row.created_at, language)}</time>
                  <ArrowUpRight size={14} />
                </Link>
              ))}
            </div>
          )}
        </article>
      </section>

      {/* Framework note (preserved from M1) */}
      <section className="admin-framework-note">
        <div>
          <ShieldCheck size={19} />
          <span>
            <strong>Administrator framework retained</strong>
            <small>Settings · Production · Finance · Sales · HR — follow the exact hierarchy from the approved workbook.</small>
          </span>
        </div>
        <Link to="/admin/modules/permission-start-stop">
          Review settings requirement <ArrowUpRight size={15} />
        </Link>
      </section>

      <div className="admin-mgmt-shortcuts">
        <Link to="/admin/approvals" className="admin-mgmt-shortcut-item"><ShieldCheck size={14}/>Approval Centre</Link>
        <Link to="/admin/reports" className="admin-mgmt-shortcut-item"><BarChart3 size={14}/>Reports</Link>
        <Link to="/admin/audit" className="admin-mgmt-shortcut-item"><History size={14}/>Audit</Link>
        <Link to="/admin/users" className="admin-mgmt-shortcut-item"><Users size={14}/>Users</Link>
      </div>

      <div className="admin-exec-footnote">
        <Clock3 size={14} /> Business date: {today} · All dates and reporting periods follow the existing Africa/Nairobi business-time conventions.
      </div>
    </main>
  );
}
