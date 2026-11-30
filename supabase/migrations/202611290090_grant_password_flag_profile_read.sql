-- The signed-in profile query includes this flag. Grant access explicitly
-- because users is protected with column-level SELECT grants.
begin;
grant select(must_change_password) on charm.users to authenticated;
notify pgrst,'reload schema';
commit;
