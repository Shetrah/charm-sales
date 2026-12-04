-- Start consented GPS capture at workday check-in and expose visit stopovers
-- beside the persisted GPS track for administrators.
begin;

-- Administrators are the default audience for the admin location centre and
-- playback. Explicit capability assignment can still be used for other users.
insert into charm.user_capabilities(user_id,capabilities,updated_by,updated_at)
select u.id,coalesce(c.capabilities,'{}'::jsonb)||jsonb_build_object(
  'location_tracking.view_live',true,
  'location_tracking.view_history',true
),u.id,now()
from charm.users u left join charm.user_capabilities c on c.user_id=u.id
where u.role='admin'
on conflict(user_id) do update set
 capabilities=charm.user_capabilities.capabilities||excluded.capabilities,
 updated_by=excluded.updated_by,updated_at=now();

create or replace function charm.admin_sales_location_sessions(
 p_from date,p_to date,p_user bigint default null,p_search text default null,
 p_limit integer default 30,p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path='' as $$
declare retention integer;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 or p_limit not between 1 and 50 or p_offset<0 or length(coalesce(p_search,''))>100 then raise exception 'invalid';end if;
 select retention_days into retention from charm.employee_location_settings where id=true;
 if p_from<(now() at time zone 'Africa/Nairobi')::date-retention then raise exception 'historyExpired';end if;
 perform charm.audit('locationHistoryViewed','employee_location_sessions',coalesce(p_user,0),jsonb_build_object('from',p_from,'to',p_to));
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.started_at desc,q.id desc) from (
  select s.id,s.workday_id,s.user_id,u.name,u.staff_code,u.photo_path,e.employment_type,w.date,s.started_at,s.ended_at,
   count(distinct lp.id)::integer as point_count,min(lp.recorded_at) as first_recorded_at,max(lp.recorded_at) as last_recorded_at,
   (array_agg(lp.latitude order by lp.recorded_at,lp.id) filter(where lp.id is not null))[1] as first_latitude,
   (array_agg(lp.longitude order by lp.recorded_at,lp.id) filter(where lp.id is not null))[1] as first_longitude,
   (array_agg(lp.latitude order by lp.recorded_at desc,lp.id desc) filter(where lp.id is not null))[1] as last_latitude,
   (array_agg(lp.longitude order by lp.recorded_at desc,lp.id desc) filter(where lp.id is not null))[1] as last_longitude,
   max(lp.received_at) as last_synced_at,
   count(*) filter(where lp.gap_before)::integer as gap_count,
   count(*) filter(where lp.received_at-lp.recorded_at>interval '2 minutes')::integer as delayed_points,
   (select count(*)::integer from charm.visits v where v.salesperson_id=s.user_id
     and v.check_in_at>=s.started_at and v.check_in_at<=coalesce(s.ended_at,clock_timestamp())) as visit_count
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

create or replace function charm.admin_sales_location_session_visits(p_session bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s charm.employee_location_sessions;
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_history') then raise exception 'forbidden';end if;
 if p_session is null then raise exception 'invalid';end if;
 select * into s from charm.employee_location_sessions where id=p_session;
 if not found then raise exception 'sessionNotFound';end if;
 perform charm.audit('locationVisitStopsViewed','employee_location_sessions',s.id);
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',v.id,'user_id',v.salesperson_id,'client_id',v.client_id,'client_name',c.name,
  'latitude',v.latitude,'longitude',v.longitude,'accuracy_m',v.accuracy_m,
  'check_in_at',v.check_in_at,'check_out_at',v.check_out_at,'outcome',v.outcome
 ) order by v.check_in_at,v.id)
 from charm.visits v join charm.clients c on c.id=v.client_id
 where v.salesperson_id=s.user_id and v.check_in_at>=s.started_at
   and v.check_in_at<=coalesce(s.ended_at,clock_timestamp())),'[]'::jsonb);
end$$;

-- The read also writes an audit event, so this function must be VOLATILE
-- (the PostgreSQL default), not STABLE as in the first playback migration.
create or replace function charm.admin_sales_location_playback(p_session bigint,p_limit integer default 5000,p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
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

create or replace function charm.admin_sales_location_live_visits(p_date date default null,p_user bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare day date:=coalesce(p_date,(now() at time zone 'Africa/Nairobi')::date);
begin
 if not charm.is_admin() or not charm.has_location_permission('location_tracking.view_live') then raise exception 'forbidden';end if;
 if day<>(now() at time zone 'Africa/Nairobi')::date then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',v.id,'user_id',v.salesperson_id,'name',u.name,'staff_code',u.staff_code,
  'client_id',v.client_id,'client_name',c.name,'latitude',v.latitude,'longitude',v.longitude,
  'accuracy_m',v.accuracy_m,'check_in_at',v.check_in_at,'check_out_at',v.check_out_at,
  'outcome',v.outcome,'status',case when v.check_out_at is null then 'visiting' else 'completed' end
 ) order by v.check_in_at desc,v.id desc)
 from charm.visits v join charm.users u on u.id=v.salesperson_id join charm.clients c on c.id=v.client_id
 join charm.workdays w on w.salesperson_id=v.salesperson_id and w.date=day
 where v.check_in_at>=(day::timestamp at time zone 'Africa/Nairobi')
   and v.check_in_at<((day+1)::timestamp at time zone 'Africa/Nairobi')
   and (p_user is null or v.salesperson_id=p_user)
   and exists(select 1 from charm.employee_location_sessions s where s.workday_id=w.id
     and s.user_id=v.salesperson_id and v.check_in_at>=s.started_at
     and v.check_in_at<=coalesce(s.ended_at,clock_timestamp()))
 ),'[]'::jsonb);
end$$;

revoke all on function charm.admin_sales_location_session_visits(bigint),charm.admin_sales_location_live_visits(date,bigint) from public,anon;
grant execute on function charm.admin_sales_location_session_visits(bigint),charm.admin_sales_location_live_visits(date,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
