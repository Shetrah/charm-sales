import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import type { Profile } from './lib/data';
import { nairobiDate } from './lib/data';
import { periodPresets, type AdminPeriod } from './lib/adminOverview';
import { supabase, rpc } from './lib/supabase';
import { csvCell } from './lib/exportCells';
import { Loading, ErrorNotice } from './components';
import { usePreferences } from './i18n';
import './admin-executive.css';

// ─── Helpers ───────────────────────────────────────────────────────────────

function firstOfMonth(dateStr: string): string {
  return dateStr.slice(0, 7) + '-01';
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  return String(v);
}

function fmtMoney(v: unknown): string {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (isNaN(n)) return String(v);
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 2 }).format(n);
}

function downloadCsv(filename: string, rows: string[][]): void {
  const csv = rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Period bar ────────────────────────────────────────────────────────────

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

// ─── Finance Tab ───────────────────────────────────────────────────────────

const FINANCE_SUB_TABS = ['Sales Report', 'Collections', 'Customer Balances', 'Expenses', 'Cashbook', 'Payroll'] as const;
type FinanceSubTab = typeof FINANCE_SUB_TABS[number];

function FinanceSalesReport({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Sales Report', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('orders')
        .select('id,confirmed_at,client_id,salesperson_id,total')
        .eq('status', 'confirmed')
        .gte('confirmed_at', from)
        .lte('confirmed_at', to)
        .order('confirmed_at', { ascending: false });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<Record<string, unknown>>;

      // Enrich client names
      const clientIds = [...new Set(rows.map(r => Number(r.client_id)).filter(Boolean))];
      const spIds = [...new Set(rows.map(r => Number(r.salesperson_id)).filter(Boolean))];
      let clientMap = new Map<number, string>();
      let spMap = new Map<number, string>();
      if (clientIds.length > 0) {
        const { data: cs } = await supabase.from('clients').select('id,name').in('id', clientIds.slice(0, 200));
        for (const c of (cs ?? [])) clientMap.set(Number(c.id), String(c.name ?? ''));
      }
      if (spIds.length > 0) {
        const { data: td } = await supabase.from('team_directory').select('id,name').in('id', spIds.slice(0, 200));
        for (const t of (td ?? [])) spMap.set(Number(t.id), String(t.name ?? ''));
      }
      return rows.map(r => ({
        date: String(r.confirmed_at ?? '').slice(0, 10),
        client: clientMap.get(Number(r.client_id)) ?? `Client #${r.client_id}`,
        salesperson: spMap.get(Number(r.salesperson_id)) ?? `Staff #${r.salesperson_id}`,
        total: Number(r.total ?? 0),
      }));
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const grandTotal = rows.reduce((s, r) => s + r.total, 0);

  function handleExport() {
    const headers = ['Date', 'Client', 'Salesperson', 'Total (KES)'];
    const data = rows.map(r => [r.date, r.client, r.salesperson, String(r.total)]);
    data.push(['', '', 'TOTAL', String(grandTotal)]);
    downloadCsv('finance-sales-report.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.length} confirmed orders</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Date</th><th>Client</th><th>Salesperson</th><th>Total</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No confirmed orders in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{r.date}</td><td>{r.client}</td><td>{r.salesperson}</td><td>{fmtMoney(r.total)}</td></tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="admin-totals-row"><td colSpan={3}><strong>Total</strong></td><td><strong>{fmtMoney(grandTotal)}</strong></td></tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function FinanceCollections({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Collections', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('finance_customer_payment_register', { p_from: from, p_to: to, p_status: 'verified', p_page: 1 });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const totalAmt = rows.reduce((s, r) => s + Number(r.amount ?? 0), 0);

  function handleExport() {
    const headers = Object.keys(rows[0] ?? { reference: '', client_name: '', amount: '', received_at: '' });
    const data = rows.map(r => headers.map(h => String(r[h] ?? '')));
    downloadCsv('finance-collections.csv', [headers, ...data]);
  }

  const cols = rows.length > 0 ? Object.keys(rows[0]) : ['reference', 'client_name', 'amount', 'received_at'];

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.length} payments · Total: {fmtMoney(totalAmt)}</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={cols.length} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No verified collections in period.</td></tr>
            ) : (
              rows.map((r, i) => <tr key={i}>{cols.map(c => <td key={c}>{fmt(r[c])}</td>)}</tr>)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FinanceCustomerBalances({ scope, from, to }: { scope: string; from: string; to: string }) {
  const [custBalPage, setCustBalPage] = useState(1);
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Customer Balances', from, to, custBalPage],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('finance_client_account_statements', { p_from: from, p_to: to, p_page: custBalPage });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const totalDebits = rows.reduce((s, r) => s + Number(r.period_debits ?? 0), 0);
  const totalCredits = rows.reduce((s, r) => s + Number(r.period_credits ?? 0), 0);
  const totalClosing = rows.reduce((s, r) => s + Number(r.closing_balance ?? 0), 0);

  function handleExport() {
    const headers = ['Client', 'Opening Balance', 'Period Debits', 'Period Credits', 'Closing Balance'];
    const data = rows.map(r => [fmt(r.client_name), String(r.opening_balance ?? ''), String(r.period_debits ?? ''), String(r.period_credits ?? ''), String(r.closing_balance ?? '')]);
    data.push(['TOTAL', '', String(totalDebits), String(totalCredits), String(totalClosing)]);
    downloadCsv('finance-customer-balances.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Client</th><th>Opening Balance</th><th>Period Debits</th><th>Period Credits</th><th>Closing Balance</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No data in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  <td>{fmt(r.client_name)}</td>
                  <td>{fmtMoney(r.opening_balance)}</td>
                  <td>{fmtMoney(r.period_debits)}</td>
                  <td>{fmtMoney(r.period_credits)}</td>
                  <td>{fmtMoney(r.closing_balance)}</td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="admin-totals-row">
                <td><strong>Total</strong></td><td></td>
                <td><strong>{fmtMoney(totalDebits)}</strong></td>
                <td><strong>{fmtMoney(totalCredits)}</strong></td>
                <td><strong>{fmtMoney(totalClosing)}</strong></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="admin-pagination-bar">
        <button disabled={custBalPage <= 1} onClick={() => setCustBalPage(p => p - 1)}>Prev</button>
        <span>Page {custBalPage}</span>
        <button onClick={() => setCustBalPage(p => p + 1)}>Next</button>
      </div>
    </div>
  );
}

function FinanceExpenses({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Expenses', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('finance_register', { p_view: 'expenditure', p_from: from, p_to: to, p_status: '', p_owner: null, p_page: 1 });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];

  function handleExport() {
    const headers = ['Date', 'Description', 'Category', 'Amount (KES)'];
    const data = rows.map(r => [fmt(r.expense_on), fmt(r.description), fmt(r.category_name), String(r.amount ?? '')]);
    downloadCsv('finance-expenses.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.length} records</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No expenditure records in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{fmt(r.expense_on)}</td><td>{fmt(r.description)}</td><td>{fmt(r.category_name)}</td><td>{fmtMoney(r.amount)}</td></tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FinanceCashbook({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Cashbook', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('finance_register', { p_view: 'cashbook', p_from: from, p_to: to, p_status: '', p_owner: null, p_page: 1 });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];

  function handleExport() {
    const headers = ['Date', 'Kind', 'Direction', 'Amount (KES)'];
    const data = rows.map(r => [fmt(r.occurred_at), fmt(r.kind), fmt(r.direction), String(r.amount ?? '')]);
    downloadCsv('finance-cashbook.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.length} entries</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Date</th><th>Kind</th><th>Direction</th><th>Amount</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No cashbook entries in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{fmt(r.occurred_at)}</td><td>{fmt(r.kind)}</td><td>{fmt(r.direction)}</td><td>{fmtMoney(r.amount)}</td></tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FinancePayroll({ scope, from }: { scope: string; from: string }) {
  const period = firstOfMonth(from);
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Finance', 'Payroll', period],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('payroll_slips', { p_period: period });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const totalNet = rows.reduce((s, r) => s + Number(r.net_pay ?? 0), 0);

  function handleExport() {
    const headers = ['Employee', 'Basic Salary', 'Net Pay', 'Status'];
    const data = rows.map(r => [fmt(r.employee_name), String(r.basic_salary ?? ''), String(r.net_pay ?? ''), fmt(r.status)]);
    data.push(['TOTAL', '', String(totalNet), '']);
    downloadCsv('finance-payroll.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>Period: {period} · {rows.length} slips</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Employee</th><th>Basic Salary</th><th>Net Pay</th><th>Status</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No payroll slips for this period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{fmt(r.employee_name)}</td><td>{fmtMoney(r.basic_salary)}</td><td>{fmtMoney(r.net_pay)}</td><td>{fmt(r.status)}</td></tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="admin-totals-row"><td colSpan={2}><strong>Total Net Pay</strong></td><td><strong>{fmtMoney(totalNet)}</strong></td><td></td></tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function FinanceTab({ scope, from, to }: { scope: string; from: string; to: string }) {
  const [sub, setSub] = useState<FinanceSubTab>('Sales Report');
  return (
    <div>
      <div className="admin-sub-tabs">
        {FINANCE_SUB_TABS.map(t => (
          <button key={t} type="button" className={`admin-sub-tab${sub === t ? ' active' : ''}`} onClick={() => setSub(t)}>{t}</button>
        ))}
      </div>
      {sub === 'Sales Report' && <FinanceSalesReport scope={scope} from={from} to={to} />}
      {sub === 'Collections' && <FinanceCollections scope={scope} from={from} to={to} />}
      {sub === 'Customer Balances' && <FinanceCustomerBalances scope={scope} from={from} to={to} />}
      {sub === 'Expenses' && <FinanceExpenses scope={scope} from={from} to={to} />}
      {sub === 'Cashbook' && <FinanceCashbook scope={scope} from={from} to={to} />}
      {sub === 'Payroll' && <FinancePayroll scope={scope} from={from} />}
    </div>
  );
}

// ─── Production Tab ────────────────────────────────────────────────────────

const PRODUCTION_SUB_TABS = ['Output', 'Materials', 'Quality', 'Finished Goods'] as const;
type ProductionSubTab = typeof PRODUCTION_SUB_TABS[number];

function ProductionOutput({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Production', 'Output', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('production_batches')
        .select('id,lot_number,actual_liters,target_liters,yield_percent,completed_at,formula_id')
        .eq('status', 'released')
        .gte('completed_at', from)
        .lte('completed_at', to);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      const formulaIds = [...new Set(rows.map(r => Number(r.formula_id)).filter(Boolean))];
      let formulaMap = new Map<number, string>();
      if (formulaIds.length > 0) {
        const { data: formulas } = await supabase.from('production_formulas').select('id,name').in('id', formulaIds.slice(0, 200));
        for (const f of (formulas ?? [])) formulaMap.set(Number(f.id), String(f.name ?? ''));
      }
      return rows.map(r => ({
        lot: fmt(r.lot_number),
        formula: formulaMap.get(Number(r.formula_id)) ?? `Formula #${r.formula_id}`,
        actual_liters: Number(r.actual_liters ?? 0),
        target_liters: Number(r.target_liters ?? 0),
        yield_percent: fmt(r.yield_percent),
        completed_at: String(r.completed_at ?? '').slice(0, 10),
      }));
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const totalLiters = rows.reduce((s, r) => s + r.actual_liters, 0);

  function handleExport() {
    const headers = ['Lot', 'Formula', 'Actual (L)', 'Target (L)', 'Yield %', 'Completed'];
    const data = rows.map(r => [r.lot, r.formula, String(r.actual_liters), String(r.target_liters), r.yield_percent, r.completed_at]);
    data.push(['', 'TOTAL', String(totalLiters), '', '', '']);
    downloadCsv('production-output.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>Total: {totalLiters.toLocaleString()} L</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Lot</th><th>Formula</th><th>Actual (L)</th><th>Target (L)</th><th>Yield %</th><th>Completed</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No released batches in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{r.lot}</td><td>{r.formula}</td><td>{r.actual_liters}</td><td>{r.target_liters}</td><td>{r.yield_percent}</td><td>{r.completed_at}</td></tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="admin-totals-row"><td colSpan={2}><strong>Total Output</strong></td><td><strong>{totalLiters.toLocaleString()} L</strong></td><td colSpan={3}></td></tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function ProductionMaterials({ scope }: { scope: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Production', 'Materials'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const [balancesRes, materialsRes] = await Promise.all([
        supabase.rpc('production_inventory_balances'),
        supabase.from('production_materials').select('id,name,category,base_unit,reorder_point'),
      ]);
      if (balancesRes.error) throw new Error(balancesRes.error.message);
      const balances = (balancesRes.data ?? []) as Array<Record<string, unknown>>;
      const materials = (materialsRes.data ?? []) as Array<Record<string, unknown>>;
      const matMap = new Map<number, Record<string, unknown>>();
      for (const m of materials) matMap.set(Number(m.id), m);
      return balances.map(b => {
        const m = matMap.get(Number(b.material_id)) ?? {};
        const qty = Number(b.quantity ?? b.balance ?? 0);
        const reorder = Number(m.reorder_point ?? 0);
        return {
          name: fmt(m.name ?? b.material_id),
          category: fmt(m.category),
          quantity: qty,
          base_unit: fmt(m.base_unit),
          below_reorder: qty < reorder,
        };
      });
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];

  function handleExport() {
    const headers = ['Material', 'Category', 'Quantity', 'Unit', 'Below Reorder'];
    const data = rows.map(r => [r.name, r.category, String(r.quantity), r.base_unit, r.below_reorder ? 'YES' : 'no']);
    downloadCsv('production-materials.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.filter(r => r.below_reorder).length} items below reorder point</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Material</th><th>Category</th><th>Quantity</th><th>Unit</th><th>Below Reorder</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No inventory data.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.name}</td><td>{r.category}</td><td>{r.quantity}</td><td>{r.base_unit}</td>
                  <td style={{ color: r.below_reorder ? 'var(--cm-amber)' : 'var(--cm-muted)' }}>{r.below_reorder ? '⚠ Yes' : 'No'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProductionQuality({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Production', 'Quality', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('production_quality_checks')
        .select('*')
        .gte('tested_at', from)
        .lte('tested_at', to)
        .order('id', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      const batchIds = [...new Set(rows.map(r => Number(r.batch_id ?? r.production_batch_id)).filter(Boolean))];
      let batchMap = new Map<number, string>();
      if (batchIds.length > 0) {
        const { data: batches } = await supabase.from('production_batches').select('id,lot_number').in('id', batchIds.slice(0, 100));
        for (const b of (batches ?? [])) batchMap.set(Number(b.id), String(b.lot_number ?? ''));
      }
      return rows.map(r => ({
        tested_at: String(r.tested_at ?? '').slice(0, 16),
        lot_number: batchMap.get(Number(r.batch_id ?? r.production_batch_id)) ?? '—',
        result: fmt(r.result),
        ph: fmt(r.ph),
        viscosity: fmt(r.viscosity),
      }));
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];

  function handleExport() {
    const headers = ['Tested At', 'Lot Number', 'Result', 'pH', 'Viscosity'];
    const data = rows.map(r => [r.tested_at, r.lot_number, r.result, r.ph, r.viscosity]);
    downloadCsv('production-quality.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Tested At</th><th>Lot Number</th><th>Result</th><th>pH</th><th>Viscosity</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No quality checks in period.</td></tr>
            ) : (
              rows.map((r, i) => <tr key={i}><td>{r.tested_at}</td><td>{r.lot_number}</td><td>{r.result}</td><td>{r.ph}</td><td>{r.viscosity}</td></tr>)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProductionFinishedGoods({ scope }: { scope: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Production', 'Finished Goods'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('logistics_inventory_summary');
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const totals = { on_hand: 0, available: 0, reserved: 0, scheduled: 0 };
  for (const r of rows) {
    totals.on_hand += Number(r.on_hand ?? 0);
    totals.available += Number(r.available ?? 0);
    totals.reserved += Number(r.reserved ?? 0);
    totals.scheduled += Number(r.scheduled ?? 0);
  }

  function handleExport() {
    const headers = ['SKU', 'On Hand', 'Available', 'Reserved', 'Scheduled'];
    const data = rows.map(r => [fmt(r.sku), String(r.on_hand ?? ''), String(r.available ?? ''), String(r.reserved ?? ''), String(r.scheduled ?? '')]);
    data.push(['TOTAL', String(totals.on_hand), String(totals.available), String(totals.reserved), String(totals.scheduled)]);
    downloadCsv('production-finished-goods.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>SKU</th><th>On Hand</th><th>Available</th><th>Reserved</th><th>Scheduled</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No inventory data.</td></tr>
            ) : (
              rows.map((r, i) => <tr key={i}><td>{fmt(r.sku)}</td><td>{fmt(r.on_hand)}</td><td>{fmt(r.available)}</td><td>{fmt(r.reserved)}</td><td>{fmt(r.scheduled)}</td></tr>)
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="admin-totals-row">
                <td><strong>Total</strong></td>
                <td><strong>{totals.on_hand}</strong></td>
                <td><strong>{totals.available}</strong></td>
                <td><strong>{totals.reserved}</strong></td>
                <td><strong>{totals.scheduled}</strong></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function ProductionTab({ scope, from, to }: { scope: string; from: string; to: string }) {
  const [sub, setSub] = useState<ProductionSubTab>('Output');
  return (
    <div>
      <div className="admin-sub-tabs">
        {PRODUCTION_SUB_TABS.map(t => (
          <button key={t} type="button" className={`admin-sub-tab${sub === t ? ' active' : ''}`} onClick={() => setSub(t)}>{t}</button>
        ))}
      </div>
      {sub === 'Output' && <ProductionOutput scope={scope} from={from} to={to} />}
      {sub === 'Materials' && <ProductionMaterials scope={scope} />}
      {sub === 'Quality' && <ProductionQuality scope={scope} from={from} to={to} />}
      {sub === 'Finished Goods' && <ProductionFinishedGoods scope={scope} />}
    </div>
  );
}

// ─── Sales Tab ─────────────────────────────────────────────────────────────

const SALES_SUB_TABS = ['Summary', 'Customers', 'Orders', 'Field Activity'] as const;
type SalesSubTab = typeof SALES_SUB_TABS[number];

function SalesSummary({ scope, from }: { scope: string; from: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Sales', 'Summary', from],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('monthly_summary', { p_month: from });
      if (error) throw new Error(error.message);
      return data as Record<string, unknown>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const d = q.data ?? {};
  const team = Array.isArray(d.team) ? (d.team as Array<Record<string, unknown>>) : [];

  function handleExport() {
    const headers = ['Name', 'Confirmed Sales', 'Orders', 'Visits'];
    const data = team.map(r => [fmt(r.name), String(r.confirmed_sales ?? ''), String(r.orders ?? ''), String(r.visits ?? '')]);
    downloadCsv('sales-summary.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        {[['Confirmed Sales', d.confirmed_sales], ['Clients', d.clients], ['Pending Orders', d.pending_orders]].map(([k, v]) => (
          <div key={String(k)} className="admin-kpi-card" style={{ minWidth: 120 }}>
            <span className="admin-kpi-label">{String(k)}</span>
            <strong className="admin-kpi-value">{fmt(v)}</strong>
          </div>
        ))}
      </div>
      <h3>Team Performance</h3>
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Name</th><th>Confirmed Sales</th><th>Orders</th><th>Visits</th></tr></thead>
          <tbody>
            {team.length === 0 ? (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No team data.</td></tr>
            ) : (
              team.map((r, i) => <tr key={i}><td>{fmt(r.name)}</td><td>{fmt(r.confirmed_sales)}</td><td>{fmt(r.orders)}</td><td>{fmt(r.visits)}</td></tr>)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SalesCustomers({ scope }: { scope: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Sales', 'Customers'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('clients')
        .select('id,name,lifecycle_status,salesperson_id,created_at')
        .order('name')
        .limit(200);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const statusCounts: Record<string, number> = {};
  for (const r of rows) {
    const s = String(r.lifecycle_status ?? 'unknown');
    statusCounts[s] = (statusCounts[s] ?? 0) + 1;
  }

  function handleExport() {
    const headers = ['Name', 'Status', 'Salesperson ID', 'Created At'];
    const data = rows.map(r => [fmt(r.name), fmt(r.lifecycle_status), String(r.salesperson_id ?? ''), String(r.created_at ?? '').slice(0, 10)]);
    downloadCsv('sales-customers.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {Object.entries(statusCounts).map(([s, n]) => (
          <span key={s} style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-surface-2)', fontSize: 11 }}>{s}: <strong>{n}</strong></span>
        ))}
      </div>
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Name</th><th>Status</th><th>Salesperson ID</th><th>Created At</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}><td>{fmt(r.name)}</td><td>{fmt(r.lifecycle_status)}</td><td>{fmt(r.salesperson_id)}</td><td>{String(r.created_at ?? '').slice(0, 10)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SalesOrders({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Sales', 'Orders', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('orders')
        .select('id,client_id,total,status,confirmed_at,salesperson_id')
        .gte('confirmed_at', from)
        .lte('confirmed_at', to)
        .order('id', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const statusDist: Record<string, number> = {};
  for (const r of rows) {
    const s = String(r.status ?? 'unknown');
    statusDist[s] = (statusDist[s] ?? 0) + 1;
  }

  function handleExport() {
    const headers = ['Order ID', 'Client ID', 'Total', 'Status', 'Confirmed At', 'Salesperson ID'];
    const data = rows.map(r => [String(r.id), String(r.client_id ?? ''), String(r.total ?? ''), fmt(r.status), String(r.confirmed_at ?? '').slice(0, 10), String(r.salesperson_id ?? '')]);
    downloadCsv('sales-orders.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {Object.entries(statusDist).map(([s, n]) => (
          <span key={s} style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-surface-2)', fontSize: 11 }}>{s}: <strong>{n}</strong></span>
        ))}
      </div>
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Order ID</th><th>Client ID</th><th>Total</th><th>Status</th><th>Confirmed At</th><th>Salesperson ID</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No orders in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  <td>{fmt(r.id)}</td><td>{fmt(r.client_id)}</td><td>{fmtMoney(r.total)}</td>
                  <td>{fmt(r.status)}</td><td>{String(r.confirmed_at ?? '').slice(0, 10)}</td><td>{fmt(r.salesperson_id)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SalesFieldActivity({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'Sales', 'Field Activity', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('visits')
        .select('id,salesperson_id,outcome,check_in_at,follow_up_date')
        .gte('check_in_at', from)
        .lte('check_in_at', to)
        .order('id', { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const outcomeCounts: Record<string, number> = {};
  for (const r of rows) {
    const o = String(r.outcome ?? 'unknown');
    outcomeCounts[o] = (outcomeCounts[o] ?? 0) + 1;
  }

  function handleExport() {
    const headers = ['ID', 'Salesperson ID', 'Outcome', 'Check In At', 'Follow Up Date'];
    const data = rows.map(r => [String(r.id), String(r.salesperson_id ?? ''), fmt(r.outcome), String(r.check_in_at ?? '').slice(0, 16), fmt(r.follow_up_date)]);
    downloadCsv('sales-field-activity.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {Object.entries(outcomeCounts).map(([o, n]) => (
          <span key={o} style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-surface-2)', fontSize: 11 }}>{o}: <strong>{n}</strong></span>
        ))}
      </div>
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>ID</th><th>Salesperson ID</th><th>Outcome</th><th>Check In At</th><th>Follow Up Date</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No field activity in period.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}><td>{fmt(r.id)}</td><td>{fmt(r.salesperson_id)}</td><td>{fmt(r.outcome)}</td><td>{String(r.check_in_at ?? '').slice(0, 16)}</td><td>{fmt(r.follow_up_date)}</td></tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SalesTab({ scope, from, to }: { scope: string; from: string; to: string }) {
  const [sub, setSub] = useState<SalesSubTab>('Summary');
  return (
    <div>
      <div className="admin-sub-tabs">
        {SALES_SUB_TABS.map(t => (
          <button key={t} type="button" className={`admin-sub-tab${sub === t ? ' active' : ''}`} onClick={() => setSub(t)}>{t}</button>
        ))}
      </div>
      {sub === 'Summary' && <SalesSummary scope={scope} from={from} />}
      {sub === 'Customers' && <SalesCustomers scope={scope} />}
      {sub === 'Orders' && <SalesOrders scope={scope} from={from} to={to} />}
      {sub === 'Field Activity' && <SalesFieldActivity scope={scope} from={from} to={to} />}
    </div>
  );
}

// ─── HR Tab ────────────────────────────────────────────────────────────────

const HR_SUB_TABS = ['Directory', 'Attendance', 'Payroll'] as const;
type HRSubTab = typeof HR_SUB_TABS[number];

function HRDirectory({ scope }: { scope: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'HR', 'Directory'],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase
        .from('team_directory')
        .select('id,name,role,active,territory')
        .order('name');
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const active = rows.filter(r => r.active).length;
  const inactive = rows.length - active;
  const roleCounts: Record<string, number> = {};
  for (const r of rows) {
    const role = String(r.role ?? 'unknown');
    roleCounts[role] = (roleCounts[role] ?? 0) + 1;
  }

  function handleExport() {
    const headers = ['Name', 'Role', 'Active', 'Territory'];
    const data = rows.map(r => [fmt(r.name), fmt(r.role), r.active ? 'Yes' : 'No', fmt(r.territory)]);
    downloadCsv('hr-directory.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-teal-soft)', fontSize: 11 }}>Active: <strong>{active}</strong></span>
        <span style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-amber-soft)', fontSize: 11 }}>Inactive: <strong>{inactive}</strong></span>
        {Object.entries(roleCounts).map(([r, n]) => (
          <span key={r} style={{ padding: '3px 10px', borderRadius: 12, background: 'var(--cm-surface-2)', fontSize: 11 }}>{r}: <strong>{n}</strong></span>
        ))}
      </div>
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Name</th><th>Role</th><th>Active</th><th>Territory</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}><td>{fmt(r.name)}</td><td>{fmt(r.role)}</td><td>{r.active ? 'Yes' : 'No'}</td><td>{fmt(r.territory)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HRAttendance({ scope, from, to }: { scope: string; from: string; to: string }) {
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'HR', 'Attendance', from, to],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('attendance_report', { p_from: from, p_to: to, p_user: null });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

  function handleExport() {
    const headers = cols.length > 0 ? cols : ['No data'];
    const data = rows.map(r => headers.map(h => String(r[h] ?? '')));
    downloadCsv('hr-attendance.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-disclaimer-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        Covers salesperson check-ins only.
      </div>
      <div className="admin-export-row" style={{ marginTop: 10 }}>
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>{rows.length} records</span>
      </div>
      {cols.length > 0 ? (
        <div className="admin-dept-table-wrap">
          <table className="admin-dept-table">
            <thead><tr>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={cols.length} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No attendance data in period.</td></tr>
              ) : (
                rows.map((r, i) => <tr key={i}>{cols.map(c => <td key={c}>{fmt(r[c])}</td>)}</tr>)
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ color: 'var(--cm-muted)', fontSize: 11, padding: '20px 0' }}>No attendance data in period.</div>
      )}
    </div>
  );
}

function HRPayroll({ scope, from }: { scope: string; from: string }) {
  const period = firstOfMonth(from);
  const q = useQuery({
    queryKey: [scope, 'admin-reports', 'HR', 'Payroll', period],
    queryFn: async () => {
      if (!supabase) throw new Error('configuration');
      const { data, error } = await supabase.rpc('payroll_slips', { p_period: period });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },
    refetchInterval: 120000,
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const statusTotals: Record<string, number> = {};
  for (const r of rows) {
    const s = String(r.status ?? 'unknown');
    statusTotals[s] = (statusTotals[s] ?? 0) + Number(r.net_pay ?? 0);
  }

  function handleExport() {
    const headers = ['Status', 'Net Pay Total'];
    const data = Object.entries(statusTotals).map(([s, n]) => [s, String(n)]);
    downloadCsv('hr-payroll-summary.csv', [headers, ...data]);
  }

  return (
    <div className="admin-report-section">
      <div className="admin-export-row">
        <button type="button" className="admin-export-btn" onClick={handleExport}>⬇ Export CSV</button>
        <span style={{ fontSize: 11, color: 'var(--cm-muted)' }}>Period: {period}</span>
      </div>
      <div className="admin-dept-table-wrap">
        <table className="admin-dept-table">
          <thead><tr><th>Status</th><th>Net Pay Total</th></tr></thead>
          <tbody>
            {Object.keys(statusTotals).length === 0 ? (
              <tr><td colSpan={2} style={{ textAlign: 'center', color: 'var(--cm-muted)', padding: '20px' }}>No payroll slips for this period.</td></tr>
            ) : (
              Object.entries(statusTotals).map(([s, n]) => (
                <tr key={s}><td>{s}</td><td>{fmtMoney(n)}</td></tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HRTab({ scope, from, to }: { scope: string; from: string; to: string }) {
  const [sub, setSub] = useState<HRSubTab>('Directory');
  return (
    <div>
      <div className="admin-sub-tabs">
        {HR_SUB_TABS.map(t => (
          <button key={t} type="button" className={`admin-sub-tab${sub === t ? ' active' : ''}`} onClick={() => setSub(t)}>{t}</button>
        ))}
      </div>
      {sub === 'Directory' && <HRDirectory scope={scope} />}
      {sub === 'Attendance' && <HRAttendance scope={scope} from={from} to={to} />}
      {sub === 'Payroll' && <HRPayroll scope={scope} from={from} />}
    </div>
  );
}

// ─── Main tabs ─────────────────────────────────────────────────────────────

const MAIN_TABS = ['Finance', 'Production', 'Sales', 'HR'] as const;
type MainTab = typeof MAIN_TABS[number];

// ─── Component ─────────────────────────────────────────────────────────────

export default function AdminExecutiveReports({ scope, profile: _profile }: { scope: string; profile: Profile }) {
  const today = nairobiDate();
  const { t } = usePreferences();
  const presets = useMemo(() => periodPresets(today), [today]);
  const defaultPeriod = presets.find(p => p.label === 'This Month') ?? presets[0];
  const [period, setPeriod] = useState<AdminPeriod>(defaultPeriod);
  const [tab, setTab] = useState<MainTab>('Finance');

  return (
    <main className="content admin-executive">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <Link to="/admin">{t('executiveDashboard')}</Link>{' / '}Reports
          </span>
          <h1><BarChart3 size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />{t('executiveReports')}</h1>
          <p>Departmental reports across Finance, Production, Sales and HR.</p>
        </div>
        <PeriodBar period={period} onSelect={setPeriod} today={today} />
      </div>

      <div className="admin-dept-tabs">
        {MAIN_TABS.map(tabItem => (
          <button key={tabItem} type="button" className={`admin-dept-tab${tab === tabItem ? ' active' : ''}`} onClick={() => setTab(tabItem)}>
            {tabItem === 'Finance' ? t('deptFinance') : tabItem === 'Production' ? t('deptProduction') : tabItem === 'Sales' ? t('deptSales') : t('deptHR')}
          </button>
        ))}
      </div>

      {tab === 'Finance' && <FinanceTab scope={scope} from={period.from} to={period.to} />}
      {tab === 'Production' && <ProductionTab scope={scope} from={period.from} to={period.to} />}
      {tab === 'Sales' && <SalesTab scope={scope} from={period.from} to={period.to} />}
      {tab === 'HR' && <HRTab scope={scope} from={period.from} to={period.to} />}
    </main>
  );
}
