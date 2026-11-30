begin;

-- Remove the login and anonymize account/employee identity while retaining
-- payroll slips, audit events, orders, payments, and all other business history.
create or replace function charm.delete_system_user(p_user_id bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a bigint;
  target charm.users;
  auth_id uuid;
  deleted_name text;
  deleted_email text;
  deleted_code text;
begin
  a:=charm.require_admin();
  if p_user_id=a then raise exception 'cannotDeleteSelf'; end if;
  perform pg_advisory_xact_lock(817201008);

  select * into target from charm.users where id=p_user_id for update;
  if not found then raise exception 'notFound'; end if;
  if target.role='admin' and target.active
     and (select count(*) from charm.users where role='admin' and active)<=1 then
    raise exception 'lastAdmin';
  end if;

  select auth_user_id into auth_id
  from charm.auth_accounts where salesperson_id=p_user_id for update;
  if auth_id is null then raise exception 'notSystemUser'; end if;

  deleted_name:='Deleted user #'||p_user_id::text;
  deleted_email:='deleted-'||p_user_id::text||'@invalid.invalid';
  deleted_code:='D'||p_user_id::text;

  -- Remove the sign-in mapping, but keep the users row as the stable actor
  -- referenced by historical records and audit events.
  delete from charm.auth_accounts where salesperson_id=p_user_id;
  delete from charm.user_capabilities where user_id=p_user_id;
  update charm.user_capabilities set updated_by=a,updated_at=now() where updated_by=p_user_id;

  update charm.users set
    name=deleted_name,email=deleted_email,password='!account-removed!',remember_token=null,
    role=target.role,active=false,staff_code=deleted_code,phone=null,territory=null,
    photo_path=null,updated_at=now()
  where id=p_user_id;

  -- Keep payroll slips and salary amounts, but remove employee identity and
  -- banking/tax identifiers from the retained employee snapshot.
  update charm.payroll_employees set
    employee_number='REMOVED-'||p_user_id::text||'-'||left(translate(auth_id::text,'-',''),8),
    full_name=deleted_name,email='',phone='',national_id='',
    kra_pin='',nssf_number='',sha_number='',bank_name='',bank_account='',notes='',
    status='inactive',updated_by=a,updated_at=now()
  where source_user_id=p_user_id;

  insert into charm.staff_archives(staff_id,deleted_by)
  values(p_user_id,a) on conflict(staff_id) do nothing;

  perform charm.audit('userLoginRemoved','users',p_user_id,
    jsonb_build_object('identity_anonymized',true,'history_preserved',true));
  return auth_id;
end
$$;

revoke execute on function charm.delete_system_user(bigint) from public,anon;
grant execute on function charm.delete_system_user(bigint) to authenticated;
notify pgrst,'reload schema';
commit;


