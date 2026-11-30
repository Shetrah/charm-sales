import { supabase, rpc } from './supabase';
import { nairobiDate } from './dates';
import type { Row } from './data';
import { reportingMonths } from './presentation';

// ─── Period types ──────────────────────────────────────────────────────────

export type AdminPeriod = { from: string; to: string; label: string };

export type AdminMonthlyTrend = { month: string; sales: string; expenses: string; payroll: string };

/** Twelve month company trend, using the same Nairobi-period finance summaries as the finance workspace. */
export async function fetchAdminMonthlyTrend(month: string): Promise<AdminMonthlyTrend[]> {
  const db = requireSupabase();
  return Promise.all(reportingMonths(month, 12).map(async value => {
    const from = `${value}-01`;
    const [year, monthNumber] = value.split('-').map(Number);
    const to = `${value}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, '0')}`;
    const [sales, finance, payroll] = await Promise.all([
      rpc<Row>('monthly_summary', { p_month: from }),
      rpc<Row>('finance_summary', { p_from: from, p_to: to, p_owner: null }),
      db.from('payroll_slips').select('net_pay').eq('period', from).eq('status', 'paid'),
    ]);
    if (payroll.error) throw payroll.error;
    return {
      month: value,
      sales: String(sales.monthly_sales ?? '0'),
      expenses: String(finance.expenses ?? '0'),
      payroll: sumNumeric(payroll.data ?? [], 'net_pay'),
    };
  }));
}

function padded(n: number, len = 2) {
  return String(n).padStart(len, '0');
}

function ymd(year: number, month: number, day: number) {
  return `${year}-${padded(month)}-${padded(day)}`;
}

