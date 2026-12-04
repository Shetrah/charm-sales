-- Durable, consent-scoped GPS sessions and historical playback.
-- Extends the existing workdays/location_points model; no parallel tracker.
begin;

create table if not exists charm.employee_location_sessions (
  id bigserial primary key,
  workday_id bigint not null references charm.workdays(id) on delete cascade,
  user_id bigint not null references charm.users(id),
  started_at timestamptz not null,
  ended_at timestamptz,
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  check(ended_at is null or ended_at >= started_at)
);
create index if not exists employee_location_sessions_user_start_idx
  on charm.employee_location_sessions(user_id, started_at desc, id desc);
create index if not exists employee_location_sessions_workday_idx
  on charm.employee_location_sessions(workday_id, started_at, id);
create unique index if not exists employee_location_sessions_one_open_per_workday
  on charm.employee_location_sessions(workday_id) where ended_at is null;
alter table charm.employee_location_sessions enable row level security;
revoke all on charm.employee_location_sessions from public,anon,authenticated;

create or replace function charm.has_location_permission(p_capability text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select (c.capabilities->>p_capability)::boolean from charm.user_capabilities c where c.user_id=charm.actor()),false)
 where p_capability in ('location_tracking.view_live','location_tracking.view_history','location_tracking.manage_settings')
$$;

alter table charm.location_points add column if not exists tracking_session_id bigint references charm.employee_location_sessions(id) on delete cascade;
alter table charm.location_points add column if not exists session_sequence bigint;

-- Backfill consented legacy points into a playback session for each workday.
insert into charm.employee_location_sessions(workday_id,user_id,started_at,ended_at,consent_at)
select w.id,w.salesperson_id,
       least(coalesce(min(p.recorded_at),w.tracking_consent_at),coalesce(w.tracking_consent_at,w.started_at)),
       case when w.tracking_active and w.ended_at is null then null
            else greatest(coalesce(max(p.recorded_at),w.tracking_consent_at),coalesce(w.tracking_stopped_at,w.ended_at,w.tracking_consent_at)) end,
       w.tracking_consent_at
from charm.workdays w
join charm.location_points p on p.workday_id=w.id and p.recorded_at>=w.tracking_consent_at
where w.tracking_consent_at is not null
  and not exists(select 1 from charm.employee_location_sessions old where old.workday_id=w.id)
group by w.id,w.salesperson_id,w.tracking_consent_at,w.tracking_active,w.ended_at,w.tracking_stopped_at,w.started_at
on conflict do nothing;

update charm.location_points p set tracking_session_id=s.id
from charm.employee_location_sessions s
where p.tracking_session_id is null and p.workday_id=s.workday_id and p.recorded_at>=s.consent_at
  and p.recorded_at>=s.started_at and (s.ended_at is null or p.recorded_at<=s.ended_at);

with numbered as (
  select id,row_number() over(partition by tracking_session_id order by recorded_at,id) as seq
  from charm.location_points where tracking_session_id is not null
)
update charm.location_points p set session_sequence=n.seq from numbered n where p.id=n.id and p.session_sequence is null;
create unique index if not exists location_points_session_sequence_idx
  on charm.location_points(tracking_session_id,session_sequence) where tracking_session_id is not null;
create index if not exists location_points_session_time_idx
  on charm.location_points(tracking_session_id,recorded_at,id) where tracking_session_id is not null;

