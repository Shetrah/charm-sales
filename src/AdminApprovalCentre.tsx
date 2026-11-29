import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, Info, ShieldCheck, XCircle } from 'lucide-react';
import type { Profile } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatMoney } from './lib/presentation';
import { formatBusinessDateTime } from './lib/dates';
import { usePreferences } from './i18n';
import { periodPresets, type AdminPeriod } from './lib/adminOverview';
import {
  fetchApprovalItems,
  fetchApprovalCounts,
  executeApproval,
  type ApprovalItem,
} from './lib/adminApprovals';
import { Loading, ErrorNotice, Dialog, Field } from './components';
import { DynamicButton } from './DynamicButton';

const PAGE_SIZE = 20;

// ─── Status badge ──────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: ApprovalItem['displayStatus'] }) {
  const labels: Record<ApprovalItem['displayStatus'], string> = {
    pending: 'Pending',
    approved: 'Approved',
    rejected: 'Rejected',
    returned: 'Returned',
    completed: 'Completed',
    other: 'Other',
  };
  return (
    <span className={`admin-approval-status ${status}`}>
      {labels[status] ?? status}
    </span>
  );
}

// ─── Period bar ────────────────────────────────────────────────────────────

function PeriodBar({
  period,
  onSelect,
  today,
}: {
  period: AdminPeriod;
  onSelect: (p: AdminPeriod) => void;
  today: string;
}) {
  const presets = useMemo(() => periodPresets(today), [today]);
  const isPreset = presets.some(p => p.from === period.from && p.to === period.to);
  return (
    <div className="admin-period-bar">
      {presets.map(p => (
        <button
          key={p.label}
          type="button"
          className={`admin-period-btn${isPreset && period.label === p.label ? ' active' : ''}`}
          onClick={() => onSelect(p)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

// ─── Detail dialog ─────────────────────────────────────────────────────────

function DetailDialog({
  item,
  onClose,
  scope,
}: {
  item: ApprovalItem;
  onClose: () => void;
  scope: string;
}) {
  const { language } = usePreferences();
  const qc = useQueryClient();
  const [action, setAction] = useState<'approve' | 'reject' | 'return' | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState('');

  const isViewOnly = item.workflowType === 'order_view_only';
  const needsReason = action === 'reject' || action === 'return';
  const needsAmount = action === 'approve' && item.requiresAmount;

  async function handleExecute() {
    if (!action) return;
    if (needsReason && !reason.trim()) {
      setError(new Error('A reason is required for this action.'));
      return;
    }
    if (needsAmount && !amount.trim()) {
      setError(new Error('An approved amount is required for this action.'));
      return;
    }
    const label = action === 'approve' ? 'approve' : action === 'reject' ? 'reject' : 'return';
    if (!window.confirm(`${label.charAt(0).toUpperCase() + label.slice(1)} this request?`)) return;
    setBusy(true);
    setError(null);
    try {
      await executeApproval(item, action, reason, amount || undefined);
      setSuccess(`Request ${label}d successfully.`);
      void qc.invalidateQueries({ queryKey: [scope, 'admin-approvals-counts'] });
      void qc.invalidateQueries({ queryKey: [scope, 'admin-approvals-items'] });
      setTimeout(onClose, 1200);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const rows: Array<[string, string]> = [
    ['Reference', item.reference],
    ['Type', item.requestType],
    ['Department', item.department],
    ['Requested by', item.requesterName],
    ['Submitted', formatBusinessDateTime(item.submittedAt, language)],
    ['Status', item.status],
    ...(item.amountOrQty ? [['Amount / Qty', item.amountOrQty] as [string, string]] : []),
    ...(item.clientName ? [['Client', item.clientName] as [string, string]] : []),
    ...(item.notes ? [['Notes', item.notes] as [string, string]] : []),
    ['Source table', item.sourceTable],
  ];

  return (
    <Dialog title={item.reference} onClose={onClose}>
      {isViewOnly && (
        <div className="admin-viewonly-banner">
          <Info size={16} />
          Order approval is managed by the logistics team. Orders can be viewed but not approved from this centre.
        </div>
      )}
      {success ? (
        <div className="notice" role="status">
          <CheckCircle2 size={15} /> {success}
        </div>
      ) : null}
      {error ? <ErrorNotice error={error} /> : null}
      <dl className="admin-approval-detail">
        {rows.map(([label, value]) => (
          <div key={label} className="admin-approval-detail-row">
            <dt>{label}</dt>
            <dd>
              {label === 'Amount / Qty' && value && /^\d+(\.\d+)?$/.test(value)
                ? formatMoney(value, language)
                : value || '—'}
            </dd>
          </div>
        ))}
      </dl>

      {!isViewOnly && !success && (
        <div className="admin-approval-actions">
          {!action ? (
            <>
              {item.canApprove && (
                <DynamicButton
                  className="primary"
                  disabled={busy}
                  onClick={() => setAction('approve')}
                >
                  <CheckCircle2 size={14} /> Approve
                </DynamicButton>
              )}
              {item.canReject && (
                <DynamicButton
                  disabled={busy}
                  onClick={() => setAction('reject')}
                >
                  <XCircle size={14} /> Reject
                </DynamicButton>
              )}
              {item.canReturn && (
                <DynamicButton
                  disabled={busy}
                  onClick={() => setAction('return')}
                >
                  Return
                </DynamicButton>
              )}
            </>
          ) : (
            <>
              {needsAmount && (
                <Field label="approvedAmount">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Approved amount"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                  />
                </Field>
              )}
              {needsReason && (
                <Field label="reason">
                  <textarea
                    rows={3}
                    placeholder="Reason (required)"
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    style={{ width: '100%', minWidth: 240 }}
                  />
                </Field>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%' }}>
                <DynamicButton
                  className="primary"
                  disabled={busy}
                  onClick={handleExecute}
                >
                  {busy ? 'Processing…' : `Confirm ${action}`}
                </DynamicButton>
                <DynamicButton
                  disabled={busy}
                  onClick={() => { setAction(null); setReason(''); setAmount(''); setError(null); }}
                >
                  Cancel
                </DynamicButton>
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

export default function AdminApprovalCentre({
  scope,
  profile: _profile,
}: {
  scope: string;
  profile: Profile;
}) {
  const { language } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];

  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<ApprovalItem | null>(null);

  // Counts query
  const countsQ = useQuery({
    queryKey: [scope, 'admin-approvals-counts'],
    queryFn: fetchApprovalCounts,
    refetchInterval: 30000,
  });

  // Items query
  const itemsQ = useQuery({
    queryKey: [scope, 'admin-approvals-items', deptFilter, statusFilter, period.from, period.to],
    queryFn: () => fetchApprovalItems(deptFilter, statusFilter, period.from, period.to),
    refetchInterval: 30000,
  });

  // Client-side search filter
  const filtered = useMemo(() => {
    const items = itemsQ.data ?? [];
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter(
      item =>
        item.requesterName.toLowerCase().includes(q) ||
        item.reference.toLowerCase().includes(q) ||
        item.requestType.toLowerCase().includes(q),
    );
  }, [itemsQ.data, search]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function handleFilterChange() {
    setPage(1);
  }

  const counts = countsQ.data;

  return (
    <main className="content admin-executive">
      {/* Breadcrumb + heading */}
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <Link to="/admin">Executive Dashboard</Link>
            {' / '}
            Approval Centre
          </span>
          <h1><ShieldCheck size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />Approval Centre</h1>
          <p>Review and action pending approval requests across all departments.</p>
        </div>
        <PeriodBar
          period={period}
          onSelect={p => { setPeriod(p); setPage(1); }}
          today={today}
        />
      </div>

      {/* KPI strip */}
      <div className="admin-kpi-strip">
        <div className="admin-kpi-card admin-kpi-violet">
          <span className="admin-kpi-label">Total Pending</span>
          <strong className="admin-kpi-value">
            {countsQ.isError ? 'Unavailable' : countsQ.isPending ? '…' : (counts?.totalPending ?? 0)}
          </strong>
        </div>
        <div className="admin-kpi-card admin-kpi-teal">
          <span className="admin-kpi-label">Finance Pending</span>
          <strong className="admin-kpi-value">
            {countsQ.isError ? 'Unavailable' : countsQ.isPending ? '…' : (counts?.byDepartment.Finance ?? 0)}
          </strong>
        </div>
        <div className="admin-kpi-card admin-kpi-amber">
          <span className="admin-kpi-label">Sales Pending</span>
          <strong className="admin-kpi-value">
            {countsQ.isError ? 'Unavailable' : countsQ.isPending ? '…' : (counts?.byDepartment.Sales ?? 0)}
          </strong>
        </div>
        <div className="admin-kpi-card admin-kpi-blue">
          <span className="admin-kpi-label">HR Pending</span>
          <strong className="admin-kpi-value">
            {countsQ.isError ? 'Unavailable' : countsQ.isPending ? '…' : (counts?.byDepartment.HR ?? 0)}
          </strong>
        </div>
      </div>

      {/* Filter row */}
      <div className="admin-filter-row">
        {(['All', 'Finance', 'Sales', 'HR'] as const).map(dept => (
          <button
            key={dept}
            type="button"
            className={`admin-dept-tab${deptFilter === (dept === 'All' ? '' : dept) ? ' active' : ''}`}
            onClick={() => { setDeptFilter(dept === 'All' ? '' : dept); handleFilterChange(); }}
          >
            {dept}
          </button>
        ))}
        <select
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value); handleFilterChange(); }}
          aria-label="Status filter"
        >
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="returned">Returned</option>
          <option value="">All</option>
        </select>
        <input
          type="search"
          placeholder="Search by name or reference…"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          aria-label="Search approvals"
        />
      </div>

      {/* Approval queue */}
      {itemsQ.isPending ? (
        <Loading />
      ) : itemsQ.isError ? (
        <ErrorNotice error={itemsQ.error} retry={() => void itemsQ.refetch()} />
      ) : (
        <>
          <div className="admin-dept-table-wrap">
            <table className="admin-dept-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Type</th>
                  <th>Department</th>
                  <th>Requested by</th>
                  <th>Submitted</th>
                  <th>Amount / Qty</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginated.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '24px 12px' }}>
                      No requests found.
                    </td>
                  </tr>
                ) : (
                  paginated.map(item => (
                    <tr key={`${item.workflowType}-${item.id}`}>
                      <td><code style={{ fontSize: 11 }}>{item.reference}</code></td>
                      <td>{item.requestType}</td>
                      <td>{item.department}</td>
                      <td>{item.requesterName}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {formatBusinessDateTime(item.submittedAt, language)}
                      </td>
                      <td>
                        {item.amountOrQty && /^\d+(\.\d+)?$/.test(item.amountOrQty)
                          ? formatMoney(item.amountOrQty, language)
                          : (item.amountOrQty ?? '—')}
                      </td>
                      <td><StatusBadge status={item.displayStatus} /></td>
                      <td>
                        <DynamicButton
                          className="primary"
                          onClick={() => setSelectedItem(item)}
                          style={{ fontSize: 11, padding: '4px 10px' }}
                        >
                          {item.workflowType === 'order_view_only' ? 'View' : 'Review'}
                          <ArrowUpRight size={12} />
                        </DynamicButton>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 11.5 }}>
              <DynamicButton
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
              >
                Previous
              </DynamicButton>
              <span style={{ color: 'var(--cm-muted)' }}>
                Page {page} of {totalPages} ({filtered.length} results)
              </span>
              <DynamicButton
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </DynamicButton>
            </div>
          )}
        </>
      )}

      {/* Detail dialog */}
      {selectedItem && (
        <DetailDialog
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          scope={scope}
        />
      )}
    </main>
  );
}
