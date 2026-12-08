import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, ArrowLeft, ArrowUpRight, CalendarDays, CheckCircle2,
  ChevronLeft, ChevronRight, Download, FileText, RefreshCw, Search, User, XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorNotice, Loading, Field } from './components';
import { usePreferences } from './i18n';
import { rpc, supabase } from './lib/supabase';
import { nairobiDate, type Profile, type Row } from './lib/data';
import { addBusinessDays, formatBusinessDate, formatBusinessDateTime } from './lib/dates';
import { businessInputToInstant } from './lib/dates';
import { DynamicButton } from './DynamicButton';
import { periodPresets, type AdminPeriod } from './lib/adminOverview';
import { enrich } from './lib/insights';
import { loadCompanyLogo, pdfLetterhead } from './lib/letterhead';

interface WorkReportPageProps {
  scope: string;
  profile: Profile;
  employmentType: 'all' | 'full_time' | 'part_time';
  title: string;
  titleZh: string;
  eyebrow: string;
}

// Status badge colours
const STATUS_TONE: Record<string, string> = {
  pending: 'amber', approved: 'teal', rejected: 'red',
};

function StatusBadge({ status, t }: { status: string; t: (k: string) => string }) {
  const tone = STATUS_TONE[status] ?? 'default';
  return (
    <span className={`wr-status-badge wr-status-${tone}`}>{t(status)}</span>
  );
}

function EmpBadge({ type, language }: { type: string; language: string }) {
  const isPartTime = type === 'part_time' || type === 'casual' || type === 'intern';
  const label = isPartTime
    ? (language === 'zh' ? '兼职' : 'Part-time')
    : (language === 'zh' ? '全职' : 'Full-time');
  return <span className={`wr-emp-badge ${isPartTime ? 'part' : 'full'}`}>{label}</span>;
}

