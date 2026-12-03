-- Consent-based salesperson tracking and scheduled workforce attendance.
-- All business dates and cutoffs are interpreted in Africa/Nairobi.
begin;

create table if not exists charm.workforce_calendar(
 work_date date primary key, day_kind text not null check(day_kind in ('public_holiday','national_off_day','company_off_day')),
 title text not null check(length(trim(title)) between 1 and 200), created_by bigint not null references charm.users(id), created_at timestamptz not null default now()
);
create table if not exists charm.employee_location_preferences(
 user_id bigint primary key references charm.users(id) on delete cascade, consent_granted boolean not null default false,
 consent_version text, consent_granted_at timestamptz, consent_withdrawn_at timestamptz, updated_at timestamptz not null default now(),
 check((not consent_granted) or (consent_version is not null and consent_granted_at is not null))
);
create table if not exists charm.employee_work_sessions(
 id bigserial primary key, user_id bigint not null references charm.users(id), work_date date not null,
 started_at timestamptz not null, ended_at timestamptz, scheduled_end_at timestamptz not null,
 source text not null check(source in ('sales_route','employee_clock')),
 unique(user_id,work_date), check(ended_at is null or ended_at>=started_at)
);
create index if not exists employee_work_sessions_period_idx on charm.employee_work_sessions(work_date desc,user_id);
create index if not exists employee_location_retention_idx on charm.location_points(recorded_at);
alter table charm.workdays add column if not exists tracking_active boolean not null default false;
alter table charm.workdays add column if not exists tracking_stopped_at timestamptz;
alter table charm.workdays add column if not exists tracking_consent_at timestamptz;
create table if not exists charm.employee_location_settings(
 id boolean primary key default true check(id), retention_days integer not null default 30 check(retention_days between 7 and 365),
 update_interval_seconds integer not null default 60 check(update_interval_seconds between 30 and 600),
 minimum_distance_meters integer not null default 25 check(minimum_distance_meters between 0 and 1000),
 maximum_accuracy_meters integer not null default 150 check(maximum_accuracy_meters between 10 and 2000),
 updated_at timestamptz not null default now(), updated_by bigint references charm.users(id)
);
insert into charm.employee_location_settings(id) values(true) on conflict(id) do nothing;

alter table charm.workforce_calendar enable row level security;
alter table charm.employee_location_preferences enable row level security;
alter table charm.employee_work_sessions enable row level security;
alter table charm.employee_location_settings enable row level security;
drop policy if exists employee_location_preferences_owner_read on charm.employee_location_preferences;
create policy employee_location_preferences_owner_read on charm.employee_location_preferences for select to authenticated using(user_id=charm.actor());
drop policy if exists employee_work_sessions_owner_read on charm.employee_work_sessions;
create policy employee_work_sessions_owner_read on charm.employee_work_sessions for select to authenticated using(user_id=charm.actor());
-- Do not let Admin query pre-consent legacy coordinates through the table API.
drop policy if exists point_scope on charm.location_points;
create policy point_scope on charm.location_points for select to authenticated using(
 exists(select 1 from charm.workdays w where w.id=workday_id and (
  w.salesperson_id=charm.actor() or (charm.is_admin() and w.tracking_consent_at is not null and location_points.recorded_at>=w.tracking_consent_at)
 ))
);
revoke all on charm.workforce_calendar,charm.employee_location_preferences,charm.employee_work_sessions,charm.employee_location_settings from public,anon,authenticated;
grant select on charm.employee_location_preferences,charm.employee_work_sessions to authenticated;

create or replace function charm.workforce_scheduled_day(p_date date) returns boolean language sql stable security definer set search_path='' as $$
 select extract(isodow from p_date) between 1 and 6 and not exists(select 1 from charm.workforce_calendar c where c.work_date=p_date)
$$;
create or replace function charm.workforce_scheduled_end(p_date date) returns timestamptz language sql stable set search_path='' as $$
 select (p_date + case when extract(isodow from p_date)=6 then time '13:00' else time '17:00' end) at time zone 'Africa/Nairobi'