create or replace function charm.employee_location_sharing(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); w charm.workdays; active_session bigint;
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then raise exception 'forbidden';end if;
 select * into w from charm.workdays where salesperson_id=a and date=(now() at time zone 'Africa/Nairobi')::date and ended_at is null for update;
 if not found then raise exception 'noActiveWorkday';end if;
 if p_enabled then
  if not exists(select 1 from charm.employee_location_preferences p where p.user_id=a and p.consent_granted)
     or not charm.workforce_scheduled_day(w.date) or clock_timestamp()>=charm.workforce_scheduled_end(w.date) then raise exception 'locationConsentRequired';end if;
  select id into active_session from charm.employee_location_sessions where workday_id=w.id and ended_at is null;
  if active_session is null then
   insert into charm.employee_location_sessions(workday_id,user_id,started_at,consent_at)
   select w.id,a,clock_timestamp(),greatest(clock_timestamp(),p.consent_granted_at)
   from charm.employee_location_preferences p where p.user_id=a and p.consent_granted
   returning id into active_session;
  end if;
 else
  update charm.employee_location_sessions set ended_at=greatest(started_at,clock_timestamp()) where workday_id=w.id and ended_at is null;
 end if;
 update charm.workdays set tracking_active=p_enabled,tracking_stopped_at=case when p_enabled then null else clock_timestamp() end,
   tracking_consent_at=case when p_enabled then coalesce(tracking_consent_at,clock_timestamp()) else tracking_consent_at end
 where id=w.id;
 perform charm.audit(case when p_enabled then 'locationSharingStarted' else 'locationSharingStopped' end,'workdays',w.id);
end$$;

create or replace function charm.location_batch(p_workday bigint,p_points jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor(); w charm.workdays; point jsonb; captured timestamptz; event_key uuid;
 lat numeric; lng numeric; accuracy numeric; cfg charm.employee_location_settings; s charm.employee_location_sessions;
 seq bigint;
begin
 select * into w from charm.workdays where id=p_workday for update;
 if not found or w.salesperson_id<>a then raise exception 'forbidden';end if;
 if not exists(select 1 from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active'
   where u.id=a and u.active and u.role='salesperson') then raise exception 'forbidden';end if;
 if not exists(select 1 from charm.employee_location_preferences p where p.user_id=a and p.consent_granted)
   or w.tracking_consent_at is null then raise exception 'locationConsentRequired';end if;
 select * into cfg from charm.employee_location_settings where id=true;
 if p_points is null or jsonb_typeof(p_points)<>'array' or jsonb_array_length(p_points) not between 1 and 20 then raise exception 'invalid';end if;
 for point in select value from jsonb_array_elements(p_points) loop
  event_key:=(point->>'submission_key')::uuid;
  captured:=(point->>'recorded_at')::timestamptz;
  lat:=(point->>'latitude')::numeric; lng:=(point->>'longitude')::numeric; accuracy:=(point->>'accuracy_m')::numeric;
  if event_key is null or captured is null or lat is null or lng is null or accuracy is null
     or lat not between -90 and 90 or lng not between -180 and 180
     or accuracy not between 1 and cfg.maximum_accuracy_meters
     or captured>clock_timestamp()+interval '30 seconds'
     or captured<clock_timestamp()-make_interval(days=>cfg.retention_days) then raise exception 'invalidLocation';end if;
  select * into s from charm.employee_location_sessions ls where ls.workday_id=w.id and ls.user_id=a
    and captured>=ls.started_at and (ls.ended_at is null or captured<=ls.ended_at)
    and captured>=ls.consent_at order by ls.started_at desc,ls.id desc limit 1 for update;
  if not found then raise exception 'locationConsentRequired';end if;
  if exists(select 1 from charm.location_points where submission_key=event_key) then continue;end if;
  select coalesce(max(session_sequence),0)+1 into seq from charm.location_points where tracking_session_id=s.id;
  insert into charm.location_points(submission_key,workday_id,latitude,longitude,accuracy_m,recorded_at,received_at,tracking_session_id,session_sequence)
  values(event_key,w.id,lat,lng,accuracy,captured,clock_timestamp(),s.id,seq)
  on conflict(submission_key) do nothing;
 end loop;
 return jsonb_array_length(p_points);
end$$;

create or replace function charm.employee_location_consent(p_granted boolean,p_version text default 'location-policy-2026-12') returns void
language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();
begin
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then raise exception 'forbidden';end if;
 if p_granted and coalesce(length(trim(p_version)),0) not between 1 and 100 then raise exception 'invalid';end if;
 insert into charm.employee_location_preferences(user_id,consent_granted,consent_version,consent_granted_at,consent_withdrawn_at,updated_at)
 values(a,p_granted,case when p_granted then p_version end,case when p_granted then now() end,case when not p_granted then now() end,now())
 on conflict(user_id) do update set consent_granted=p_granted,consent_version=case when p_granted then p_version else employee_location_preferences.consent_version end,
  consent_granted_at=case when p_granted then now() else employee_location_preferences.consent_granted_at end,
  consent_withdrawn_at=case when p_granted then null else now() end,updated_at=now();
 if not p_granted then
  update charm.employee_location_sessions set ended_at=greatest(started_at,clock_timestamp()) where user_id=a and ended_at is null;
  update charm.workdays set tracking_active=false,tracking_stopped_at=now() where salesperson_id=a and date=(now() at time zone 'Africa/Nairobi')::date and ended_at is null;
 end if;
 perform charm.audit(case when p_granted then 'locationConsentGranted' else 'locationConsentWithdrawn' end,'employee_location_preferences',a);
end$$;

create or replace function charm.end_workday(p_id bigint) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); end_at timestamptz;
begin
 end_at:=least(clock_timestamp(),(select charm.workforce_scheduled_end(date) from charm.workdays where id=p_id and salesperson_id=a));
 update charm.workdays set ended_at=end_at,tracking_active=false,tracking_stopped_at=coalesce(tracking_stopped_at,end_at)
 where id=p_id and salesperson_id=a and ended_at is null;
 if not found then raise exception 'forbidden';end if;
 update charm.employee_location_sessions set ended_at=greatest(started_at,end_at) where workday_id=p_id and ended_at is null;
 update charm.employee_work_sessions set ended_at=end_at where user_id=a and work_date=(select date from charm.workdays where id=p_id);
 update charm.hr_attendance_entries set clock_out=(end_at at time zone 'Africa/Nairobi')::time,updated_at=now()
 where employee_id=(select e.id from charm.payroll_employees e where e.source_user_id=a and e.status='active' limit 1)
   and work_date=(select date from charm.workdays where id=p_id);
