import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, BriefcaseBusiness, CheckCircle2, CircleUserRound,
  ClipboardList, Construction, FileText, RefreshCw, Search, ShieldCheck, Users,
} from 'lucide-react';
import { adminModuleInfo } from './adminFramework';
import { supabase } from './lib/supabase';
import type { Row } from './lib/data';
import { usePreferences } from './i18n';
import { ErrorNotice, Loading } from './components';
import { DynamicButton } from './DynamicButton';
import AdminEmploymentContracts from './AdminEmploymentContracts';

function FullTimeSalesWorkspace({ scope }: { scope: string }) {
  const { t } = usePreferences();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const directory = useQuery({
    queryKey: [scope, 'full-time-sales-directory'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.from('team_directory')
        .select('id,name,email,role,active,staff_code,phone,employment_type')
        .eq('role', 'salesperson').eq('employment_type', 'full_time').order('name');
      if (error) throw error;
      return (data ?? []) as Row[];
    },
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel(`full-time-sales-directory:${scope}`)
      .on('postgres_changes', { event: '*', schema: 'charm', table: 'users' }, () => {
        void queryClient.invalidateQueries({ queryKey: [scope, 'full-time-sales-directory'] });
      })
      .subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [scope, queryClient]);
  const rows = useMemo(() => (directory.data ?? []).filter(row => {
    if (status === 'active' && row.active !== true) return false;
    if (status === 'inactive' && row.active === true) return false;
    const needle = search.trim().toLowerCase();
    return !needle || [row.name, row.email, row.staff_code, row.phone].some(value => String(value ?? '').toLowerCase().includes(needle));
  }), [directory.data, search, status]);
  const activeCount = (directory.data ?? []).filter(row => row.active === true).length;
  const inactiveCount = (directory.data ?? []).length - activeCount;

  return <main className="content admin-module-page fulltime-sales-workspace">
    <div className="page-heading">
      <div>
        <span className="eyebrow">{t('deptSales')} · {t('administratorFramework')}</span>
        <h1>{t('fullTimeSalesApplication')}</h1>
        <p>{t('fullTimeSalesWorkspaceIntro')}</p>
      </div>
      <Link className="admin-back-link" to="/admin"><ArrowLeft size={16}/>{t('executiveDashboard')}</Link>
    </div>

    <section className="fulltime-sales-hero">
      <div className="fulltime-sales-hero-copy">
        <span className="fulltime-sales-eyebrow"><CheckCircle2 size={14}/>{t('connectedToStaffDirectory')}</span>
        <h2>{t('fullTimeSalesTeam')}</h2>
        <p>{t('fullTimeSalesDirectoryHint')}</p>
        <div className="fulltime-sales-actions">
          <Link to="/admin/hr"><Users size={16}/>{t('openHRDirectory')}<ArrowUpRight size={14}/></Link>
          <Link to="/admin/users"><CircleUserRound size={16}/>{t('manageSystemUsers')}<ArrowUpRight size={14}/></Link>
        </div>
      </div>
      <div className="fulltime-sales-hero-mark"><BriefcaseBusiness size={31}/></div>
    </section>

    <section className="fulltime-sales-stats" aria-label={t('fullTimeSalesTeam')}>
      <article><span>{t('fullTimeSalespeople')}</span><strong>{directory.isPending ? '—' : directory.isError ? '—' : directory.data.length}</strong><small>{t('employmentType')}</small></article>
      <article><span>{t('activeUsers')}</span><strong>{directory.isPending || directory.isError ? '—' : activeCount}</strong><small>{t('active')}</small></article>
      <article><span>{t('inactiveUsers')}</span><strong>{directory.isPending || directory.isError ? '—' : inactiveCount}</strong><small>{t('inactive')}</small></article>
    </section>

    <section className="fulltime-sales-register">
      <header className="fulltime-sales-register-head">
        <div><span className="eyebrow">{t('hr')}</span><h2>{t('fullTimeSalesRegister')}</h2><p>{t('fullTimeSalesRegisterHint')}</p></div>
        <DynamicButton type="button" className="fulltime-refresh" onClick={() => void queryClient.invalidateQueries({ queryKey: [scope, 'full-time-sales-directory'] })} aria-label={t('refreshData')}><RefreshCw size={16}/>{t('refreshData')}</DynamicButton>
      </header>
      <div className="fulltime-sales-filters">
        <label className="fulltime-sales-search"><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t('searchNameEmailOrStaffId')} aria-label={t('searchNameEmailOrStaffId')}/></label>
        <div className="fulltime-sales-status-filter" role="group" aria-label={t('status')}>
          {(['all','active','inactive'] as const).map(value => <button type="button" key={value} className={status === value ? 'active' : ''} onClick={() => setStatus(value)}>{t(value === 'all' ? 'all' : value)}</button>)}
        </div>
      </div>

      {directory.isPending ? <Loading/> : directory.isError ? <ErrorNotice error={directory.error} retry={() => void directory.refetch()}/> : rows.length === 0 ? (
        <div className="fulltime-sales-empty"><Users size={24}/><strong>{search ? t('noUsersFound') : t('noFullTimeSalespeople')}</strong><p>{search ? t('adjustSearchHint') : t('fullTimeSalesEmptyHint')}</p></div>
      ) : <div className="fulltime-sales-table-wrap"><table className="fulltime-sales-table"><thead><tr><th>{t('name')}</th><th>{t('staffCode')}</th><th>{t('email')}</th><th>{t('phone')}</th><th>{t('status')}</th><th>{t('actions')}</th></tr></thead><tbody>
        {rows.map(row => <tr key={row.id}>
          <td><strong>{row.name}</strong><small>{t('fullTimeSalesperson')}</small></td>
          <td>{row.staff_code || '—'}</td><td>{row.email || '—'}</td><td>{row.phone || '—'}</td>
          <td><span className={`fulltime-status-pill ${row.active ? 'is-active' : 'is-inactive'}`}>{t(row.active ? 'active' : 'inactive')}</span></td>
          <td><Link className="fulltime-record-link" to="/admin/hr">{t('openHRDirectory')}<ArrowUpRight size={14}/></Link></td>
        </tr>)}
      </tbody></table></div>}
      <footer className="fulltime-sales-register-foot"><ShieldCheck size={15}/><span>{t('fullTimeSalesOwnershipHint')}</span></footer>
    </section>

    <section className="fulltime-sales-route-grid" aria-label={t('relatedWorkflows')}>
      <Link to="/admin/hr"><span className="fulltime-route-icon"><Users size={19}/></span><span><strong>{t('employeeRecordsAndPay')}</strong><small>{t('hrOwnsEmploymentAndSalary')}</small></span><ArrowUpRight size={16}/></Link>
      <Link to="/admin/users"><span className="fulltime-route-icon"><CircleUserRound size={19}/></span><span><strong>{t('userManagementTitle')}</strong><small>{t('adminCreatesSystemAccounts')}</small></span><ArrowUpRight size={16}/></Link>
      <Link to="/plans"><span className="fulltime-route-icon"><ClipboardList size={19}/></span><span><strong>{t('itinerary')}</strong><small>{t('reviewSalesItineraries')}</small></span><ArrowUpRight size={16}/></Link>
      <Link to="/reports"><span className="fulltime-route-icon"><FileText size={19}/></span><span><strong>{t('workReport')}</strong><small>{t('reviewSalesWorkReports')}</small></span><ArrowUpRight size={16}/></Link>
    </section>
    <p className="fulltime-sales-live-note"><span className="admin-live-dot"/>{t('directoryUpdatesAutomatically')}</p>
  </main>;
}

