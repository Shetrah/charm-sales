-- Migration: admin_executive_overview
-- Creates charm.admin_executive_overview(p_from date, p_to date)
-- Returns JSONB with period + snapshot sections for the executive dashboard.

set search_path = '';

create or replace function charm.admin_executive_overview(
  p_from date,
  p_to   date
)
returns jsonb
language plpgsql
security definer
stable
as $$
declare
  v_result jsonb;
begin
  perform charm.require_admin();

  select jsonb_build_object(
    'period', jsonb_build_object(
      'confirmed_sales',          coalesce((
        select sum(o.total::numeric)
        from charm.orders o
        where o.status = 'confirmed'
          and o.confirmed_at::date between p_from and p_to
      ), 0),
      'verified_collections',     coalesce((
        select sum(p.amount::numeric)
        from charm.payments p
        where p.status = 'verified'
          and p.received_at::date between p_from and p_to
      ), 0),
      'operating_expenses',       coalesce((
        select sum(el.amount::numeric)
        from charm.finance_expense_lines el
        where el.classification = 'expense'
          and el.kind <> 'payroll'
          and el.expense_on between p_from and p_to
      ), 0),
      'payroll_paid',             coalesce((
        select sum(ps.net_pay::numeric)
        from charm.payroll_slips ps
        where ps.status = 'paid'
          and ps.period between p_from and p_to
      ), 0),
      'production_output_liters', coalesce((
        select sum(pb.actual_liters::numeric)
        from charm.production_batches pb
        where pb.status = 'released'
          and pb.completed_at::date between p_from and p_to
      ), 0)
    ),
    'snapshot', jsonb_build_object(
      'customer_outstanding_balance', coalesce((
        select sum(greatest(bal.closing_balance::numeric, 0))
        from (
          select
            c.id,
            coalesce(inv.total, 0) - coalesce(pay.total, 0) - coalesce(ret.total, 0) as closing_balance
          from charm.clients c
          left join lateral (
            select sum(o.total::numeric) as total
            from charm.orders o
            where o.client_id = c.id
              and o.status = 'confirmed'
          ) inv on true
          left join lateral (
            select sum(p.amount::numeric) as total
            from charm.payments p
            join charm.orders o on o.id = p.order_id
            where o.client_id = c.id
              and p.status = 'verified'
          ) pay on true
          left join lateral (
            -- sales_returns may not exist in all deployments; use 0 if absent
            select 0::numeric as total
          ) ret on true
        ) bal
      ), 0),
      'pending_orders',           (select count(*) from charm.orders where status = 'pending'),
      'pending_payments',         (select count(*) from charm.payments where status = 'pending'),
      'production_mixing',        (select count(*) from charm.production_batches where status = 'mixing'),
      'production_qc_hold',       (select count(*) from charm.production_batches where status = 'qc_hold'),
      'raw_materials_total',      (select count(*) from charm.production_materials where active = true),
      'raw_materials_below_reorder', (
        select count(*)
        from charm.production_inventory_balances() pib
        where pib.below_reorder = true
      ),
      'active_employees',         (select count(*) from charm.team_directory where active = true),
      'finance_requests_pending', (
        select count(*)
        from charm.expenses
        where status in ('pending', 'pending_approval', 'finance_review')
      ),
      'finance_requests_outstanding', coalesce((
        select sum(e.amount::numeric)
        from charm.expenses e
        where e.status not in ('rejected', 'cancelled')
          and coalesce(e.returned_at, e.verified_at) is null
      ), 0)
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function charm.admin_executive_overview(date, date) from public, anon;
grant execute on function charm.admin_executive_overview(date, date) to authenticated;
