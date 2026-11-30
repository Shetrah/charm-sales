import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import type { Profile } from './lib/data';
import { nairobiDate } from './lib/data';
import { periodPresets, type AdminPeriod } from './lib/adminOverview';
import { supabase } from './lib/supabase';
import { Loading, ErrorNotice, Dialog } from './components';
import { usePreferences } from './i18n';
import './admin-executive.css';

const PAGE_SIZE = 50;

const ENTITY_OPTIONS = ['', 'clients', 'orders', 'payments', 'plans', 'expenses', 'reports', 'users', 'finance_requests', 'production_batches'];

function PeriodBar({ period, onSelect, today }: { period: AdminPeriod; onSelect: (p: AdminPeriod) => void; today: string }) {
  const presets = useMemo(() => periodPresets(today), [today]);
  return (
    <div className="admin-period-bar">
      {presets.map(p => (
        <button
          key={p.label}
          type="button"
          className={`admin-period-btn${period.label === p.label ? ' active' : ''}`}
          onClick={() => onSelect(p)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

export default function AdminAuditActivity({ scope, profile: _profile }: { scope: string; profile: Profile }) {
  const today = nairobiDate();
  const { t } = usePreferences();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];

  const [searchParams] = useSearchParams();
  const urlActor = searchParams.get('actor') ?? '';

  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [entity, setEntity] = useState('');
  const [actorId, setActorId] = useState(urlActor);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number | null>(null);

  // Pre-select actor from URL param on mount
  useEffect(() => {
    if (urlActor) setActorId(urlActor);
  }, [urlActor]);

  // Team directory for actor enrichment and dropdown
  const teamQ = useQuery({
    queryKey: [scope, 'admin-audit-team'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.from('team_directory').select('id,name').order('name');
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: number; name: string }>;
    },
    staleTime: 300000,
  });

  const nameMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of (teamQ.data ?? [])) m.set(Number(r.id), String(r.name));
    return m;
  }, [teamQ.data]);

  const offset = (page - 1) * PAGE_SIZE;

  const auditQ = useQuery({
    queryKey: [scope, 'admin-audit', entity, actorId, period.from, period.to, page],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      let q = supabase
        .from('audit_logs')
        .select('id,actor_id,action,entity,entity_id,details,created_at', { count: 'exact' })
        .order('id', { ascending: false })
        .gte('created_at', period.from)
        .lte('created_at', period.to + 'T23:59:59')
        .range(offset, offset + PAGE_SIZE - 1);
      if (entity) q = q.eq('entity', entity);
      if (actorId) q = q.eq('actor_id', Number(actorId));
      const { data, error, count } = await q;
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as Array<Record<string, unknown>>, count: count ?? 0 };
    },
    refetchInterval: 60000,
  });

  // Client-side text search on action
  const filtered = useMemo(() => {
    const rows = auditQ.data?.rows ?? [];
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter(r => String(r.action ?? '').toLowerCase().includes(q));
  }, [auditQ.data, search]);

  const totalPages = Math.max(1, Math.ceil((auditQ.data?.count ?? 0) / PAGE_SIZE));

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <Link to="/admin">{t('executiveDashboard')}</Link>{' / '}{t('auditLog')}
          </span>
          <h1><ShieldCheck size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />{t('auditActivity')}</h1>
          <p>Searchable log of all administrative and system actions.</p>
        </div>
        <PeriodBar period={period} onSelect={p => { setPeriod(p); setPage(1); }} today={today} />
      </div>

      <div className="admin-filter-row">
        <select
          value={entity}
          onChange={e => { setEntity(e.target.value); setPage(1); }}
          aria-label={t('filterByEntity')}
        >
          {ENTITY_OPTIONS.map(o => (
            <option key={o} value={o}>{o === '' ? t('allEntities') : o}</option>
          ))}
        </select>

        <select
          value={actorId}
          onChange={e => { setActorId(e.target.value); setPage(1); }}
          aria-label={t('filterByActor')}
        >
          <option value="">{t('allActors')}</option>
          {(teamQ.data ?? []).map(t => (
            <option key={t.id} value={String(t.id)}>{t.name}</option>
          ))}
        </select>

        <input
          type="search"
          placeholder="Search action…"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          aria-label="Search by action"
        />
      </div>

      {auditQ.isPending ? (
        <Loading />
      ) : auditQ.isError ? (
        <ErrorNotice error={auditQ.error} retry={() => void auditQ.refetch()} />
      ) : (
        <>
          <div className="admin-dept-table-wrap">
            <table className="admin-dept-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>{t('entity')}</th>
                  <th>{t('recordRef')}</th>
                  <th>{t('detailsPreview')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '24px 12px' }}>No audit events found.</td>
                  </tr>
                ) : (
                  filtered.map(row => {
                    const id = Number(row.id);
                    const detailsStr = JSON.stringify(row.details ?? {});
                    return (
                      <tr
                        key={id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setExpanded(expanded === id ? null : id)}
                      >
                        <td style={{ whiteSpace: 'nowrap', fontSize: 11 }}>{String(row.created_at ?? '').slice(0, 16)}</td>
                        <td>{nameMap.get(Number(row.actor_id)) ?? `#${row.actor_id}`}</td>
                        <td><code style={{ fontSize: 11 }}>{String(row.action ?? '')}</code></td>
                        <td>{String(row.entity ?? '')}</td>
                        <td>{String(row.entity_id ?? '')}</td>
                        <td style={{ fontSize: 10, color: 'var(--cm-muted)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {detailsStr.slice(0, 60)}{detailsStr.length > 60 ? '…' : ''}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 11.5 }}>
              <button type="button" className="admin-export-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span style={{ color: 'var(--cm-muted)' }}>Page {page} of {totalPages} ({auditQ.data?.count ?? 0} events)</span>              <button type="button" className="admin-export-btn" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {expanded !== null && (() => {
        const row = (auditQ.data?.rows ?? []).find(r => Number(r.id) === expanded);
        if (!row) return null;
        return (
          <Dialog title={t('auditDetails')} onClose={() => setExpanded(null)}>
            <dl className="admin-approval-detail" style={{ marginBottom: 12 }}>
              <div className="admin-approval-detail-row"><dt>Timestamp</dt><dd>{String(row.created_at ?? '')}</dd></div>
              <div className="admin-approval-detail-row"><dt>Actor</dt><dd>{nameMap.get(Number(row.actor_id)) ?? `#${row.actor_id}`} — <Link to={`/admin/users`} onClick={() => setExpanded(null)}>manage</Link></dd></div>
              <div className="admin-approval-detail-row"><dt>Action</dt><dd><code>{String(row.action ?? '')}</code></dd></div>
              <div className="admin-approval-detail-row"><dt>Entity</dt><dd>{String(row.entity ?? '')}</dd></div>
              <div className="admin-approval-detail-row"><dt>Record #</dt><dd>{String(row.entity_id ?? '')}</dd></div>
            </dl>
            <pre className="admin-audit-details">
              {JSON.stringify(row.details ?? {}, null, 2)}
            </pre>
          </Dialog>
        );
      })()}
    </main>
  );
}
