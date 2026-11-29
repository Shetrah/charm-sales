import { supabase, rpc } from './supabase';

export type ApprovalWorkflowType =
  | 'plan' | 'expense' | 'report' | 'payment'
  | 'finance_request' | 'leave_request' | 'commission'
  | 'order';

export interface ApprovalItem {
  id: number;
  workflowType: ApprovalWorkflowType;
  department: 'Sales' | 'Finance' | 'HR' | 'Production';
  reference: string;
  requestType: string;
  requesterName: string;
  requesterId: number;
  submittedAt: string;
  status: string;
  displayStatus: 'pending' | 'approved' | 'rejected' | 'returned' | 'completed' | 'other';
  amountOrQty?: string;
  notes?: string;
  clientName?: string;
  sourceTable: string;
  canApprove: boolean;
  canReject: boolean;
  canReturn: boolean;
  requiresAmount: boolean;
}

export interface ApprovalCounts {
  totalPending: number;
  byDepartment: { Sales: number; Finance: number; HR: number; Production: number };
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function displayStatus(status: string): ApprovalItem['displayStatus'] {
  if (!status) return 'other';
  const s = status.toLowerCase();
  if (s === 'pending' || s === 'pending_approval' || s === 'finance_review') return 'pending';
  if (s === 'approved' || s === 'verified') return 'approved';
  if (s === 'rejected' || s === 'reversed') return 'rejected';
  if (s === 'returned') return 'returned';
  if (s === 'completed' || s === 'paid') return 'completed';
  return 'other';
}

function ensureSupabase() {
  if (!supabase) throw new Error('configuration');
  return supabase;
}

// ─── Team directory name map ───────────────────────────────────────────────

async function fetchNameMap(): Promise<Map<number, string>> {
  const sb = ensureSupabase();
  const { data } = await sb.from('team_directory').select('id,name').limit(200);
  const map = new Map<number, string>();
  for (const row of (data ?? [])) {
    map.set(Number(row.id), String(row.name ?? ''));
  }
  return map;
}

// ─── fetchApprovalItems ────────────────────────────────────────────────────

export async function fetchApprovalItems(
  deptFilter: string,
  statusFilter: string,
  from: string,
  to: string,
): Promise<ApprovalItem[]> {
  const sb = ensureSupabase();

  const [nameMap] = await Promise.all([fetchNameMap()]);

  const getName = (id: unknown) => nameMap.get(Number(id)) ?? `Staff #${id}`;

  const wantSales = !deptFilter || deptFilter === 'Sales';
  const wantFinance = !deptFilter || deptFilter === 'Finance';
  const wantHR = !deptFilter || deptFilter === 'HR';

  const results = await Promise.allSettled([
    // ── Plans (Sales) ────────────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantSales) return [];
      const { data } = await sb
        .from('plans')
        .select('id,salesperson_id,date,notes,status,budget,reviewed_at')
        .eq('status', statusFilter || 'pending')
        .gte('date', from)
        .lte('date', to)
        .order('id', { ascending: false })
        .limit(100);
      return (data ?? []).map(r => ({
        id: Number(r.id),
        workflowType: 'plan' as const,
        department: 'Sales' as const,
        reference: `PLAN-${r.id}`,
        requestType: 'Field Plan',
        requesterName: getName(r.salesperson_id),
        requesterId: Number(r.salesperson_id),
        submittedAt: String(r.date ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.budget ? String(r.budget) : undefined,
        notes: r.notes ? String(r.notes) : undefined,
        sourceTable: 'plans',
        canApprove: true,
        canReject: true,
        canReturn: false,
        requiresAmount: false,
      }));
    })(),

    // ── Expenses (Sales) ─────────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantSales) return [];
      const statuses = statusFilter ? [statusFilter] : ['pending', 'pending_approval', 'finance_review'];
      const { data } = await sb
        .from('expenses')
        .select('id,salesperson_id,date,notes,status,budget,decided_at,total_estimated')
        .in('status', statuses)
        .gte('date', from)
        .lte('date', to)
        .order('id', { ascending: false })
        .limit(100);
      return (data ?? []).map(r => ({
        id: Number(r.id),
        workflowType: 'expense' as const,
        department: 'Sales' as const,
        reference: `EXP-${r.id}`,
        requestType: 'Travel / Expense Request',
        requesterName: getName(r.salesperson_id),
        requesterId: Number(r.salesperson_id),
        submittedAt: String(r.date ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.budget ? String(r.budget) : r.total_estimated ? String(r.total_estimated) : undefined,
        notes: r.notes ? String(r.notes) : undefined,
        sourceTable: 'expenses',
        canApprove: true,
        canReject: true,
        canReturn: true,
        requiresAmount: false,
      }));
    })(),

    // ── Reports (Sales) ──────────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantSales) return [];
      const { data } = await sb
        .from('reports')
        .select('id,salesperson_id,date,notes,status,reviewed_at')
        .eq('status', statusFilter || 'pending')
        .gte('date', from)
        .lte('date', to)
        .order('id', { ascending: false })
        .limit(100);
      return (data ?? []).map(r => ({
        id: Number(r.id),
        workflowType: 'report' as const,
        department: 'Sales' as const,
        reference: `RPT-${r.id}`,
        requestType: 'Work Report',
        requesterName: getName(r.salesperson_id),
        requesterId: Number(r.salesperson_id),
        submittedAt: String(r.date ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        notes: r.notes ? String(r.notes) : undefined,
        sourceTable: 'reports',
        canApprove: true,
        canReject: true,
        canReturn: false,
        requiresAmount: false,
      }));
    })(),

