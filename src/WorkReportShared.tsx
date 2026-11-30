// src/WorkReportShared.tsx
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, FileText, RefreshCw, Search, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorNotice, Loading, Field } from './components';
import { usePreferences } from './i18n';
import { rpc, supabase } from './lib/supabase';
import { nairobiDate, type Profile, type Row } from './lib/data';
import { formatBusinessDate, formatBusinessDateTime } from './lib/dates';
import { DynamicButton } from './DynamicButton';
import { periodPresets, type AdminPeriod } from './lib/adminOverview';

interface WorkReportPageProps {
  scope: string;
  profile: Profile;
  employmentType: 'full_time' | 'part_time';
  title: string;
  titleZh: string;
  eyebrow: string;
}

export default function WorkReportShared({ scope, profile, employmentType, title, titleZh, eyebrow }: WorkReportPageProps) {
  const { t, language } = usePreferences();
  const today = nairobiDate();
  const presets = periodPresets(today);
  const [period, setPeriod] = useState<AdminPeriod>(presets[0]);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Row | null>(null);
  const [reviewing, setReviewing] = useState<{ row: Row; action: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: [scope, 'admin-work-reports', employmentType, period.from, period.to, status, page],
    queryFn: () => rpc<Row>('admin_work_reports', {
      p_from: period.from, p_to: period.to,
      p_employment_type: employmentType,
      p_status: status, p_salesperson: null, p_page: page,
    }),
    refetchInterval: 60000,
  });

  const salespeople = useQuery({
    queryKey: [scope, 'admin-work-report-salespeople'],
    queryFn: async () => {
      const { data, error } = await supabase!.from('team_directory')
        .select('id,name,staff_code').eq('role', 'salesperson').eq('active', true).order('name');
      if (error) throw error;
      return (data ?? []) as Row[];
    },
    staleTime: 300000,
  });

  const rows: Row[] = Array.isArray(q.data?.rows) ? q.data.rows : [];
  const total: number = q.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 50));

  const filtered = search.trim()
    ? rows.filter(r => [r.salesperson_name, r.staff_code, r.client_name, r.notes, r.department]
        .join(' ').toLowerCase().includes(search.trim().toLowerCase()))
    : rows;

  async function decide(row: Row, approve: boolean) {
    setBusy(true); setActionError(null);
    try {
      await rpc('review_record', { p_kind: 'reports', p_id: row.id, p_approve: approve });
      setReviewing(null); setSelected(null); setReason('');
      await qc.invalidateQueries({ queryKey: [scope, 'admin-work-reports'] });
    } catch (e) { setActionError(e); }
    finally { setBusy(false); }
  }

  const displayTitle = language === 'zh' ? titleZh : title;

  return (
    <main className="content admin-executive">
      <div className="admin-exec-header">
        <span className="eyebrow">{eyebrow}</span>
        <div className="admin-exec-title-row">
          <h1>{displayTitle}</h1>
          <Link to="/admin" className="admin-back-link"><ArrowLeft size={15} /> {t('executiveDashboard')}</Link>
        </div>
        <p style={{color: 'var(--cm-muted)', fontSize: 13, marginTop: 4}}>
          {language === 'zh'
            ? '显示该分类下销售人员提交的工作汇报，支持按状态和日期筛选。'
            : 'Shows work reports submitted by salespeople in this classification, filtered by status and date.'}
        </p>
      </div>

      {/* Period + filters */}
      <div className="admin-controls-row" style={{flexWrap: 'wrap', gap: 8, marginBottom: 14}}>
        <div className="admin-period-bar">
          {presets.map(p => (
            <button key={p.label} type="button"
              className={`admin-period-btn${period.label === p.label ? ' active' : ''}`}
              onClick={() => { setPeriod(p); setPage(1); }}>
              {p.label}
            </button>
          ))}
        </div>
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}
          style={{minHeight: 34, padding: '0 10px', borderRadius: 20, border: '1px solid var(--cm-border)', background: 'var(--cm-surface)', color: 'var(--cm-text)', fontSize: 11}}>
          <option value="">{t('all')}</option>
          <option value="pending">{t('pending')}</option>
          <option value="approved">{t('approved')}</option>
          <option value="rejected">{t('rejected')}</option>
        </select>
        <div style={{display: 'flex', alignItems: 'center', gap: 6, minHeight: 34, padding: '0 10px', borderRadius: 20, border: '1px solid var(--cm-border)', background: 'var(--cm-surface)'}}>
          <Search size={14} style={{color: 'var(--cm-muted)'}} />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder={language === 'zh' ? '搜索姓名、备注…' : 'Search name, notes…'}
            style={{border: 0, outline: 0, background: 'transparent', fontSize: 11, color: 'var(--cm-text)', minWidth: 140}} />
        </div>
        <DynamicButton className="admin-refresh-button" onClick={() => qc.invalidateQueries({ queryKey: [scope, 'admin-work-reports'] })}>
          <RefreshCw size={14} /> {language === 'zh' ? '刷新' : 'Refresh'}
        </DynamicButton>
      </div>

      {/* Table */}
      <section className="card" style={{padding: 0, overflow: 'hidden'}}>
        {q.isPending ? <div style={{padding: 24}}><Loading /></div>
          : q.isError ? <div style={{padding: 24}}><ErrorNotice error={q.error} retry={() => q.refetch()} /></div>
          : filtered.length === 0
            ? <div className="state" style={{padding: 40}}>
                <FileText size={32} />
                <h3>{language === 'zh' ? '暂无工作汇报' : 'No work reports found'}</h3>
                <p style={{color: 'var(--cm-muted)'}}>{language === 'zh' ? '在所选筛选条件下未找到记录。' : 'No records match the selected filters.'}</p>
              </div>
            : <div className="admin-dept-table-wrap">
                <table className="admin-dept-table">
                  <thead>
                    <tr>
                      <th>{language === 'zh' ? '日期' : 'Date'}</th>
                      <th>{language === 'zh' ? '销售员' : 'Salesperson'}</th>
                      <th>{language === 'zh' ? '员工编号' : 'Staff Code'}</th>
                      <th>{language === 'zh' ? '客户' : 'Client'}</th>
                      <th>{language === 'zh' ? '雇用类型' : 'Emp. Type'}</th>
                      <th>{t('status')}</th>
                      <th>{language === 'zh' ? '跟进日期' : 'Follow-up'}</th>
                      <th>{language === 'zh' ? '操作' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(row => (
                      <tr key={row.id}>
                        <td>{formatBusinessDate(row.date, language)}</td>
                        <td><strong>{row.salesperson_name}</strong>{row.territory && <small style={{display: 'block', color: 'var(--cm-muted)', fontSize: 10}}>{row.territory}</small>}</td>
                        <td>{row.staff_code ?? '—'}</td>
                        <td>{row.client_name ?? '—'}</td>
                        <td><span className={`emp-badge ${row.employment_type ?? 'permanent'}`}>{row.employment_type === 'part_time' ? (language === 'zh' ? '兼职' : 'Part-time') : (language === 'zh' ? '全职' : 'Full-time')}</span></td>
                        <td><span className={`badge ${row.status}`}>{t(row.status)}</span></td>
                        <td>{row.follow_up_date ? formatBusinessDate(row.follow_up_date, language) : '—'}</td>
                        <td>
                          <div className="row-actions">
                            <DynamicButton className="text-button" onClick={() => setSelected(row)}>
                              {language === 'zh' ? '查看' : 'View'} <ArrowUpRight size={13} />
                            </DynamicButton>
                            {row.status === 'pending' && (
                              <>
                                <DynamicButton onClick={() => { setReviewing({ row, action: 'approve' }); setReason(''); }}>
                                  <CheckCircle2 size={13} /> {t('approved')}
                                </DynamicButton>
                                <DynamicButton className="text-button" onClick={() => { setReviewing({ row, action: 'reject' }); setReason(''); }}>
                                  <XCircle size={13} /> {t('rejected')}
                                </DynamicButton>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
        }
        {/* Pagination */}
        {total > 50 && (
          <div className="pagination" style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 18px', borderTop: '1px solid var(--cm-border)'}}>
            <span style={{fontSize: 11, color: 'var(--cm-muted)'}}>{language === 'zh' ? `共 ${total} 条 · 第 ${page}/${totalPages} 页` : `${total} records · Page ${page} of ${totalPages}`}</span>
            <div style={{display: 'flex', gap: 6}}>
              <DynamicButton disabled={page <= 1 || q.isFetching} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /></DynamicButton>
              <DynamicButton disabled={page >= totalPages || q.isFetching} onClick={() => setPage(page + 1)}><ChevronRight size={15} /></DynamicButton>
            </div>
          </div>
        )}
      </section>

      {/* Detail dialog */}
      {selected && !reviewing && (
        <div style={{position: 'fixed', inset: 0, background: 'rgba(12,10,40,.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16}}>
          <div style={{background: 'var(--cm-surface)', borderRadius: 20, padding: 28, maxWidth: 540, width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxShadow: 'var(--cm-elev-2)'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18}}>
              <div>
                <span className="eyebrow">{eyebrow}</span>
                <h2 style={{margin: '4px 0 0', fontSize: 18}}>{language === 'zh' ? '工作汇报详情' : 'Work Report'} #{selected.id}</h2>
              </div>
              <DynamicButton type="button" className="icon-button" onClick={() => setSelected(null)}>✕</DynamicButton>
            </div>
            <dl style={{display: 'grid', gridTemplateColumns: '140px 1fr', gap: '8px 12px', fontSize: 12}}>
              {[
                [language === 'zh' ? '日期' : 'Date', formatBusinessDate(selected.date, language)],
                [language === 'zh' ? '销售员' : 'Salesperson', selected.salesperson_name],
                [language === 'zh' ? '员工编号' : 'Staff Code', selected.staff_code ?? '—'],
                [language === 'zh' ? '地区' : 'Territory', selected.territory ?? '—'],
                [language === 'zh' ? '客户' : 'Client', selected.client_name ?? '—'],
                [language === 'zh' ? '雇用类型' : 'Emp. Type', selected.employment_type ?? '—'],
                [language === 'zh' ? '状态' : 'Status', t(selected.status)],
                [language === 'zh' ? '备注' : 'Notes', selected.notes ?? '—'],
                [language === 'zh' ? '跟进日期' : 'Follow-up', selected.follow_up_date ? formatBusinessDate(selected.follow_up_date, language) : '—'],
                [language === 'zh' ? '审核人' : 'Reviewed by', selected.reviewed_by_name ?? '—'],
                [language === 'zh' ? '审核时间' : 'Reviewed at', selected.reviewed_at ? formatBusinessDateTime(selected.reviewed_at, language) : '—'],
              ].map(([label, value]) => (
                <div key={String(label)} style={{display: 'contents'}}>
                  <dt style={{color: 'var(--cm-muted)', fontWeight: 650}}>{label}</dt>
                  <dd style={{margin: 0, color: 'var(--cm-text)', overflowWrap: 'anywhere'}}>{String(value ?? '—')}</dd>
                </div>
              ))}
            </dl>
            <div className="dialog-actions" style={{marginTop: 20, display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap'}}>
              {selected.status === 'pending' && (
                <>
                  <DynamicButton onClick={() => { setReviewing({ row: selected, action: 'approve' }); setSelected(null); }}>
                    <CheckCircle2 size={14} /> {language === 'zh' ? '批准' : 'Approve'}
                  </DynamicButton>
                  <DynamicButton className="text-button" onClick={() => { setReviewing({ row: selected, action: 'reject' }); setSelected(null); }}>
                    <XCircle size={14} /> {language === 'zh' ? '拒绝' : 'Reject'}
                  </DynamicButton>
                </>
              )}
              <DynamicButton type="button" onClick={() => setSelected(null)}>{t('close')}</DynamicButton>
            </div>
          </div>
        </div>
      )}

      {/* Review dialog */}
      {reviewing && (
        <div style={{position: 'fixed', inset: 0, background: 'rgba(12,10,40,.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16}}>
          <div style={{background: 'var(--cm-surface)', borderRadius: 20, padding: 28, maxWidth: 420, width: '100%', boxShadow: 'var(--cm-elev-2)'}}>
            <h2 style={{margin: '0 0 14px', fontSize: 17}}>
              {reviewing.action === 'approve' ? (language === 'zh' ? '批准工作汇报' : 'Approve Work Report') : (language === 'zh' ? '拒绝工作汇报' : 'Reject Work Report')} #{reviewing.row.id}
            </h2>
            <p style={{color: 'var(--cm-muted)', fontSize: 12, margin: '0 0 14px'}}>
              {reviewing.row.salesperson_name} · {formatBusinessDate(reviewing.row.date, language)}
            </p>
            {reviewing.action === 'reject' && (
              <Field label={language === 'zh' ? '拒绝原因（可选）' : 'Reason (optional)'}>
                <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)}
                  style={{width: '100%', boxSizing: 'border-box', borderRadius: 10, border: '1px solid var(--cm-border)', padding: '8px 10px', fontSize: 12, background: 'var(--cm-surface)', color: 'var(--cm-text)'}} />
              </Field>
            )}
            {!!actionError && <div style={{color: '#dc2626', fontSize: 12, margin: '8px 0'}}>{String(actionError instanceof Error ? actionError.message : actionError)}</div>}
            <div style={{display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16}}>
              <DynamicButton type="button" disabled={busy} onClick={() => { setReviewing(null); setActionError(null); }}>{t('cancel')}</DynamicButton>
              <DynamicButton className="primary" disabled={busy} onClick={() => decide(reviewing.row, reviewing.action === 'approve')}>
                {busy ? t('saving') : (reviewing.action === 'approve' ? (language === 'zh' ? '确认批准' : 'Confirm Approve') : (language === 'zh' ? '确认拒绝' : 'Confirm Reject'))}
              </DynamicButton>
            </div>
          </div>
        </div>
      )}

      <div className="admin-exec-footnote" style={{marginTop: 14}}>
        {language === 'zh'
          ? `显示 ${period.from} 至 ${period.to} 的记录 · 雇用类型分类基于薪资员工登记信息`
          : `Showing records from ${period.from} to ${period.to} · Employment type derived from payroll employee register`}
      </div>
    </main>
  );
}
