begin;
-- Admin work-report register: returns paginated reports for central management oversight.
-- p_employment_type: 'all' | 'full_time' | 'part_time'
-- full_time = salesperson role, no payroll_employees record OR employment_type IN ('permanent','contract')
-- part_time = salesperson role with payroll_employees.employment_type IN ('part_time','casual','intern')
create or replace function charm.admin_work_reports(
  p_from            date,
  p_to              date,
  p_employment_type text    default 'all',
  p_status          text    default '',
  p_salesperson     bigint  default null,
  p_page            integer default 1
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a      bigint  := charm.require_admin();
  rows   jsonb;
  total  bigint;
  offset_val integer := (p_page - 1) * 50;
begin
  if p_from is null or p_to is null or p_to < p_from
     or p_page is null or p_page < 1 or p_page > 10000
  then raise exception 'invalid'; end if;
  if p_employment_type not in ('all','full_time','part_time')
  then raise exception 'invalid'; end if;

  select count(*) into total
  from charm.reports r
  join charm.users u on u.id = r.salesperson_id and u.role = 'salesperson'
  left join charm.payroll_employees pe on pe.source_user_id = r.salesperson_id
  where r.date between p_from and p_to
    and (p_status = '' or r.status = p_status)
    and (p_salesperson is null or r.salesperson_id = p_salesperson)
    and (
      p_employment_type = 'all'
      or (p_employment_type = 'full_time'  and (pe.id is null or pe.employment_type in ('permanent','contract')))
      or (p_employment_type = 'part_time'  and pe.employment_type in ('part_time','casual','intern'))
    );

  select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc, x.id desc), '[]'::jsonb) into rows
  from (
    select r.id, r.date, r.notes, r.status, r.follow_up_date,
           r.reviewed_at, r.created_at,
           u.id salesperson_id, u.name salesperson_name, u.staff_code,
           u.territory,
           c.name client_name,
           rb.name reviewed_by_name,
           coalesce(pe.employment_type, 'permanent') employment_type,
           coalesce(pe.department, '') department,
           coalesce(pe.position, '') position
    from charm.reports r
    join charm.users u on u.id = r.salesperson_id and u.role = 'salesperson'
    left join charm.clients c on c.id = r.client_id
    left join charm.users rb on rb.id = r.reviewed_by
    left join charm.payroll_employees pe on pe.source_user_id = r.salesperson_id
    where r.date between p_from and p_to
      and (p_status = '' or r.status = p_status)
      and (p_salesperson is null or r.salesperson_id = p_salesperson)
      and (
        p_employment_type = 'all'
        or (p_employment_type = 'full_time'  and (pe.id is null or pe.employment_type in ('permanent','contract')))
        or (p_employment_type = 'part_time'  and pe.employment_type in ('part_time','casual','intern'))
      )
    order by r.date desc, r.id desc
    limit 50 offset offset_val
  ) x;

  return jsonb_build_object('rows', rows, 'total', total, 'page', p_page, 'from', p_from, 'to', p_to);
end$$;

revoke execute on function charm.admin_work_reports(date,date,text,text,bigint,integer) from public, anon;
grant  execute on function charm.admin_work_reports(date,date,text,text,bigint,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