    // ── Payments (Sales) ─────────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantSales) return [];
      const { data } = await sb
        .from('payments')
        .select('id,order_id,submitted_by,amount,reference,status,received_at')
        .eq('status', statusFilter || 'pending')
        .gte('received_at', from)
        .lte('received_at', to)
        .order('id', { ascending: false })
        .limit(100);
      if (!data || data.length === 0) return [];
      // Enrich with client names via orders → clients
      const orderIds = [...new Set((data as Array<{ order_id: unknown }>).map(r => Number(r.order_id)).filter(Boolean))];
      let clientByOrder = new Map<number, string>();
      if (orderIds.length > 0) {
        const { data: orders } = await sb
          .from('orders')
          .select('id,client_id')
          .in('id', orderIds.slice(0, 100));
        const clientIds = [...new Set((orders ?? []).map((o: { client_id: unknown }) => Number(o.client_id)).filter(Boolean))];
        if (clientIds.length > 0) {
          const { data: clients } = await sb
            .from('clients')
            .select('id,name')
            .in('id', clientIds.slice(0, 100));
          const clientNameMap = new Map<number, string>(
            (clients ?? []).map((c: { id: unknown; name: unknown }) => [Number(c.id), String(c.name ?? '')])
          );
          for (const o of (orders ?? [])) {
            clientByOrder.set(Number(o.id), clientNameMap.get(Number(o.client_id)) ?? '');
          }
        }
      }
      return (data as Array<Record<string, unknown>>).map(r => ({
        id: Number(r.id),
        workflowType: 'payment' as const,
        department: 'Sales' as const,
        reference: r.reference ? String(r.reference) : `PAY-${r.id}`,
        requestType: 'Customer Payment',
        requesterName: getName(r.submitted_by),
        requesterId: Number(r.submitted_by),
        submittedAt: String(r.received_at ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.amount ? String(r.amount) : undefined,
        clientName: clientByOrder.get(Number(r.order_id)) || undefined,
        sourceTable: 'payments',
        canApprove: true,
        canReject: true,
        canReturn: false,
        requiresAmount: false,
      }));
    })(),

    // ── Finance Requests (Finance) ───────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantFinance) return [];
      const { data } = await sb.rpc('finance_register', {
        p_view: 'requests',
        p_from: from,
        p_to: to,
        p_status: statusFilter || 'pending',
        p_owner: null,
        p_page: 1,
      });
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        workflowType: 'finance_request' as const,
        department: 'Finance' as const,
        reference: r.reference ? String(r.reference) : `FIN-${r.id}`,
        requestType: String(r.request_type ?? 'Finance Request'),
        requesterName: String(r.requester_name ?? r.name ?? getName(r.owner_id ?? r.salesperson_id ?? 0)),
        requesterId: Number(r.owner_id ?? r.salesperson_id ?? 0),
        submittedAt: String(r.created_at ?? r.submitted_at ?? r.date ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.amount ? String(r.amount) : r.requested_amount ? String(r.requested_amount) : undefined,
        notes: r.reason ? String(r.reason) : r.notes ? String(r.notes) : undefined,
        sourceTable: 'finance_requests',
        canApprove: true,
        canReject: true,
        canReturn: true,
        requiresAmount: true,
      }));
    })(),

    // ── Leave Requests (HR) ──────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantHR) return [];
      const { data } = await sb
        .from('leave_requests')
        .select('id,salesperson_id,start_date,end_date,days,reason,status,leave_type_id')
        .eq('status', statusFilter || 'pending')
        .gte('start_date', from)
        .lte('start_date', to)
        .order('id', { ascending: false })
        .limit(100);
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        workflowType: 'leave_request' as const,
        department: 'HR' as const,
        reference: `LVE-${r.id}`,
        requestType: 'Leave Request',
        requesterName: getName(r.salesperson_id),
        requesterId: Number(r.salesperson_id),
        submittedAt: String(r.start_date ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.days ? `${r.days} day(s)` : undefined,
        notes: r.reason ? String(r.reason) : undefined,
        sourceTable: 'leave_requests',
        canApprove: true,
        canReject: true,
        canReturn: false,
        requiresAmount: false,
      }));
    })(),

    // ── Commission Entries (HR) ──────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantHR) return [];
      try {
        const statuses = statusFilter ? [statusFilter] : ['pending'];
        const { data } = await sb
          .from('commission_entries')
          .select('id,salesperson_id,amount,status,reason,created_at')
          .in('status', statuses)
          .gte('created_at', from)
          .lte('created_at', to)
          .order('id', { ascending: false })
          .limit(100);
        return (data ?? []).map((r: Record<string, unknown>) => ({
          id: Number(r.id),
          workflowType: 'commission' as const,
          department: 'HR' as const,
          reference: `COM-${r.id}`,
          requestType: 'Commission Entry',
          requesterName: getName(r.salesperson_id),
          requesterId: Number(r.salesperson_id),
          submittedAt: String(r.created_at ?? ''),
          status: String(r.status ?? ''),
          displayStatus: displayStatus(String(r.status ?? '')),
          amountOrQty: r.amount ? String(r.amount) : undefined,
          notes: r.reason ? String(r.reason) : undefined,
          sourceTable: 'commission_entries',
          canApprove: true,
          canReject: true,
          canReturn: false,
          requiresAmount: false,
        }));
      } catch {
        return [];
      }
    })(),

    // ── Orders (Sales) ───────────────────────────────────────────────────
    (async (): Promise<ApprovalItem[]> => {
      if (!wantSales) return [];
      const { data } = await sb
        .from('orders')
        .select('id,client_id,salesperson_id,total,status,confirmed_at')
        .eq('status', statusFilter || 'pending')
        .gte('confirmed_at', from)
        .lte('confirmed_at', to)
        .order('id', { ascending: false })
        .limit(50);
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        workflowType: 'order' as const,
        department: 'Sales' as const,
        reference: `ORD-${r.id}`,
        requestType: 'Sales Order',
        requesterName: getName(r.salesperson_id),
        requesterId: Number(r.salesperson_id),
        submittedAt: String(r.confirmed_at ?? ''),
        status: String(r.status ?? ''),
        displayStatus: displayStatus(String(r.status ?? '')),
        amountOrQty: r.total ? String(r.total) : undefined,
        sourceTable: 'orders',
        canApprove: true,
        canReject: true,
        canReturn: false,
        requiresAmount: false,
      }));
    })(),
  ]);

  const items: ApprovalItem[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    }
  }

  // Sort by submittedAt descending
  items.sort((a, b) => {
    if (!a.submittedAt) return 1;
    if (!b.submittedAt) return -1;
    return b.submittedAt.localeCompare(a.submittedAt);
  });

  return items;
}

