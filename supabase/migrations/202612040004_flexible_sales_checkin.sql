-- Let active sales accounts check in from 08:00 on a scheduled workday,
-- regardless of when HR links their payroll profile. Paid/session time remains
-- capped at the scheduled shift end; GPS tracking still stops at that cutoff.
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

 -- Payroll attendance is written when HR has linked an active employee row.
 -- Check-in itself must not fail just because HR has not completed that setup.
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
   tracking_stopped_at=coalesce(tracking_stopped_at,cutoff) where workdays.id=v_workday_id and ended_at is null;
 end if;
 perform charm.audit('workdayStarted','workdays',v_workday_id);
 return v_workday_id;
end$$;

create or replace function charm.employee_workday_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor();
 d date:=(now() at time zone 'Africa/Nairobi')::date;
 r charm.employee_work_sessions;
 role_name text;
 consent boolean:=false;
 scheduled boolean;
 current_local time:=(now() at time zone 'Africa/Nairobi')::time;
 workday_ended boolean:=false;
 reason text;
 can_start boolean;
 workday_started boolean:=false;
begin
 select role into role_name from charm.users where id=a and active;
 select * into r from charm.employee_work_sessions where user_id=a and work_date=d;
 select coalesce(p.consent_granted,false) into consent from charm.employee_location_preferences p where p.user_id=a;
 scheduled:=charm.workforce_scheduled_day(d);
 if role_name='salesperson' then
  select exists(select 1 from charm.workdays w where w.salesperson_id=a and w.date=d and w.ended_at is not null)
   into workday_ended;
  select exists(select 1 from charm.workdays w where w.salesperson_id=a and w.date=d and w.ended_at is null)
   into workday_started;
 end if;
 workday_started:=workday_started or (r.id is not null and r.ended_at is null);

 if role_name is null or role_name='admin' then reason:='notEligible';
 elsif not scheduled then reason:='nonWorkingDay';
 elsif workday_ended or r.ended_at is not null then reason:='alreadyReviewed';
 elsif current_local<time '08:00' then reason:='beforeCheckinTime';
 end if;
 can_start:=reason is null;
 return jsonb_build_object(
  'required',scheduled,
  'clockin_available',can_start,
  'clockin_reason',reason,
  'workday_started',workday_started,
  'started_at',r.started_at,'ended_at',r.ended_at,
  'scheduled_end_at',r.scheduled_end_at,'source',r.source,
  'location_consent',consent,'date',d
 );
end$$;

revoke all on function charm.start_workday(),charm.employee_workday_status() from public,anon;
grant execute on function charm.start_workday(),charm.employee_workday_status() to authenticated;
notify pgrst,'reload schema';
commit;
