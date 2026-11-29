import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import type { Profile } from './lib/data';
import { rpc, supabase } from './lib/supabase';
import { Loading, ErrorNotice, Dialog, Field } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';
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

const ROLES = ['admin', 'salesperson', 'finance_officer', 'logistics_manager'] as const;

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
      setSuccess('User updated successfully.');
      void qc.invalidateQueries({ queryKey: [scope, 'admin-users'] });
      setTimeout(onClose, 1200);
    } catch (e) {
      setError(mapError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Edit — ${user.name}`} onClose={onClose}>
      {success ? (
        <div className="notice" role="status">{success}</div>
      ) : (
        <>
          {error && <div className="notice error" role="alert">{error}</div>}
          <div style={{ marginBottom: 8, fontSize: 11, color: 'var(--cm-muted)' }}>
            Staff Code: <strong>{user.staff_code || '—'}</strong>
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
              {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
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
            <label htmlFor="edit-user-active" style={{ fontSize: 12 }}>Active</label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <DynamicButton className="primary" disabled={busy} onClick={handleSave}>
              {busy ? 'Saving…' : 'Save'}
            </DynamicButton>
            <DynamicButton disabled={busy} onClick={onClose}>Cancel</DynamicButton>
          </div>
        </>
      )}
    </Dialog>
  );
}

export default function AdminUserManagement({ scope, profile: _profile }: { scope: string; profile: Profile }) {
  const [editing, setEditing] = useState<UserRow | null>(null);
  const { t } = usePreferences();

  const q = useQuery({
    queryKey: [scope, 'admin-users'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('team_directory')
        .select('id,name,email,role,active,staff_code,phone,territory,employment_type')
        .order('name');
      if (error) throw new Error(error.message);
      return (data ?? []) as UserRow[];
    },
  });

  const users = q.data ?? [];
  const activeCount = users.filter(u => u.active).length;
  const inactiveCount = users.length - activeCount;
  const adminCount = users.filter(u => u.role === 'admin').length;
  const spCount = users.filter(u => u.role === 'salesperson').length;

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <a href="/admin">Executive Dashboard</a>{' / '}Users
          </span>
          <h1><Users size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />User Management</h1>
          <p>Manage staff accounts and role assignments.</p>
        </div>
      </div>

      <div className="admin-kpi-strip">
        <div className="admin-kpi-card admin-kpi-teal">
          <span className="admin-kpi-label">Active Users</span>
          <strong className="admin-kpi-value">{activeCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-amber">
          <span className="admin-kpi-label">Inactive Users</span>
          <strong className="admin-kpi-value">{inactiveCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-violet">
          <span className="admin-kpi-label">Admins</span>
          <strong className="admin-kpi-value">{adminCount}</strong>
        </div>
        <div className="admin-kpi-card admin-kpi-blue">
          <span className="admin-kpi-label">Salespeople</span>
          <strong className="admin-kpi-value">{spCount}</strong>
        </div>
      </div>

      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Staff Code</th>
              <th>Role</th>
              <th>Status</th>
              <th>Phone</th>
              <th>Territory</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '24px' }}>No users found.</td></tr>
            ) : (
              users.map(user => (
                <tr key={user.id}>
                  <td><strong>{user.name}</strong></td>
                  <td><code style={{ fontSize: 11 }}>{user.staff_code || '—'}</code></td>
                  <td>
                    <span className={`admin-user-role-badge ${user.role}`}>{user.role}</span>
                    {user.role === 'salesperson' && user.employment_type && (
                      <span className={`emp-badge ${user.employment_type}`}>{user.employment_type === 'full_time' ? t('fullTime') : t('partTime')}</span>
                    )}
                  </td>
                  <td>
                    <span className={`admin-approval-status ${user.active ? 'approved' : 'rejected'}`}>
                      {user.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ fontSize: 11 }}>{user.phone || '—'}</td>
                  <td style={{ fontSize: 11 }}>{user.territory || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <DynamicButton
                        className="primary"
                        style={{ fontSize: 11, padding: '4px 10px' }}
                        onClick={() => setEditing(user)}
                      >
                        Edit
                      </DynamicButton>
                      <Link
                        to={`/admin/audit?actor=${user.id}`}
                        className="admin-export-btn"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                      >
                        Activity
                      </Link>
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
    </main>
  );
}
