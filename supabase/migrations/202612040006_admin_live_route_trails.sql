-- Provide consented GPS paths for the admin live map, not only the last fix.
begin;

-- Location sharing is attached to an active salesperson account. HR may link
-- the payroll employee record later without blocking GPS capture.
create or replace function charm.location_batch(p_workday bigint,p_points jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare
 a bigint:=charm.require_actor(); w charm.workdays; point jsonb; captured timestamptz;
 event_key uuid; lat numeric; lng numeric; accuracy numeric;
 cfg charm.employee_location_settings; s charm.employee_location_sessions; seq bigint;
begin
 select * into w from charm.workdays where workdays.id=p_workday for update;
 if not found or w.salesperson_id<>a then raise exception 'forbidden';end if;
 if not exists(select 1 from charm.users u where u.id=a and u.active and u.role='salesperson') then raise exception 'forbidden';end if;
 if not w.tracking_active or w.ended_at is not null then raise exception 'locationConsentRequired';end if;
 if not exists(select 1 from charm.employee_location_preferences p where p.user_id=a and p.consent_granted)
   or w.tracking_consent_at is null then raise exception 'locationConsentRequired';end if;
 if not charm.workforce_scheduled_day(w.date) or clock_timestamp()>=charm.workforce_scheduled_end(w.date) then
  update charm.workdays set tracking_active=false,ended_at=coalesce(ended_at,charm.workforce_scheduled_end(w.date)) where workdays.id=p_workday;
  raise exception 'outsideWorkingHours';
 end if;
 select * into cfg from charm.employee_location_settings where id=true;
 if p_points is null or jsonb_typeof(p_points)<>'array' or jsonb_array_length(p_points) not between 1 and 20 then raise exception 'invalid';end if;
 for point in select value from jsonb_array_elements(p_points) loop
  event_key:=(point->>'submission_key')::uuid;
  captured:=(point->>'recorded_at')::timestamptz;
  lat:=(point->>'latitude')::numeric;lng:=(point->>'longitude')::numeric;accuracy:=(point->>'accuracy_m')::numeric;
  if event_key is null or captured is null or lat is null or lng is null or accuracy is null
    or lat not between -90 and 90 or lng not between -180 and 180
    or accuracy not between 1 and cfg.maximum_accuracy_meters
    or captured>clock_timestamp()+interval '30 seconds'
    or captured<clock_timestamp()-make_interval(days=>cfg.retention_days) then raise exception 'invalidLocation';end if;
  select * into s from charm.employee_location_sessions ls where ls.workday_id=w.id and ls.user_id=a
    and captured>=ls.started_at and (ls.ended_at is null or captured<=ls.ended_at)
    and captured>=ls.consent_at order by ls.started_at desc,ls.id desc limit 1 for update;
  if not found then raise exception 'locationConsentRequired';end if;
  if exists(select 1 from charm.location_points lp where lp.submission_key=event_key) then continue;end if;
  select coalesce(max(lp.session_sequence),0)+1 into seq from charm.location_points lp where lp.tracking_session_id=s.id;
  insert into charm.location_points(submission_key,workday_id,latitude,longitude,accuracy_m,recorded_at,received_at,tracking_session_id,session_sequence)
  values(event_key,w.id,lat,lng,accuracy,captured,clock_timestamp(),s.id,seq)
  on conflict(submission_key) do nothing;
 end loop;
 return jsonb_array_length(p_points);
end$$;

-- Keep live sessions visible even if HR has not linked the payroll row yet.
create or replace function charm.admin_live_sales_locations() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare stale_seconds integer;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then raise exception 'forbidden';end if;
 select greatest(180,s.update_interval_seconds*3) into stale_seconds from charm.employee_location_settings s where s.id=true;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'user_id',u.id,'name',u.name,'staff_code',u.staff_code,'photo_path',u.photo_path,
  'territory',u.territory,'employment_type',e.employment_type,'workday_id',w.id,
  'started_at',w.started_at,'tracking_started_at',ls.started_at,'ended_at',w.ended_at,
  'tracking_active',w.tracking_active,
  'latitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.latitude end,
  'longitude',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.longitude end,
  'accuracy_m',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.accuracy_m end,
  'recorded_at',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.recorded_at end,
  'synced_at',case when w.tracking_active and c.consent_granted and not charm.workforce_cutoff_reached(w.date) then lp.received_at end,
  'status',case when charm.workforce_cutoff_reached(w.date) then 'stopped'
   when not coalesce(c.consent_granted,false) then 'not_sharing' when not w.tracking_active then 'stopped'
   when lp.recorded_at<now()-make_interval(secs=>stale_seconds) or lp.recorded_at is null then 'stale' else 'sharing' end
 ) order by lower(u.name))
 from charm.users u left join charm.payroll_employees e on e.source_user_id=u.id and e.status='active'
 join charm.workdays w on w.salesperson_id=u.id and w.date=(now() at time zone 'Africa/Nairobi')::date
 left join charm.employee_location_preferences c on c.user_id=u.id
 left join lateral(select x.id,x.started_at from charm.employee_location_sessions x
  where x.workday_id=w.id and x.user_id=u.id and x.ended_at is null
  order by x.started_at desc,x.id desc limit 1) ls on true
 left join lateral(select p.* from charm.location_points p where p.tracking_session_id=ls.id
  order by p.recorded_at desc,p.id desc limit 1) lp on true
 where u.role='salesperson' and u.active and w.ended_at is null),'[]'::jsonb);
end$$;

create or replace function charm.admin_live_sales_location_trails()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then
  raise exception 'forbidden';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'user_id',u.id,'name',u.name,'workday_id',w.id,
   'points',coalesce(track.points,'[]'::jsonb)
  ) order by lower(u.name))
  from charm.users u
  left join charm.payroll_employees e on e.source_user_id=u.id and e.status='active'
  join charm.workdays w on w.salesperson_id=u.id
   and w.date=(now() at time zone 'Africa/Nairobi')::date and w.ended_at is null
  join charm.employee_location_preferences pref on pref.user_id=u.id and pref.consent_granted
  join lateral(select s.id from charm.employee_location_sessions s
   where s.workday_id=w.id and s.user_id=u.id and s.ended_at is null
   order by s.started_at desc,s.id desc limit 1) live_session on true
  left join lateral(
   select jsonb_agg(jsonb_build_object(
    'latitude',p.latitude,'longitude',p.longitude,'recorded_at',p.recorded_at,
    'accuracy_m',p.accuracy_m
   ) order by p.recorded_at,p.id) as points
   from charm.location_points p
   where p.tracking_session_id=live_session.id
     and p.recorded_at>=now()-interval '12 hours'
  ) track on true
  where u.role='salesperson' and u.active and w.tracking_active
    and not charm.workforce_cutoff_reached(w.date)
 ),'[]'::jsonb);
end$$;

revoke all on function charm.admin_live_sales_location_trails() from public,anon;
grant execute on function charm.admin_live_sales_location_trails() to authenticated;
notify pgrst,'reload schema';
commit;