end$$;

create or replace function charm.admin_sales_location_sessions(p_from date,p_to date,p_user bigint default null,p_search text default null,p_limit integer default 30,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare retention integer;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 or p_limit not between 1 and 50 or p_offset<0 or length(coalesce(p_search,''))>100 then raise exception 'invalid';end if;
 select retention_days into retention from charm.employee_location_settings where id=true;
 if p_from<(now() at time zone 'Africa/Nairobi')::date-retention then raise exception 'historyExpired';end if;
 perform charm.audit('locationHistoryViewed','employee_location_sessions',coalesce(p_user,0),jsonb_build_object('from',p_from,'to',p_to));
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.started_at desc,q.id desc) from (
  select s.id,s.workday_id,s.user_id,u.name,u.staff_code,u.photo_path,e.employment_type,w.date,s.started_at,s.ended_at,
   count(lp.id)::integer as point_count,min(lp.recorded_at) as first_recorded_at,max(lp.recorded_at) as last_recorded_at,
   (array_agg(lp.latitude order by lp.recorded_at,lp.id) filter(where lp.id is not null))[1] as first_latitude,
   (array_agg(lp.longitude order by lp.recorded_at,lp.id) filter(where lp.id is not null))[1] as first_longitude,
   (array_agg(lp.latitude order by lp.recorded_at desc,lp.id desc) filter(where lp.id is not null))[1] as last_latitude,
   (array_agg(lp.longitude order by lp.recorded_at desc,lp.id desc) filter(where lp.id is not null))[1] as last_longitude,
   max(lp.received_at) as last_synced_at,
   count(*) filter(where lp.gap_before)::integer as gap_count,
   count(*) filter(where lp.received_at-lp.recorded_at>interval '2 minutes')::integer as delayed_points
  from charm.employee_location_sessions s join charm.workdays w on w.id=s.workday_id
  join charm.users u on u.id=s.user_id join charm.payroll_employees e on e.source_user_id=u.id
  left join (select p.*,coalesce(p.recorded_at-lag(p.recorded_at) over(partition by p.tracking_session_id order by p.recorded_at,p.id)>interval '5 minutes',false) as gap_before
    from charm.location_points p where p.tracking_session_id is not null) lp on lp.tracking_session_id=s.id
  where w.date between p_from and p_to and u.role='salesperson' and (p_user is null or s.user_id=p_user)
   and (coalesce(trim(p_search),'')='' or u.name ilike '%'||trim(p_search)||'%' or coalesce(u.staff_code,'') ilike '%'||trim(p_search)||'%')
  group by s.id,s.workday_id,s.user_id,u.name,u.staff_code,u.photo_path,e.employment_type,w.date,s.started_at,s.ended_at
  order by s.started_at desc,s.id desc limit p_limit offset p_offset
 ) q),'[]'::jsonb);