export default function WorkReportShared({
  scope, profile, employmentType, title, titleZh, eyebrow,
}: WorkReportPageProps) {
  const { t, language } = usePreferences();
  const today = nairobiDate();
  const presets = periodPresets(today);
  const [period, setPeriod] = useState<AdminPeriod>(presets[presets.length - 1]);
  const [status, setStatus] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Row | null>(null);
  const [selectedVisit, setSelectedVisit] = useState<Row | null>(null);
  const [showAllOpenVisits, setShowAllOpenVisits] = useState(false);
  const [showAllClosedVisits, setShowAllClosedVisits] = useState(false);
  const [reviewing, setReviewing] = useState<{ row: Row; action: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const qc = useQueryClient();
  useEffect(() => {
    if (!selectedVisit && !selected && !reviewing) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedVisit(null);
        setSelected(null);
        setReviewing(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedVisit, selected, reviewing]);
  const PAGE_SIZE = 50;
  const staff = useQuery({
    queryKey: [scope, 'work-report-salespeople'],
    queryFn: async () => {
      const { data, error } = await supabase!.from('users').select('id,name,staff_code').eq('role', 'salesperson').order('name');
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  // Read the existing reports register directly. Some deployed Supabase
  // projects do not expose admin_work_reports yet; probing that RPC creates
  // repeated 404s on every live refresh, even though the table fallback works.
  const q = useQuery({
    queryKey: [scope, 'admin-work-reports', employmentType, period.from, period.to, status, salesperson, page],
    queryFn: async (): Promise<{ rows: Row[]; total: number }> => {
      // Get salesperson reports in the selected period, then enrich from the
      // existing people/payroll tables under the current RLS permissions.
      let q = supabase!
        .from('reports')
        .select('id,salesperson_id,date,notes,status,follow_up_date,reviewed_by,reviewed_at,client_id,created_at', { count: 'exact' })
        .gte('date', period.from).lte('date', period.to)
        .order('date', { ascending: false })
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
      if (status) q = q.eq('status', status);
      if (salesperson) q = q.eq('salesperson_id', Number(salesperson));

      const { data, error, count } = await q;
      if (error) throw error;

      // Enrich with names
      const enriched = await enrich((data ?? []) as Row[]);

      // Cross-reference with payroll_employees to get employment_type
      const salespersonIds = [...new Set(enriched.map(r => r.salesperson_id).filter(Boolean))];
      let empMap: Record<number, string> = {};
      if (salespersonIds.length) {
        const { data: pe } = await supabase!
          .from('payroll_employees')
          .select('source_user_id,employment_type,department,position')
          .in('source_user_id', salespersonIds.slice(0, 100));
        for (const row of (pe ?? [])) {
          empMap[row.source_user_id] = row.employment_type;
        }
      }

      // Filter by employment type (full_time = no record OR permanent/contract)
      const rows = enriched
        .map(r => ({
          ...r,
          salesperson_name: r._people?.[r.salesperson_id] ?? `Staff #${r.salesperson_id}`,
          employment_type: empMap[r.salesperson_id] ?? 'permanent',
        }))
        .filter(r => {
          const et = empMap[(r as Row).salesperson_id] ?? 'permanent';
          if (employmentType === 'all') return true;
          if (employmentType === 'part_time') return ['part_time', 'casual', 'intern'].includes(et);
          return !['part_time', 'casual', 'intern'].includes(et);
        });

      return { rows, total: count ?? rows.length };
    },
    refetchInterval: 60000,
  });

  // Visit reports are recorded in the visit ledger, separate from the daily
  // work-report register above. Keep this preview current for administrators.
  const visitReports = useQuery({
    queryKey: [scope, 'admin-closed-visit-reports', period.from, period.to, salesperson, search],
    refetchInterval: 15000,
    queryFn: async (): Promise<Row[]> => {
      let query = supabase!.from('visits').select('*')
        .not('check_out_at', 'is', null)
        .gte('check_in_at', businessInputToInstant(`${period.from}T00:00`))
        .lt('check_in_at', businessInputToInstant(`${addBusinessDays(period.to, 1)}T00:00`))
        .order('check_in_at', { ascending: false }).limit(300);
      if (salesperson) query = query.eq('salesperson_id', Number(salesperson));
      const { data, error } = await query;
      if (error) throw error;
      // Older closed visits may have the submitted report fields but predate
      // report_submitted_at. Include those records too so historical reports
      // remain visible to admins.
      const visits = ((data ?? []) as Row[]).filter(row => row.report_submitted_at || row.discussion || row.client_feedback || row.sales_opportunities || row.next_action || row.notes);
      if (!visits.length) return [];
      const clientIds = [...new Set(visits.map(row => row.client_id).filter(Boolean))];
      const personIds = [...new Set(visits.map(row => row.salesperson_id).filter(Boolean))];
      const [clients, people] = await Promise.all([
        supabase!.from('clients').select('id,name').in('id', clientIds.slice(0, 300)),
        supabase!.from('users').select('id,name,staff_code').in('id', personIds.slice(0, 300)),
      ]);
      if (clients.error) throw clients.error;
      if (people.error) throw people.error;
      const clientMap = new Map((clients.data ?? []).map(row => [row.id, row.name]));
      const personMap = new Map((people.data ?? []).map(row => [row.id, row]));
      const enrichedVisits: Row[] = visits.map(row => ({
        ...row,
        client_name: clientMap.get(row.client_id),
        salesperson_name: personMap.get(row.salesperson_id)?.name,
        staff_code: personMap.get(row.salesperson_id)?.staff_code,
      }));
      return enrichedVisits.filter(row => !search.trim() || [row.salesperson_name, row.staff_code, row.client_name, row.discussion, row.outcome]
        .join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    },
  });
  const openVisitReports = useQuery({
    queryKey: [scope, 'admin-open-visits', salesperson],
    refetchInterval: 10000,
    queryFn: async (): Promise<Row[]> => {
      let query = supabase!.from('visits').select('*').is('check_out_at', null)
        .order('check_in_at', { ascending: false }).limit(300);
      if (salesperson) query = query.eq('salesperson_id', Number(salesperson));
      const { data, error } = await query;
      if (error) throw error;
      const visits = (data ?? []) as Row[];
      if (!visits.length) return [];
      const clientIds = [...new Set(visits.map(row => row.client_id).filter(Boolean))];
      const personIds = [...new Set(visits.map(row => row.salesperson_id).filter(Boolean))];
      const [clients, people] = await Promise.all([
        supabase!.from('clients').select('id,name').in('id', clientIds.slice(0, 300)),
        supabase!.from('users').select('id,name,staff_code').in('id', personIds.slice(0, 300)),
      ]);
      if (clients.error) throw clients.error;
      if (people.error) throw people.error;
      const clientMap = new Map((clients.data ?? []).map(row => [row.id, row.name]));
      const personMap = new Map((people.data ?? []).map(row => [row.id, row]));
      return visits.map(row => ({ ...row, client_name: clientMap.get(row.client_id), salesperson_name: personMap.get(row.salesperson_id)?.name, staff_code: personMap.get(row.salesperson_id)?.staff_code }));
    },
  });

  async function downloadVisitReport(row: Row) {
    const { jsPDF } = await import('jspdf');
    const logo = await loadCompanyLogo();
    const pdf = new jsPDF({ orientation: 'portrait' });
    pdfLetterhead(pdf, 'Client Visit Report', `${formatBusinessDate(row.check_in_at, language)} · Reference #${row.id}`, 1, logo);
    let y = 51;
    const fields: [string, unknown][] = [
      ['Salesperson', `${row.salesperson_name ?? `Staff #${row.salesperson_id}`}${row.staff_code ? ` · ${row.staff_code}` : ''}`],
      ['Client', row.client_name ?? `Client #${row.client_id}`],
      ['Check-in', formatBusinessDateTime(row.check_in_at, language)],
      ['Check-out', formatBusinessDateTime(row.check_out_at, language)],
      ['Duration', row.visit_duration_seconds != null ? `${Math.floor(Number(row.visit_duration_seconds) / 60)} minutes` : '—'],
      ['GPS evidence', `${row.gps_status ?? '—'}${row.accuracy_m ? ` · ±${row.accuracy_m} m` : ''}`],
      ['Coordinates', row.latitude != null && row.longitude != null ? `${Number(row.latitude).toFixed(6)}, ${Number(row.longitude).toFixed(6)}` : 'Unavailable'],
      ['Discussion', row.discussion], ['Outcome', row.outcome], ['Client feedback', row.client_feedback],
      ['Sales opportunities', row.sales_opportunities], ['Next action', row.next_action],
      ['Follow-up date', row.follow_up_date], ['Follow-up owner', row.follow_up_owner],
    ];
    for (const [label, raw] of fields) {
      const lines = pdf.splitTextToSize(`${label}: ${String(raw ?? '—')}`, 178);
      if (y + lines.length * 5 > 278) { pdf.addPage(); pdfLetterhead(pdf, 'Client Visit Report', `Reference #${row.id}`, 2, logo); y = 50; }
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(20, 89, 166); pdf.text(`${label}:`, 16, y);
      pdf.setFont('helvetica', 'normal'); pdf.setTextColor(44, 55, 68);
      const valueLines = pdf.splitTextToSize(String(raw ?? '—'), 145); pdf.text(valueLines, 52, y);
      y += Math.max(6, valueLines.length * 5) + 3;
    }
    pdf.save(`charm-visit-report-${row.id}.pdf`);
  }

  const rows: Row[] = q.data?.rows ?? [];
  const total: number = q.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const filtered = search.trim()
    ? rows.filter(r =>
        [r.salesperson_name, r.staff_code, r.client_name, r.notes, r.department]
          .join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    : rows;

  async function decide(row: Row, approve: boolean) {
    setBusy(true); setActionError(null);
    try {
      await rpc('review_record', { p_kind: 'reports', p_id: row.id, p_approve: approve });
      setReviewing(null); setSelected(null); setReason('');
      await qc.invalidateQueries({ queryKey: [scope, 'admin-work-reports'] });
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }

  const displayTitle = language === 'zh' ? titleZh : title;
  const zh = language === 'zh';

  return (
    <main className="content admin-executive wr-page">

      {/* ── Header ── */}
      <div className="wr-header">
        <div className="wr-header-left">
          <span className="eyebrow">{eyebrow}</span>
          <h1 className="wr-title">{displayTitle}</h1>
          <p className="wr-subtitle">
            {zh
              ? '显示该分类下销售人员提交的工作汇报，支持按状态和日期筛选。'
              : 'Work reports submitted by salespeople in this classification.'}
          </p>
        </div>
        <Link to="/admin" className="admin-back-link">
          <ArrowLeft size={15} /> {t('executiveDashboard')}
        </Link>
      </div>

      <section className="card wr-table-card wr-visit-preview wr-open-visits">
        <div className="wr-visit-preview-heading"><div><span className="eyebrow">{zh ? '待处理' : 'NEEDS ATTENTION'}</span>
          <h2>{zh ? '尚未关闭的拜访' : 'Open visits to review'}</h2>
          <p>{zh ? '查看销售员仍在进行或尚未提交报告的拜访。' : 'Consult salespeople on visits that have not been closed yet.'}</p></div>
          <span className="wr-open-count">{openVisitReports.data?.length ?? 0} {zh ? '次拜访' : 'open'}</span></div>
        {openVisitReports.isPending ? <div className="wr-loading"><Loading /></div>
          : openVisitReports.isError ? <div className="wr-error"><ErrorNotice error={openVisitReports.error} retry={() => openVisitReports.refetch()} /></div>
            : openVisitReports.data.length === 0 ? <p className="wr-muted">{zh ? '目前没有尚未关闭的拜访。' : 'There are no open visits to review.'}</p>
              : <div className="wr-visit-report-list">{(showAllOpenVisits ? openVisitReports.data : openVisitReports.data.slice(0, 5)).map(row => <article className="wr-visit-report" key={row.id}>
                  <div className="wr-visit-report-main"><div><strong>{row.client_name ?? `Client #${row.client_id}`}</strong><span>{row.salesperson_name ?? `Staff #${row.salesperson_id}`}{row.staff_code ? ` · ${row.staff_code}` : ''}</span></div>
                    <small>{zh ? '签到' : 'Checked in'}: {formatBusinessDateTime(row.check_in_at, language)} · {row.gps_status ?? 'GPS unavailable'}{row.accuracy_m ? ` · ±${row.accuracy_m} m` : ''}</small>
                    {row.latitude != null && row.longitude != null && <small>{Number(row.latitude).toFixed(6)}, {Number(row.longitude).toFixed(6)}</small>}
                    <p>{row.discussion || (zh ? '等待销售员提交拜访报告。' : 'Waiting for the salesperson to submit the visit report.')}</p></div>
                  <DynamicButton className="text-button" onClick={() => setSelectedVisit(row)}>{zh ? '查看拜访' : 'View visit'} <ArrowUpRight size={12} /></DynamicButton>
                </article>)}{openVisitReports.data.length > 5 && <DynamicButton type="button" className="text-button wr-show-more" onClick={() => setShowAllOpenVisits(value => !value)}>{showAllOpenVisits ? (zh ? '收起列表' : 'Show fewer') : `${zh ? '显示全部' : 'Show all'} ${openVisitReports.data.length} ${zh ? '次拜访' : 'open visits'}`}</DynamicButton>}</div>}
      </section>

      {/* ── Summary strip ── */}
      {!q.isPending && !q.isError && (
        <div className="wr-summary-strip">
          <div className="wr-summary-card">
            <span>{zh ? '总记录' : 'Total records'}</span>
            <strong>{total}</strong>
          </div>
          <div className="wr-summary-card wr-summary-pending">
            <span>{zh ? '待审批' : 'Pending'}</span>
            <strong>{rows.filter(r => r.status === 'pending').length}</strong>
          </div>
          <div className="wr-summary-card wr-summary-approved">
            <span>{zh ? '已批准' : 'Approved'}</span>
            <strong>{rows.filter(r => r.status === 'approved').length}</strong>
          </div>
          <div className="wr-summary-card wr-summary-rejected">
            <span>{zh ? '已拒绝' : 'Rejected'}</span>
            <strong>{rows.filter(r => r.status === 'rejected').length}</strong>
          </div>
          <div className="wr-summary-card wr-summary-period">
            <CalendarDays size={14} style={{ color: 'var(--cm-violet)' }} />
            <span>{period.from} → {period.to}</span>
          </div>
        </div>
      )}

      {/* ── Filters ── */}
      <div className="wr-filters">
        <div className="admin-period-bar" style={{ flex: 1, minWidth: 0 }}>
          {presets.map(p => (
            <button key={p.label} type="button"
              className={`admin-period-btn${period.label === p.label ? ' active' : ''}`}
              onClick={() => { setPeriod(p); setPage(1); }}>
              {p.label}
            </button>
          ))}
        </div>
        <select className="wr-select" value={salesperson}
          onChange={e => { setSalesperson(e.target.value); setPage(1); }}>
          <option value="">{zh ? '所有销售员' : 'All salespeople'}</option>
          {(staff.data ?? []).map(person => <option key={person.id} value={person.id}>{person.name}{person.staff_code ? ` · ${person.staff_code}` : ''}</option>)}
        </select>
        <select className="wr-select" value={status}
          onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('all')}</option>
          <option value="pending">{t('pending')}</option>
          <option value="approved">{t('approved')}</option>
          <option value="rejected">{t('rejected')}</option>
        </select>
        <div className="wr-search">
          <Search size={14} />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder={zh ? '搜索姓名、备注…' : 'Search name, notes…'} />
        </div>
        <DynamicButton className="admin-refresh-button"
          onClick={() => qc.invalidateQueries({ queryKey: [scope, 'admin-work-reports'] })}>
          <RefreshCw size={14} /> {zh ? '刷新' : 'Refresh'}
        </DynamicButton>
      </div>

      {/* ── Table ── */}
      <section className="card wr-table-card wr-daily-report-table">
        {q.isPending
          ? <div className="wr-loading"><Loading /></div>
          : q.isError
            ? <div className="wr-error"><ErrorNotice error={q.error} retry={() => q.refetch()} /></div>
            : filtered.length === 0
              ? <div className="state wr-empty">
                  <FileText size={36} />
                  <h3>{zh ? '暂无工作汇报' : 'No work reports found'}</h3>
                  <p>{zh ? '在所选筛选条件下未找到记录。' : 'No records match the selected filters.'}</p>
                </div>
              : <>
                  <div className="admin-dept-table-wrap">
                    <table className="admin-dept-table wr-table">
                      <thead>
                        <tr>
                          <th>{zh ? '日期' : 'Date'}</th>
                          <th>{zh ? '销售员' : 'Salesperson'}</th>
                          <th>{zh ? '员工编号' : 'Staff Code'}</th>
                          <th>{zh ? '客户' : 'Client'}</th>
                          <th>{zh ? '雇用类型' : 'Type'}</th>
                          <th>{t('status')}</th>
                          <th>{zh ? '跟进日期' : 'Follow-up'}</th>
                          <th>{zh ? '操作' : 'Actions'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map(row => (
                          <tr key={row.id} className={row.status === 'pending' ? 'wr-row-pending' : ''}>
                            <td className="wr-date-cell">
                              <CalendarDays size={12} className="wr-date-icon" />
                              {formatBusinessDate(row.date, language)}
                            </td>
                            <td>
                              <div className="wr-person-cell">
                                <span className="wr-avatar"><User size={12} /></span>
                                <div>
                                  <strong>{row.salesperson_name}</strong>
                                  {row.territory && <small className="wr-territory">{row.territory}</small>}
                                </div>
                              </div>
                            </td>
                            <td><code className="wr-code">{row.staff_code ?? '—'}</code></td>
                            <td>{row.client_name ?? '—'}</td>
                            <td><EmpBadge type={row.employment_type ?? 'permanent'} language={language} /></td>
                            <td><StatusBadge status={row.status} t={t} /></td>
                            <td>{row.follow_up_date ? formatBusinessDate(row.follow_up_date, language) : <span className="wr-muted">—</span>}</td>
                            <td>
                              <div className="row-actions">
                                <DynamicButton className="text-button" onClick={() => setSelected(row)}>
                                  {zh ? '查看' : 'View'} <ArrowUpRight size={12} />
                                </DynamicButton>
                                {row.status === 'pending' && (<>
                                  <DynamicButton className="wr-approve-btn"
                                    onClick={() => { setReviewing({ row, action: 'approve' }); setReason(''); }}>
                                    <CheckCircle2 size={12} /> {zh ? '批准' : 'Approve'}
                                  </DynamicButton>
                                  <DynamicButton className="text-button wr-reject-btn"
                                    onClick={() => { setReviewing({ row, action: 'reject' }); setReason(''); }}>
                                    <XCircle size={12} /> {zh ? '拒绝' : 'Reject'}
                                  </DynamicButton>
                                </>)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination */}
                  {total > PAGE_SIZE && (
                    <div className="wr-pagination">
                      <span className="wr-page-info">
                        {zh ? `共 ${total} 条 · 第 ${page}/${totalPages} 页` : `${total} records · Page ${page} of ${totalPages}`}
                      </span>
                      <div className="wr-page-btns">
                        <DynamicButton disabled={page <= 1 || q.isFetching}
                          onClick={() => setPage(page - 1)}><ChevronLeft size={15} /></DynamicButton>
                        <DynamicButton disabled={page >= totalPages || q.isFetching}
                          onClick={() => setPage(page + 1)}><ChevronRight size={15} /></DynamicButton>
                      </div>
                    </div>
                  )}
                </>
        }
      </section>

      {/* Submitted, closed client-visit reports for live administrator review. */}
      <section className="card wr-table-card wr-visit-preview">
        <div className="wr-visit-preview-heading">
          <div><span className="eyebrow">{zh ? '实时监控' : 'LIVE MONITORING'}</span>
            <h2>{zh ? '已提交的客户拜访报告' : 'Closed visit reports'}</h2>
            <p>{zh ? '已完成并提交的拜访记录会自动显示。' : 'Completed client visits with submitted reports, refreshed automatically.'}</p>
          </div>
          <span className="wr-visit-count">{visitReports.data?.length ?? 0} {zh ? '条记录' : 'reports'}</span>
        </div>
        {visitReports.isPending ? <div className="wr-loading"><Loading /></div>
          : visitReports.isError ? <div className="wr-error"><ErrorNotice error={visitReports.error} retry={() => visitReports.refetch()} /></div>
            : visitReports.data.length === 0 ? <div className="state wr-empty"><FileText size={30} />
                <h3>{zh ? '暂无已提交的拜访报告' : 'No submitted visit reports yet'}</h3>
                <p>{zh ? '符合所选日期和员工筛选条件的已完成拜访会显示在此处。' : 'Closed and submitted visits matching the selected date and salesperson appear here.'}</p>
              </div>
              : <div className="wr-visit-report-list">{(showAllClosedVisits ? visitReports.data : visitReports.data.slice(0, 5)).map(row => (
                  <article className="wr-visit-report" key={row.id}>
                    <div className="wr-visit-report-main">
                      <div><strong>{row.client_name ?? `Client #${row.client_id}`}</strong>
                        <span>{row.salesperson_name ?? `Staff #${row.salesperson_id}`}{row.staff_code ? ` · ${row.staff_code}` : ''}</span>
                      </div>
                      <small>{formatBusinessDateTime(row.check_in_at, language)} → {formatBusinessDateTime(row.check_out_at, language)}</small>
                      <p>{row.discussion || row.outcome || (zh ? '未填写拜访摘要' : 'No visit summary provided.')}</p>
                    </div>
                    <DynamicButton className="text-button" onClick={() => setSelectedVisit(row)}>{zh ? '预览报告' : 'Preview report'} <ArrowUpRight size={12} /></DynamicButton>
                  </article>
                ))}{visitReports.data.length > 5 && <DynamicButton type="button" className="text-button wr-show-more" onClick={() => setShowAllClosedVisits(value => !value)}>{showAllClosedVisits ? (zh ? '收起列表' : 'Show fewer') : `${zh ? '显示全部' : 'Show all'} ${visitReports.data.length} ${zh ? '份报告' : 'reports'}`}</DynamicButton>}</div>}
      </section>

      {selectedVisit && createPortal(<div className="wr-overlay wr-modal-backdrop">
        <div className="wr-detail-panel wr-visit-detail" role="dialog" aria-modal="true" aria-labelledby="wr-visit-modal-title"><div className="wr-detail-header"><div><span className="eyebrow">{selectedVisit.check_out_at ? (zh ? '已关闭拜访' : 'CLOSED VISIT REPORT') : (zh ? '进行中的拜访' : 'OPEN VISIT · CONSULT')}</span><h2 id="wr-visit-modal-title">{selectedVisit.client_name ?? `Client #${selectedVisit.client_id}`} <span className="wr-ref">#{selectedVisit.id}</span></h2></div>
          <div className="wr-visit-header-actions">{selectedVisit.check_out_at&&<DynamicButton type="button" className="primary" onClick={() => void downloadVisitReport(selectedVisit)}><Download size={14}/>{zh ? '下载 PDF' : 'Download PDF'}</DynamicButton>}<DynamicButton type="button" aria-label={zh ? '关闭拜访详情' : 'Close visit details'} title={zh ? '关闭' : 'Close'} className="icon-button wr-modal-close" onClick={() => setSelectedVisit(null)}>✕</DynamicButton></div></div>
          <dl className="wr-detail-grid">{([
            [zh ? '销售员' : 'Salesperson', `${selectedVisit.salesperson_name ?? `Staff #${selectedVisit.salesperson_id}`}${selectedVisit.staff_code ? ` · ${selectedVisit.staff_code}` : ''}`],
            [zh ? '签到' : 'Checked in', formatBusinessDateTime(selectedVisit.check_in_at, language)],
            [zh ? '签退' : 'Checked out', formatBusinessDateTime(selectedVisit.check_out_at, language)],
            [zh ? '讨论内容' : 'Discussion', selectedVisit.discussion ?? '—'],
            [zh ? '结果' : 'Outcome', selectedVisit.outcome ?? '—'],
            [zh ? '客户反馈' : 'Client feedback', selectedVisit.client_feedback ?? '—'],
            [zh ? '销售机会' : 'Sales opportunities', selectedVisit.sales_opportunities ?? '—'],
            [zh ? '后续行动' : 'Next action', selectedVisit.next_action ?? '—'],
            [zh ? '跟进日期' : 'Follow-up date', selectedVisit.follow_up_date ?? '—'],
            [zh ? 'GPS 状态' : 'GPS status', `${selectedVisit.gps_status ?? '—'}${selectedVisit.accuracy_m ? ` · ±${selectedVisit.accuracy_m} m` : ''}`],
            [zh ? '签到坐标' : 'Check-in coordinates', selectedVisit.latitude != null && selectedVisit.longitude != null ? `${Number(selectedVisit.latitude).toFixed(6)}, ${Number(selectedVisit.longitude).toFixed(6)}` : 'Unavailable'],
          ] as [string, string][]).filter(([, value]) => value && value !== '—').map(([label, value]) => <div key={label} className="wr-detail-row"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {selectedVisit.latitude != null && selectedVisit.longitude != null && <details className="wr-visit-location"><summary>{zh ? '查看签到地点地图' : 'View check-in map'} · ±{selectedVisit.accuracy_m ?? '—'} m</summary><iframe title="Visit check-in location" loading="lazy" referrerPolicy="no-referrer" src={`https://www.openstreetmap.org/export/embed.html?bbox=${Number(selectedVisit.longitude)-.006},${Number(selectedVisit.latitude)-.004},${Number(selectedVisit.longitude)+.006},${Number(selectedVisit.latitude)+.004}&layer=mapnik&marker=${selectedVisit.latitude},${selectedVisit.longitude}`}/><a href={`https://www.openstreetmap.org/?mlat=${selectedVisit.latitude}&mlon=${selectedVisit.longitude}#map=17/${selectedVisit.latitude}/${selectedVisit.longitude}`} target="_blank" rel="noreferrer">{zh ? '在地图中放大查看精确坐标' : 'Open exact coordinates in map'}</a></details>}
        </div>
      </div>, document.body)}

      {/* ── Detail panel ── */}
      {selected && !reviewing && createPortal(
        <div className="wr-overlay wr-modal-backdrop">
          <div className="wr-detail-panel wr-report-detail" role="dialog" aria-modal="true" aria-labelledby="wr-report-modal-title">
            <div className="wr-detail-header">
              <div>
                <span className="eyebrow">{eyebrow}</span>
                <h2 id="wr-report-modal-title">{zh ? '工作汇报' : 'Work Report'} <span className="wr-ref">#{selected.id}</span></h2>
              </div>
              <DynamicButton type="button" aria-label={zh ? '关闭报告' : 'Close report'} title={zh ? '关闭' : 'Close'} className="icon-button wr-modal-close" onClick={() => setSelected(null)}>✕</DynamicButton>
            </div>
            <div className="wr-detail-status">
              <StatusBadge status={selected.status} t={t} />
              <EmpBadge type={selected.employment_type ?? 'permanent'} language={language} />
            </div>
            <dl className="wr-detail-grid">
              {([
                [zh ? '日期' : 'Date', formatBusinessDate(selected.date, language)],
                [zh ? '销售员' : 'Salesperson', selected.salesperson_name],
                [zh ? '员工编号' : 'Staff Code', selected.staff_code ?? '—'],
                [zh ? '地区' : 'Territory', selected.territory ?? '—'],
                [zh ? '客户' : 'Client', selected.client_name ?? '—'],
                [zh ? '备注' : 'Notes', selected.notes ?? '—'],
                [zh ? '跟进日期' : 'Follow-up date', selected.follow_up_date ? formatBusinessDate(selected.follow_up_date, language) : '—'],
                [zh ? '审核人' : 'Reviewed by', selected.reviewed_by_name ?? '—'],
                [zh ? '审核时间' : 'Reviewed at', selected.reviewed_at ? formatBusinessDateTime(selected.reviewed_at, language) : '—'],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label} className="wr-detail-row">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="wr-detail-actions">
              {selected.status === 'pending' && (<>
                <DynamicButton className="primary"
                  onClick={() => { setReviewing({ row: selected, action: 'approve' }); setSelected(null); }}>
                  <CheckCircle2 size={14} /> {zh ? '批准' : 'Approve'}
                </DynamicButton>
                <DynamicButton className="text-button"
                  onClick={() => { setReviewing({ row: selected, action: 'reject' }); setSelected(null); }}>
                  <XCircle size={14} /> {zh ? '拒绝' : 'Reject'}
                </DynamicButton>
              </>)}
            </div>
          </div>
        </div>, document.body
      )}

      {/* ── Review confirmation ── */}
      {reviewing && (
        <div className="wr-overlay">
          <div className="wr-review-panel">
            <div className={`wr-review-icon ${reviewing.action === 'approve' ? 'wr-icon-approve' : 'wr-icon-reject'}`}>
              {reviewing.action === 'approve' ? <CheckCircle2 size={22} /> : <AlertCircle size={22} />}
            </div>
            <h2 className="wr-review-title">
              {reviewing.action === 'approve'
                ? (zh ? '批准工作汇报' : 'Approve Work Report')
                : (zh ? '拒绝工作汇报' : 'Reject Work Report')}
            </h2>
            <p className="wr-review-meta">
              #{reviewing.row.id} · {reviewing.row.salesperson_name} · {formatBusinessDate(reviewing.row.date, language)}
            </p>
            {reviewing.action === 'reject' && (
              <Field label={zh ? '拒绝原因（可选）' : 'Reason (optional)'}>
                <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)}
                  className="wr-textarea" />
              </Field>
            )}
            {!!actionError && (
              <div className="wr-action-error">
                <AlertCircle size={14} />
                {String(actionError instanceof Error ? actionError.message : actionError)}
              </div>
            )}
            <div className="wr-review-actions">
              <DynamicButton type="button" disabled={busy}
                onClick={() => { setReviewing(null); setActionError(null); }}>{t('cancel')}</DynamicButton>
              <DynamicButton
                className={reviewing.action === 'approve' ? 'primary' : 'danger-button'}
                disabled={busy}
                onClick={() => decide(reviewing.row, reviewing.action === 'approve')}>
                {busy ? t('saving')
                  : reviewing.action === 'approve'
                    ? (zh ? '确认批准' : 'Confirm Approve')
                    : (zh ? '确认拒绝' : 'Confirm Reject')}
              </DynamicButton>
            </div>
          </div>
        </div>
      )}

      <div className="admin-exec-footnote" style={{ marginTop: 14 }}>
        {zh
          ? `显示 ${period.from} 至 ${period.to} 的记录 · 雇用类型分类基于薪资员工登记信息`
          : `${period.from} → ${period.to} · Employment type from payroll employee register`}
      </div>
    </main>
  );
}
