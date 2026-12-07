begin;

-- Expose only salesperson identity fields from the employment register to the
-- field workspace. Salespeople can read their own number; admins can trace all.
create or replace function charm.field_sales_employment_identity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id bigint := charm.require_actor();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'source_user_id', u.id,
      'name', coalesce(e.full_name, u.name),
      'employee_number', e.employee_number
    ) order by lower(coalesce(e.full_name, u.name)))
    from charm.users u
    left join charm.payroll_employees e on e.source_user_id = u.id
    where u.role = 'salesperson'
      and (charm.is_admin() or u.id = actor_id)
  ), '[]'::jsonb);
end $$;
revoke execute on function charm.field_sales_employment_identity() from public, anon;
grant execute on function charm.field_sales_employment_identity() to authenticated;

-- Travel requests with travel dates must keep at least one itinerary for the
-- same salesperson. Deferred checks allow save_travel_request to create the
-- request and attach its itineraries in one transaction.
create or replace function charm.require_travel_itinerary_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_id bigint;
  owner_id bigint;
  travel_status text;
  travel_dates_present boolean;
begin
  if tg_table_name = 'expenses' then
    request_id := new.id;
    owner_id := new.salesperson_id;
    travel_status := new.status;
    travel_dates_present := new.depart_at is not null and new.return_at is not null;
  else
    request_id := old.travel_request_id;
    if request_id is null then return null; end if;
    select e.salesperson_id, e.status, e.depart_at is not null and e.return_at is not null
      into owner_id, travel_status, travel_dates_present
      from charm.expenses e where e.id = request_id;
  end if;

  if request_id is not null and travel_dates_present
     and not exists (
       select 1 from charm.plans p
       where p.travel_request_id = request_id and p.salesperson_id = owner_id
     ) then
    raise exception 'travelItineraryRequired';
  end if;
  return null;
end $$;

drop trigger if exists travel_request_requires_itinerary on charm.expenses;
create constraint trigger travel_request_requires_itinerary
  after insert or update on charm.expenses
  deferrable initially deferred
  for each row execute function charm.require_travel_itinerary_link();

drop trigger if exists linked_itinerary_requires_travel_request on charm.plans;
create constraint trigger linked_itinerary_requires_travel_request
  after update of travel_request_id on charm.plans
  deferrable initially deferred
  for each row execute function charm.require_travel_itinerary_link();

drop trigger if exists deleted_linked_itinerary_requires_travel_request on charm.plans;
create constraint trigger deleted_linked_itinerary_requires_travel_request
  after delete on charm.plans
  deferrable initially deferred
  for each row execute function charm.require_travel_itinerary_link();

notify pgrst, 'reload schema';
commit;