end$$;

create or replace function charm.admin_sales_location_playback(p_session bigint,p_limit integer default 5000,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare retention integer; session_row charm.employee_location_sessions;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 if p_session is null or p_limit not between 1 and 5000 or p_offset<0 then raise exception 'invalid';end if;
 select * into session_row from charm.employee_location_sessions where id=p_session;
 if not found then raise exception 'sessionNotFound';end if;
 select retention_days into retention from charm.employee_location_settings where id=true;
 if session_row.started_at<(now()-make_interval(days=>retention)) then raise exception 'historyExpired';end if;
 perform charm.audit('locationPlaybackOpened','employee_location_sessions',session_row.id);
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.recorded_at,q.id) from (
  select p.id,p.session_sequence,p.latitude,p.longitude,p.accuracy_m,p.recorded_at,p.received_at,
   coalesce(p.recorded_at-lag(p.recorded_at) over(order by p.recorded_at,p.id)>interval '5 minutes',false) as gap_before
  from charm.location_points p where p.tracking_session_id=p_session
  order by p.recorded_at,p.id limit p_limit offset p_offset
 ) q),'[]'::jsonb);
end$$;

create or replace function charm.cleanup_employee_location_history() returns bigint language plpgsql security definer set search_path='' as $$
declare n bigint; retention integer;
begin
 select retention_days into retention from charm.employee_location_settings where id=true;
 delete from charm.location_points where recorded_at<now()-make_interval(days=>retention);get diagnostics n=row_count;
 delete from charm.employee_location_sessions s where s.started_at<now()-make_interval(days=>retention)
   and not exists(select 1 from charm.location_points p where p.tracking_session_id=s.id);
 return n;
end$$;

create or replace function charm.workforce_close_sessions() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 update charm.employee_work_sessions set ended_at=scheduled_end_at where ended_at is null and scheduled_end_at<=clock_timestamp();
 get diagnostics n=row_count;
 update charm.employee_location_sessions ls set ended_at=greatest(ls.started_at,charm.workforce_scheduled_end(w.date))
 from charm.workdays w where w.id=ls.workday_id and ls.ended_at is null and charm.workforce_scheduled_end(w.date)<=clock_timestamp();
 update charm.workdays set ended_at=charm.workforce_scheduled_end(date),tracking_active=false,tracking_stopped_at=coalesce(tracking_stopped_at,clock_timestamp())
  where ended_at is null and charm.workforce_scheduled_end(date)<=clock_timestamp();
 update charm.hr_attendance_entries a set clock_out=(s.ended_at at time zone 'Africa/Nairobi')::time,updated_at=now()
  from charm.employee_work_sessions s join charm.payroll_employees e on e.source_user_id=s.user_id
  where a.employee_id=e.id and a.work_date=s.work_date and s.ended_at is not null and s.ended_at=s.scheduled_end_at and a.clock_out is null;
 return n;
end$$;