// ─── fetchApprovalCounts ───────────────────────────────────────────────────

export async function fetchApprovalCounts(): Promise<ApprovalCounts> {
  const sb = ensureSupabase();

  const results = await Promise.allSettled([
    // Sales: plans + expenses + reports + payments + orders
    (async () => {
      const [plans, expenses, reports, payments, orders] = await Promise.all([
        sb.from('plans').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        sb.from('expenses').select('id', { count: 'exact', head: true }).in('status', ['pending', 'pending_approval', 'finance_review']),
        sb.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        sb.from('payments').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        sb.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      return (plans.count ?? 0) + (expenses.count ?? 0) + (reports.count ?? 0) + (payments.count ?? 0) + (orders.count ?? 0);
    })(),

    // Finance: finance_requests (pending)
    (async () => {
      const { count } = await sb
        .from('finance_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      return count ?? 0;
    })(),

    // HR: leave_requests (pending) + commission_entries (pending, try/catch)
    (async () => {
      const leaveResult = await sb
        .from('leave_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      let commissionCount = 0;
      try {
        const commResult = await sb
          .from('commission_entries')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        commissionCount = commResult.count ?? 0;
      } catch {
        commissionCount = 0;
      }
      return (leaveResult.count ?? 0) + commissionCount;
    })(),
  ]);

  const salesCount = results[0].status === 'fulfilled' ? results[0].value : 0;
  const financeCount = results[1].status === 'fulfilled' ? results[1].value : 0;
  const hrCount = results[2].status === 'fulfilled' ? results[2].value : 0;

  return {
    totalPending: salesCount + financeCount + hrCount,
    byDepartment: {
      Sales: salesCount,
      Finance: financeCount,
      HR: hrCount,
      Production: 0,
    },
  };
}

// ─── executeApproval ──────────────────────────────────────────────────────

export async function executeApproval(
  item: ApprovalItem,
  action: 'approve' | 'reject' | 'return',
  reason: string,
  amount?: string,
): Promise<void> {
  switch (item.workflowType) {
    case 'plan':
      await rpc('review_record', { p_kind: 'plans', p_id: item.id, p_approve: action === 'approve' });
      break;

    case 'report':
      await rpc('review_record', { p_kind: 'reports', p_id: item.id, p_approve: action === 'approve' });
      break;

    case 'expense':
      await rpc('decide_travel_request', {
        p_id: item.id,
        p_decision: action === 'approve' ? 'approve' : action === 'return' ? 'return' : 'reject',
        p_reason: reason || null,
      });
      break;

    case 'payment':
      await rpc('review_payment', { p_id: item.id, p_verify: action === 'approve' });
      break;

    case 'finance_request':
      await rpc('finance_review_request', {
        p_id: item.id,
        p_decision: action === 'approve' ? 'approved' : action === 'return' ? 'returned' : 'rejected',
        p_reason: reason || null,
        p_amount: action === 'approve' && amount ? parseFloat(amount) : null,
      });
      break;

    case 'leave_request':
      await rpc('decide_leave_request', {
        p_id: item.id,
        p_decision: action === 'approve' ? 'approve' : 'reject',
        p_reason: reason || null,
      });
      break;

    case 'commission':
      await rpc('commission_decide', {
        p_entry: item.id,
        p_status: action === 'approve' ? 'approved' : 'reversed',
        p_amount: null,
        p_reason: reason || null,
      });
      break;

    case 'order':
      await rpc('approve_order', { p_id: item.id, p_confirm: action === 'approve', p_reason: reason || null, p_contract_reviewed: action === 'approve' });
      break;

    default: {
      const _exhaustive: never = item.workflowType;
      throw new Error(`Unknown workflow type: ${_exhaustive}`);
    }
  }
}
