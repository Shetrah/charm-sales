import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock3, FlaskConical, Package, CheckCircle2, Wrench } from 'lucide-react';
import { supabase } from './lib/supabase';
import type { Profile, Row } from './lib/data';
import { nairobiDate } from './lib/data';
import { formatBusinessDateTime } from './lib/dates';
import { formatMoney } from './lib/presentation';
import { periodPresets, fetchAdminProduction, type AdminPeriod } from './lib/adminOverview';
import { Loading, ErrorNotice } from './components';
import { DynamicButton } from './DynamicButton';
import { usePreferences } from './i18n';

type Tab = 'Materials' | 'Batches' | 'Quality' | 'Finished Goods';
const TABS: Tab[] = ['Materials', 'Batches', 'Quality', 'Finished Goods'];

type BatchStatus = 'all' | 'mixing' | 'qc_hold' | 'released' | 'rejected';

function PeriodBar({
  period,
  onSelect,
  customFrom,
  customTo,
  onCustomFrom,
  onCustomTo,
  today,
}: {
  period: AdminPeriod;
  onSelect: (p: AdminPeriod) => void;
  customFrom: string;
  customTo: string;
  onCustomFrom: (v: string) => void;
  onCustomTo: (v: string) => void;
  today: string;
}) {
  const presets = useMemo(() => periodPresets(today), [today]);
  const isCustom = !presets.some(p => p.from === period.from && p.to === period.to);
  return (
    <>
      <div className="admin-period-bar">
        {presets.map(p => (
          <button
            key={p.label}
            type="button"
            className={`admin-period-btn${!isCustom && period.label === p.label ? ' active' : ''}`}
            onClick={() => onSelect(p)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={`admin-period-btn${isCustom ? ' active' : ''}`}
          onClick={() => onSelect({ from: customFrom, to: customTo, label: 'Custom' })}
        >
          Custom
        </button>
      </div>
      {isCustom && (
        <div className="admin-period-custom">
          <label htmlFor="prod-period-from">From</label>
          <input
            id="prod-period-from"
            type="date"
            value={customFrom}
            max={customTo}
            onChange={e => {
              if (e.target.value) {
                onCustomFrom(e.target.value);
                onSelect({ from: e.target.value, to: customTo, label: 'Custom' });
              }
            }}
          />
          <label htmlFor="prod-period-to">To</label>
          <input
            id="prod-period-to"
            type="date"
            value={customTo}
            min={customFrom}
            max={today}
            onChange={e => {
              if (e.target.value) {
                onCustomTo(e.target.value);
                onSelect({ from: customFrom, to: e.target.value, label: 'Custom' });
              }
            }}
          />
        </div>
      )}
    </>
  );
}

export default function AdminProductionOverview({ scope, profile, embedded = false }: { scope: string; profile: Profile; embedded?: boolean }) {
  const { language, t } = usePreferences();
  const today = nairobiDate();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];
  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [customFrom, setCustomFrom] = useState(defaultPeriod.from);
  const [customTo, setCustomTo] = useState(defaultPeriod.to);
  const [tab, setTab] = useState<Tab>('Materials');
  const [batchStatus, setBatchStatus] = useState<BatchStatus>('all');

  const { from, to } = period;

  // KPI strip
  const kpiQuery = useQuery({
    queryKey: [scope, 'admin-prod', 'kpi', from, to],
    queryFn: () => fetchAdminProduction(from, to),
  });

  // Materials tab
  const materialsQuery = useQuery({
    queryKey: [scope, 'admin-prod', 'materials', from, to],
    enabled: tab === 'Materials',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const [matRes, balRes] = await Promise.all([
        supabase.from('production_materials').select('id,name,category,base_unit,reorder_point,active').eq('active', true).order('name'),
        supabase.rpc('production_inventory_balances'),
      ]);
      if (matRes.error) throw matRes.error;
      if (balRes.error) throw balRes.error;
      const balances: Row[] = Array.isArray(balRes.data) ? (balRes.data as Row[]) : [];
      const balMap = new Map(balances.map((b: Row) => [b.material_id, b]));
      return (matRes.data as Row[]).map((m: Row) => {
        const bal = balMap.get(m.id) as Row | undefined;
        return {
          ...m,
          current_qty: bal?.quantity ?? 0,
          below_reorder: bal?.below_reorder === true,
        };
      });
    },
  });

  // Batches tab
  const batchesQuery = useQuery({
    queryKey: [scope, 'admin-prod', 'batches', from, to, batchStatus],
    enabled: tab === 'Batches',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      let q = supabase
        .from('production_batches')
        .select('id,lot_number,status,target_liters,actual_liters,yield_percent,started_at,completed_at')
        .gte('started_at', from)
        .lte('started_at', to + 'T23:59:59');
      if (batchStatus !== 'all') q = q.eq('status', batchStatus);
      q = q.order('started_at', { ascending: false });
      const { data, error } = await q;
      if (error) throw error;
      return data as Row[];
    },
  });

  // Quality tab
  const qualityQuery = useQuery({
    queryKey: [scope, 'admin-prod', 'quality', from, to],
    enabled: tab === 'Quality',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('production_quality_checks')
        .select('id,batch_id,result,tested_at,ph,viscosity,notes,production_batches(lot_number)')
        .gte('tested_at', from)
        .lte('tested_at', to + 'T23:59:59')
        .order('tested_at', { ascending: false });
      if (error) throw error;
      return data as Row[];
    },
  });

  // Finished goods tab
  const finishedQuery = useQuery({
    queryKey: [scope, 'admin-prod', 'finished', from, to],
    enabled: tab === 'Finished Goods',
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('logistics_inventory_summary');
      if (error) throw error;
      const rows: Row[] = Array.isArray((data as { rows?: Row[] }).rows)
        ? (data as { rows: Row[] }).rows
        : Array.isArray(data)
        ? (data as Row[])
        : [];
      return rows;
    },
  });

  const kpi = kpiQuery.data;

  // Compute totals for finished goods
  const finishedRows = finishedQuery.data ?? [];
  const finishedTotals = finishedRows.reduce(
    (acc: { on_hand: number; saleable: number; reserved: number; available: number; scheduled: number }, r: Row) => ({
      on_hand: acc.on_hand + Number(r.on_hand ?? 0),
      saleable: acc.saleable + Number(r.saleable ?? 0),
      reserved: acc.reserved + Number(r.reserved ?? 0),
      available: acc.available + Number(r.available ?? 0),
      scheduled: acc.scheduled + Number(r.scheduled ?? 0),
    }),
    { on_hand: 0, saleable: 0, reserved: 0, available: 0, scheduled: 0 },
  );

  // Released output liters total for batches
  const batchRows = batchesQuery.data ?? [];
  const releasedLiters = batchRows
    .filter((r: Row) => r.status === 'released')
    .reduce((sum: number, r: Row) => sum + Number(r.actual_liters ?? 0), 0);

  const belowReorderItems = materialsQuery.data?.filter((m: Row) => m.below_reorder) ?? [];

  return (
    <div className={embedded ? 'admin-dept-page production-overview-embedded' : 'content admin-dept-page'}>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CHARM KENYA — PRODUCTION</span>
          <h1>{t('productionOverview')}</h1>
        </div>
        <PeriodBar
          period={period}
          onSelect={setPeriod}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFrom={setCustomFrom}
          onCustomTo={setCustomTo}
          today={today}
        />
      </div>

      {!embedded && <div style={{ marginBottom: 8 }}>
        <Link to="/production">View Full Production Workspace →</Link>
      </div>}

      {/* KPI Strip */}
      <div className="admin-kpi-strip">
        {kpiQuery.isPending ? (
          <Loading />
        ) : kpiQuery.isError ? (
          <ErrorNotice error={kpiQuery.error} retry={() => kpiQuery.refetch()} />
        ) : (
          <>
            <div className="admin-kpi-card admin-kpi-violet">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('batchesMixing')}</span><span className="admin-kpi-icon"><FlaskConical size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.batchesMixing ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-amber">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('batchesInQcHold')}</span><span className="admin-kpi-icon"><FlaskConical size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.batchesQcHold ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-teal">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('releasedThisPeriod')}</span><span className="admin-kpi-icon"><CheckCircle2 size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.releasedThisPeriod ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{period.label}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-blue">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('outputThisPeriod')}</span><span className="admin-kpi-icon"><Package size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.outputLitersThisPeriod ?? '0.00'} L</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{period.label}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-violet">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('rawMaterialTypes')}</span><span className="admin-kpi-icon"><Package size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.rawMaterialTypes ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
            <div className="admin-kpi-card admin-kpi-amber">
              <div className="admin-kpi-card-top"><span className="admin-kpi-label">{t('belowReorderLevel')}</span><span className="admin-kpi-icon"><AlertTriangle size={17} /></span></div>
              <div className="admin-kpi-value">{kpi?.belowReorderLevel ?? 0}</div>
              <div className="admin-kpi-footer"><span className="admin-kpi-period-tag">{t('currentSnapshot')}</span></div>
            </div>
          </>
        )}
      </div>

      {/* Tabs */}
      <div className="admin-dept-tabs">
        {TABS.map(tabItem => (
          <button
            key={tabItem}
            type="button"
            className={`admin-dept-tab${tab === tabItem ? ' active' : ''}`}
            onClick={() => setTab(tabItem)}
          >
            {tabItem === 'Materials' ? t('materialsTab') : tabItem === 'Batches' ? t('batchesTab') : tabItem === 'Quality' ? t('qualityTab') : t('finishedGoodsTab')}
          </button>
        ))}
      </div>

      {/* Materials Tab */}
      {tab === 'Materials' && (
        <div>
          {belowReorderItems.length > 0 && (
            <div className="admin-alert-banner admin-alert-warning">
              <AlertTriangle size={16} />
              <span>{belowReorderItems.length} material{belowReorderItems.length !== 1 ? 's' : ''} below reorder level.</span>
            </div>
          )}
          {materialsQuery.isPending ? (
            <Loading />
          ) : materialsQuery.isError ? (
            <ErrorNotice error={materialsQuery.error} retry={() => materialsQuery.refetch()} />
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr>
                    <th>{t('name')}</th>
                    <th>{t('category')}</th>
                    <th>{t('baseUnit')}</th>
                    <th>{t('reorderPoint')}</th>
                    <th>Current Qty</th>
                    <th>{t('status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(materialsQuery.data ?? []).map((m: Row) => (
                    <tr key={m.id}>
                      <td>{m.name}</td>
                      <td>{m.category ?? '—'}</td>
                      <td>{m.base_unit ?? '—'}</td>
                      <td>{m.reorder_point ?? '—'}</td>
                      <td>{m.current_qty}</td>
                      <td>
                        {m.below_reorder ? (
                          <span className="badge rejected">Below Reorder</span>
                        ) : (
                          <span className="badge active">OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Batches Tab */}
      {tab === 'Batches' && (
        <div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['all', 'mixing', 'qc_hold', 'released', 'rejected'] as BatchStatus[]).map(s => (
              <button
                key={s}
                type="button"
                className={`admin-period-btn${batchStatus === s ? ' active' : ''}`}
                onClick={() => setBatchStatus(s)}
              >
                {s === 'all' ? 'All' : s === 'qc_hold' ? 'QC Hold' : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
          {batchesQuery.isPending ? (
            <Loading />
          ) : batchesQuery.isError ? (
            <ErrorNotice error={batchesQuery.error} retry={() => batchesQuery.refetch()} />
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr>
                    <th>{t('lot_number')}</th>
                    <th>{t('batchStatus')}</th>
                    <th>{t('target_liters')}</th>
                    <th>{t('actual_liters')}</th>
                    <th>{t('yieldPercent')}</th>
                    <th>{t('start')}</th>
                    <th>{t('completedAt')}</th>
                  </tr>
                </thead>
                <tbody>
                  {batchRows.map((b: Row) => (
                    <tr key={b.id}>
                      <td>{b.lot_number}</td>
                      <td><span className={`badge ${b.status}`}>{b.status}</span></td>
                      <td>{b.target_liters}</td>
                      <td>{b.actual_liters ?? '—'}</td>
                      <td>{b.yield_percent != null ? `${b.yield_percent}%` : '—'}</td>
                      <td>{b.started_at ? formatBusinessDateTime(b.started_at, language) : '—'}</td>
                      <td>{b.completed_at ? formatBusinessDateTime(b.completed_at, language) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Released output total</td>
                    <td>{releasedLiters.toFixed(2)} L</td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Quality Tab */}
      {tab === 'Quality' && (
        <div>
          {qualityQuery.isPending ? (
            <Loading />
          ) : qualityQuery.isError ? (
            <ErrorNotice error={qualityQuery.error} retry={() => qualityQuery.refetch()} />
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr>
                    <th>{t('lot_number')}</th>
                    <th>{t('qualityResult')}</th>
                    <th>{t('testedAt')}</th>
                    <th>{t('phLevel')}</th>
                    <th>{t('viscosityLabel')}</th>
                    <th>{t('notes')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(qualityQuery.data ?? []).map((r: Row) => (
                    <tr key={r.id}>
                      <td>{(r.production_batches as Row)?.lot_number ?? r.batch_id}</td>
                      <td><span className={`badge ${r.result}`}>{r.result}</span></td>
                      <td>{r.tested_at ? formatBusinessDateTime(r.tested_at, language) : '—'}</td>
                      <td>{r.ph ?? '—'}</td>
                      <td>{r.viscosity ?? '—'}</td>
                      <td>{r.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Finished Goods Tab */}
      {tab === 'Finished Goods' && (
        <div>
          {finishedQuery.isPending ? (
            <Loading />
          ) : finishedQuery.isError ? (
            <ErrorNotice error={finishedQuery.error} retry={() => finishedQuery.refetch()} />
          ) : (
            <div className="admin-dept-table-wrap">
              <table className="admin-dept-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>{t('onHandUnits')}</th>
                    <th>Saleable</th>
                    <th>{t('reservedUnits')}</th>
                    <th>{t('availableUnits')}</th>
                    <th>{t('scheduledUnits')}</th>
                  </tr>
                </thead>
                <tbody>
                  {finishedRows.map((r: Row, i: number) => (
                    <tr key={r.sku ?? i}>
                      <td>{r.sku ?? '—'}</td>
                      <td>{r.on_hand ?? 0}</td>
                      <td>{r.saleable ?? 0}</td>
                      <td>{r.reserved ?? 0}</td>
                      <td>{r.available ?? 0}</td>
                      <td>{r.scheduled ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Totals</td>
                    <td>{finishedTotals.on_hand}</td>
                    <td>{finishedTotals.saleable}</td>
                    <td>{finishedTotals.reserved}</td>
                    <td>{finishedTotals.available}</td>
                    <td>{finishedTotals.scheduled}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Equipment Management section */}
      <div className="admin-section-divider">
        <h2>Equipment Management</h2>
        <p>No equipment tables are present in this version. These modules are pending implementation.</p>
      </div>
      <div className="admin-pending-grid">
        <div className="admin-pending-card">
          <div className="admin-pending-card-icon"><Wrench size={18} /></div>
          <h3>Maintenance / Renovation</h3>
          <p>Equipment maintenance and renovation application register. Completed and unfinished tracking.</p>
          <span className="admin-pending-label">PENDING</span>
        </div>
        <div className="admin-pending-card">
          <div className="admin-pending-card-icon"><Clock3 size={18} /></div>
          <h3>Periodic Maintenance</h3>
          <p>Scheduled periodic maintenance registration. Completed and unfinished tracking.</p>
          <span className="admin-pending-label">PENDING</span>
        </div>
        <div className="admin-pending-card">
          <div className="admin-pending-card-icon"><Package size={18} /></div>
          <h3>New Equipment Procurement</h3>
          <p>Procurement approval and completed procurement register for new equipment.</p>
          <span className="admin-pending-label">PENDING</span>
        </div>
      </div>
    </div>
  );
}