-- Location history is more sensitive than general administrator navigation.
-- The administrator assigns these capabilities per account in Role Management.
create or replace function charm.set_user_capabilities(p_user_id bigint,p_capabilities jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare a bigint; allowed text[]:=array['submitOrders','approveOrders','reviewPayments','financeRequests','productionAccess','hrAccess','adminAccess','location_tracking.view_live','location_tracking.view_history','location_tracking.manage_settings']; caps jsonb;
begin
 a:=charm.require_admin();
 if p_user_id is null or p_capabilities is null or jsonb_typeof(p_capabilities)<>'object' then raise exception 'invalidCapabilities';end if;
 if exists(select 1 from jsonb_each(p_capabilities) e where e.key<>all(allowed) or jsonb_typeof(e.value)<>'boolean') then raise exception 'invalidCapabilities';end if;
 if p_user_id=a then
  if exists(select 1 from jsonb_each(p_capabilities) e where e.key not in ('location_tracking.view_live','location_tracking.view_history','location_tracking.manage_settings')) then raise exception 'selfPermissionChange';end if;
  caps:=coalesce((select c.capabilities from charm.user_capabilities c where c.user_id=a),'{}'::jsonb)||p_capabilities;
 else
  if not exists(select 1 from charm.users where id=p_user_id) then raise exception 'notFound';end if;
  caps:=p_capabilities;
 end if;
 insert into charm.user_capabilities(user_id,capabilities,updated_by,updated_at) values(p_user_id,caps,a,now())
 on conflict(user_id) do update set capabilities=excluded.capabilities,updated_by=a,updated_at=now();
 perform charm.audit('userCapabilitiesUpdated','users',p_user_id,jsonb_build_object('capabilities',p_capabilities));
end$$;

drop policy if exists point_scope on charm.location_points;
create policy point_scope on charm.location_points for select to authenticated using(
 exists(select 1 from charm.workdays w where w.id=workday_id and (
  w.salesperson_id=charm.actor() or (charm.is_admin() and w.tracking_consent_at is not null and location_points.recorded_at>=w.tracking_consent_at
   and (charm.has_location_permission('location_tracking.view_history') or (w.tracking_active and w.date=(now() at time zone 'Africa/Nairobi')::date and charm.has_location_permission('location_tracking.view_live'))))
 ))
);

create or replace function charm.admin_live_sales_locations() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare stale_seconds integer;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then raise exception 'forbidden';end if;
 select greatest(180,s.update_interval_seconds*3) into stale_seconds from charm.employee_location_settings s where s.id=true;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',u.id,'name',u.name,'staff_code',u.staff_code,'photo_path',u.photo_path,'territory',u.territory,'employment_type',e.employment_type,'workday_id',w.id,'started_at',w.started_at,'tracking_started_at',ls.started_at,'ended_at',w.ended_at,'tracking_active',w.tracking_active,'latitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.latitude end,'longitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.longitude end,'accuracy_m',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.accuracy_m end,'recorded_at',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.recorded_at end,'synced_at',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.received_at end,'status',case when charm.workforce_cutoff_reached(w.date) then 'stopped' when not coalesce(c.consent_granted,false) then 'not_sharing' when not w.tracking_active then 'stopped' when lp.recorded_at<now()-make_interval(secs=>stale_seconds) or lp.recorded_at is null then 'stale' else 'sharing' end) order by lower(u.name)) from charm.users u join charm.payroll_employees e on e.source_user_id=u.id and e.status='active' join charm.workdays w on w.salesperson_id=u.id and w.date=(now() at time zone 'Africa/Nairobi')::date left join charm.employee_location_preferences c on c.user_id=u.id left join lateral(select x.id,x.started_at from charm.employee_location_sessions x where x.workday_id=w.id and x.ended_at is null order by x.id desc limit 1) ls on true left join lateral(select p.* from charm.location_points p where p.tracking_session_id=ls.id order by p.recorded_at desc,p.id desc limit 1) lp on true where u.role='salesperson' and u.active and w.ended_at is null),'[]'::jsonb);
end$$;
create or replace function charm.admin_sales_tracking_people() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',u.id,'name',u.name,'staff_code',u.staff_code,'photo_path',u.photo_path,'territory',u.territory,'active',u.active,'employment_type',e.employment_type) order by u.active desc,lower(u.name)) from charm.users u join charm.payroll_employees e on e.source_user_id=u.id where u.role='salesperson'),'[]'::jsonb);
end$$;
create or replace function charm.admin_sales_location_history(p_date date,p_user bigint default null,p_limit integer default 500,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare retention integer;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 if p_date is null then raise exception 'invalid';end if;select retention_days into retention from charm.employee_location_settings where id=true;
 if p_date<(now() at time zone 'Africa/Nairobi')::date-retention then raise exception 'historyExpired';end if;
 if p_limit not between 1 and 1000 or p_offset<0 then raise exception 'invalid';end if;
 perform charm.audit('locationHistoryViewed','workdays',coalesce(p_user,0),jsonb_build_object('date',p_date));
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.recorded_at) from (select u.id as user_id,u.name,u.staff_code,e.employment_type,w.id as workday_id,w.started_at,w.ended_at,lp.latitude,lp.longitude,lp.accuracy_m,lp.recorded_at from charm.workdays w join charm.users u on u.id=w.salesperson_id join charm.payroll_employees e on e.source_user_id=u.id join charm.location_points lp on lp.workday_id=w.id where w.date=p_date and w.tracking_consent_at is not null and lp.recorded_at>=w.tracking_consent_at and (p_user is null or u.id=p_user) order by lp.recorded_at limit p_limit offset p_offset) q),'[]'::jsonb);
end$$;
create or replace function charm.employee_location_settings_get() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.is_admin() or not (charm.has_location_permission('location_tracking.view_history') or charm.has_location_permission('location_tracking.manage_settings')) then raise exception 'forbidden';end if;
 return (select to_jsonb(s) from charm.employee_location_settings s where id=true);
