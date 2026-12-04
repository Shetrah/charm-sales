-- Keep route check-in availability aligned with its server-side eligibility
-- checks and return actionable reasons instead of a generic HTTP 400.
begin;

create or replace function charm.start_workday() returns bigint
language plpgsql security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor();
 id bigint;
 w charm.workdays;
 d date:=(clock_timestamp() at time zone 'Africa/Nairobi')::date;
 now_local time:=(clock_timestamp() at time zone 'Africa/Nairobi')::time;
 cutoff timestamptz;
 employee_status text;
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then
  raise exception 'salespersonAccountInactive';
 end if;
 select status into employee_status from charm.payroll_employees where source_user_id=a order by id desc limit 1;
 if not found then raise exception 'employeeRecordMissing';end if;
 if employee_status<>'active' then raise exception 'employeeRecordInactive';end if;
 if not charm.workforce_scheduled_day(d) then raise exception 'nonWorkingDay';end if;
 if now_local<time '08:00' or clock_timestamp()>=charm.workforce_scheduled_end(d) then raise exception 'outsideWorkingHours';end if;

 perform 1 from charm.users where id=a for update;
 select * into w from charm.workdays where salesperson_id=a and date=d for update;
 if found then
  if w.ended_at is not null then raise exception 'alreadyReviewed';end if;
  id:=w.id;
 else
  cutoff:=charm.workforce_scheduled_end(d);
  insert into charm.workdays(salesperson_id,date,started_at) values(a,d,clock_timestamp()) returning workdays.id into id;
 end if;
 cutoff:=charm.workforce_scheduled_end(d);
 insert into charm.employee_work_sessions(user_id,work_date,started_at,scheduled_end_at,source)
 values(a,d,coalesce(w.started_at,clock_timestamp()),cutoff,'sales_route')
 on conflict(user_id,work_date) do update set ended_at=null,scheduled_end_at=excluded.scheduled_end_at;
 insert into charm.hr_attendance_entries(employee_id,work_date,status,clock_in,clock_out,notes,recorded_by,updated_at)
 select e.id,d,'present',(coalesce(w.started_at,clock_timestamp()) at time zone 'Africa/Nairobi')::time,null,'Started from daily route',a,now()
 from charm.payroll_employees e where e.source_user_id=a and e.status='active'
 on conflict(employee_id,work_date) do update set clock_in=excluded.clock_in,clock_out=null,status='present',notes='Started from daily route',recorded_by=a,updated_at=now();
 update charm.workdays set tracking_active=false,tracking_stopped_at=null where workdays.id=id;
 perform charm.audit('workdayStarted','workdays',id);
 return id;
end$$;

create or replace function charm.employee_workday_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor();
 d date:=(now() at time zone 'Africa/Nairobi')::date;
 r charm.employee_work_sessions;
 role_name text;
 employee_status text;
 consent boolean:=false;
 scheduled boolean;
 current_local time:=(now() at time zone 'Africa/Nairobi')::time;
 workday_ended boolean:=false;
 reason text;
 can_start boolean;
begin
 select role into role_name from charm.users where id=a and active;
 select status into employee_status from charm.payroll_employees where source_user_id=a order by id desc limit 1;
 select * into r from charm.employee_work_sessions where user_id=a and work_date=d;
 select coalesce(p.consent_granted,false) into consent from charm.employee_location_preferences p where p.user_id=a;
 scheduled:=charm.workforce_scheduled_day(d);
 if role_name='salesperson' then
  select exists(select 1 from charm.workdays w where w.salesperson_id=a and w.date=d and w.ended_at is not null) into workday_ended;
 end if;
 if role_name is null or role_name='admin' then reason:='notEligible';
 elsif employee_status is null then reason:='employeeRecordMissing';
 elsif employee_status<>'active' then reason:='employeeRecordInactive';
 elsif not scheduled then reason:='nonWorkingDay';
 elsif role_name='salesperson' and workday_ended then reason:='alreadyReviewed';
 elsif r.ended_at is not null then reason:='alreadyReviewed';
 elsif current_local<time '08:00' or now()>=charm.workforce_scheduled_end(d) then reason:='outsideWorkingHours';
 end if;
 can_start:=reason is null;
 return jsonb_build_object(
  'required',scheduled,
  'clockin_available',can_start,
  'clockin_reason',reason,
  'workday_started',(r.id is not null and r.ended_at is null) or (role_name='salesperson' and not workday_ended and exists(select 1 from charm.workdays w where w.salesperson_id=a and w.date=d and w.ended_at is null)),
  'started_at',r.started_at,'ended_at',r.ended_at,
  'scheduled_end_at',r.scheduled_end_at,'source',r.source,
  'location_consent',consent,'date',d
 );
end$$;

revoke all on function charm.start_workday(),charm.employee_workday_status() from public,anon;
grant execute on function charm.start_workday(),charm.employee_workday_status() to authenticated;
notify pgrst,'reload schema';
commit;
