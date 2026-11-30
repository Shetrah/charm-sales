-- Sales Work Reports for Full-Time and Part-Time Salespeople
-- Provides RPC functions to fetch daily work reports grouped by salesperson employment type

begin;

-- Function to fetch work reports for a specific date, filtered by employment type
create or replace function charm.sales_work_reports(
  p_date date,
  p_employment_type text default 'full_time'
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  a bigint := charm.require_actor();
  admin boolean := charm.is_admin();
  result jsonb;
  start_at timestamptz;
  end_at timestamptz;
  salesperson_ids bigint[];
begin
  if p_date is null then raise exception 'invalid'; end if;
  if p_employment_type not in ('full_time', 'part_time') then raise exception 'invalidEmploymentType'; end if;

  start_at := p_date::timestamp at time zone 'Africa/Nairobi';
  end_at := (p_date + 1)::timestamp at time zone 'Africa/Nairobi';

  -- Get salesperson IDs matching the employment type
  select array_agg(id) into salesperson_ids
  from charm.users
  where role = 'salesperson'
    and active = true
    and employment_type = p_employment_type;

  if not admin then
    -- Non-admins can only see their own reports if they match the employment type
    if not (a = any(salesperson_ids)) then
      salesperson_ids := array[a]::bigint[];
    else
      salesperson_ids := array[a]::bigint[];
    end if;
  end if;

  select jsonb_build_object(
    'date', p_date,
    'employment_type', p_employment_type,
    'is_admin', admin,
    'summary', jsonb_build_object(
      'total_salespeople', (select count(*)::int from charm.users where role = 'salesperson' and active = true and employment_type = p_employment_type),
      'salespeople_with_visits', count(distinct v.salesperson_id)::int,
      'total_visits', count(v.id)::int,
      'completed_visits', count(v.id) filter (where v.check_out_at is not null)::int,
      'pending_reports', count(v.id) filter (where v.check_out_at is null and v.report_submitted_at is null)::int,
      'submitted_reports', count(v.id) filter (where v.report_submitted_at is not null)::int,
      'total_clients', count(distinct v.client_id)::int,
      'orders_created', (select count(*)::int from charm.orders o where (o.created_at at time zone 'Africa/Nairobi')::date = p_date and o.salesperson_id = any(salesperson_ids)),
      'orders_value', coalesce((select sum(o.total)::numeric from charm.orders o where (o.created_at at time zone 'Africa/Nairobi')::date = p_date and o.salesperson_id = any(salesperson_ids)), 0),
      'confirmed_orders', (select count(*)::int from charm.orders o where (o.confirmed_at at time zone 'Africa/Nairobi')::date = p_date and o.salesperson_id = any(salesperson_ids) and o.status = 'confirmed'),
      'confirmed_value', coalesce((select sum(o.total)::numeric from charm.orders o where (o.confirmed_at at time zone 'Africa/Nairobi')::date = p_date and o.salesperson_id = any(salesperson_ids) and o.status = 'confirmed'), 0)
    ),
    'reports', coalesce(jsonb_agg(to_jsonb(r) order by r.salesperson_name, r.check_in_at), '[]'::jsonb)
  ) into result
  from (
    select
      v.id,
      v.client_id,
      c.name as client_name,
      v.salesperson_id,
      u.name as salesperson_name,
      u.staff_code,
      u.employment_type,
      v.check_in_at,
      v.check_out_at,
      v.visit_duration_seconds,
      v.gps_status,
      v.accuracy_m,
      v.outcome,
      v.discussion,
      v.client_feedback,
      v.sales_opportunities,
      v.next_action,
      v.follow_up_date,
      v.follow_up_owner,
      v.report_submitted_at,
      case when v.check_out_at is not null then true else false end as completed,
      case when v.report_submitted_at is not null then 'submitted' else 'pending' end as report_status,
      (select count(*)::int from charm.orders o where o.client_id = v.client_id and (o.created_at at time zone 'Africa/Nairobi')::date = p_date) as related_orders
    from charm.visits v
    join charm.clients c on c.id = v.client_id
    join charm.users u on u.id = v.salesperson_id
    where v.check_in_at >= start_at
      and v.check_in_at < end_at
      and v.salesperson_id = any(salesperson_ids)
    order by u.name, v.check_in_at
    limit 500
  ) r;

  return result;
end $$;

-- Function to fetch work reports for a date range, grouped by salesperson
create or replace function charm.sales_work_reports_range(
  p_from date,
  p_to date,
  p_employment_type text default 'full_time'
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  a bigint := charm.require_actor();
  admin boolean := charm.is_admin();
  result jsonb;
  salesperson_ids bigint[];
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalidRange'; end if;
  if p_employment_type not in ('full_time', 'part_time') then raise exception 'invalidEmploymentType'; end if;

  select array_agg(id) into salesperson_ids
  from charm.users
  where role = 'salesperson'
    and active = true
    and employment_type = p_employment_type;

  if not admin then
    if not (a = any(salesperson_ids)) then
      salesperson_ids := array[a]::bigint[];
    else
      salesperson_ids := array[a]::bigint[];
    end if;
  end if;

  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'employment_type', p_employment_type,
    'is_admin', admin,
    'salespeople', coalesce(jsonb_agg(to_jsonb(s) order by s.name), '[]'::jsonb)
  ) into result
  from (
    select
      u.id,
      u.name,
      u.staff_code,
      u.employment_type,
      count(v.id)::int as total_visits,
      count(v.id) filter (where v.check_out_at is not null)::int as completed_visits,
      count(v.id) filter (where v.check_out_at is null and v.report_submitted_at is null)::int as pending_reports,
      count(v.id) filter (where v.report_submitted_at is not null)::int as submitted_reports,
      count(distinct v.client_id)::int as clients_visited,
      count(v.id) filter (where v.outcome = 'order')::int as order_outcomes,
      count(v.id) filter (where v.outcome = 'follow-up')::int as followup_outcomes,
      count(v.id) filter (where v.outcome = 'no-sale')::int as nosale_outcomes,
      count(v.id) filter (where v.outcome = 'payment-follow-up')::int as payment_followup_outcomes,
      coalesce((select sum(o.total)::numeric from charm.orders o where (o.confirmed_at at time zone 'Africa/Nairobi')::date between p_from and p_to and o.salesperson_id = u.id and o.status = 'confirmed'), 0) as confirmed_sales_value,
      (select count(*)::int from charm.orders o where (o.confirmed_at at time zone 'Africa/Nairobi')::date between p_from and p_to and o.salesperson_id = u.id and o.status = 'confirmed') as confirmed_orders
    from charm.users u
    left join charm.visits v on v.salesperson_id = u.id
      and (v.check_in_at at time zone 'Africa/Nairobi')::date between p_from and p_to
    where u.id = any(salesperson_ids)
    group by u.id, u.name, u.staff_code, u.employment_type
  ) s;

  return result;
end $$;

-- Function to get a single salesperson's detailed work report for a date
create or replace function charm.salesperson_work_report(
  p_salesperson_id bigint,
  p_date date
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  a bigint := charm.require_actor();
  admin boolean := charm.is_admin();
  result jsonb;
  sp charm.users;
  itinerary_data jsonb;
begin
  if p_salesperson_id is null or p_date is null then raise exception 'invalid'; end if;

  select * into sp from charm.users where id = p_salesperson_id;
  if not found then raise exception 'notFound'; end if;

  if not admin and a <> p_salesperson_id then raise exception 'forbidden'; end if;

  -- Get travel requests/itineraries for this salesperson on this date
  select coalesce(jsonb_agg(to_jsonb(i) order by i.depart_at), '[]'::jsonb) into itinerary_data
  from (
    select
      tr.id,
      tr.purpose,
      tr.origin,
      tr.destination,
      tr.depart_at,
      tr.return_at,
      tr.status,
      tr.total as estimated_cost,
      tr.actual_paid,
      tr.submitted_at,
      tr.decided_at,
      tr.decision_reason,
      tr.advance_required,
      (
        select coalesce(jsonb_agg(to_jsonb(stop) order by stop.sequence), '[]'::jsonb)
        from (
          select ts.*, c.name as client_name
          from charm.travel_stops ts
          join charm.clients c on c.id = ts.client_id
          where ts.request_id = tr.id
          order by ts.sequence
        ) stop
      ) as planned_stops
    from charm.travel_requests tr
    where tr.salesperson_id = p_salesperson_id
      and (tr.depart_at at time zone 'Africa/Nairobi')::date <= p_date
      and (tr.return_at at time zone 'Africa/Nairobi')::date >= p_date
  ) i;

  select jsonb_build_object(
    'salesperson', jsonb_build_object(
      'id', sp.id,
      'name', sp.name,
      'staff_code', sp.staff_code,
      'email', sp.email,
      'phone', sp.phone,
      'territory', sp.territory,
      'employment_type', sp.employment_type
    ),
    'date', p_date,
    'visits', coalesce((
      select jsonb_agg(to_jsonb(v) order by v.check_in_at)
      from (
        select
          v.id,
          v.client_id,
          c.name as client_name,
          v.check_in_at,
          v.check_out_at,
          v.visit_duration_seconds,
          v.gps_status,
          v.accuracy_m,
          v.outcome,
          v.discussion,
          v.client_feedback,
          v.sales_opportunities,
          v.next_action,
          v.follow_up_date,
          v.follow_up_owner,
          v.report_submitted_at,
          case when v.check_out_at is not null then true else false end as completed,
          case when v.report_submitted_at is not null then 'submitted' else 'pending' end as report_status,
          (select count(*)::int from charm.orders o where o.client_id = v.client_id and (o.created_at at time zone 'Africa/Nairobi')::date = p_date) as related_orders
        from charm.visits v
        join charm.clients c on c.id = v.client_id
        where v.salesperson_id = p_salesperson_id
          and (v.check_in_at at time zone 'Africa/Nairobi')::date = p_date
      ) v
    ), '[]'::jsonb),
    'itineraries', itinerary_data,
    'orders', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from (
        select
          o.id,
          o.client_id,
          c.name as client_name,
          o.total,
          o.status,
          o.contract_status,
          o.created_at,
          o.confirmed_at,
          o.contract_submitted_at
        from charm.orders o
        join charm.clients c on c.id = o.client_id
        where o.salesperson_id = p_salesperson_id
          and ((o.created_at at time zone 'Africa/Nairobi')::date = p_date
               or (o.confirmed_at is not null and (o.confirmed_at at time zone 'Africa/Nairobi')::date = p_date)
               or (o.contract_submitted_at is not null and (o.contract_submitted_at at time zone 'Africa/Nairobi')::date = p_date))
      ) o
    ), '[]'::jsonb),
    'summary', jsonb_build_object(
      'total_visits', (select count(*)::int from charm.visits where salesperson_id = p_salesperson_id and (check_in_at at time zone 'Africa/Nairobi')::date = p_date),
      'completed_visits', (select count(*)::int from charm.visits where salesperson_id = p_salesperson_id and (check_in_at at time zone 'Africa/Nairobi')::date = p_date and check_out_at is not null),
      'pending_reports', (select count(*)::int from charm.visits where salesperson_id = p_salesperson_id and (check_in_at at time zone 'Africa/Nairobi')::date = p_date and check_out_at is null and report_submitted_at is null),
      'submitted_reports', (select count(*)::int from charm.visits where salesperson_id = p_salesperson_id and (check_in_at at time zone 'Africa/Nairobi')::date = p_date and report_submitted_at is not null),
      'clients_visited', (select count(distinct client_id)::int from charm.visits where salesperson_id = p_salesperson_id and (check_in_at at time zone 'Africa/Nairobi')::date = p_date),
      'orders_created', (select count(*)::int from charm.orders where salesperson_id = p_salesperson_id and (created_at at time zone 'Africa/Nairobi')::date = p_date),
      'orders_value', coalesce((select sum(total)::numeric from charm.orders where salesperson_id = p_salesperson_id and (created_at at time zone 'Africa/Nairobi')::date = p_date), 0),
      'confirmed_orders', (select count(*)::int from charm.orders where salesperson_id = p_salesperson_id and (confirmed_at at time zone 'Africa/Nairobi')::date = p_date and status = 'confirmed'),
      'confirmed_value', coalesce((select sum(total)::numeric from charm.orders where salesperson_id = p_salesperson_id and (confirmed_at at time zone 'Africa/Nairobi')::date = p_date and status = 'confirmed'), 0),
      'travel_requests', (select count(*)::int from charm.travel_requests where salesperson_id = p_salesperson_id and (depart_at at time zone 'Africa/Nairobi')::date <= p_date and (return_at at time zone 'Africa/Nairobi')::date >= p_date)
    )
  ) into result;

  return result;
end $$;

revoke execute on function charm.sales_work_reports(date,text), charm.sales_work_reports_range(date,date,text), charm.salesperson_work_report(bigint,date) from public,anon;
grant execute on function charm.sales_work_reports(date,text), charm.sales_work_reports_range(date,date,text), charm.salesperson_work_report(bigint,date) to authenticated;

notify pgrst,'reload schema';
commit;