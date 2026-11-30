begin;
alter table charm.users
  add column if not exists must_change_password boolean not null default false;

create or replace function charm.clear_password_change_flag()
returns void language plpgsql security definer set search_path = '' as $$
declare a bigint := charm.require_actor();
begin
  update charm.users set must_change_password = false where id = a;
  perform charm.audit('passwordChanged','users',a,'{}'::jsonb);
end$$;
revoke execute on function charm.clear_password_change_flag() from public,anon;
grant execute on function charm.clear_password_change_flag() to authenticated;

create or replace function charm.get_user_password_flag(p_id bigint)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform charm.require_admin();
  return (select must_change_password from charm.users where id = p_id);
end$$;
revoke execute on function charm.get_user_password_flag(bigint) from public,anon;
grant execute on function charm.get_user_password_flag(bigint) to authenticated;
notify pgrst,'reload schema';
commit;