end$$;
create or replace function charm.employee_location_settings_public() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if charm.actor() is null then raise exception 'unauthorized';end if;
 return (select jsonb_build_object('retention_days',retention_days,'update_interval_seconds',update_interval_seconds,'minimum_distance_meters',minimum_distance_meters,'maximum_accuracy_meters',maximum_accuracy_meters) from charm.employee_location_settings where id=true);
end$$;
create or replace function charm.employee_location_settings_save(p_retention integer,p_interval integer,p_distance integer,p_accuracy integer) returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_admin();
begin
 if not charm.has_location_permission('location_tracking.manage_settings') then raise exception 'forbidden';end if;
 if p_retention not between 7 and 365 or p_interval not between 30 and 600 or p_distance not between 0 and 1000 or p_accuracy not between 10 and 2000 then raise exception 'invalid';end if;
 update charm.employee_location_settings set retention_days=p_retention,update_interval_seconds=p_interval,minimum_distance_meters=p_distance,maximum_accuracy_meters=p_accuracy,updated_by=a,updated_at=now() where id=true;
 perform charm.audit('locationSettingsUpdated','employee_location_settings',1,jsonb_build_object('retention_days',p_retention,'update_interval_seconds',p_interval));
end$$;

revoke all on function charm.admin_sales_location_sessions(date,date,bigint,text,integer,integer),charm.admin_sales_location_playback(bigint,integer,integer),charm.has_location_permission(text),charm.set_user_capabilities(bigint,jsonb) from public,anon;
grant execute on function charm.admin_sales_location_sessions(date,date,bigint,text,integer,integer),charm.admin_sales_location_playback(bigint,integer,integer),charm.has_location_permission(text),charm.set_user_capabilities(bigint,jsonb) to authenticated;
revoke all on function charm.employee_location_sharing(boolean),charm.location_batch(bigint,jsonb),charm.employee_location_consent(boolean,text),charm.end_workday(bigint) from public,anon;
grant execute on function charm.employee_location_sharing(boolean),charm.location_batch(bigint,jsonb),charm.employee_location_consent(boolean,text),charm.end_workday(bigint) to authenticated;
notify pgrst,'reload schema';
commit;
