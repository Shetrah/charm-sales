-- Give Admin a read-only view of HR contract records and their private files.
begin;

create function charm.admin_hr_contract_register() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.is_admin() then raise exception 'forbidden';end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'id',c.id,'employee_id',e.id,'employee_name',e.full_name,'staff_code',e.employee_number,
   'department',e.department,'position',e.position,'email',e.email,'phone',e.phone,
   'employee_status',e.status,'employment_type',e.employment_type,'hire_date',e.hire_date,
   'title',c.title,'contract_type',c.contract_type,'starts_on',c.starts_on,'ends_on',c.ends_on,
   'status',c.status,'storage_path',c.storage_path,'created_at',c.created_at,'updated_at',c.updated_at
  ) order by c.starts_on desc,lower(e.full_name),c.id desc)
  from charm.hr_employment_contracts c join charm.payroll_employees e on e.id=c.employee_id
 ),'[]'::jsonb);
end $$;
revoke all on function charm.admin_hr_contract_register() from public,anon,authenticated;
grant execute on function charm.admin_hr_contract_register() to authenticated;

create policy admin_hr_contract_files_read on storage.objects for select to authenticated
 using(bucket_id='charm-private' and charm.is_admin() and name ~ '^hr-contracts/[0-9]+/[0-9a-f-]+[.]pdf$'
  and exists(select 1 from charm.hr_employment_contracts c where c.storage_path=storage.objects.name));

notify pgrst,'reload schema';
commit;
