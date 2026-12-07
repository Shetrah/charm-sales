import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FileText, Receipt, Route } from 'lucide-react';
import { rpc } from './lib/supabase';
import { supabase } from './lib/supabase';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { addBusinessDays, businessInputToInstant, formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { periodPresets, fetchAdminSales, type AdminPeriod } from './lib/adminOverview';
import { Loading, ErrorNotice } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';

type Tab = 'Performance' | 'Customers' | 'Orders' | 'Field Activity';
const TABS: Tab[] = ['Performance', 'Customers', 'Orders', 'Field Activity'];

type LifecycleFilter = 'all' | 'active' | 'prospective' | 'declined';

function PeriodBar({
  period, onSelect, customFrom, customTo, onCustomFrom, onCustomTo, today,
}: {
  period: AdminPeriod; onSelect: (p: AdminPeriod) => void;
  customFrom: string; customTo: string;
  onCustomFrom: (v: string) => void; onCustomTo: (v: string) => void; today: string;
}) {
  const presets = useMemo(() => periodPresets(today), [today]);
  const isCustom = !presets.some(p => p.from === period.from && p.to === period.to);
  return (
    <>
      <div className="admin-period-bar">
        {presets.map(p => (
          <button key={p.label} type="button"
            className={`admin-period-btn${!isCustom && period.label === p.label ? ' active' : ''}`}
            onClick={() => onSelect(p)}>{p.label}</button>
        ))}
        <button type="button"
          className={`admin-period-btn${isCustom ? ' active' : ''}`}
          onClick={() => onSelect({ from: customFrom, to: customTo, label: 'Custom' })}>Custom</button>
      </div>
      {isCustom && (
        <div className="admin-period-custom">
          <label htmlFor="sales-period-from">From</label>
          <input id="sales-period-from" type="date" value={customFrom} max={customTo}
            onChange={e => { if (e.target.value) { onCustomFrom(e.target.value); onSelect({ from: e.target.value, to: customTo, label: 'Custom' }); } }}/>
          <label htmlFor="sales-period-to">To</label>
          <input id="sales-period-to" type="date" value={customTo} min={customFrom} max={today}
            onChange={e => { if (e.target.value) { onCustomTo(e.target.value); onSelect({ from: customFrom, to: e.target.value, label: 'Custom' }); } }}/>
        </div>
      )}
    </>
  );
}
export default function AdminSalesOverview({ scope, profile }: { scope: string; profile: Profile }) {
  const { language, t } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];
  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [customFrom, setCustomFrom] = useState(defaultPeriod.from);
  const [customTo, setCustomTo] = useState(defaultPeriod.to);
  const [tab, setTab] = useState<Tab>('Performance');
  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilter>('all');

  const { from, to } = period;

  const kpiQuery = useQuery({
    queryKey: [scope, 'admin-sales', 'kpi', from, to],
    queryFn: () => fetchAdminSales(from, to),
  });

  const summaryQuery = useQuery({
    queryKey: [scope, 'admin-sales', 'summary', from, to],
    enabled: tab === 'Performance',
    queryFn: async () => {
      const data = await rpc<Row>('monthly_summary', { p_month: from });
      return data;
    },
  });

  const customersQuery = useQuery({
    queryKey: [scope, 'admin-sales', 'customers', from, to, lifecycleFilter],
    enabled: tab === 'Customers',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      let q = supabase.from('clients')
        .select('id,name,contact,phone,location,lifecycle_status,salesperson_id,created_at')
        .order('name');
      if (lifecycleFilter !== 'all') q = q.eq('lifecycle_status', lifecycleFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data as Row[];
    },
  });

  const ordersQuery = useQuery({
    queryKey: [scope, 'admin-sales', 'orders', from, to],
    enabled: tab === 'Orders',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.from('orders')
        .select('id,client_id,total,status,confirmed_at,due_date,salesperson_id')
        .gte('confirmed_at', from).lte('confirmed_at', to + 'T23:59:59')
        .order('id', { ascending: false });
      if (error) throw error;
      return data as Row[];
    },
  });

  const visitsQuery = useQuery({
    queryKey: [scope, 'admin-sales', 'visits', from, to],
    enabled: tab === 'Field Activity',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.from('visits')
        .select('*').gte('check_in_at', businessInputToInstant(`${from}T00:00`)).lt('check_in_at', businessInputToInstant(`${addBusinessDays(to, 1)}T00:00`)).order('check_in_at', { ascending: false }).limit(500);
      if (error) throw error;
      const visits = (data ?? []) as Row[];
      if (!visits.length) return [];
      const clientIds = [...new Set(visits.map(row => row.client_id))];
      const ownerIds = [...new Set(visits.map(row => row.salesperson_id))];
      const [clients, people] = await Promise.all([
        supabase.from('clients').select('id,name').in('id', clientIds),
        supabase.from('users').select('id,name,staff_code').in('id', ownerIds),
      ]);
      if (clients.error) throw clients.error;
      if (people.error) throw people.error;
      const clientNames = new Map((clients.data ?? []).map(row => [row.id, row.name]));
      const staff = new Map((people.data ?? []).map(row => [row.id, row]));
      return visits.map(row => ({ ...row, client_name: clientNames.get(row.client_id), salesperson_name: staff.get(row.salesperson_id)?.name, staff_code: staff.get(row.salesperson_id)?.staff_code }));
    },
  });

  const kpi = kpiQuery.data;
  const orderRows = ordersQuery.data ?? [];
  const statusCounts = orderRows.reduce((acc: Record<string, number>, r: Row) => {
    const s = String(r.status ?? 'unknown');
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <main className="content admin-dept-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CHARM KENYA — SALES</span>
          <h1>{t('salesOverview')}</h1>
        </div>
        <PeriodBar period={period} onSelect={setPeriod}
          customFrom={customFrom} customTo={customTo}
          onCustomFrom={setCustomFrom} onCustomTo={setCustomTo} today={today}/>
      </div>

      <div className="admin-kpi-strip">
        {kpiQuery.isPending ? <Loading/> : kpiQuery.isError ? <ErrorNotice error={kpiQuery.error} retry={() => kpiQuery.refetch()}/> : (
          <>
            <div className="admin-kpi-card admin-kpi-teal">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('confirmedSales')}</span></div>
              <div className="admin-kpi-value">{formatMoney(kpi?.confirmedSales ?? '0.00', language)}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{period.label}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-amber">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('pendingOrdersKpi')}</span></div>
              <div className="admin-kpi-value">{kpi?.pendingOrders ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-violet">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('registeredCustomers')}</span></div>
              <div className="admin-kpi-value">{kpi?.registeredCustomers ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-blue">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('overdueOrders')}</span></div>
              <div className="admin-kpi-value">{kpi?.overdueOrders ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
          </>
        )}
      </div>

      <section className="admin-sales-workflows" aria-label={t('fieldSalesOversight')}>
        <header><div><span className="eyebrow">{t('fieldSalesOversight')}</span><p>{t('fieldSalesOversightHint')}</p></div></header>
        <div className="admin-sales-workflow-grid">
          <article className="admin-sales-workflow-card is-pink">
            <span className="admin-sales-workflow-icon"><Receipt size={18}/></span>
            <div><h2>{t('dailyTravelExpenseRequest')}</h2><p>{t('dailyTravelExpenseRequestHint')}</p></div>
            <Link to="/expenses?tab=requests">{t('reviewTravelRequests')} <ArrowUpRight size={15}/></Link>
          </article>
          <article className="admin-sales-workflow-card is-blue">
            <span className="admin-sales-workflow-icon"><Route size={18}/></span>
            <div><h2>{t('routeReportsAndTracking')}</h2><p>{t('routeReportsAndTrackingHint')}</p></div>
            <div className="admin-sales-workflow-links">
              <Link to="/plans?tab=itineraries">{t('reviewItineraries')} <ArrowUpRight size={15}/></Link>
              <Link to="/plans?tab=tripTracking">{t('openTripTracking')} <ArrowUpRight size={15}/></Link>
            </div>
          </article>
          <article className="admin-sales-workflow-card is-green">
            <span className="admin-sales-workflow-icon"><FileText size={18}/></span>
            <div><h2>{t('dailyWorkReport')}</h2><p>{t('dailyWorkReportHint')}</p></div>
            <Link to="/reports">{t('reviewWorkReports')} <ArrowUpRight size={15}/></Link>
          </article>
        </div>
      </section>

      <div className="admin-dept-tabs">
        {TABS.map(tabItem => (
          <button key={tabItem} type="button"
            className={`admin-dept-tab${tab === tabItem ? ' active' : ''}`}
            onClick={() => setTab(tabItem)}>
            {tabItem === 'Performance' ? t('salesPerformance')
              : tabItem === 'Customers' ? t('clients')
              : tabItem === 'Orders' ? t('orders')
              : t('fieldActivity')}
          </button>
        ))}
      </div>

      {tab === 'Performance' && (
        <div>
          {summaryQuery.isPending ? <Loading/> : summaryQuery.isError ? <ErrorNotice error={summaryQuery.error} retry={() => summaryQuery.refetch()}/> : (
            <>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 16, fontSize: 11.5 }}>
                <div><span style={{ color: 'var(--cm-muted)' }}>Monthly Sales: </span><strong>{formatMoney(String(summaryQuery.data?.monthly_sales ?? '0.00'), language)}</strong></div>
                <div><span style={{ color: 'var(--cm-muted)' }}>Outstanding: </span><strong>{formatMoney(String(summaryQuery.data?.outstanding ?? '0.00'), language)}</strong></div>
                <div><span style={{ color: 'var(--cm-muted)' }}>Pending Orders: </span><strong>{summaryQuery.data?.pending_orders ?? 0}</strong></div>
                <div><span style={{ color: 'var(--cm-muted)' }}>Clients: </span><strong>{summaryQuery.data?.clients ?? 0}</strong></div>
              </div>
              {Array.isArray(summaryQuery.data?.team) && (summaryQuery.data.team as Row[]).length > 0 && (
                <>
                  <h3 style={{ fontSize: 12, fontWeight: 720, marginBottom: 8 }}>Team Performance</h3>
                  <div className="admin-dept-table-wrap">
                    <table className="admin-dept-table">
                      <thead><tr><th>Name</th><th>Sales</th></tr></thead>
                      <tbody>
                        {(summaryQuery.data.team as Row[]).map((r: Row, i: number) => (
                          <tr key={i}><td>{r.name ?? '—'}</td><td>{formatMoney(String(r.sales ?? '0.00'), language)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              <p style={{ fontSize: 10.5, color: 'var(--cm-muted)', marginTop: 10 }}>
                {t('fullTimePartTimeNote')}
              </p>
            </>
          )}
        </div>
      )}

      {tab === 'Customers' && (
        <div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['all', 'active', 'prospective', 'declined'] as LifecycleFilter[]).map(s => (
              <button key={s} type="button"
                className={`admin-period-btn${lifecycleFilter === s ? ' active' : ''}`}
                onClick={() => setLifecycleFilter(s)}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
          <p style={{ fontSize: 10.5, color: 'var(--cm-muted)', marginBottom: 10 }}>
            Agent/Wholesaler/Store classification is pending business mapping. Filtering by customer type is not yet supported.
          </p>
          {customersQuery.isPending ? <Loading/> : customersQuery.isError ? <ErrorNotice error={customersQuery.error} retry={() => customersQuery.refetch()}/> : (
            <>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Name</th><th>Status</th><th>Contact</th><th>Phone</th><th>Location</th><th>Registered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(customersQuery.data ?? []).map((r: Row) => (
                      <tr key={r.id}>
                        <td>{r.name}</td>
                        <td><span className={`badge ${r.lifecycle_status ?? 'active'}`}>{r.lifecycle_status ?? 'active'}</span></td>
                        <td>{r.contact ?? '—'}</td>
                        <td>{r.phone ?? '—'}</td>
                        <td>{r.location ?? '—'}</td>
                        <td>{r.created_at ? formatBusinessDateTime(r.created_at, language) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 10 }}><Link to="/clients">View All Clients →</Link></div>
            </>
          )}
        </div>
      )}

      {tab === 'Orders' && (
        <div>
          {ordersQuery.isPending ? <Loading/> : ordersQuery.isError ? <ErrorNotice error={ordersQuery.error} retry={() => ordersQuery.refetch()}/> : (
            <>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10, fontSize: 11.5 }}>
                {Object.entries(statusCounts).map(([s, n]) => (
                  <span key={s}><span className={`badge ${s}`}>{s}</span> {n}</span>
                ))}
              </div>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr><th>ID</th><th>Total</th><th>Status</th><th>Confirmed</th><th>Due Date</th></tr>
                  </thead>
                  <tbody>
                    {orderRows.map((r: Row) => (
                      <tr key={r.id}>
                        <td>#{r.id}</td>
                        <td>{formatMoney(r.total ?? '0.00', language)}</td>
                        <td><span className={`badge ${r.status}`}>{r.status}</span></td>
                        <td>{r.confirmed_at ? formatBusinessDateTime(r.confirmed_at, language) : '—'}</td>
                        <td>{r.due_date ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 10 }}><Link to="/orders">View All Orders →</Link></div>
            </>
          )}
        </div>
      )}

      {tab === 'Field Activity' && (
        <div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12, fontSize: 11.5 }}>
            <div><span style={{ color: 'var(--cm-muted)' }}>Recent visits: </span><strong>{visitsQuery.data?.length ?? 0}</strong></div>
            <div><span style={{ color: 'var(--cm-muted)' }}>Follow-ups due: </span><strong>{kpi?.followupsDue ?? 0}</strong></div>
            <div><span style={{ color: 'var(--cm-muted)' }}>Overdue orders: </span><strong>{kpi?.overdueOrders ?? 0}</strong></div>
          </div>
          {visitsQuery.isPending ? <Loading/> : visitsQuery.isError ? <ErrorNotice error={visitsQuery.error} retry={() => visitsQuery.refetch()}/> : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr><th>Salesperson / staff ID</th><th>Client</th><th>Outcome / discussion</th><th>Visit Date</th><th>Opportunity</th><th>Follow-up / owner / due</th></tr>
                </thead>
                <tbody>
                  {(visitsQuery.data ?? []).map((r: Row) => (
                    <tr key={r.id}>
                      <td>{r.salesperson_name ?? `#${r.salesperson_id}`}<small style={{ display: 'block', color: 'var(--cm-muted)' }}>{r.staff_code ?? `#${r.salesperson_id}`}</small></td>
                      <td>{r.client_name ?? r.client_id ?? '—'}</td>
                      <td>{r.outcome ?? (r.check_out_at ? 'Completed' : 'In progress')}{r.discussion && <small style={{ display: 'block', color: 'var(--cm-muted)' }}>{r.discussion}</small>}</td>
                      <td>{r.check_in_at ? formatBusinessDateTime(r.check_in_at, language) : r.visit_date ?? '—'}</td>
                      <td>{r.sales_opportunities ?? '—'}</td>
                      <td>{r.next_action ?? '—'}<small style={{ display: 'block', color: 'var(--cm-muted)' }}>{r.follow_up_owner ? `Owner #${r.follow_up_owner}` : 'Unassigned'} · {r.follow_up_date ?? 'No due date'}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
