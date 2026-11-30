begin;

-- The HR and user management pages read this classification from the
-- security-invoker directory view. Grant the base column, then expose it.
grant select(employment_type) on charm.users to authenticated;

create or replace view charm.team_directory with (security_invoker=true) as
 select u.id,u.name,u.email,u.role,u.active,u.staff_code,u.phone,u.territory,u.photo_path,u.employment_type
 from charm.users u
 where not exists(select 1 from charm.staff_archives a where a.staff_id=u.id);

grant select on charm.team_directory to authenticated;
notify pgrst,'reload schema';
commit;
