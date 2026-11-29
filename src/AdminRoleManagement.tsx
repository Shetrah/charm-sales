import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import type { Profile } from './lib/data';
import { supabase } from './lib/supabase';
import { Loading, ErrorNotice } from './components';
import './admin-executive.css';

const ROLE_DESCRIPTIONS: Record<string, string> = {
  admin: 'Full system access. Can approve orders, manage users, review all departments, and access the central administration suite.',
  salesperson: 'Can submit orders, log field visits, record expenses, submit plans, and view their own performance data.',
  finance_officer: 'Can review payments, manage finance requests, access the cashbook and payroll, and view financial reports.',
  logistics_manager: 'Can approve orders, manage deliveries, view inventory, and access the logistics workspace.',
};

type CapabilityKey =
  | 'submitOrders'
  | 'approveOrders'
  | 'reviewPayments'
  | 'financeRequests'
  | 'productionAccess'
  | 'hrAccess'
  | 'adminAccess';

type Capability = 'yes' | 'no' | 'partial';

const CAPABILITY_MATRIX: Record<string, Record<CapabilityKey, Capability>> = {
  admin: {
    submitOrders: 'yes',
    approveOrders: 'yes',
    reviewPayments: 'yes',
    financeRequests: 'yes',
    productionAccess: 'yes',
    hrAccess: 'yes',
    adminAccess: 'yes',
  },
  salesperson: {
    submitOrders: 'yes',
    approveOrders: 'no',
    reviewPayments: 'no',
    financeRequests: 'no',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
  },
  finance_officer: {
    submitOrders: 'no',
    approveOrders: 'no',
    reviewPayments: 'yes',
    financeRequests: 'partial',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
  },
  logistics_manager: {
    submitOrders: 'partial',
    approveOrders: 'yes',
    reviewPayments: 'no',
    financeRequests: 'no',
    productionAccess: 'no',
    hrAccess: 'no',
    adminAccess: 'no',
  },
};

const CAPABILITY_LABELS: Record<CapabilityKey, string> = {
  submitOrders: 'Submit Orders',
  approveOrders: 'Approve Orders',
  reviewPayments: 'Review Payments',
  financeRequests: 'Finance Requests',
  productionAccess: 'Production Access',
  hrAccess: 'HR Access',
  adminAccess: 'Admin Access',
};

const CAPABILITY_KEYS = Object.keys(CAPABILITY_LABELS) as CapabilityKey[];

function CapabilityCell({ value }: { value: Capability }) {
  if (value === 'yes') return <span className="admin-capability-yes">✓</span>;
  if (value === 'partial') return <span className="admin-capability-partial">◑ Partial</span>;
  return <span className="admin-capability-no">—</span>;
}

export default function AdminRoleManagement({ scope, profile: _profile }: { scope: string; profile: Profile }) {
  const q = useQuery({
    queryKey: [scope, 'admin-roles'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('team_directory')
        .select('role')
        .eq('active', true);
      if (error) throw new Error(error.message);
      const counts: Record<string, number> = {};
      for (const r of (data ?? []) as Array<{ role: string }>) {
        counts[r.role] = (counts[r.role] ?? 0) + 1;
      }
      return counts;
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const counts = q.data ?? {};

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <Link to="/admin">Executive Dashboard</Link>{' / '}Roles
          </span>
          <h1><ShieldCheck size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />Role Management</h1>
          <p>Role reference and capability matrix. Read-only. User assignments are managed in User Management.</p>
        </div>
      </div>

      <div className="admin-report-section">
        <h3>Role Summary</h3>
        <div className="admin-dept-table-wrap">
          <table className="admin-dept-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Active Users</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(CAPABILITY_MATRIX).map(role => (
                <tr key={role}>
                  <td><span className={`admin-user-role-badge ${role}`}>{role}</span></td>
                  <td>{counts[role] ?? 0}</td>
                  <td style={{ fontSize: 11 }}>{ROLE_DESCRIPTIONS[role] ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-report-section">
        <h3>Capability Matrix</h3>
        <div className="admin-dept-table-wrap">
          <table className="admin-role-matrix">
            <thead>
              <tr>
                <th>Role</th>
                {CAPABILITY_KEYS.map(k => <th key={k}>{CAPABILITY_LABELS[k]}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(CAPABILITY_MATRIX).map(([role, caps]) => (
                <tr key={role}>
                  <td><span className={`admin-user-role-badge ${role}`}>{role}</span></td>
                  {CAPABILITY_KEYS.map(k => (
                    <td key={k}><CapabilityCell value={caps[k]} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-report-section">
        <h3>Order Approval Governance</h3>
        <div className="admin-disclaimer-box">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <span>
            As of Milestone 5, central administrators can also approve orders via the updated <code>approve_order</code> function (migration <code>202501010091_admin_order_approval</code>).
          </span>
        </div>
      </div>
    </main>
  );
}