$$;
create or replace function charm.workforce_cutoff_reached(p_date date,p_now timestamptz default clock_timestamp()) returns boolean language sql stable set search_path='' as $$
 select p_now>=charm.workforce_scheduled_end(p_date)
$$;
-- Existing sales write RPCs use require_sales_writer, so this also enforces
-- the daily-route clock-in at the database boundary. start_workday uses actor().
create or replace function charm.require_sales_writer() returns bigint language plpgsql stable security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;d date:=(now() at time zone 'Africa/Nairobi')::date;
begin
 select u.role into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','salesperson') then raise exception 'forbidden';end if;
 if role_name='salesperson' and (not charm.workforce_scheduled_day(d) or clock_timestamp()>=charm.workforce_scheduled_end(d)
  or not exists(select 1 from charm.workdays w where w.salesperson_id=a and w.date=d and w.ended_at is null)) then raise exception 'workdayRequired';end if;
 return a;
end$$;
create or replace function charm.guard_sales_visit_workday() returns trigger language plpgsql security definer set search_path='' as $$
begin if charm.finance_role()='salesperson' then perform charm.require_sales_writer();end if;return new;end$$;
drop trigger if exists sales_visit_requires_workday on charm.visits;
create trigger sales_visit_requires_workday before insert or update on charm.visits for each row execute function charm.guard_sales_visit_workday();
revoke all on function charm.guard_sales_visit_workday() from public,anon,authenticated;

create or replace function charm.workforce_calendar_list(p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.is_admin() or charm.hr_operator()) then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>367 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(to_jsonb(c) order by c.work_date desc) from charm.workforce_calendar c where c.work_date between p_from and p_to),'[]'::jsonb);
end$$;
create or replace function charm.workforce_calendar_save(p_date date,p_kind text,p_title text) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();
begin
 if not (charm.is_admin() or charm.hr_operator()) then raise exception 'forbidden';end if;
 if p_date is null or p_kind not in ('public_holiday','national_off_day','company_off_day') or coalesce(length(trim(p_title)),0) not between 1 and 200 then raise exception 'invalid';end if;
 insert into charm.workforce_calendar(work_date,day_kind,title,created_by) values(p_date,p_kind,trim(p_title),a)
 on conflict(work_date) do update set day_kind=excluded.day_kind,title=excluded.title,created_by=a,created_at=now();
 perform charm.audit('workforceCalendarUpdated','workforce_calendar',to_char(p_date,'YYYYMMDD')::bigint,jsonb_build_object('kind',p_kind));
end$$;
create or replace function charm.workforce_calendar_delete(p_date date) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();
begin if not (charm.is_admin() or charm.hr_operator()) then raise exception 'forbidden';end if;delete from charm.workforce_calendar where work_date=p_date;perform charm.audit('workforceCalendarRemoved','workforce_calendar',to_char(p_date,'YYYYMMDD')::bigint);end$$;

create or replace function charm.employee_location_consent(p_granted boolean,p_version text default 'location-policy-2026-12') returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then raise exception 'forbidden';end if;
 if p_granted and (coalesce(length(trim(p_version)),0) not between 1 and 100) then raise exception 'invalid';end if;
 insert into charm.employee_location_preferences(user_id,consent_granted,consent_version,consent_granted_at,consent_withdrawn_at,updated_at)
 values(a,p_granted,case when p_granted then p_version end,case when p_granted then now() end,case when not p_granted then now() end,now())
 on conflict(user_id) do update set consent_granted=p_granted,consent_version=case when p_granted then p_version else employee_location_preferences.consent_version end,
 consent_granted_at=case when p_granted then now() else employee_location_preferences.consent_granted_at end,
 consent_withdrawn_at=case when p_granted then null else now() end,updated_at=now();
 if not p_granted then update charm.workdays set tracking_active=false,tracking_stopped_at=now() where salesperson_id=a and date=(now() at time zone 'Africa/Nairobi')::date and ended_at is null;end if;
 perform charm.audit(case when p_granted then 'locationConsentGranted' else 'locationConsentWithdrawn' end,'employee_location_preferences',a);
