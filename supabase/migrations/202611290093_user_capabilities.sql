begin;

-- Store administrator-assigned capabilities per system account.
create table if not exists charm.user_capabilities (
  user_id bigint primary key references charm.users(id) on delete cascade,
  capabilities jsonb not null default '{}'::jsonb,
  updated_by bigint not null references charm.users(id),
  updated_at timestamptz not null default now(),
  constraint user_capabilities_valid_object check (jsonb_typeof(capabilities)='object')
);
alter table charm.user_capabilities enable row level security;
revoke all on charm.user_capabilities from public, anon, authenticated;

create or replace function charm.get_user_capabilities(p_user_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if p_user_id is distinct from charm.actor() and not charm.is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select capabilities from charm.user_capabilities where user_id=p_user_id),'{}'::jsonb);
end
$$;

create or replace function charm.set_user_capabilities(p_user_id bigint,p_capabilities jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint; allowed text[]:=array['submitOrders','approveOrders','reviewPayments','financeRequests','productionAccess','hrAccess','adminAccess'];
begin
  a:=charm.require_admin();
  if p_user_id=a then raise exception 'selfPermissionChange'; end if;
  if not exists(select 1 from charm.users where id=p_user_id) then raise exception 'notFound'; end if;
  if p_capabilities is null or jsonb_typeof(p_capabilities)<>'object' then raise exception 'invalidCapabilities'; end if;
  if exists(select 1 from jsonb_each(p_capabilities) e where e.key<>all(allowed) or jsonb_typeof(e.value)<>'boolean') then
    raise exception 'invalidCapabilities';
  end if;
  insert into charm.user_capabilities(user_id,capabilities,updated_by,updated_at)
  values(p_user_id,p_capabilities,a,now())
  on conflict(user_id) do update set capabilities=excluded.capabilities,updated_by=excluded.updated_by,updated_at=now();
  perform charm.audit('userCapabilitiesUpdated','users',p_user_id,jsonb_build_object('capabilities',p_capabilities));
end
$$;

revoke execute on function charm.get_user_capabilities(bigint),charm.set_user_capabilities(bigint,jsonb) from public,anon;
grant execute on function charm.get_user_capabilities(bigint),charm.set_user_capabilities(bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
