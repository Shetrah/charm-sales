begin;

-- HR owns personnel records and salary preparation. Cashier is the finance
-- desk role and can record approved payroll disbursements.
alter table charm.users drop constraint if exists users_finance_roles;
alter table charm.users add constraint users_finance_roles check
 (role in ('admin','salesperson','finance_officer','logistics_manager','hr','cashier'));

create or replace function charm.finance_reader() returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(charm.finance_role() in ('admin','finance_officer','cashier','hr'),false)
$$;
create or replace function charm.finance_operator() returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(charm.finance_role() in ('admin','finance_officer','cashier','hr'),false)
$$;
-- 'finance_manager' is not an assignable role, so the p_manager flag must not gate
-- execution on it or every configuration call (accounts, budgets, payees) would fail.
create or replace function charm.require_finance(p_manager boolean default false) returns bigint
 language plpgsql stable security definer set search_path='' as $$begin
 if not charm.finance_operator() then raise exception 'forbidden'; end if;
 return charm.require_actor(); end$$;

create or replace function charm.link_staff(p_actor uuid,p_auth uuid,p_email text,p_name text,p_role text,p_staff_code text)
returns bigint language plpgsql security definer set search_path='' as $$
declare admin_id bigint; staff_id bigint; existing_auth uuid; canonical_email text; assigned_code text;
begin
 perform pg_advisory_xact_lock(817201008);
 select u.id into admin_id from charm.auth_accounts a join charm.users u on u.id=a.salesperson_id
  where a.auth_user_id=p_actor and u.active and u.role='admin';
 if admin_id is null or p_actor=p_auth then raise exception 'forbidden'; end if;
 select email into canonical_email from auth.users where id=p_auth;
 assigned_code:=upper(trim(coalesce(p_staff_code,'')));
 if canonical_email is null or lower(canonical_email)<>lower(trim(p_email)) or
    p_role not in ('admin','salesperson','finance_officer','logistics_manager','hr','cashier') or
    coalesce(length(trim(p_name)),0) not between 1 and 200 or
    assigned_code !~ '^[A-Z0-9][A-Z0-9_-]{0,19}$' then raise exception 'invalid'; end if;
 perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_email)),1));
 if (select count(*) from charm.users where lower(email)=lower(trim(p_email)))>1 then raise exception 'duplicateConflict'; end if;
 select id into staff_id from charm.users where lower(email)=lower(trim(p_email)) for update;
 if staff_id=admin_id then raise exception 'forbidden'; end if;
 if staff_id is null then
  insert into charm.users(name,email,password,role,active,created_at,updated_at)
  values(p_name,lower(trim(p_email)),'!supabase-auth-only!',p_role,true,now(),now()) returning id into staff_id;
 end if;
 if exists(select 1 from charm.users where staff_code=assigned_code and id<>staff_id) then raise exception 'staffCodeExists'; end if;
 update charm.users set staff_code=assigned_code,updated_at=now() where id=staff_id;
 select auth_user_id into existing_auth from charm.auth_accounts where salesperson_id=staff_id;
 if existing_auth is not null and existing_auth<>p_auth then raise exception 'duplicateConflict'; end if;
 insert into charm.auth_accounts(auth_user_id,salesperson_id) values(p_auth,staff_id) on conflict(auth_user_id) do nothing;
 if not exists(select 1 from charm.auth_accounts where auth_user_id=p_auth and salesperson_id=staff_id) then raise exception 'duplicateConflict'; end if;
 insert into charm.audit_logs(actor_id,action,entity,entity_id,details,created_at)
 values(admin_id,'invited','users',staff_id,jsonb_build_object('auth_user_id',p_auth,'staff_code',assigned_code),now());
 return staff_id;
end $$;

create or replace function charm.update_staff(p_id bigint,p_name text,p_phone text,p_territory text,p_role text,p_active boolean,p_staff_code text)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint; u charm.users; assigned_code text;
begin
 a:=charm.require_admin(); perform pg_advisory_xact_lock(817201008);
 select * into u from charm.users where id=p_id for update;
 if not found then raise exception 'notFound'; end if;
 assigned_code:=upper(trim(coalesce(p_staff_code,'')));
 if coalesce(length(trim(p_name)),0) not between 1 and 200 or coalesce(length(p_phone),0)>40 or
    coalesce(length(p_territory),0)>200 or p_role not in ('admin','salesperson','finance_officer','logistics_manager','hr','cashier') or
    p_active is null or assigned_code !~ '^[A-Z0-9][A-Z0-9_-]{0,19}$' then raise exception 'invalid'; end if;
 if p_id=a and (p_role<>u.role or p_active<>u.active) then raise exception 'selfRoleChange'; end if;
 if u.role='admin' and u.active and (p_role<>'admin' or not p_active) and
    (select count(*) from charm.users where role='admin' and active)<=1 then raise exception 'lastAdmin'; end if;
 if exists(select 1 from charm.users where staff_code=assigned_code and id<>p_id) then raise exception 'staffCodeExists'; end if;
 update charm.users set name=trim(p_name),phone=nullif(trim(p_phone),''),territory=nullif(trim(p_territory),''),
  role=p_role,active=p_active,staff_code=assigned_code,updated_at=now() where id=p_id;
 perform charm.audit('staffUpdated','users',p_id,jsonb_build_object('before',jsonb_build_object('name',u.name,'role',u.role,'active',u.active),
  'after',jsonb_build_object('name',trim(p_name),'role',p_role,'active',p_active)));