end$$;
create or replace function charm.employee_location_sharing(p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();w charm.workdays;
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then raise exception 'forbidden';end if;
 select * into w from charm.workdays where salesperson_id=a and date=(now() at time zone 'Africa/Nairobi')::date and ended_at is null for update;
 if not found then raise exception 'noActiveWorkday';end if;
 if p_enabled and (not exists(select 1 from charm.employee_location_preferences where user_id=a and consent_granted) or clock_timestamp()>=charm.workforce_scheduled_end(w.date)) then raise exception 'locationConsentRequired';end if;
 update charm.workdays set tracking_active=p_enabled,tracking_stopped_at=case when p_enabled then null else now() end,
 tracking_consent_at=case when p_enabled then coalesce(tracking_consent_at,now()) else tracking_consent_at end where id=w.id;
 perform charm.audit(case when p_enabled then 'locationSharingStarted' else 'locationSharingStopped' end,'workdays',w.id);
end$$;

-- A daily route is the salesperson's clock-in. Starting is permitted only on
-- scheduled days and between 08:00 and the exact local cutoff.
create or replace function charm.start_workday() returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); id bigint; w charm.workdays; d date:=(clock_timestamp() at time zone 'Africa/Nairobi')::date; now_local time:=(clock_timestamp() at time zone 'Africa/Nairobi')::time; cutoff timestamptz;
begin
 if not exists(select 1 from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' where u.id=a and u.active and u.role='salesperson') then raise exception 'forbidden';end if;
 perform 1 from charm.users where users.id=a for update;
 select * into w from charm.workdays where salesperson_id=a and date=d for update;
 if found then
  if w.ended_at is not null then raise exception 'alreadyReviewed';end if;id:=w.id;cutoff:=charm.workforce_scheduled_end(d);
 else
  if not charm.workforce_scheduled_day(d) then raise exception 'nonWorkingDay';end if;
  cutoff:=charm.workforce_scheduled_end(d);
  if now_local<time '08:00' or clock_timestamp()>=cutoff then raise exception 'outsideWorkingHours';end if;
  insert into charm.workdays(salesperson_id,date,started_at) values(a,d,clock_timestamp()) returning workdays.id into id;
 end if;
 insert into charm.employee_work_sessions(user_id,work_date,started_at,scheduled_end_at,source) values(a,d,coalesce(w.started_at,clock_timestamp()),cutoff,'sales_route')
 on conflict(user_id,work_date) do update set ended_at=null,scheduled_end_at=excluded.scheduled_end_at;
 insert into charm.hr_attendance_entries(employee_id,work_date,status,clock_in,notes,recorded_by,updated_at)
 select e.id,d,'present',(coalesce(w.started_at,clock_timestamp()) at time zone 'Africa/Nairobi')::time,'Started from daily route',a,now() from charm.payroll_employees e where e.source_user_id=a and e.status='active'
 on conflict(employee_id,work_date) do update set clock_in=excluded.clock_in,status='present',notes='Started from daily route',updated_at=now();
 -- Consent persists as a preference, but sharing must be started manually each day.
 update charm.workdays set tracking_active=false,tracking_stopped_at=null where workdays.id=id;
 perform charm.audit('workdayStarted','workdays',id);return id;
end$$;

create or replace function charm.end_workday(p_id bigint) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();
begin
 update charm.workdays set ended_at=least(clock_timestamp(),charm.workforce_scheduled_end(date)),tracking_active=false,tracking_stopped_at=now()
 where id=p_id and salesperson_id=a and ended_at is null;
 if not found then raise exception 'forbidden';end if;
 update charm.employee_work_sessions set ended_at=(select ended_at from charm.workdays where id=p_id) where user_id=a and work_date=(select date from charm.workdays where id=p_id);
 update charm.hr_attendance_entries set clock_out=((select ended_at from charm.workdays where id=p_id) at time zone 'Africa/Nairobi')::time,updated_at=now()
 where employee_id=(select e.id from charm.payroll_employees e where e.source_user_id=a and e.status='active' limit 1) and work_date=(select date from charm.workdays where id=p_id);
end$$;

create or replace function charm.location_batch(p_workday bigint,p_points jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); w charm.workdays; point jsonb; at timestamptz; key uuid; old bigint; id bigint; lat numeric; lng numeric; accuracy numeric; cfg charm.employee_location_settings; prev_lat numeric; prev_lng numeric;
begin
 select * into w from charm.workdays where workdays.id=p_workday for update;
 if not found or w.salesperson_id<>a then raise exception 'forbidden';end if;
 if not w.tracking_active or w.ended_at is not null or not exists(select 1 from charm.employee_location_preferences p where p.user_id=a and p.consent_granted) then raise exception 'locationConsentRequired';end if;
 if not exists(select 1 from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' where u.id=a and u.active and u.role='salesperson') then raise exception 'forbidden';end if;
 if not charm.workforce_scheduled_day(w.date) or clock_timestamp()>=charm.workforce_scheduled_end(w.date) then update charm.workdays set tracking_active=false,ended_at=coalesce(ended_at,charm.workforce_scheduled_end(w.date)) where id=p_workday;raise exception 'outsideWorkingHours';end if;
 select * into cfg from charm.employee_location_settings where id=true;
 if p_points is null or jsonb_typeof(p_points)<>'array' or jsonb_array_length(p_points) not between 1 and 20 then raise exception 'invalid';end if;
 for point in select value from jsonb_array_elements(p_points) loop
  key:=(point->>'submission_key')::uuid; at:=(point->>'recorded_at')::timestamptz;lat:=(point->>'latitude')::numeric;lng:=(point->>'longitude')::numeric;accuracy:=(point->>'accuracy_m')::numeric;
  if at is null or at<w.started_at or at>clock_timestamp()+interval '30 seconds' or at<clock_timestamp()-interval '5 minutes' or lat is null or lng is null or accuracy is null or lat not between -90 and 90 or lng not between -180 and 180 or accuracy not between 1 and cfg.maximum_accuracy_meters then raise exception 'invalidLocation';end if;
  if exists(select 1 from charm.location_points lp where lp.workday_id=p_workday and lp.recorded_at>clock_timestamp()-make_interval(secs=>cfg.update_interval_seconds) and lp.submission_key<>key) then continue;end if;
  select lp.latitude,lp.longitude into prev_lat,prev_lng from charm.location_points lp where lp.workday_id=p_workday order by lp.recorded_at desc limit 1;
  if found and cfg.minimum_distance_meters>0 and 6371000*2*asin(sqrt(power(sin(radians(lat-prev_lat)/2),2)+cos(radians(prev_lat))*cos(radians(lat))*power(sin(radians(lng-prev_lng)/2),2)))<cfg.minimum_distance_meters then continue;end if;
  old:=charm.claim(key,'location',jsonb_build_object('workday',p_workday,'point',point));
  if old is null then insert into charm.location_points(submission_key,workday_id,latitude,longitude,accuracy_m,recorded_at,received_at) values(key,p_workday,lat,lng,accuracy,at,now()) returning location_points.id into id;perform charm.finish(key,id);end if;
 end loop;
 return jsonb_array_length(p_points);
end$$;

-- Prior policy required an open customer visit for each route point. The route
-- RPC now verifies consent/workday directly, so remove that narrower trigger.
drop trigger if exists location_requires_active_visit on charm.location_points;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
  select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='charm' and tablename='location_points') then
  alter publication supabase_realtime add table charm.location_points;
 end if;
exception when others then raise notice 'Realtime publication update unavailable; enable charm.location_points in Supabase Realtime publication';end $$;

create or replace function charm.employee_clock_in() returns jsonb language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();d date:=(now() at time zone 'Africa/Nairobi')::date;cutoff timestamptz;pe bigint;existing charm.employee_work_sessions;
begin
 if not exists(select 1 from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' where u.id=a and u.active and u.role<>'admin') then raise exception 'forbidden';end if;
 if not charm.workforce_scheduled_day(d) or (now() at time zone 'Africa/Nairobi')::time<time '08:00' or now()>=charm.workforce_scheduled_end(d) then raise exception 'outsideWorkingHours';end if;
 cutoff:=charm.workforce_scheduled_end(d);select id into pe from charm.payroll_employees where source_user_id=a and status='active' limit 1;
 select * into existing from charm.employee_work_sessions where user_id=a and work_date=d;
 if found and existing.ended_at is not null then raise exception 'alreadyReviewed';end if;
 insert into charm.employee_work_sessions(user_id,work_date,started_at,scheduled_end_at,source) values(a,d,now(),cutoff,'employee_clock') on conflict(user_id,work_date) do nothing;
 select * into existing from charm.employee_work_sessions where user_id=a and work_date=d;
 if pe is not null then insert into charm.hr_attendance_entries(employee_id,work_date,status,clock_in,notes,recorded_by,updated_at)
  values(pe,d,'present',(existing.started_at at time zone 'Africa/Nairobi')::time,'System check-in',a,now()) on conflict(employee_id,work_date) do update set clock_in=excluded.clock_in,status='present',updated_at=now();end if;
 return jsonb_build_object('started_at',existing.started_at,'scheduled_end_at',existing.scheduled_end_at,'source',existing.source);
end$$;
create or replace function charm.employee_clock_out() returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();d date:=(now() at time zone 'Africa/Nairobi')::date;end_at timestamptz;pe bigint;
begin
 update charm.employee_work_sessions set ended_at=least(now(),scheduled_end_at) where user_id=a and work_date=d and ended_at is null returning ended_at into end_at;
 if end_at is null then raise exception 'noActiveWorkday';end if;
 select id into pe from charm.payroll_employees where source_user_id=a and status='active' limit 1;
 if pe is not null then update charm.hr_attendance_entries set clock_out=(end_at at time zone 'Africa/Nairobi')::time,updated_at=now() where employee_id=pe and work_date=d;end if;
end$$;
create or replace function charm.employee_workday_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a bigint:=charm.require_actor();d date:=(now() at time zone 'Africa/Nairobi')::date;r charm.employee_work_sessions;consent boolean:=false;scheduled boolean;current_local time:=(now() at time zone 'Africa/Nairobi')::time;
begin
 select * into r from charm.employee_work_sessions where user_id=a and work_date=d;select coalesce(p.consent_granted,false) into consent from charm.employee_location_preferences p where p.user_id=a;scheduled:=charm.workforce_scheduled_day(d);
 return jsonb_build_object('required',scheduled,'clockin_available',scheduled and current_local>=time '08:00' and now()<charm.workforce_scheduled_end(d),'workday_started',r.id is not null and r.ended_at is null,'started_at',r.started_at,'ended_at',r.ended_at,'scheduled_end_at',r.scheduled_end_at,'source',r.source,'location_consent',consent,'date',d);
end$$;
create or replace function charm.employee_location_settings_public() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if charm.actor() is null then raise exception 'unauthorized';end if;return (select jsonb_build_object('update_interval_seconds',update_interval_seconds,'minimum_distance_meters',minimum_distance_meters,'maximum_accuracy_meters',maximum_accuracy_meters) from charm.employee_location_settings where id=true);end$$;

create or replace function charm.hr_work_sessions_list(p_from date,p_to date,p_employee bigint default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>367 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'user_id',s.user_id,'employee_id',e.id,'employee_name',e.full_name,'staff_code',e.employee_number,'employment_type',e.employment_type,'work_date',s.work_date,'started_at',s.started_at,'ended_at',s.ended_at,'scheduled_end_at',s.scheduled_end_at,'source',s.source,'hours',round(extract(epoch from(least(coalesce(s.ended_at,case when now()>=s.scheduled_end_at then s.scheduled_end_at else now() end),s.scheduled_end_at)-s.started_at))/3600,2)) order by s.work_date desc,lower(e.full_name))
 from charm.employee_work_sessions s join charm.payroll_employees e on e.source_user_id=s.user_id where s.work_date between p_from and p_to and (p_employee is null or e.id=p_employee)),'[]'::jsonb);
