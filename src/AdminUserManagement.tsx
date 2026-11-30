import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Pencil, Plus, Trash2, Users } from 'lucide-react';
import type { Profile } from './lib/data';
import { rpc, supabase } from './lib/supabase';
import { Loading, ErrorNotice, Dialog, Field } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
import { RecordForm } from './workflows';
import './admin-executive.css';

type UserRow = {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
  staff_code: string;
  phone: string | null;
  territory: string | null;
  employment_type: string | null;
};

const ROLES = ['admin', 'salesperson', 'finance_officer', 'logistics_manager', 'hr', 'cashier'] as const;

function mapError(e: unknown): string {
  if (!(e instanceof Error)) return 'An unexpected error occurred.';
  const msg = e.message ?? '';
  if (msg.includes('lastAdmin')) return 'Cannot deactivate or demote the last active administrator.';
  if (msg.includes('selfRoleChange')) return 'You cannot change your own role or active status.';
  if (msg.includes('forbidden')) return 'Permission denied.';
  return msg;
}

function EditDialog({
  user,
  onClose,
  scope,
}: {
  user: UserRow;
  onClose: () => void;
  scope: string;
}) {
  const qc = useQueryClient();
  const { t } = usePreferences();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [territory, setTerritory] = useState(user.territory ?? '');
  const [role, setRole] = useState(user.role);
  const [active, setActive] = useState(user.active);
  const [employmentType, setEmploymentType] = useState(user.employment_type ?? 'full_time');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSave() {
    if (!name.trim()) { setError('Name is required.'); return; }
    // Deactivation confirmation
    if (user.active && !active) {
      const ok = window.confirm('Deactivating this account will prevent the user from logging in. Their records remain intact. Continue?');
      if (!ok) return;
    }
    setBusy(true);
    setError('');
    try {
      await rpc('update_staff', {
        p_id: user.id,
        p_name: name.trim(),
        p_phone: phone.trim() || null,
        p_territory: territory.trim() || null,
        p_role: role,
        p_active: active,
        p_staff_code: user.staff_code,
        p_employment_type: role === 'salesperson' ? employmentType : null,
      });
      setSuccess(t('userUpdated'));
      void qc.invalidateQueries({ queryKey: [scope, 'admin-users'] });
      setTimeout(onClose, 1200);
    } catch (e) {
      setError(mapError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`${t('edit')} — ${user.name}`} onClose={onClose}>
      {success ? (
        <div className="notice" role="status">{success}</div>
      ) : (
        <>
          {error && <div className="notice error" role="alert">{error}</div>}
          <div style={{ marginBottom: 8, fontSize: 11, color: 'var(--cm-muted)' }}>
            {t('staff_code')}: <strong>{user.staff_code || '—'}</strong>
          </div>
          <Field label="name">
            <input type="text" value={name} onChange={e => setName(e.target.value)} />
          </Field>
          <Field label="phone">
            <input type="text" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone number" />
          </Field>
          <Field label="territory">
            <input type="text" value={territory} onChange={e => setTerritory(e.target.value)} placeholder="Territory" />
          </Field>
          <Field label="role">
            <select value={role} onChange={e => setRole(e.target.value)}>
              {ROLES.map(r => <option key={r} value={r}>{t(r)}</option>)}
            </select>
          </Field>
          {role === 'salesperson' && (
            <Field label="employmentType">
              <select value={employmentType} onChange={e => setEmploymentType(e.target.value)}>
                <option value="full_time">{t('fullTime')}</option>
                <option value="part_time">{t('partTime')}</option>
              </select>
            </Field>
          )}
          <div className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              id="edit-user-active"
              type="checkbox"
              checked={active}
              onChange={e => setActive(e.target.checked)}
              style={{ width: 16, height: 16 }}
            />
            <label htmlFor="edit-user-active" style={{ fontSize: 12 }}>{t('active')}</label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <DynamicButton className="primary" disabled={busy} onClick={handleSave}>
              {busy ? t('saving') : t('save')}
            </DynamicButton>
            <DynamicButton disabled={busy} onClick={onClose}>{t('cancel')}</DynamicButton>
          </div>
        </>
      )}
    </Dialog>
  );
}

export default function AdminUserManagement({ scope, profile }: { scope: string; profile: Profile }) {
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [deletingId,setDeletingId]=useState<number|null>(null);
  const [deleteError,setDeleteError]=useState('');
  const qc = useQueryClient();
  const { t } = usePreferences();

  const q = useQuery({
    queryKey: [scope, 'admin-users'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('admin_system_users');
      if (error) throw new Error(error.code==='PGRST202'?'systemUsersSetup':error.message);
      return (data ?? []) as UserRow[];
    },
  });

  const users = q.data ?? [];
  const activeCount = users.filter(u => u.active).length;
  const inactiveCount = users.length - activeCount;
  const adminCount = users.filter(u => u.role === 'admin').length;
  const spCount = users.filter(u => u.role === 'salesperson').length;

  async function deleteUser(user:UserRow){
    if(user.id===profile.id)return;
    if(!window.confirm(`${t('deleteUserConfirm')}\n\n${user.name} · ${user.email}\n\n${t('deleteUserIrreversible')}`))return;
    setDeletingId(user.id);setDeleteError('');
    try{
      const {data,error}=await supabase!.functions.invoke('delete-user',{body:{userId:user.id}});
      let code=data?.error;
      if(error&&'context' in error){try{const body=await (error.context as Response).clone().json();code=code??body?.error;}catch{}}
      if(error||data?.error){const known=['userHasHistory','cannotDeleteSelf','lastAdmin','notSystemUser','notFound','forbidden','authCleanupFailed','originNotAllowed','deleteSetupMissing'];throw new Error(known.includes(String(code))?String(code):'deleteFailed');}
      await qc.invalidateQueries({queryKey:[scope,'admin-users']});
    }catch(e){setDeleteError(e instanceof Error?e.message:'deleteFailed');}
    finally{setDeletingId(null);}
  }

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <a href="/admin">{t('executiveDashboard')}</a>{' / '}{t('users')}
          </span>
          <h1><Users size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />{t('userManagementTitle')}</h1>
          <p>{t('userManagementIntro')}</p>
        </div>
        <DynamicButton className="primary" onClick={() => setAdding(true)}><Plus size={16}/>{t('addUser')}</DynamicButton>
      </div>

      <div className="admin-kpi-strip">
        <div className="admin-kpi-card admin-kpi-teal">
          <span className="admin-kpi-label">{t('activeUsers')}</span>
          <strong className="admin-kpi-value">{activeCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-amber">
          <span className="admin-kpi-label">{t('inactiveUsers')}</span>
          <strong className="admin-kpi-value">{inactiveCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-violet">
          <span className="admin-kpi-label">{t('administrators')}</span>
          <strong className="admin-kpi-value">{adminCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-blue">
          <span className="admin-kpi-label">{t('salespeople')}</span>
          <strong className="admin-kpi-value">{spCount}</strong>
        </div>
      </div>

      {deleteError&&<div className="notice error" role="alert">{t(deleteError)}</div>}

      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table admin-users-table">
          <thead>
            <tr>
              <th>{t('name')}</th>
              <th>{t('staff_code')}</th>
              <th>{t('role')}</th>
              <th>{t('status')}</th>
              <th>{t('phone')}</th>
              <th>{t('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '24px' }}>{t('noUsersFound')}</td></tr>
            ) : (
              users.map(user => (
                <tr key={user.id}>
                  <td><strong>{user.name}</strong></td>
                  <td><code style={{ fontSize: 11 }}>{user.staff_code || '—'}</code></td>
                  <td>
                    <span className={`admin-user-role-badge ${user.role}`}>{t(user.role)}</span>
                    {user.role === 'salesperson' && user.employment_type && (
                      <span className={`emp-badge ${user.employment_type}`}>{user.employment_type === 'full_time' ? t('fullTime') : t('partTime')}</span>
                    )}
                  </td>
                  <td>
                    <span className={`admin-approval-status ${user.active ? 'approved' : 'rejected'}`}>
                      {t(user.active ? 'active' : 'inactive')}
                    </span>
                  </td>
                  <td style={{ fontSize: 11 }}>{user.phone || '—'}</td>
                  <td>
                    <div className="admin-user-actions">
                      <DynamicButton
                        className="primary"
                        aria-label={`${t('edit')}: ${user.name}`}
                        title={t('edit')}
                        onClick={() => setEditing(user)}
                      >
                        <Pencil size={14}/><span className="admin-user-action-label">{t('edit')}</span>
                      </DynamicButton>
                      <Link
                        to={`/admin/audit?actor=${user.id}`}
                        className="admin-export-btn"
                      >
                        <Activity size={14}/><span className="admin-user-action-label">{t('activityLabel')}</span>
                      </Link>
                      {user.id!==profile.id&&<DynamicButton
                        type="button"
                        className="danger-button user-delete-button"
                        aria-label={`${t('deleteUser')}: ${user.name}`}
                        title={t('deleteUser')}
                        disabled={deletingId!==null}
                        onClick={()=>void deleteUser(user)}
                      >
                        {deletingId===user.id?<span className="user-delete-spinner" aria-hidden="true">…</span>:<Trash2 size={15}/>}
                      </DynamicButton>}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <EditDialog
          user={editing}
          onClose={() => setEditing(null)}
          scope={scope}
        />
      )}
      {adding&&<RecordForm kind="staff" scope={scope} profile={profile} row={null} onClose={()=>setAdding(false)} onSaved={()=>{setAdding(false);void qc.invalidateQueries({queryKey:[scope,'admin-users']});}}/>}
    </main>
  );
}