/** Last day of a given (1-based) month in a given year. */
function lastDayOfMonth(year: number, month: number): number {
  // month is 1-based; using Date.UTC with day=0 of next month gives last day
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function periodPresets(today: string): AdminPeriod[] {
  const [ty, tm, td] = today.split('-').map(Number);

  // This Month
  const thisMonthFrom = ymd(ty, tm, 1);
  const thisMonthTo = ymd(ty, tm, lastDayOfMonth(ty, tm));

  // Last Month
  const lmYear = tm === 1 ? ty - 1 : ty;
  const lmMonth = tm === 1 ? 12 : tm - 1;
  const lastMonthFrom = ymd(lmYear, lmMonth, 1);
  const lastMonthTo = ymd(lmYear, lmMonth, lastDayOfMonth(lmYear, lmMonth));

  // This Quarter
  const quarterStart = Math.floor((tm - 1) / 3) * 3 + 1;
  const thisQuarterFrom = ymd(ty, quarterStart, 1);

  // This Year
  const thisYearFrom = ymd(ty, 1, 1);

  // All Time
  const allTimeFrom = '2000-01-01';

  return [
    { from: thisMonthFrom, to: thisMonthTo, label: 'This Month' },
    { from: lastMonthFrom, to: lastMonthTo, label: 'Last Month' },
    { from: thisQuarterFrom, to: today, label: 'This Quarter' },
    { from: thisYearFrom, to: today, label: 'This Year' },
    { from: allTimeFrom, to: today, label: 'All Time' },
  ];
}

// ─── Data shapes ──────────────────────────────────────────────────────────

export interface AdminSalesData {
  confirmedSales: string;
  verifiedCollections: string;
  registeredCustomers: number;
  pendingOrders: number;
  overdueOrders: number;
  followupsDue: number;
}

export interface AdminFinanceData {
  operatingExpenses: string;
  payrollPaid: string;
  disbursed: string;
  requestsPending: number;
  requestsOutstanding: string;
}

export interface AdminProductionData {
  batchesMixing: number;
  batchesQcHold: number;
  releasedThisPeriod: number;
  outputLitersThisPeriod: string;
  rawMaterialTypes: number;
  belowReorderLevel: number;
}

export interface AdminInventoryData {
  activeVariants: number;
  totalOnHand: number;
  totalAvailable: number;
  totalReserved: number;
  totalScheduled: number;
}

export interface AdminHRData {
  activeEmployees: number;
  inactiveEmployees: number;
}

export interface AdminOutstandingData {
  customerOutstanding: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function sumNumeric(rows: Row[], field: string): string {
  let total = 0;
  for (const row of rows) {
    const v = parseFloat(String(row[field] ?? 0));
    if (!isNaN(v)) total += v;
  }
  return total.toFixed(2);
}

function requireSupabase() {
  if (!supabase) throw new Error('configuration');
  return supabase;
}

// ─── Query functions ──────────────────────────────────────────────────────

export async function fetchAdminSales(from: string, to: string): Promise<AdminSalesData> {
  const db = requireSupabase();
  const today = nairobiDate();

  const [salesRes, paymentsRes, summaryRes, pendingRes, overdueRes, followupRes] = await Promise.all([
    db.from('orders').select('total').eq('status', 'confirmed').gte('confirmed_at', from).lte('confirmed_at', to),
    db.from('payments').select('amount').eq('status', 'verified').gte('received_at', from).lte('received_at', to),
    rpc<Row>('monthly_summary', { p_month: from }),
    db.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    db.from('order_balances').select('id', { count: 'exact', head: true }).gt('balance', 0).lt('due_date', today),
    db.from('visits').select('id', { count: 'exact', head: true }).lte('follow_up_date', today),
  ]);

  if (salesRes.error) throw salesRes.error;
  if (paymentsRes.error) throw paymentsRes.error;
  if (pendingRes.error) throw pendingRes.error;
  if (overdueRes.error) throw overdueRes.error;
  if (followupRes.error) throw followupRes.error;

  return {
    confirmedSales: sumNumeric(salesRes.data ?? [], 'total'),
    verifiedCollections: sumNumeric(paymentsRes.data ?? [], 'amount'),
    registeredCustomers: typeof summaryRes.clients === 'number' ? summaryRes.clients : 0,
    pendingOrders: pendingRes.count ?? 0,
    overdueOrders: overdueRes.count ?? 0,
    followupsDue: followupRes.count ?? 0,
  };
}

export async function fetchAdminFinance(from: string, to: string): Promise<AdminFinanceData> {
  const db = requireSupabase();

  const [summaryRes, payrollRes] = await Promise.all([
    rpc<Row>('finance_summary', { p_from: from, p_to: to, p_owner: null }),
    db.from('payroll_slips').select('net_pay').gte('period', from).lte('period', to).eq('status', 'paid'),
  ]);

  if (payrollRes.error) throw payrollRes.error;

  return {
    operatingExpenses: String(summaryRes.expenses ?? '0.00'),
    payrollPaid: sumNumeric(payrollRes.data ?? [], 'net_pay'),
    disbursed: String(summaryRes.disbursed ?? '0.00'),
    requestsPending: typeof summaryRes.pending === 'number' ? summaryRes.pending : Number(summaryRes.pending ?? 0),
    requestsOutstanding: String(summaryRes.outstanding ?? '0.00'),
  };
}

export async function fetchAdminProduction(from: string, to: string): Promise<AdminProductionData> {
  const db = requireSupabase();

  const [
    mixingRes,
    qcHoldRes,
    releasedCountRes,
    releasedOutputRes,
    materialsRes,
    balancesRes,
  ] = await Promise.all([
    db.from('production_batches').select('id', { count: 'exact', head: true }).eq('status', 'mixing'),
    db.from('production_batches').select('id', { count: 'exact', head: true }).eq('status', 'qc_hold'),
    db.from('production_batches').select('id', { count: 'exact', head: true }).eq('status', 'released').gte('completed_at', from).lte('completed_at', to),
    db.from('production_batches').select('actual_liters').eq('status', 'released').gte('completed_at', from).lte('completed_at', to),
    db.from('production_materials').select('id', { count: 'exact', head: true }).eq('active', true),
    db.rpc('production_inventory_balances'),
  ]);

  if (mixingRes.error) throw mixingRes.error;
  if (qcHoldRes.error) throw qcHoldRes.error;
  if (releasedCountRes.error) throw releasedCountRes.error;
  if (releasedOutputRes.error) throw releasedOutputRes.error;
  if (materialsRes.error) throw materialsRes.error;
  if (balancesRes.error) throw balancesRes.error;

  const balancesRows: Row[] = Array.isArray(balancesRes.data) ? balancesRes.data : [];
  const belowReorder = balancesRows.filter(r => r.below_reorder === true).length;

  return {
    batchesMixing: mixingRes.count ?? 0,
    batchesQcHold: qcHoldRes.count ?? 0,
    releasedThisPeriod: releasedCountRes.count ?? 0,
    outputLitersThisPeriod: sumNumeric(releasedOutputRes.data ?? [], 'actual_liters'),
    rawMaterialTypes: materialsRes.count ?? 0,
    belowReorderLevel: belowReorder,
  };
}

export async function fetchAdminInventory(): Promise<AdminInventoryData> {
  const db = requireSupabase();
  const { data, error } = await db.rpc('logistics_inventory_summary');
  if (error) throw error;

  const rows: Row[] = Array.isArray(data?.rows) ? data.rows : (Array.isArray(data) ? data : []);

  let totalOnHand = 0;
  let totalAvailable = 0;
  let totalReserved = 0;
  let totalScheduled = 0;

  for (const row of rows) {
    totalOnHand += Number(row.on_hand ?? 0);
    totalAvailable += Number(row.available ?? 0);
    totalReserved += Number(row.reserved ?? 0);
    totalScheduled += Number(row.scheduled ?? 0);
  }

  return {
    activeVariants: rows.length,
    totalOnHand,
    totalAvailable,
    totalReserved,
    totalScheduled,
  };
}

export async function fetchAdminHR(): Promise<AdminHRData> {
  const db = requireSupabase();

  const [activeRes, inactiveRes] = await Promise.all([
    db.from('team_directory').select('id', { count: 'exact', head: true }).eq('active', true),
    db.from('team_directory').select('id', { count: 'exact', head: true }).eq('active', false),
  ]);

  if (activeRes.error) throw activeRes.error;
  if (inactiveRes.error) throw inactiveRes.error;

  return {
    activeEmployees: activeRes.count ?? 0,
    inactiveEmployees: inactiveRes.count ?? 0,
  };
}

export async function fetchAdminOutstanding(): Promise<AdminOutstandingData> {
  const today = nairobiDate();
  const result = await rpc<{ rows: Row[]; total: number } | Row[]>(
    'finance_client_account_statements',
    { p_from: '2000-01-01', p_to: today, p_page: 0 },
  );

  const rows: Row[] = Array.isArray(result)
    ? result
    : Array.isArray((result as { rows: Row[] }).rows)
    ? (result as { rows: Row[] }).rows
    : [];

  let sum = 0;
  for (const row of rows) {
    const v = parseFloat(String(row.closing_balance ?? 0));
    if (!isNaN(v) && v > 0) sum += v;
  }

  return { customerOutstanding: sum.toFixed(2) };
}
