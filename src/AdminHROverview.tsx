import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { rpc } from './lib/supabase';
import { supabase } from './lib/supabase';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { periodPresets, fetchAdminHR, type AdminPeriod } from './lib/adminOverview';
import { Loading, ErrorNotice } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
import { FileText, Briefcase } from 'lucide-react';

type Tab = 'Directory' | 'Attendance' | 'Payroll';
const TABS: Tab[] = ['Directory', 'Attendance', 'Payroll'];

type ActiveFilter = 'all' | 'active' | 'inactive';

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
          <label htmlFor="hr-period-from">From</label>
          <input id="hr-period-from" type="date" value={customFrom} max={customTo}
            onChange={e => { if (e.target.value) { onCustomFrom(e.target.value); onSelect({ from: e.target.value, to: customTo, label: 'Custom' }); } }}/>
          <label htmlFor="hr-period-to">To</label>
          <input id="hr-period-to" type="date" value={customTo} min={customFrom} max={today}
            onChange={e => { if (e.target.value) { onCustomTo(e.target.value); onSelect({ from: customFrom, to: e.target.value, label: 'Custom' }); } }}/>
        </div>
      )}
    </>
  );
}
export default function AdminHROverview({ scope, profile }: { scope: string; profile: Profile }) {
  const { language, t } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];
  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [customFrom, setCustomFrom] = useState(defaultPeriod.from);
  const [customTo, setCustomTo] = useState(defaultPeriod.to);
  const [tab, setTab] = useState<Tab>('Directory');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [empFilter, setEmpFilter] = useState('');

  const { from, to } = period;

  // KPI strip
  const kpiQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'kpi'],
    queryFn: () => fetchAdminHR(),
  });

  const salespersonsQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'salespersons'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { count, error } = await supabase.from('team_directory')
        .select('id', { count: 'exact', head: true }).eq('role', 'salesperson');
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Directory tab
  const directoryQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'directory', activeFilter],
    enabled: tab === 'Directory',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.from('team_directory')
        .select('id,name,email,role,active,staff_code,phone,territory,employment_type').order('name');
      if (error) throw error;
      let rows = data as Row[];
      if (activeFilter === 'active') rows = rows.filter(r => r.active === true);
      if (activeFilter === 'inactive') rows = rows.filter(r => r.active === false);
      return rows;
    },
  });

  // Attendance tab
  const attendanceQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'attendance', from, to],
    enabled: tab === 'Attendance',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('attendance_report', { p_from: from, p_to: to, p_user: null });
      if (error) return null;
      if (!data || (Array.isArray(data) && (data as Row[]).length === 0)) return null;
      return data as Row[];
    },
  });

  // Payroll tab
  const firstOfMonth = from.substring(0, 7) + '-01';
  const [py, pm] = from.substring(0, 7).split('-').map(Number);
  const prevYear = pm === 1 ? py - 1 : py;
  const prevMonthNum = pm === 1 ? 12 : pm - 1;
  const prevMonth = `${prevYear}-${String(prevMonthNum).padStart(2, '0')}-01`;

  const payrollQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'payroll', from],
    enabled: tab === 'Payroll',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('payroll_slips', { p_period: firstOfMonth });
      if (error) throw error;
      return data as Row[];
    },
  });

  const prevPayrollQuery = useQuery({
    queryKey: [scope, 'admin-hr', 'payroll', prevMonth],
    enabled: tab === 'Payroll',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('payroll_slips', { p_period: prevMonth });
      if (error) return [];
      return data as Row[];
    },
  });

  const kpi = kpiQuery.data;

  // Directory role counts
  const dirRows = directoryQuery.data ?? [];
  const filteredDirRows = empFilter
    ? dirRows.filter((r: Row) => r.role !== 'salesperson' || r.employment_type === empFilter)
    : dirRows;
  const roleCounts = dirRows.reduce((acc: Record<string, number>, r: Row) => {
    const role = String(r.role ?? 'unknown');
    acc[role] = (acc[role] ?? 0) + 1;
    return acc;
  }, {});

  // Payroll totals
  const payrollRows = payrollQuery.data ?? [];
  const payrollNetTotal = payrollRows.reduce((sum: number, r: Row) => sum + Number(r.net_pay ?? 0), 0);
  const prevPayrollRows = prevPayrollQuery.data ?? [];
  const prevPayrollNetTotal = prevPayrollRows.reduce((sum: number, r: Row) => sum + Number(r.net_pay ?? 0), 0);
  const payrollDelta = payrollNetTotal - prevPayrollNetTotal;

  // Attendance totals
  const attendanceRows = attendanceQuery.data ?? [];
  const attendanceTotals = attendanceRows.reduce(
    (acc: { full: number; partial: number; incomplete: number; absent: number; leave: number; hours: number }, r: Row) => ({
      full: acc.full + Number(r.full ?? 0),
      partial: acc.partial + Number(r.partial ?? 0),
      incomplete: acc.incomplete + Number(r.incomplete ?? 0),
      absent: acc.absent + Number(r.absent ?? 0),
      leave: acc.leave + Number(r.leave ?? 0),
      hours: acc.hours + Number(r.hours ?? 0),
    }),
    { full: 0, partial: 0, incomplete: 0, absent: 0, leave: 0, hours: 0 },
  );

  return (
    <main className="content admin-dept-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CHARM KENYA — HR</span>
          <h1>{t('hrOverview')}</h1>
        </div>
        <PeriodBar period={period} onSelect={setPeriod}
          customFrom={customFrom} customTo={customTo}
          onCustomFrom={setCustomFrom} onCustomTo={setCustomTo} today={today}/>
      </div>

      <div className="admin-kpi-strip">
        {kpiQuery.isPending ? <Loading/> : kpiQuery.isError ? <ErrorNotice error={kpiQuery.error} retry={() => kpiQuery.refetch()}/> : (
          <>
            <div className="admin-kpi-card admin-kpi-teal">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('activeEmployees')}</span></div>
              <div className="admin-kpi-value">{kpi?.activeEmployees ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-amber">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('inactive')}</span></div>
              <div className="admin-kpi-value">{kpi?.inactiveEmployees ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-violet">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('salespeople')}</span></div>
              <div className="admin-kpi-value">{salespersonsQuery.data ?? '—'}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
          </>
        )}
      </div>

      <div className="admin-dept-tabs">
        {TABS.map(tab_ => (
          <button key={tab_} type="button"
            className={`admin-dept-tab${tab === tab_ ? ' active' : ''}`}
            onClick={() => setTab(tab_)}>
            {tab_ === 'Directory' ? t('employeeDirectory') : tab_ === 'Attendance' ? t('attendance') : t('payrollTab')}
          </button>
        ))}
      </div>

      {tab === 'Directory' && (
        <div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['all', 'active', 'inactive'] as ActiveFilter[]).map(s => (
              <button key={s} type="button"
                className={`admin-period-btn${activeFilter === s ? ' active' : ''}`}
                onClick={() => setActiveFilter(s)}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
            <button type="button"
              className={`admin-period-btn${empFilter === '' ? ' active' : ''}`}
              onClick={() => setEmpFilter('')}>{t('allTypes')}</button>
            <button type="button"
              className={`admin-period-btn${empFilter === 'full_time' ? ' active' : ''}`}
              onClick={() => setEmpFilter('full_time')}>{t('fullTime')}</button>
            <button type="button"
              className={`admin-period-btn${empFilter === 'part_time' ? ' active' : ''}`}
              onClick={() => setEmpFilter('part_time')}>{t('partTime')}</button>
          </div>
          {directoryQuery.isPending ? <Loading/> : directoryQuery.isError ? <ErrorNotice error={directoryQuery.error} retry={() => directoryQuery.refetch()}/> : (
            <>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10, fontSize: 11 }}>
                {Object.entries(roleCounts).map(([role, n]) => (
                  <span key={role} style={{ color: 'var(--cm-muted)' }}>{role}: <strong>{n}</strong></span>
                ))}
              </div>
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr><th>{t('name')}</th><th>{t('role')}</th><th>{t('staffCodeColumn')}</th><th>{t('phoneColumn')}</th><th>{t('territory')}</th><th>{t('status')}</th></tr>
                  </thead>
                  <tbody>
                    {filteredDirRows.map((r: Row) => (
                      <tr key={r.id}>
                        <td><Link to="/staffs?tab=team">{r.name}</Link></td>
                        <td>
                          {r.role ?? '—'}
                          {r.role === 'salesperson' && r.employment_type && (
                            <span className={`emp-badge ${r.employment_type}`}>{r.employment_type === 'full_time' ? t('fullTime') : t('partTime')}</span>
                          )}
                        </td>
                        <td>{r.staff_code ?? '—'}</td>
                        <td>{r.phone ?? '—'}</td>
                        <td>{r.territory ?? '—'}</td>
                        <td><span className={`badge ${r.active ? 'active' : 'inactive'}`}>{r.active ? 'Active' : 'Inactive'}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'Attendance' && (
        <div>
          <div className="admin-alert-banner admin-alert-warning" style={{ marginBottom: 12 }}>
            <span>{t('attendanceNote')}</span>
          </div>
          {attendanceQuery.isPending ? <Loading/> : attendanceQuery.isError ? (
            <div className="notice">Attendance data could not be loaded for this period.</div>
          ) : !attendanceQuery.data ? (
            <div className="notice">Attendance data could not be loaded for this period.</div>
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr><th>Name</th><th>Full</th><th>Partial</th><th>Incomplete</th><th>Absent</th><th>Leave</th><th>Hours</th></tr>
                </thead>
                <tbody>
                  {attendanceRows.map((r: Row, i: number) => (
                    <tr key={r.id ?? i}>
                      <td>{r.name ?? r.employee_name ?? '—'}</td>
                      <td>{r.full ?? 0}</td>
                      <td>{r.partial ?? 0}</td>
                      <td>{r.incomplete ?? 0}</td>
                      <td>{r.absent ?? 0}</td>
                      <td>{r.leave ?? 0}</td>
                      <td>{r.hours ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Totals</td>
                    <td>{attendanceTotals.full}</td>
                    <td>{attendanceTotals.partial}</td>
                    <td>{attendanceTotals.incomplete}</td>
                    <td>{attendanceTotals.absent}</td>
                    <td>{attendanceTotals.leave}</td>
                    <td>{attendanceTotals.hours.toFixed(1)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'Payroll' && (
        <div>
          {payrollQuery.isPending ? <Loading/> : payrollQuery.isError ? <ErrorNotice error={payrollQuery.error} retry={() => payrollQuery.refetch()}/> : (
            <>
              {!prevPayrollQuery.isPending && (
                <div style={{ marginBottom: 10, fontSize: 11.5, color: 'var(--cm-muted)' }}>
                  Net pay vs previous month: <strong style={{ color: payrollDelta >= 0 ? 'var(--cm-teal)' : 'var(--cm-amber)' }}>
                    {payrollDelta >= 0 ? '+' : ''}{formatMoney(payrollDelta.toFixed(2), language)}
                  </strong>
                </div>
              )}
              <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>Employee</th><th>Staff Code</th><th>Basic Salary</th><th>Allowances</th>
                      <th>Deductions</th><th>Net Pay</th><th>Status</th><th>Paid On</th><th>Account</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payrollRows.map((r: Row, i: number) => (
                      <tr key={r.id ?? i}>
                        <td>{r.employee_name ?? '—'}</td>
                        <td>{r.staff_code ?? '—'}</td>
                        <td>{formatMoney(r.basic_salary ?? '0.00', language)}</td>
                        <td>{formatMoney(r.allowances ?? '0.00', language)}</td>
                        <td>{formatMoney(r.deductions ?? '0.00', language)}</td>
                        <td>{formatMoney(r.net_pay ?? '0.00', language)}</td>
                        <td><span className={`badge ${r.status ?? 'pending'}`}>{r.status ?? 'pending'}</span></td>
                        <td>{r.paid_on ? formatBusinessDateTime(r.paid_on, language) : '—'}</td>
                        <td>{r.account_name ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5}>Total Net Pay</td>
                      <td>{formatMoney(payrollNetTotal.toFixed(2), language)}</td>
                      <td colSpan={3}/>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <div className="admin-section-divider">
        <h2>{t('adminHrModules')}</h2>
      </div>
      <div className="admin-pending-grid">
        <div className="admin-pending-card">
          <div className="admin-pending-card-icon"><Briefcase size={18}/></div>
          <h3>{t('administrativeRank')}</h3>
          <p>{t('administrativeRankPending')}</p>
          <span className="admin-pending-label">{t('adminModulePending')}</span>
        </div>
        <Link to="/admin/modules/employment-contract" className="admin-pending-card admin-contract-link">
          <div className="admin-pending-card-icon"><FileText size={18}/></div>
          <h3>{t('employmentContract')}</h3>
          <p>{t('employeeContractsIntro')}</p>
          <span className="admin-contract-link-label">{t('viewContractRegister')}</span>
        </Link>
      </div>
    </main>
  );
}
