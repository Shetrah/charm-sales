begin;

-- Return the linked Auth UUID after removing a user who has no retained business history.
create or replace function charm.delete_system_user(p_user_id bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a bigint;
  target charm.users;
  auth_id uuid;
  ref record;
  has_rows boolean;
  v_employee_id bigint;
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

  select auth_user_id into auth_id from charm.auth_accounts where salesperson_id=p_user_id for update;
  if auth_id is null then raise exception 'notSystemUser'; end if;

  select id into v_employee_id from charm.payroll_employees where source_user_id=p_user_id for update;
  if v_employee_id is not null and exists(select 1 from charm.payroll_slips ps where ps.employee_id=v_employee_id) then
    raise exception 'userHasHistory';
  end if;

  -- Keep every dependent transaction, audit, and ownership row. Permit hard deletion
  -- only when none of those rows refer to this account.
  for ref in
    select c.conrelid::regclass as rel,src.attname as col,
      ns.nspname as schema_name,cl.relname as table_name
    from pg_constraint c
    cross join lateral unnest(c.conkey,c.confkey) as k(src_attnum,dst_attnum)
    join pg_attribute src on src.attrelid=c.conrelid and src.attnum=k.src_attnum
    join pg_attribute dst on dst.attrelid=c.confrelid and dst.attnum=k.dst_attnum
    join pg_class cl on cl.oid=c.conrelid
    join pg_namespace ns on ns.oid=cl.relnamespace
    where c.contype='f' and c.confrelid='charm.users'::regclass and dst.attname='id'
      and not (ns.nspname='charm' and cl.relname in ('auth_accounts','payroll_employees','user_capabilities'))
  loop
    execute format('select exists(select 1 from %s where %I=$1)',ref.rel,ref.col)
      into has_rows using p_user_id;
    if has_rows then raise exception 'userHasHistory'; end if;
  end loop;

  update charm.user_capabilities set updated_by=a,updated_at=now() where updated_by=p_user_id;
  delete from charm.user_capabilities where user_id=p_user_id;
  if v_employee_id is not null then delete from charm.payroll_employees where id=v_employee_id; end if;
  delete from charm.auth_accounts where salesperson_id=p_user_id;
  delete from charm.users where id=p_user_id;
  return auth_id;
end
$$;

revoke execute on function charm.delete_system_user(bigint) from public,anon;
grant execute on function charm.delete_system_user(bigint) to authenticated;
notify pgrst,'reload schema';
commit;