end$$;
create or replace function charm.admin_live_sales_locations() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare stale_seconds integer;
begin
 if not charm.is_admin() then raise exception 'forbidden';end if;
 select greatest(180,s.update_interval_seconds*3) into stale_seconds from charm.employee_location_settings s where s.id=true;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',u.id,'name',u.name,'staff_code',u.staff_code,'employment_type',e.employment_type,'workday_id',w.id,'started_at',w.started_at,'ended_at',w.ended_at,'tracking_active',w.tracking_active,'latitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.latitude end,'longitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.longitude end,'accuracy_m',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.accuracy_m end,'recorded_at',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.recorded_at end,'status',case when charm.workforce_cutoff_reached(w.date) then 'stopped' when not coalesce(c.consent_granted,false) then 'not_sharing' when not w.tracking_active then 'stopped' when lp.recorded_at<now()-make_interval(secs=>stale_seconds) or lp.recorded_at is null then 'stale' else 'sharing' end) order by lower(u.name)) from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' join charm.workdays w on w.salesperson_id=u.id and w.date=(now() at time zone 'Africa/Nairobi')::date left join charm.employee_location_preferences c on c.user_id=u.id left join lateral(select p.* from charm.location_points p where p.workday_id=w.id and p.recorded_at>=w.tracking_consent_at order by p.recorded_at desc limit 1) lp on true where u.role='salesperson' and u.active and w.ended_at is null),'[]'::jsonb);