export default function AdminFrameworkModule({ scope }: { scope: string }) {
  const { moduleId = '' } = useParams();
  const { t } = usePreferences();
  const info = adminModuleInfo[moduleId];

  if (moduleId === 'full-time-application-approval') return <FullTimeSalesWorkspace scope={scope}/>;
  if (moduleId === 'employment-contract') return <AdminEmploymentContracts scope={scope}/>;

  if (!info) return <main className="content admin-module-page"><div className="page-heading"><div><span className="eyebrow">{t('administratorFramework')}</span><h1>{t('frameworkModule')}</h1><p>{t('frameworkModuleNotFound')}</p></div></div><Link className="admin-back-link" to="/admin"><ArrowLeft size={16}/>{t('backToExecutiveDashboard')}</Link></main>;

  return <main className="content admin-module-page">
    <div className="page-heading"><div><span className="eyebrow">{info.department} · {t('administratorFramework')}</span><h1>{info.title}</h1><p>{t('frameworkHierarchyRetained')}</p></div><Link className="admin-back-link" to="/admin"><ArrowLeft size={16}/>{t('executiveDashboard')}</Link></div>
    <section className="card admin-module-status-card"><div className="admin-module-status-icon"><Construction size={24}/></div><div className="admin-module-status-copy"><span className="admin-module-status-label">{t('frameworkRequirementPending')}</span><h2>{info.title}</h2><p>{info.note}</p><div className="admin-module-preservation-note"><ShieldCheck size={16}/>{t('noBusinessRecordsChanged')}</div></div></section>
    <section className="card admin-module-next-card"><ClipboardList size={20}/><div><strong>{t('implementationNote')}</strong><p>{t('implementationNoteBody')}</p></div></section>
  </main>;
}
