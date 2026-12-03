import { useEffect, useMemo, useState } from 'react';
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
import { supabase } from './lib/supabase';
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
  fetchAdminMonthlyTrend,
  type AdminPeriod,
  type AdminMonthlyTrend,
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
  const { t } = usePreferences();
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
          {t('customRange')}
        </button>
      </div>
      {isCustom && (
        <div className="admin-period-custom">
          <label htmlFor="admin-period-from">{t('fromDate')}</label>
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
          <label htmlFor="admin-period-to">{t('toDate')}</label>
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
  const { t } = usePreferences();
  return (
    <div className="admin-section-heading">
      <div className={`admin-department-mark admin-department-${dept}`}><Icon size={18} /></div>
      <div>
        <span className="eyebrow">{number}</span>
        <h2>{title}</h2>
      </div>
      <Link to={to} className="admin-open-link">{t('openDept')} <ArrowUpRight size={15} /></Link>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

function TrendLine({ rows, language }: { rows: AdminMonthlyTrend[]; language: string }) {
  const { t } = usePreferences();
  const width = 1000, height = 310, left = 78, right = 22, top = 20, bottom = 42;
  const values = rows.flatMap(row => [Number(row.sales) || 0, Number(row.expenses) || 0, Number(row.payroll) || 0]);
  if (!rows.length || values.every(value => value === 0)) return <div className="admin-chart-empty">{t('noMonthlyFinancialActivity')}</div>;
  const max = Math.max(1, ...values) * 1.12;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const x = (index: number) => left + index * (plotWidth / Math.max(1, rows.length - 1));
  const y = (value: number) => top + plotHeight - (value / max) * plotHeight;
  const axisMoney = (value: number) => `KES ${new Intl.NumberFormat(language === 'zh' ? 'zh-CN' : 'en-KE', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`;
  const series = [
    { key: 'sales', label: t('confirmedSalesSeries'), color: '#4823b6' },
    { key: 'expenses', label: t('operatingExpensesSeries'), color: '#009b91' },
    { key: 'payroll', label: t('paidPayrollSeries'), color: '#dd9a26' },
  ] as const;
  const tickValues = Array.from({ length: 5 }, (_, i) => max * i / 4);
  return <div className="admin-chart-wrap">
    <div className="admin-chart-legend">{series.map(item => <span key={item.key}><i style={{ background: item.color }}/>{item.label}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} className="admin-trend-svg admin-trend-chart" role="img" aria-label={t('monthlyFinancialChartLabel')}>
      {tickValues.map((tick, i) => <g key={i}><line x1={left} x2={width-right} y1={y(tick)} y2={y(tick)} className="admin-chart-gridline"/><text x={left-12} y={y(tick)+4} textAnchor="end" className="admin-chart-axis-label">{axisMoney(tick)}</text></g>)}
      {series.map(item => {
        const points = rows.map((row, index) => `${x(index)},${y(Number(row[item.key]) || 0)}`).join(' ');
        return <g key={item.key}><polyline points={points} fill="none" stroke={item.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>{rows.map((row,index)=><circle key={row.month} cx={x(index)} cy={y(Number(row[item.key])||0)} r="4" fill={item.color} stroke="var(--cm-surface)" strokeWidth="2"><title>{`${row.month} · ${item.label}: ${formatMoney(row[item.key], language)}`}</title></circle>)}</g>;
      })}
      {rows.map((row,index)=><text key={row.month} x={x(index)} y={height-12} textAnchor="middle" className="admin-chart-axis-label">{row.month.slice(2)}</text>)}
    </svg>
  </div>;
}

export default function AdminDashboard({ scope, profile }: { scope: string; profile: Profile }) {
  const { language, t } = usePreferences();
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
    queryKey: [scope, 'admin-exec-snapshot', 'monthly-financial-trends', today.slice(0, 7)],
    queryFn: () => fetchAdminMonthlyTrend(today.slice(0, 7)),
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (!supabase) return;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const monthlyTables = ['orders', 'finance_expense_items', 'payroll_slips'];
    const channel = supabase.channel(`admin-monthly-trends:${scope}`);
    for (const table of monthlyTables) {
      channel.on('postgres_changes', { event: '*', schema: 'charm', table }, () => {
        if (refreshTimer) return;
        refreshTimer = setTimeout(() => {
          refreshTimer = undefined;
          void queryClient.invalidateQueries({ queryKey: [scope, 'admin-exec-snapshot', 'monthly-financial-trends'] });
        }, 400);
      });
    }
    channel.subscribe();
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase?.removeChannel(channel);
    };
  }, [scope, queryClient]);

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
    { key: 'orders', label: t('orders'), count: operationsQ.data?.counts.orders, to: '/orders?status=pending', icon: ShoppingBag },
    { key: 'payments', label: t('paymentQueue'), count: operationsQ.data?.counts.payments, to: '/finance/payments?status=pending', icon: Wallet },
    { key: 'plans', label: t('planQueue'), count: operationsQ.data?.counts.plans, to: '/field?tab=approvals', icon: CalendarDays },
    { key: 'expenses', label: t('expenseQueue'), count: operationsQ.data?.counts.expenses, to: '/field?tab=approvals', icon: ClipboardCheck },
    { key: 'reports', label: t('reportQueue'), count: operationsQ.data?.counts.reports, to: '/reports?status=pending', icon: FileText },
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
            <span className="eyebrow">CHARM COMPANY HUB · {t('centralAdministration').toUpperCase()}</span>
            <h1>{t('executiveDashboard')}</h1>
            <p>Company-wide visibility drawn from the records maintained by each department.</p>
            <div className="admin-exec-meta">
              <span className="admin-live-dot" />
              {t('autoRefreshedData')}
              <span className="admin-meta-separator">·</span>
              {t('lastUpdated')} {lastUpdated}
            </div>
          </div>
          <div className="admin-exec-controls">
            <DynamicButton
              className="admin-refresh-button"
              aria-label={t('refreshDashboard')}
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
          label={t('confirmedSales')}
          value={saleMoney(salesQ.data?.confirmedSales, salesQ)}
          hint="Orders confirmed in this period"
          icon={ShoppingBag}
          tone="violet"
          to="/reporting"
          periodLabel={`(${periodQualifier})`}
        />
        <KpiCard
          label={t('verifiedCollections')}
          value={saleMoney(salesQ.data?.verifiedCollections, salesQ)}
          hint="Payments verified in this period"
          icon={Wallet}
          tone="teal"
          to="/finance/payments"
          periodLabel={`(${periodQualifier})`}
        />
        <KpiCard
          label={t('customerOutstanding')}
          value={saleMoney(outstandingQ.data?.customerOutstanding, outstandingQ)}
          hint={t('invoicesMinusPayments')}
          icon={Wallet}
          tone="amber"
          to="/balances"
          periodLabel={`(${t('currentSnapshot')} · all time)`}
        />
        <KpiCard
          label={t('pendingOrdersKpi')}
          value={snapNum(salesQ.data?.pendingOrders, salesQ)}
          hint={t('ordersAwaitingReview')}
          icon={ClipboardCheck}
          tone="blue"
          to="/orders?status=pending"
          periodLabel={`(${t('currentSnapshot')})`}
        />
      </section>

      {/* Department grid */}
      <section className="admin-department-grid" aria-label="Department overview">

        {/* Production */}
        <article className="card admin-department-card admin-department-production">
          <DeptHeading icon={Factory} dept="production" number="DEPARTMENT 01" title={t('deptProduction')} to="/production" />
          {productionQ.isPending ? <Loading /> : productionQ.isError ? (
            <ErrorNotice error={productionQ.error} retry={() => productionQ.refetch()} />
          ) : (
            <div className="admin-snapshot-grid">
              <SnapshotItem label={t('batchesMixing')} value={productionQ.data.batchesMixing} to="/production" note={`(${t('currentSnapshot')})`} />
              <SnapshotItem label={t('batchesInQcHold')} value={productionQ.data.batchesQcHold} to="/production" note={`(${t('currentSnapshot')})`} />
              <SnapshotItem label={t('releasedThisPeriod')} value={productionQ.data.releasedThisPeriod} to="/production" note={`(${periodQualifier})`} />
              <SnapshotItem label={t('outputThisPeriod')} value={productionQ.data.outputLitersThisPeriod} to="/production" note={`(${periodQualifier})`} />
              <SnapshotItem label="Raw material types tracked" value={productionQ.data.rawMaterialTypes} to="/production" note={`(${t('currentSnapshot')})`} />
              <SnapshotItem label={t('belowReorderLevel')} value={productionQ.data.belowReorderLevel} to="/production" note={`(${t('currentSnapshot')})`} />
            </div>
          )}
          <p className="admin-data-source">
            Sources: production_batches (status/completed_at), production_materials (active), production_inventory_balances().
            Period: {from} to {to}. Snapshots reflect current state.
          </p>
        </article>

        {/* Finance */}
        <article className="card admin-department-card admin-department-finance">
          <DeptHeading icon={Wallet} dept="finance" number="DEPARTMENT 02" title={t('deptFinance')} to="/finance" />
          {financeQ.isPending ? <Loading /> : financeQ.isError ? (
            <ErrorNotice error={financeQ.error} retry={() => financeQ.refetch()} />
          ) : (
            <div className="admin-snapshot-grid">
              <SnapshotItem
                label={t('operatingExpenses')}
                value={formatMoney(financeQ.data.operatingExpenses, language)}
                to="/finance/expenses"
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label={t('payrollPaidPeriod')}
                value={formatMoney(financeQ.data.payrollPaid, language)}
                to="/finance/payroll"
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label={t('disbursedPeriod')}
                value={formatMoney(financeQ.data.disbursed, language)}
                to="/finance/disbursements"
                note={`(${periodQualifier})`}
              />
              <SnapshotItem
                label={t('requestsPending')}
                value={financeQ.data.requestsPending}
                to="/finance/requests"
                note={`(${t('currentSnapshot')})`}
              />
              <SnapshotItem
                label="Finance request balances"
                value={formatMoney(financeQ.data.requestsOutstanding, language)}
                to="/finance/requests"
                note={`(${t('currentSnapshot')} · ${t('financeAdvancesOnly').toLowerCase()})`}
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
          <DeptHeading icon={Package} dept="sales" number="DEPARTMENT 03" title={t('deptInventory')} to="/inventory" />
          {inventoryQ.isPending ? <Loading /> : inventoryQ.isError ? (
            <ErrorNotice error={inventoryQ.error} retry={() => inventoryQ.refetch()} />
          ) : (
            <div className="admin-inventory-grid">
              <div className="admin-inventory-stat">
                <span>Active product variants</span>
                <strong>{inventoryQ.data.activeVariants}</strong>
                <small>({t('currentSnapshot')})</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Total on-hand units</span>
                <strong>{inventoryQ.data.totalOnHand.toLocaleString()}</strong>
                <small>({t('currentSnapshot')})</small>
              </div>
              <div className="admin-inventory-stat">
                <span>Total available units</span>
                <strong>{inventoryQ.data.totalAvailable.toLocaleString()}</strong>
                <small>(Saleable · {t('currentSnapshot').toLowerCase()})</small>
              </div>
              <div className="admin-inventory-stat">
                <span>{t('reservedUnits')}</span>
                <strong>{inventoryQ.data.totalReserved.toLocaleString()}</strong>
                <small>({t('currentSnapshot')})</small>
              </div>
              <div className="admin-inventory-stat">
                <span>{t('scheduledUnits')}</span>
                <strong>{inventoryQ.data.totalScheduled.toLocaleString()}</strong>
                <small>({t('currentSnapshot')})</small>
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
              <DeptHeading icon={ShoppingBag} dept="sales" number="DEPARTMENT 04" title={t('deptSales')} to="/sales" />
              {salesQ.isPending ? <Loading /> : salesQ.isError ? (
                <ErrorNotice error={salesQ.error} retry={() => salesQ.refetch()} />
              ) : (
                <div className="admin-snapshot-grid">
                  <SnapshotItem
                    label={t('registeredCustomers')}
                    value={salesQ.data.registeredCustomers}
                    to="/clients"
                    note={`(${t('currentSnapshot')} · all registered)`}
                  />
                  <SnapshotItem
                    label={t('pendingOrdersKpi')}
                    value={salesQ.data.pendingOrders}
                    to="/orders?status=pending"
                    note={`(${t('currentSnapshot')})`}
                  />
                  <SnapshotItem
                    label={t('overdueOrders')}
                    value={salesQ.data.overdueOrders}
                    to="/balances"
                    note={`(${t('currentSnapshot')})`}
                  />
                  <SnapshotItem
                    label={t('followupsDue')}
                    value={salesQ.data.followupsDue}
                    to="/visits"
                    note={`(${t('currentSnapshot')})`}
                  />
                </div>
              )}
            </div>

            {/* HR sub-section */}
            <div>
              <DeptHeading icon={Users} dept="hr" number="DEPARTMENT 05" title={t('deptHR')} to="/staffs?tab=team" />
              {hrQ.isPending ? <Loading /> : hrQ.isError ? (
                <ErrorNotice error={hrQ.error} retry={() => hrQ.refetch()} />
              ) : (
                <>
                  <div className="admin-snapshot-grid">
                    <SnapshotItem
                      label={t('activeEmployees')}
                      value={hrQ.data.activeEmployees}
                      to="/staffs?tab=team"
                      note={`(${t('currentSnapshot')})`}
                    />
                    <SnapshotItem
                      label={t('inactiveEmployees')}
                      value={hrQ.data.inactiveEmployees}
                      to="/staffs?tab=team"
                      note={`(${t('currentSnapshot')})`}
                    />
                  </div>
                  <div className="admin-module-preservation-note" style={{ marginTop: 10 }}>
                    <FlaskConical size={14} />
                    <span>{t('attendanceNote')}</span>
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

      {trendsQ.isError ? <section className="admin-trends-section"><ErrorNotice error={trendsQ.error} retry={() => trendsQ.refetch()} /></section> : trendsQ.isPending ? <section className="admin-trends-section"><Loading /></section> : trendsQ.data && (
        <section className="admin-trends-section">
          <div className="admin-section-divider">
            <h2>{t('monthlyFinancialPerformance')}</h2>
            <p>{t('monthlyFinancialPerformanceHint')}</p>
          </div>
          <TrendLine rows={trendsQ.data} language={language} />
          <p className="admin-chart-updated">{trendsQ.isFetching ? t('chartUpdating') : `${t('chartUpdated')} ${formatBusinessTime(trendsQ.dataUpdatedAt)}`} · {t('liveChartFallback')}</p>
        </section>
      )}

      {/* Lower grid (preserved from M1) */}
      <section className="admin-lower-grid">
        <article className="card admin-attention-card">
          <div className="admin-panel-heading">
            <div>
              <span className="eyebrow">{t('centralOversight').toUpperCase()}</span>
              <h2>Items requiring attention</h2>
              <p>Open the originating department record to review the request.</p>
            </div>
            <Link to="/admin/approvals" className="admin-approvals-shortcut">
              <ShieldCheck size={16}/> {t('openApprovalCentre')} <ArrowUpRight size={14}/>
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
        <Link to="/admin/approvals" className="admin-mgmt-shortcut-item"><ShieldCheck size={14}/>{t('approvalCentre')}</Link>
        <Link to="/admin/reports" className="admin-mgmt-shortcut-item"><BarChart3 size={14}/>{t('executiveReports')}</Link>
        <Link to="/admin/audit" className="admin-mgmt-shortcut-item"><History size={14}/>{t('auditActivity')}</Link>
        <Link to="/admin/users" className="admin-mgmt-shortcut-item"><Users size={14}/>{t('userManagementTitle')}</Link>
      </div>

      <div className="admin-exec-footnote">
        <Clock3 size={14} /> Business date: {today} · All dates and reporting periods follow the existing Africa/Nairobi business-time conventions.
      </div>
    </main>
  );
}