end $$;

revoke execute on function charm.link_staff(uuid,uuid,text,text,text,text),charm.update_staff(bigint,text,text,text,text,boolean,text) from public,anon;
grant execute on function charm.update_staff(bigint,text,text,text,text,boolean,text) to authenticated;
grant execute on function charm.link_staff(uuid,uuid,text,text,text,text) to service_role;

create or replace function charm.link_staff(p_actor uuid,p_auth uuid,p_email text,p_name text,p_role text,p_staff_code text,p_employment_type text)
returns bigint language plpgsql security definer set search_path='' as $$
declare staff_id bigint;
begin
 if p_role='salesperson' and p_employment_type not in ('full_time','part_time') then raise exception 'invalid'; end if;
 staff_id:=charm.link_staff(p_actor,p_auth,p_email,p_name,p_role,p_staff_code);
 update charm.users set employment_type=case when p_role='salesperson' then coalesce(p_employment_type,'full_time') else null end
  where id=staff_id;
 return staff_id;
end$$;
revoke execute on function charm.link_staff(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function charm.link_staff(uuid,uuid,text,text,text,text,text) to service_role;

-- Keep the salesperson full-time/part-time assignment supported by the existing
-- account editor signature while extending the set of assignable roles.
drop function if exists charm.update_staff(bigint,text,text,text,text,boolean,text,text);
create function charm.update_staff(p_id bigint,p_name text,p_phone text,p_territory text,p_role text,p_active boolean,p_staff_code text,p_employment_type text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_employment_type is not null and p_employment_type not in ('full_time','part_time') then raise exception 'invalid'; end if;
 perform charm.update_staff(p_id,p_name,p_phone,p_territory,p_role,p_active,p_staff_code);
 update charm.users set employment_type=case when p_role='salesperson' then coalesce(p_employment_type,'full_time') else null end
  where id=p_id;
end$$;
revoke execute on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) from public,anon;
grant execute on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) to authenticated;

-- Keep the established role checks used throughout finance and payroll APIs,
-- while retaining the visible HR/Cashier role on charm.users.
create or replace function charm.finance_role() returns text language sql stable security definer set search_path='' as $$
 select case when u.role in ('hr','cashier') then 'finance_officer' else u.role::text end
 from charm.users u where u.id=charm.actor()
$$;

-- Every non-admin account has a matching HR employee record, including new users.
create or replace function charm.sync_user_payroll_employee() returns trigger
 language plpgsql security definer set search_path='' as $$
declare actor_id bigint:=coalesce(charm.actor(),new.id);
begin
 if new.role='admin' then
  update charm.payroll_employees set status='inactive',updated_by=new.id,updated_at=now()
   where source_user_id=new.id and status='active';
 else
  insert into charm.payroll_employees(source_user_id,employee_number,full_name,department,email,phone,
   employment_type,status,created_by,updated_by)
  values(new.id,new.staff_code,new.name,coalesce(nullif(trim(new.territory),''),'Unassigned'),new.email,
   coalesce(new.phone,''),case when new.role='salesperson' and new.employment_type='part_time' then 'part_time' else 'permanent' end,
   case when new.active then 'active' else 'inactive' end,actor_id,actor_id)
  on conflict(source_user_id) do update set employee_number=excluded.employee_number,full_name=excluded.full_name,
   department=excluded.department,email=excluded.email,phone=excluded.phone,
   employment_type=case when new.role='salesperson' and new.employment_type='part_time' then 'part_time' else 'permanent' end,
   status=case when new.active then 'active' else 'inactive' end,updated_by=actor_id,updated_at=now();
 end if;
 return new;
end$$;
drop trigger if exists sync_user_payroll_employee on charm.users;
create trigger sync_user_payroll_employee after insert or update of name,email,role,active,staff_code,phone,territory,employment_type
 on charm.users for each row execute function charm.sync_user_payroll_employee();

-- Payroll uses payroll_employees IDs after migration 074. Check eligibility
-- against that row, not a possibly unrelated users.id.
drop trigger if exists payroll_employment_type_guard on charm.payroll_slips;
create or replace function charm.payroll_employee_employment_guard() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from charm.payroll_employees where id=new.employee_id and employment_type='part_time') then
  raise exception 'partTimeSalespersonPayrollIneligible';
 end if;
 return new;
end$$;
create trigger payroll_employee_employment_guard before insert or update of employee_id on charm.payroll_slips
 for each row execute function charm.payroll_employee_employment_guard();

-- Backfill non-admin users without touching salary or existing payroll history.
insert into charm.payroll_employees(source_user_id,employee_number,full_name,department,email,phone,employment_type,status,created_by,updated_by)
select u.id,u.staff_code,u.name,coalesce(nullif(trim(u.territory),''),'Unassigned'),u.email,coalesce(u.phone,''),
 case when u.role='salesperson' and u.employment_type='part_time' then 'part_time' else 'permanent' end,
 case when u.active then 'active' else 'inactive' end,u.id,u.id
from charm.users u where u.role<>'admin'
on conflict(source_user_id) do update set full_name=excluded.full_name,department=excluded.department,
 email=excluded.email,phone=excluded.phone,employment_type=excluded.employment_type,status=excluded.status,updated_at=now();

notify pgrst,'reload schema';
commit;
