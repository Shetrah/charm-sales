begin;

-- Replace overlapping update_staff overloads with one explicit RPC signature.
-- The admin editor passes employment type so role changes cannot erase a
-- salesperson's existing full-time/part-time classification.
drop function if exists charm.update_staff(bigint,text,text,text,text,boolean,text,text);
drop function if exists charm.update_staff(bigint,text,text,text,text,boolean,text);

create function charm.update_staff(
 p_id bigint,p_name text,p_phone text,p_territory text,p_role text,
 p_active boolean,p_staff_code text,p_employment_type text
) returns void language plpgsql security definer set search_path='' as $$
declare a bigint; u charm.users; code text; employment text;
begin
 a:=charm.require_admin();
 perform pg_advisory_xact_lock(817201008);
 select * into u from charm.users where id=p_id for update;
 if not found then raise exception 'notFound';end if;
 code:=upper(trim(coalesce(p_staff_code,'')));
 if coalesce(length(trim(p_name)),0) not between 1 and 200 or coalesce(length(p_phone),0)>40
   or coalesce(length(p_territory),0)>200 or p_role is null or p_role not in ('admin','salesperson','finance_officer','logistics_manager','hr','cashier')
   or p_active is null or code !~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'
   or (p_employment_type is not null and p_employment_type not in ('full_time','part_time')) then raise exception 'invalid';end if;
 if p_id=a and (p_role<>u.role or p_active<>u.active) then raise exception 'selfRoleChange';end if;
 if u.role='admin' and u.active and (p_role<>'admin' or not p_active)
   and (select count(*) from charm.users where role='admin' and active)<=1 then raise exception 'lastAdmin';end if;
 if exists(select 1 from charm.users where staff_code=code and id<>p_id) then raise exception 'staffCodeExists';end if;
 employment:=case when p_role='salesperson' then coalesce(p_employment_type,u.employment_type,'full_time') else null end;
 update charm.users set name=trim(p_name),phone=nullif(trim(p_phone),''),territory=nullif(trim(p_territory),''),
  role=p_role,active=p_active,staff_code=code,employment_type=employment,updated_at=now() where id=p_id;
 perform charm.audit('staffUpdated','users',p_id,jsonb_build_object(
  'before',jsonb_build_object('name',u.name,'role',u.role,'active',u.active,'staff_code',u.staff_code,'employment_type',u.employment_type),
  'after',jsonb_build_object('name',trim(p_name),'role',p_role,'active',p_active,'staff_code',code,'employment_type',employment)));
end $$;

revoke all on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) from public,anon,authenticated;
grant execute on function charm.update_staff(bigint,text,text,text,text,boolean,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