end$$;
create or replace function charm.admin_sales_tracking_people() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if not charm.is_admin() then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',u.id,'name',u.name,'staff_code',u.staff_code,'employment_type',e.employment_type) order by lower(u.name)) from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' where u.active and u.role='salesperson'),'[]'::jsonb);end$$;
create or replace function charm.admin_sales_location_history(p_date date,p_user bigint default null,p_limit integer default 500,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare retention integer;
begin
 if not charm.is_admin() then raise exception 'forbidden';end if;if p_date is null then raise exception 'invalid';end if;
 select retention_days into retention from charm.employee_location_settings where id=true;
 if p_date<(now() at time zone 'Africa/Nairobi')::date-retention then raise exception 'historyExpired';end if;
 if p_limit not between 1 and 1000 or p_offset<0 then raise exception 'invalid';end if;
 perform charm.audit('locationHistoryViewed','workdays',coalesce(p_user,0),jsonb_build_object('date',p_date));
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.recorded_at) from (select u.id as user_id,u.name,u.staff_code,e.employment_type,w.id as workday_id,w.started_at,w.ended_at,lp.latitude,lp.longitude,lp.accuracy_m,lp.recorded_at from charm.workdays w join charm.users u on u.id=w.salesperson_id join charm.payroll_employees e on e.source_user_id=u.id join charm.location_points lp on lp.workday_id=w.id where w.date=p_date and w.tracking_consent_at is not null and lp.recorded_at>=w.tracking_consent_at and (p_user is null or u.id=p_user) order by lp.recorded_at limit p_limit offset p_offset) q),'[]'::jsonb);
end$$;
create or replace function charm.employee_location_settings_get() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if not charm.is_admin() then raise exception 'forbidden';end if;return (select to_jsonb(s) from charm.employee_location_settings s where id=true);end$$;
create or replace function charm.employee_location_settings_save(p_retention integer,p_interval integer,p_distance integer,p_accuracy integer) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_admin();
begin if p_retention not between 7 and 365 or p_interval not between 30 and 600 or p_distance not between 0 and 1000 or p_accuracy not between 10 and 2000 then raise exception 'invalid';end if;
 update charm.employee_location_settings set retention_days=p_retention,update_interval_seconds=p_interval,minimum_distance_meters=p_distance,maximum_accuracy_meters=p_accuracy,updated_by=a,updated_at=now() where id=true;
 perform charm.audit('locationSettingsUpdated','employee_location_settings',1,jsonb_build_object('retention_days',p_retention,'update_interval_seconds',p_interval));end$$;

