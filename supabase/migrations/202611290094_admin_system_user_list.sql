begin;

-- Admin-only directory of accounts that can sign in to the system.
create or replace function charm.admin_system_users()
returns table(
  id bigint,name text,email text,role text,active boolean,staff_code text,
  phone text,territory text,employment_type text
)
language plpgsql stable security definer set search_path='' as $$
begin
  perform charm.require_admin();
  return query
    select u.id,u.name::text,u.email::text,u.role::text,u.active,u.staff_code::text,
      u.phone::text,u.territory::text,u.employment_type::text
    from charm.users u
    where exists(select 1 from charm.auth_accounts a where a.salesperson_id=u.id)
    order by u.name,u.id;
end
$$;

revoke execute on function charm.admin_system_users() from public,anon;
grant execute on function charm.admin_system_users() to authenticated;
notify pgrst,'reload schema';
commit;
