-- Keep executive dashboard payloads small and calculate repeated monthly values in PostgreSQL.
begin;

create or replace function charm.admin_dashboard_monthly_trend(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  a bigint := charm.require_admin();
  first_month date;
  last_month date;
  result jsonb;
begin
  if p_month is null then raise exception 'invalid'; end if;

  first_month := (date_trunc('month', p_month::timestamp) - interval '11 months')::date;
  last_month := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;

  with months as (
    select generate_series(first_month, (last_month - interval '1 month')::date, interval '1 month')::date as month_start
  ), sales as (
    select date_trunc('month', o.confirmed_at at time zone 'Africa/Nairobi')::date month_start,
      sum(o.total)::numeric amount
    from charm.orders o
    where o.status='confirmed'
      and o.confirmed_at >= (first_month::timestamp at time zone 'Africa/Nairobi')
      and o.confirmed_at < (last_month::timestamp at time zone 'Africa/Nairobi')
    group by 1
  ), expenses as (
    select date_trunc('month', e.expense_on)::date month_start, sum(e.amount)::numeric amount
    from charm.finance_expense_lines e
    where e.classification='expense'
      and (e.kind is distinct from 'payroll')
      and e.expense_on >= first_month and e.expense_on < last_month
    group by 1
  ), payroll as (
    select date_trunc('month', s.period)::date month_start, sum(s.net_pay)::numeric amount
    from charm.payroll_slips s
    where s.status='paid' and s.period >= first_month and s.period < last_month
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month_start, 'YYYY-MM'),
    'sales', coalesce(s.amount,0)::text,
    'expenses', coalesce(e.amount,0)::text,
    'payroll', coalesce(p.amount,0)::text
  ) order by m.month_start), '[]'::jsonb)
  into result
  from months m
  left join sales s using(month_start)
  left join expenses e using(month_start)
  left join payroll p using(month_start);

  return result;
end;
$$;

create or replace function charm.admin_dashboard_customer_outstanding()
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare result text;
begin
  perform charm.require_admin();

  with movements as (
    select i.client_id, (i.issued_at at time zone 'Africa/Nairobi')::date txn_date, i.total::numeric debit, 0::numeric credit
    from charm.finance_sales_invoices i
    where i.status in ('issued','paid')
    union all
    select o.client_id, (p.received_at at time zone 'Africa/Nairobi')::date, 0::numeric, p.amount::numeric
    from charm.payments p
    join charm.orders o on o.id=p.order_id
    where p.status='verified'
    union all
    select r.client_id, (r.updated_at at time zone 'Africa/Nairobi')::date, 0::numeric, r.credit_amount::numeric
    from charm.sales_returns r
    where r.status='credited' and r.credit_amount>0
  ), balances as (
    select c.id, coalesce(sum(m.debit-m.credit) filter(where m.txn_date <= (now() at time zone 'Africa/Nairobi')::date),0) balance
    from charm.clients c
    left join movements m on m.client_id=c.id
    group by c.id
  )
  select coalesce(sum(greatest(balance,0)),0)::text into result from balances;

  return jsonb_build_object('customer_outstanding', coalesce(result,'0'));
end;
$$;

create or replace function charm.admin_dashboard_sales_summary(p_from date,p_to_exclusive date)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare result jsonb;
begin
  perform charm.require_admin();
  if p_from is null or p_to_exclusive is null or p_to_exclusive<=p_from or p_to_exclusive-p_from>3661 then raise exception 'invalid'; end if;
  select jsonb_build_object(
    'confirmed_sales', coalesce((select sum(o.total) from charm.orders o where o.status='confirmed' and o.confirmed_at >= (p_from::timestamp at time zone 'Africa/Nairobi') and o.confirmed_at < (p_to_exclusive::timestamp at time zone 'Africa/Nairobi')),0)::text,
    'verified_collections', coalesce((select sum(p.amount) from charm.payments p where p.status='verified' and p.received_at >= (p_from::timestamp at time zone 'Africa/Nairobi') and p.received_at < (p_to_exclusive::timestamp at time zone 'Africa/Nairobi')),0)::text,
    'registered_customers', (select count(*) from charm.clients c where charm.can_access(c.salesperson_id)),
    'pending_orders', (select count(*) from charm.orders where status='pending'),
    'overdue_orders', (select count(*) from charm.order_balances where balance>0 and due_date < (now() at time zone 'Africa/Nairobi')::date),
    'followups_due', (select count(*) from charm.visits where follow_up_date <= (now() at time zone 'Africa/Nairobi')::date)
  ) into result;
  return result;
end;
$$;

create or replace function charm.admin_dashboard_payroll_summary(p_from date,p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  perform charm.require_admin();
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>3660 then raise exception 'invalid'; end if;
  return jsonb_build_object('payroll_paid', coalesce((
    select sum(net_pay) from charm.payroll_slips
    where status='paid' and period between p_from and p_to
  ),0)::text);
end;
$$;

create or replace function charm.admin_dashboard_production_summary(p_from date,p_to_exclusive date)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare result jsonb;
begin
  perform charm.require_admin();
  if p_from is null or p_to_exclusive is null or p_to_exclusive<=p_from or p_to_exclusive-p_from>3661 then raise exception 'invalid'; end if;
  select jsonb_build_object(
    'batches_mixing', (select count(*) from charm.production_batches where status='mixing'),
    'batches_qc_hold', (select count(*) from charm.production_batches where status='qc_hold'),
    'released_this_period', (select count(*) from charm.production_batches where status='released' and completed_at >= (p_from::timestamp at time zone 'Africa/Nairobi') and completed_at < (p_to_exclusive::timestamp at time zone 'Africa/Nairobi')),
    'output_liters_this_period', coalesce((select sum(actual_liters) from charm.production_batches where status='released' and completed_at >= (p_from::timestamp at time zone 'Africa/Nairobi') and completed_at < (p_to_exclusive::timestamp at time zone 'Africa/Nairobi')),0)::text,
    'raw_material_types', (select count(*) from charm.production_materials where active),
    'below_reorder_level', (select count(*) from charm.production_inventory_balances() where below_reorder)
  ) into result;
  return result;
end;
$$;

revoke all on function charm.admin_dashboard_monthly_trend(date) from public,anon;
revoke all on function charm.admin_dashboard_customer_outstanding() from public,anon;
revoke all on function charm.admin_dashboard_sales_summary(date,date) from public,anon;
revoke all on function charm.admin_dashboard_payroll_summary(date,date) from public,anon;
revoke all on function charm.admin_dashboard_production_summary(date,date) from public,anon;
grant execute on function charm.admin_dashboard_monthly_trend(date) to authenticated;
grant execute on function charm.admin_dashboard_customer_outstanding() to authenticated;
grant execute on function charm.admin_dashboard_sales_summary(date,date) to authenticated;
grant execute on function charm.admin_dashboard_payroll_summary(date,date) to authenticated;
grant execute on function charm.admin_dashboard_production_summary(date,date) to authenticated;

-- Cover date-bounded executive aggregates while keeping existing indexes intact.
create index if not exists payroll_slips_paid_period_dashboard
  on charm.payroll_slips (period) where status='paid';

notify pgrst, 'reload schema';
commit;
