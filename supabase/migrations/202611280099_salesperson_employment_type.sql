begin;
alter table charm.users
  add column if not exists employment_type text
  check (employment_type in ('full_time', 'part_time'));

update charm.users
  set employment_type = 'full_time'
  where role = 'salesperson' and employment_type is null;

create or replace function charm.payroll_employment_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare emp_type text;
begin
  select employment_type into emp_type from charm.users where id = new.employee_id;
  if emp_type = 'part_time' then
    raise exception 'partTimeSalespersonPayrollIneligible';
  end if;
  return new;
end$$;

drop trigger if exists payroll_employment_type_guard on charm.payroll_slips;
create trigger payroll_employment_type_guard
  before insert on charm.payroll_slips
  for each row execute function charm.payroll_employment_guard();

create or replace function charm.update_staff(
  p_id bigint, p_name text, p_phone text, p_territory text,
  p_role text, p_active boolean, p_staff_code text,
  p_employment_type text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare a bigint; u charm.users; caller charm.users; assigned_code text;
begin
  a := charm.require_admin();
  perform pg_advisory_xact_lock(817201008);
  select * into caller from charm.users where id = a for update;
  if caller.role <> 'admin' or not caller.active then raise exception 'forbidden'; end if;
  select * into u from charm.users where id = p_id for update;
  if not found then raise exception 'notFound'; end if;
  assigned_code := upper(trim(coalesce(p_staff_code, '')));
  if coalesce(length(trim(p_name)),0) not between 1 and 200
    or coalesce(length(p_phone),0) > 40
    or coalesce(length(p_territory),0) > 200
    or p_role is null
    or p_role not in ('admin','salesperson','finance_officer','logistics_manager')
    or p_active is null
  then raise exception 'invalid'; end if;
  if p_employment_type is not null and p_employment_type not in ('full_time','part_time')
  then raise exception 'invalid'; end if;
  if p_id = a and (p_role <> u.role or p_active <> u.active)
  then raise exception 'selfRoleChange'; end if;
  if u.role = 'admin' and u.active
    and (p_role <> 'admin' or not p_active)
    and (select count(*) from charm.users where role = 'admin' and active) <= 1
  then raise exception 'lastAdmin'; end if;
  update charm.users set
    name = trim(p_name),
    phone = nullif(trim(p_phone),''),
    territory = nullif(trim(p_territory),''),
    role = p_role,
    active = p_active,
    employment_type = case when p_role = 'salesperson' then p_employment_type else null end,
    updated_at = now()
  where id = p_id;
  perform charm.audit('staffUpdated','users',p_id,
    jsonb_build_object('before',jsonb_build_object('name',u.name,'role',u.role,'active',u.active,'employment_type',u.employment_type),
    'after',jsonb_build_object('name',trim(p_name),'role',p_role,'active',p_active,'employment_type',p_employment_type)));
end$$;
revoke execute on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) from public,anon;
grant execute on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
