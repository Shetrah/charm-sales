import { supabase, rpc } from './supabase';
import { BUSINESS_TIME_ZONE } from './dates';
import type { Row } from './data';

// ─── Period types ──────────────────────────────────────────────────────────

export type AdminPeriod = { from: string; to: string; label: string };

export type AdminMonthlyTrend = { month: string; sales: string; expenses: string; payroll: string };

/** Twelve month company trend, aggregated in one database request using Nairobi month boundaries. */
export async function fetchAdminMonthlyTrend(month: string): Promise<AdminMonthlyTrend[]> {
  const rows = await rpc<AdminMonthlyTrend[]>('admin_dashboard_monthly_trend', {
    p_month: `${month}-01`,
  });
  return Array.isArray(rows) ? rows : [];
}

function padded(n: number, len = 2) {
  return String(n).padStart(len, '0');
}

function ymd(year: number, month: number, day: number) {
  return `${year}-${padded(month)}-${padded(day)}`;
}

function exclusiveNairobiDate(to: string): string {
  const [year, month, day] = to.split('-').map(Number);
  const dayAfter = new Date(Date.UTC(year, month - 1, day + 1));
  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(dayAfter);
  const date = Object.fromEntries(dateParts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${date.year}-${date.month}-${date.day}`;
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

function requireSupabase() {
  if (!supabase) throw new Error('configuration');
  return supabase;
}

// ─── Query functions ──────────────────────────────────────────────────────

export async function fetchAdminSales(from: string, to: string): Promise<AdminSalesData> {
  const result = await rpc<Row>('admin_dashboard_sales_summary', {
    p_from: from,
    p_to_exclusive: exclusiveNairobiDate(to),
  });

  return {
    confirmedSales: String(result.confirmed_sales ?? '0.00'),
    verifiedCollections: String(result.verified_collections ?? '0.00'),
    registeredCustomers: Number(result.registered_customers ?? 0),
    pendingOrders: Number(result.pending_orders ?? 0),
    overdueOrders: Number(result.overdue_orders ?? 0),
    followupsDue: Number(result.followups_due ?? 0),
  };
}

export async function fetchAdminFinance(from: string, to: string): Promise<AdminFinanceData> {
  const [summaryRes, payrollRes] = await Promise.all([
    rpc<Row>('finance_summary', { p_from: from, p_to: to, p_owner: null }),
    rpc<Row>('admin_dashboard_payroll_summary', { p_from: from, p_to: to }),
  ]);

  return {
    operatingExpenses: String(summaryRes.expenses ?? '0.00'),
    payrollPaid: String(payrollRes.payroll_paid ?? '0.00'),
    disbursed: String(summaryRes.disbursed ?? '0.00'),
    requestsPending: typeof summaryRes.pending === 'number' ? summaryRes.pending : Number(summaryRes.pending ?? 0),
    requestsOutstanding: String(summaryRes.outstanding ?? '0.00'),
  };
}

export async function fetchAdminProduction(from: string, to: string): Promise<AdminProductionData> {
  const result = await rpc<Row>('admin_dashboard_production_summary', {
    p_from: from,
    p_to_exclusive: exclusiveNairobiDate(to),
  });

  return {
    batchesMixing: Number(result.batches_mixing ?? 0),
    batchesQcHold: Number(result.batches_qc_hold ?? 0),
    releasedThisPeriod: Number(result.released_this_period ?? 0),
    outputLitersThisPeriod: String(result.output_liters_this_period ?? '0.00'),
    rawMaterialTypes: Number(result.raw_material_types ?? 0),
    belowReorderLevel: Number(result.below_reorder_level ?? 0),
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
  const result = await rpc<Row>('admin_dashboard_customer_outstanding');
  return { customerOutstanding: String(result.customer_outstanding ?? '0.00') };
}
