-- Keep today's consented route visible after checkout while stopping updates.
begin;

create or replace function charm.admin_live_sales_locations() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare stale_seconds integer; today date:=(now() at time zone 'Africa/Nairobi')::date;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then raise exception 'forbidden';end if;
 select greatest(180,s.update_interval_seconds*3) into stale_seconds
 from charm.employee_location_settings s where s.id=true;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'user_id',u.id,'name',u.name,'staff_code',u.staff_code,'photo_path',u.photo_path,
   'territory',u.territory,'employment_type',e.employment_type,'workday_id',w.id,
   'started_at',w.started_at,'ended_at',w.ended_at,'tracking_active',w.tracking_active,
   'tracking_started_at',sessions.started_at,
   'latitude',case when pref.consent_granted then last_point.latitude end,
   'longitude',case when pref.consent_granted then last_point.longitude end,
   'accuracy_m',case when pref.consent_granted then last_point.accuracy_m end,
   'recorded_at',case when pref.consent_granted then last_point.recorded_at end,
   'synced_at',case when pref.consent_granted then last_point.received_at end,
   'status',case when w.ended_at is not null or charm.workforce_cutoff_reached(w.date) then 'stopped'
    when not coalesce(pref.consent_granted,false) then 'not_sharing'
    when not w.tracking_active then 'stopped'
    when last_point.recorded_at is null or last_point.recorded_at<now()-make_interval(secs=>stale_seconds) then 'stale'
    else 'sharing' end
  ) order by lower(u.name))
  from charm.users u
  left join charm.payroll_employees e on e.source_user_id=u.id and e.status='active'
  join charm.workdays w on w.salesperson_id=u.id and w.date=today
  left join charm.employee_location_preferences pref on pref.user_id=u.id
  left join lateral(
   select min(s.started_at) as started_at from charm.employee_location_sessions s
   where s.workday_id=w.id and s.user_id=u.id
  ) sessions on true
  left join lateral(
   select p.latitude,p.longitude,p.accuracy_m,p.recorded_at,p.received_at
   from charm.location_points p
   join charm.employee_location_sessions s on s.id=p.tracking_session_id
   where s.workday_id=w.id and s.user_id=u.id
   order by p.recorded_at desc,p.id desc limit 1
  ) last_point on true
  where u.role='salesperson' and u.active
 ),'[]'::jsonb);
end$$;

create or replace function charm.admin_live_sales_location_trails() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'Africa/Nairobi')::date;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then raise exception 'forbidden';end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'user_id',u.id,'name',u.name,'workday_id',w.id,
   'points',coalesce(track.points,'[]'::jsonb)
  ) order by lower(u.name))
  from charm.users u
  join charm.workdays w on w.salesperson_id=u.id and w.date=today
  join charm.employee_location_preferences pref on pref.user_id=u.id and pref.consent_granted
  left join lateral(
   select jsonb_agg(jsonb_build_object(
    'latitude',p.latitude,'longitude',p.longitude,'recorded_at',p.recorded_at,
    'accuracy_m',p.accuracy_m
   ) order by p.recorded_at,p.id) as points
   from charm.employee_location_sessions s
   join charm.location_points p on p.tracking_session_id=s.id
   where s.workday_id=w.id and s.user_id=u.id
     and p.recorded_at>=s.started_at
     and (s.ended_at is null or p.recorded_at<=s.ended_at)
     and p.recorded_at<=coalesce(w.ended_at,clock_timestamp())
     and p.recorded_at>=now()-interval '12 hours'
  ) track on true
  where u.role='salesperson' and u.active
 ),'[]'::jsonb);
end$$;

revoke all on function charm.admin_live_sales_locations(),charm.admin_live_sales_location_trails() from public,anon;
grant execute on function charm.admin_live_sales_locations(),charm.admin_live_sales_location_trails() to authenticated;
notify pgrst,'reload schema';
commit;
