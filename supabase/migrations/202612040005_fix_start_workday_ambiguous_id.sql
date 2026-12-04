-- Fix PL/pgSQL's ambiguous id reference in the flexible salesperson check-in.
-- Use a distinct local name so workdays.id can never be mistaken for a variable.
begin;

create or replace function charm.start_workday() returns bigint
language plpgsql security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor();
 v_workday_id bigint;
 w charm.workdays;
 d date:=(clock_timestamp() at time zone 'Africa/Nairobi')::date;
 started timestamptz:=clock_timestamp();
 cutoff timestamptz;
 session_end timestamptz;
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then
  raise exception 'salespersonAccountInactive';
 end if;
 if not charm.workforce_scheduled_day(d) then raise exception 'nonWorkingDay';end if;
 if (started at time zone 'Africa/Nairobi')::time<time '08:00' then raise exception 'beforeCheckinTime';end if;

 perform 1 from charm.users where users.id=a for update;
 select * into w from charm.workdays where salesperson_id=a and date=d for update;
 if found then
  if w.ended_at is not null then raise exception 'alreadyReviewed';end if;
  v_workday_id:=w.id;
  started:=w.started_at;
 else
  insert into charm.workdays(salesperson_id,date,started_at,ended_at,tracking_active,tracking_stopped_at)
  values(a,d,started,case when started>=charm.workforce_scheduled_end(d) then started end,false,null)
  returning workdays.id into v_workday_id;
 end if;

 cutoff:=charm.workforce_scheduled_end(d);
 session_end:=greatest(cutoff,started);
 insert into charm.employee_work_sessions(user_id,work_date,started_at,ended_at,scheduled_end_at,source)
 values(a,d,started,case when clock_timestamp()>=cutoff then greatest(started,cutoff) end,session_end,'sales_route')
 on conflict(user_id,work_date) do update set
  ended_at=case when clock_timestamp()>=cutoff then greatest(excluded.started_at,cutoff) else null end,
  scheduled_end_at=greatest(cutoff,excluded.started_at);

 insert into charm.hr_attendance_entries(employee_id,work_date,status,clock_in,clock_out,notes,recorded_by,updated_at)
 select e.id,d,'present',(started at time zone 'Africa/Nairobi')::time,
  case when clock_timestamp()>=cutoff then (greatest(started,cutoff) at time zone 'Africa/Nairobi')::time end,
  'Started from daily route',a,now()
 from charm.payroll_employees e where e.source_user_id=a and e.status='active'
 on conflict(employee_id,work_date) do update set
  clock_in=excluded.clock_in,clock_out=excluded.clock_out,status='present',
  notes='Started from daily route',recorded_by=a,updated_at=now();

 update charm.workdays set tracking_active=false,tracking_stopped_at=null where workdays.id=v_workday_id;
 if clock_timestamp()>=cutoff then
  update charm.workdays set ended_at=greatest(started_at,cutoff),tracking_active=false,
   tracking_stopped_at=coalesce(tracking_stopped_at,cutoff)
  where workdays.id=v_workday_id and ended_at is null;
 end if;
 perform charm.audit('workdayStarted','workdays',v_workday_id);
 return v_workday_id;
end$$;

revoke all on function charm.start_workday() from public,anon;
grant execute on function charm.start_workday() to authenticated;
notify pgrst,'reload schema';
commit;