create or replace function charm.workforce_close_sessions() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 update charm.employee_work_sessions set ended_at=scheduled_end_at where ended_at is null and scheduled_end_at<=clock_timestamp();get diagnostics n=row_count;
 update charm.workdays set ended_at=charm.workforce_scheduled_end(date),tracking_active=false,tracking_stopped_at=coalesce(tracking_stopped_at,clock_timestamp()) where ended_at is null and charm.workforce_scheduled_end(date)<=clock_timestamp();
 update charm.hr_attendance_entries a set clock_out=(s.ended_at at time zone 'Africa/Nairobi')::time,updated_at=now() from charm.employee_work_sessions s join charm.payroll_employees e on e.source_user_id=s.user_id where a.employee_id=e.id and a.work_date=s.work_date and s.ended_at is not null and s.ended_at=s.scheduled_end_at and a.clock_out is null;
 return n;
end$$;
create or replace function charm.cleanup_employee_location_history() returns bigint language plpgsql security definer set search_path='' as $$
declare n bigint;retention integer;
begin select retention_days into retention from charm.employee_location_settings where id=true;delete from charm.location_points where recorded_at<now()-make_interval(days=>retention);get diagnostics n=row_count;return n;end$$;

revoke all on function charm.workforce_scheduled_day(date),charm.workforce_scheduled_end(date),charm.workforce_cutoff_reached(date,timestamptz),charm.employee_location_consent(boolean,text),charm.employee_location_sharing(boolean),charm.employee_clock_in(),charm.employee_clock_out(),charm.employee_workday_status(),charm.employee_location_settings_public(),charm.hr_work_sessions_list(date,date,bigint),charm.admin_live_sales_locations(),charm.admin_sales_tracking_people(),charm.admin_sales_location_history(date,bigint,integer,integer),charm.employee_location_settings_get(),charm.employee_location_settings_save(integer,integer,integer,integer),charm.workforce_calendar_list(date,date),charm.workforce_calendar_save(date,text,text),charm.workforce_calendar_delete(date) from public,anon;
grant execute on function charm.workforce_scheduled_day(date),charm.workforce_scheduled_end(date),charm.workforce_cutoff_reached(date,timestamptz),charm.employee_location_consent(boolean,text),charm.employee_location_sharing(boolean),charm.employee_clock_in(),charm.employee_clock_out(),charm.employee_workday_status(),charm.employee_location_settings_public(),charm.hr_work_sessions_list(date,date,bigint),charm.admin_live_sales_locations(),charm.admin_sales_tracking_people(),charm.admin_sales_location_history(date,bigint,integer,integer),charm.employee_location_settings_get(),charm.employee_location_settings_save(integer,integer,integer,integer),charm.workforce_calendar_list(date,date),charm.workforce_calendar_save(date,text,text),charm.workforce_calendar_delete(date) to authenticated;
revoke all on function charm.workforce_close_sessions(),charm.cleanup_employee_location_history() from public,anon,authenticated;

do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform cron.schedule('charm-workforce-session-close','* * * * *','select charm.workforce_close_sessions()');
  perform cron.schedule('charm-location-retention-cleanup','15 2 * * *','select charm.cleanup_employee_location_history()');
 end if;
exception when others then raise notice 'pg_cron scheduling unavailable; configure workforce_close_sessions and cleanup_employee_location_history in Supabase Cron';end $$;
notify pgrst,'reload schema';
commit;
