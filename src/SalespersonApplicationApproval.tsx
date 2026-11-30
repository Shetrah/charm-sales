/**
 * Salesperson Application / Approval page
 * Used for both Full-Time and Part-Time declarations.
 *
 * "Application / Approval" in the Excel framework refers to the salesperson
 * account register — who has been declared and approved as a salesperson,
 * their employment classification, account status and onboarding state.
 *
 * Data sources:
 *   - charm.team_directory (view, security_invoker) — active accounts
 *   - charm.admin_system_users() — accounts with linked auth (admin only)
 *   - charm.update_staff() — role/classification updates
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowUpRight, BadgeCheck, CheckCircle2,
  RefreshCw, Search, User, UserCheck, UserX, XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, ErrorNotice, Field, Loading } from './components';
import { usePreferences } from './i18n';
import { rpc, supabase } from './lib/supabase';
import { nairobiDate, type Profile, type Row } from './lib/data';
import { formatBusinessDateTime } from './lib/dates';
import { DynamicButton } from './DynamicButton';

interface Props {
  scope: string;
  profile: Profile;
  employmentType: 'full_time' | 'part_time';
}

type SortKey = 'name' | 'status' | 'staff_code';

function StatusBadge({ active, t }: { active: boolean; t: (k: string) => string }) {
  return (
    <span className={`saa-status-badge ${active ? 'active' : 'inactive'}`}>
      {active ? <UserCheck size={11} /> : <UserX size={11} />}
      {active ? t('active') : t('inactive')}
    </span>
  );
}

function AccountBadge({ linked, language }: { linked: boolean; language: string }) {
  return (
    <span className={`saa-account-badge ${linked ? 'linked' : 'unlinked'}`}>
      {linked
        ? (language === 'zh' ? '账户已关联' : 'Account active')
        : (language === 'zh' ? '无系统账户' : 'No account')}
    </span>
  );
}

export default function SalespersonApplicationApproval({ scope, profile, employmentType }: Props) {
  const { t, language } = usePreferences();
  const zh = language === 'zh';
  const qc = useQueryClient();
  const today = nairobiDate();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [accountFilter, setAccountFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [selected, setSelected] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [editForm, setEditForm] = useState({ active: true, employment_type: employmentType });
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState<unknown>(null);
  const [toast, setToast] = useState('');

  // Salesperson accounts — filtered by employment_type on the server
  const q = useQuery({
    queryKey: [scope, 'saa', employmentType],
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('team_directory')
        .select('id,name,email,role,active,staff_code,phone,territory,employment_type')
        .eq('role', 'salesperson')
        .eq('employment_type', employmentType)
        .order('name');
      if (error) throw error;
      return (data ?? []) as Row[];
    },
    refetchInterval: 60000,
  });

  // Admin system users (linked auth accounts) — to check account status
  const authQ = useQuery({
    queryKey: [scope, 'admin-system-users'],
    queryFn: () => rpc<Row[]>('admin_system_users'),
    staleTime: 120000,
  });

  const linkedIds = useMemo(() => {
    return new Set((authQ.data ?? []).map((u: Row) => Number(u.id)));
  }, [authQ.data]);

  const rows = useMemo(() => {
    let list = ((q.data ?? []) as Row[]).map(r => ({
      ...r,
      _linked: linkedIds.has(Number(r.id)),
    })) as Row[];
    if (statusFilter !== 'all') list = list.filter(r => r.active === (statusFilter === 'active'));
    if (accountFilter === 'linked') list = list.filter(r => r._linked);
    if (accountFilter === 'unlinked') list = list.filter(r => !r._linked);
    if (search.trim()) {
      const q2 = search.trim().toLowerCase();
      list = list.filter(r =>
        [r.name, r.email, r.staff_code, r.phone, r.territory].join(' ').toLowerCase().includes(q2));
    }
    list.sort((a, b) => {
      if (sortKey === 'status') return Number(b.active) - Number(a.active);
      if (sortKey === 'staff_code') return String(a.staff_code ?? '').localeCompare(String(b.staff_code ?? ''));
      return String(a.name ?? '').localeCompare(String(b.name ?? ''));
    });
    return list;
  }, [q.data, linkedIds, statusFilter, accountFilter, search, sortKey]);

  // KPI counts
  const total = q.data?.length ?? 0;
  const totalActive = (q.data ?? []).filter(r => r.active).length;
  const totalLinked = (q.data ?? []).filter(r => linkedIds.has(Number(r.id))).length;
  const totalInactive = total - totalActive;

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  async function saveEdit() {
    if (!editing || busy) return;
    setBusy(true); setEditError(null);
    try {
      await rpc('update_staff', {
        p_id: editing.id,
        p_name: editing.name,
        p_phone: editing.phone ?? null,
        p_territory: editing.territory ?? null,
        p_role: 'salesperson',
        p_active: editForm.active,
        p_staff_code: editing.staff_code ?? '',
        p_employment_type: editForm.employment_type,
      });
      setEditing(null);
      await qc.invalidateQueries({ queryKey: [scope, 'saa'] });
      showToast(zh ? '已更新。' : 'Updated successfully.');
    } catch (e) {
      setEditError(e);
    } finally {
      setBusy(false);
    }
  }

  const isFullTime = employmentType === 'full_time';
  const pageTitle = isFullTime
    ? (zh ? '全职销售申报 / 审批' : 'Full-Time Sales Application / Approval')
    : (zh ? '兼职销售申报 / 审批' : 'Part-Time Sales Application / Approval');
  const eyebrow = isFullTime
    ? 'SALES · ADMINISTRATOR FRAMEWORK · FULL-TIME'
    : 'SALES · ADMINISTRATOR FRAMEWORK · PART-TIME';

  return (
    <main className="content admin-executive saa-page">

      {/* ── Header ── */}
      <div className="saa-header">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h1 className="saa-title">{pageTitle}</h1>
          <p className="saa-subtitle">
            {zh
              ? `管理${isFullTime ? '全职' : '兼职'}销售人员账户、雇用分类及账户状态。`
              : `Manage ${isFullTime ? 'full-time' : 'part-time'} salesperson accounts, employment classification and account status.`}
          </p>
        </div>
        <Link to="/admin" className="admin-back-link">
          <ArrowLeft size={14} /> {t('executiveDashboard')}
        </Link>
      </div>

      {/* ── KPI strip ── */}
      <div className="saa-kpi-strip">
        <div className="saa-kpi-card">
          <span className="saa-kpi-label">{zh ? '总人数' : 'Total'}</span>
          <strong className="saa-kpi-value">{q.isPending ? '—' : total}</strong>
          <span className="saa-kpi-sub">{isFullTime ? (zh ? '全职销售' : 'Full-time') : (zh ? '兼职销售' : 'Part-time')}</span>
        </div>
        <div className="saa-kpi-card saa-kpi-active">
          <span className="saa-kpi-label"><UserCheck size={12} /> {zh ? '在职' : 'Active'}</span>
          <strong className="saa-kpi-value">{q.isPending ? '—' : totalActive}</strong>
          <span className="saa-kpi-sub">{zh ? '账户已启用' : 'Accounts enabled'}</span>
        </div>
        <div className="saa-kpi-card saa-kpi-linked">
          <span className="saa-kpi-label"><BadgeCheck size={12} /> {zh ? '已关联账户' : 'Has system account'}</span>
          <strong className="saa-kpi-value">{authQ.isPending ? '—' : totalLinked}</strong>
          <span className="saa-kpi-sub">{zh ? '可登录系统' : 'Can sign in'}</span>
        </div>
        <div className="saa-kpi-card saa-kpi-inactive">
          <span className="saa-kpi-label"><UserX size={12} /> {zh ? '已停用' : 'Inactive'}</span>
          <strong className="saa-kpi-value">{q.isPending ? '—' : totalInactive}</strong>
          <span className="saa-kpi-sub">{zh ? '账户已禁用' : 'Accounts disabled'}</span>
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="saa-filters">
        <div className="saa-search">
          <Search size={13} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={zh ? '搜索姓名、编号、地区…' : 'Search name, code, territory…'} />
        </div>
        <select className="saa-select" value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}>
          <option value="all">{zh ? '全部状态' : 'All status'}</option>
          <option value="active">{t('active')}</option>
          <option value="inactive">{t('inactive')}</option>
        </select>
        <select className="saa-select" value={accountFilter}
          onChange={e => setAccountFilter(e.target.value as 'all' | 'linked' | 'unlinked')}>
          <option value="all">{zh ? '全部账户' : 'All accounts'}</option>
          <option value="linked">{zh ? '已关联' : 'Has account'}</option>
          <option value="unlinked">{zh ? '无系统账户' : 'No account'}</option>
        </select>
        <select className="saa-select" value={sortKey}
          onChange={e => setSortKey(e.target.value as SortKey)}>
          <option value="name">{zh ? '按姓名排序' : 'Sort by name'}</option>
          <option value="status">{zh ? '按状态排序' : 'Sort by status'}</option>
          <option value="staff_code">{zh ? '按编号排序' : 'Sort by code'}</option>
        </select>
        <DynamicButton className="admin-refresh-button"
          onClick={() => qc.invalidateQueries({ queryKey: [scope, 'saa'] })}>
          <RefreshCw size={13} /> {zh ? '刷新' : 'Refresh'}
        </DynamicButton>
        <Link to="/admin/users" className="saa-manage-link">
          {zh ? '用户管理' : 'User Management'} <ArrowUpRight size={12} />
        </Link>
      </div>

      {/* Toast */}
      {toast && <div className="notice saa-toast" role="status">{toast}</div>}

      {/* ── Table ── */}
      <section className="card saa-table-card">
        {q.isPending
          ? <div className="saa-loading"><Loading /></div>
          : q.isError
            ? <div className="saa-error"><ErrorNotice error={q.error} retry={() => q.refetch()} /></div>
            : rows.length === 0
              ? <div className="state saa-empty">
                  <User size={36} />
                  <h3>{zh ? `暂无${isFullTime ? '全职' : '兼职'}销售人员` : `No ${isFullTime ? 'full-time' : 'part-time'} salespeople found`}</h3>
                  <p>{zh ? '可在用户管理中添加新账户并设置雇用分类。' : 'Add accounts and set employment classification in User Management.'}</p>
                  <Link to="/admin/users" className="primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 20, textDecoration: 'none', background: 'var(--cm-violet)', color: '#fff', fontSize: 12, fontWeight: 700, marginTop: 8 }}>
                    {zh ? '前往用户管理' : 'Go to User Management'} <ArrowUpRight size={13} />
                  </Link>
                </div>
              : <div className="admin-dept-table-wrap">
                  <table className="admin-dept-table saa-table">
                    <thead>
                      <tr>
                        <th>{zh ? '姓名' : 'Name'}</th>
                        <th>{zh ? '员工编号' : 'Staff Code'}</th>
                        <th>{zh ? '联系方式' : 'Contact'}</th>
                        <th>{zh ? '地区' : 'Territory'}</th>
                        <th>{zh ? '雇用类型' : 'Type'}</th>
                        <th>{zh ? '账户状态' : 'Account'}</th>
                        <th>{zh ? '状态' : 'Status'}</th>
                        <th>{zh ? '操作' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(row => (
                        <tr key={row.id} className={!row.active ? 'saa-row-inactive' : ''}>
                          <td>
                            <div className="saa-name-cell">
                              <span className="saa-avatar">{String(row.name ?? '?').charAt(0).toUpperCase()}</span>
                              <div>
                                <strong>{row.name}</strong>
                                <small className="saa-email">{row.email ?? '—'}</small>
                              </div>
                            </div>
                          </td>
                          <td><code className="saa-code">{row.staff_code ?? '—'}</code></td>
                          <td className="saa-contact-cell">
                            {row.phone ?? <span style={{ color: 'var(--cm-muted)' }}>—</span>}
                          </td>
                          <td>{row.territory ?? <span style={{ color: 'var(--cm-muted)' }}>—</span>}</td>
                          <td>
                            <span className={`saa-emp-badge ${isFullTime ? 'full' : 'part'}`}>
                              {isFullTime ? (zh ? '全职' : 'Full-time') : (zh ? '兼职' : 'Part-time')}
                            </span>
                          </td>
                          <td><AccountBadge linked={row._linked} language={language} /></td>
                          <td><StatusBadge active={row.active} t={t} /></td>
                          <td>
                            <div className="row-actions">
                              <DynamicButton className="text-button" onClick={() => setSelected(row)}>
                                {zh ? '查看' : 'View'} <ArrowUpRight size={11} />
                              </DynamicButton>
                              <DynamicButton onClick={() => {
                                setEditing(row);
                                setEditForm({ active: row.active, employment_type: row.employment_type ?? employmentType });
                                setEditError(null);
                              }}>
                                {zh ? '编辑' : 'Edit'}
                              </DynamicButton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
        }
      </section>

      {/* ── Detail dialog ── */}
      {selected && !editing && (
        <Dialog title={`${zh ? '账户详情' : 'Account Details'} — ${selected.name}`}
          onClose={() => setSelected(null)}>
          <div className="saa-detail-grid">
            {([
              [zh ? '姓名' : 'Name', selected.name],
              [zh ? '员工编号' : 'Staff Code', selected.staff_code ?? '—'],
              [zh ? '邮箱' : 'Email', selected.email ?? '—'],
              [zh ? '电话' : 'Phone', selected.phone ?? '—'],
              [zh ? '地区' : 'Territory', selected.territory ?? '—'],
              [zh ? '角色' : 'Role', t(selected.role ?? '')],
              [zh ? '雇用类型' : 'Employment type', isFullTime ? (zh ? '全职' : 'Full-time') : (zh ? '兼职' : 'Part-time')],
              [zh ? '账户状态' : 'Account status', selected.active ? t('active') : t('inactive')],
              [zh ? '系统账户' : 'System account', selected._linked ? (zh ? '已关联（可登录）' : 'Linked — can sign in') : (zh ? '未关联（无法登录）' : 'Not linked — cannot sign in')],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="saa-detail-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </div>
          <div className="dialog-actions">
            <DynamicButton onClick={() => { setSelected(null); setEditing(selected); setEditForm({ active: selected.active, employment_type: selected.employment_type ?? employmentType }); setEditError(null); }}>
              {zh ? '编辑' : 'Edit'}
            </DynamicButton>
            <DynamicButton type="button" onClick={() => setSelected(null)}>{t('close')}</DynamicButton>
          </div>
        </Dialog>
      )}

      {/* ── Edit dialog ── */}
      {editing && (
        <Dialog
          title={`${zh ? '编辑账户' : 'Edit Account'} — ${editing.name}`}
          onClose={() => { if (!busy) { setEditing(null); setEditError(null); } }}>
          <div className="saa-edit-info">
            <strong>{editing.name}</strong>
            <span>{editing.staff_code ?? ''} · {editing.email ?? ''}</span>
          </div>

          <Field label={zh ? '账户状态' : 'Account status'}>
            <select value={editForm.active ? 'active' : 'inactive'}
              onChange={e => setEditForm(f => ({ ...f, active: e.target.value === 'active' }))}>
              <option value="active">{t('active')} — {zh ? '可登录' : 'can sign in'}</option>
              <option value="inactive">{t('inactive')} — {zh ? '已禁用' : 'disabled'}</option>
            </select>
          </Field>

          <Field label={zh ? '雇用分类' : 'Employment classification'}>
            <select value={editForm.employment_type}
              onChange={e => setEditForm(f => ({ ...f, employment_type: e.target.value as 'full_time' | 'part_time' }))}>
              <option value="full_time">{zh ? '全职' : 'Full-time'}</option>
              <option value="part_time">{zh ? '兼职' : 'Part-time'}</option>
            </select>
          </Field>

          <p className="saa-edit-note">
            {zh
              ? '更改雇用分类后，该账户将出现在相应的申报页面中。付款资格将依据新分类重新应用。'
              : 'Changing employment classification moves this account to the matching declaration page. Payroll eligibility will update accordingly.'}
          </p>

          {!!editError && (
            <div className="saa-action-error">
              <XCircle size={13} />
              {String(editError instanceof Error ? editError.message : editError)}
            </div>
          )}

          <div className="dialog-actions">
            <DynamicButton type="button" disabled={busy}
              onClick={() => { setEditing(null); setEditError(null); }}>{t('cancel')}</DynamicButton>
            <DynamicButton className="primary" disabled={busy} onClick={saveEdit}>
              {busy ? t('saving') : (zh ? '保存更改' : 'Save changes')}
            </DynamicButton>
          </div>
        </Dialog>
      )}

      <div className="admin-exec-footnote" style={{ marginTop: 14 }}>
        {zh
          ? `显示 ${isFullTime ? '全职' : '兼职'} 销售账户 · 分类基于 employment_type 字段 · 更新时间：${today}`
          : `Showing ${isFullTime ? 'full-time' : 'part-time'} salesperson accounts · Classified by employment_type · ${today}`}
      </div>
    </main>
  );
}
