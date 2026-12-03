-- Keep payroll preparation with HR and Finance, and let cashiers only record
-- payments against already prepared slips.
begin;

alter function charm.payroll_employee_save(uuid,bigint,jsonb)
  rename to payroll_employee_save_unchecked;
alter function charm.payroll_save(uuid,bigint,bigint,date,text,text,text)
  rename to payroll_save_unchecked;
alter function charm.payroll_mark_paid(uuid,bigint,bigint,text,date)
  rename to payroll_mark_paid_unchecked;

revoke all on function charm.payroll_employee_save_unchecked(uuid,bigint,jsonb)
  from public,anon,authenticated;
revoke all on function charm.payroll_save_unchecked(uuid,bigint,bigint,date,text,text,text)
  from public,anon,authenticated;
revoke all on function charm.payroll_mark_paid_unchecked(uuid,bigint,bigint,text,date)
  from public,anon,authenticated;

create function charm.payroll_employee_save(p_key uuid,p_id bigint,p_data jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor_role text;
begin
  select u.role into actor_role from charm.users u
  where u.id=charm.actor() and u.active;
  if actor_role not in ('finance_officer','hr') then raise exception 'forbidden'; end if;
  return charm.payroll_employee_save_unchecked(p_key,p_id,p_data);
end;
$$;

create function charm.payroll_save(
  p_key uuid,p_id bigint,p_employee bigint,p_period date,
  p_basic text,p_allowances text,p_deductions text
) returns bigint language plpgsql security definer set search_path='' as $$
declare actor_role text;
begin
  select u.role into actor_role from charm.users u
  where u.id=charm.actor() and u.active;
  if actor_role not in ('finance_officer','hr') then raise exception 'forbidden'; end if;
  return charm.payroll_save_unchecked(p_key,p_id,p_employee,p_period,p_basic,p_allowances,p_deductions);
end;
$$;

create function charm.payroll_mark_paid(
  p_key uuid,p_id bigint,p_account bigint,p_reference text,p_paid_on date
) returns bigint language plpgsql security definer set search_path='' as $$
declare actor_role text;
begin
  select u.role into actor_role from charm.users u
  where u.id=charm.actor() and u.active;
  if actor_role not in ('finance_officer','cashier') then raise exception 'forbidden'; end if;
  return charm.payroll_mark_paid_unchecked(p_key,p_id,p_account,p_reference,p_paid_on);
end;
$$;

revoke all on function charm.payroll_employee_save(uuid,bigint,jsonb) from public,anon;
revoke all on function charm.payroll_save(uuid,bigint,bigint,date,text,text,text) from public,anon;
revoke all on function charm.payroll_mark_paid(uuid,bigint,bigint,text,date) from public,anon;
grant execute on function charm.payroll_employee_save(uuid,bigint,jsonb) to authenticated;
grant execute on function charm.payroll_save(uuid,bigint,bigint,date,text,text,text) to authenticated;
grant execute on function charm.payroll_mark_paid(uuid,bigint,bigint,text,date) to authenticated;

notify pgrst,'reload schema';
commit;
