begin;

-- Structured opportunities and follow-ups remain anchored to their source
-- visit, so the visit report is entered once and can be traced from admin views.
create table if not exists charm.sales_opportunities (
  id bigserial primary key,
  visit_id bigint not null unique references charm.visits(id) on delete cascade,
  client_id bigint not null references charm.clients(id),
  salesperson_id bigint not null references charm.users(id),
  title text not null check(length(trim(title)) between 1 and 5000),
  stage text not null default 'prospect' check(stage in ('prospect','qualified','quoted','negotiation','won','lost')),
  estimated_value numeric(14,2) check(estimated_value is null or estimated_value>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sales_opportunities_owner_stage on charm.sales_opportunities(salesperson_id,stage,updated_at desc);
alter table charm.sales_opportunities enable row level security;
grant select on charm.sales_opportunities to authenticated;
create policy sales_opportunities_read on charm.sales_opportunities for select to authenticated
  using(charm.is_admin() or salesperson_id=charm.actor());
revoke all on charm.sales_opportunities from public,anon;

create table if not exists charm.sales_followups (
  id bigserial primary key,
  visit_id bigint not null unique references charm.visits(id) on delete cascade,
  client_id bigint not null references charm.clients(id),
  salesperson_id bigint not null references charm.users(id),
  assigned_to bigint not null references charm.users(id),
  action text not null check(length(trim(action)) between 1 and 5000),
  due_on date not null,
  status text not null default 'open' check(status in ('open','done','cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sales_followups_assignee_due on charm.sales_followups(assigned_to,status,due_on);
alter table charm.sales_followups enable row level security;
grant select on charm.sales_followups to authenticated;
create policy sales_followups_read on charm.sales_followups for select to authenticated
  using(charm.is_admin() or salesperson_id=charm.actor() or assigned_to=charm.actor());
revoke all on charm.sales_followups from public,anon;

create or replace function charm.submit_visit_report(p_key uuid,p_id bigint,p_discussion text,p_outcome text,p_feedback text,p_opportunities text,p_next text,p_follow_up date,p_owner bigint default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); v charm.visits; old bigint; opportunity_text text; followup_text text;
begin
 if not exists(select 1 from charm.users u where u.id=a and u.role='salesperson' and u.active) then raise exception 'forbidden'; end if;
 if coalesce(length(trim(p_discussion)),0) not between 1 and 10000 or coalesce(length(trim(p_feedback)),0) not between 1 and 5000 or coalesce(length(trim(p_opportunities)),0)>5000 or coalesce(length(trim(p_next)),0)>5000 or p_outcome not in ('order','follow-up','no-sale','payment-follow-up') then raise exception 'reportIncomplete'; end if;
 if (nullif(trim(p_opportunities),'') is not null or nullif(trim(p_next),'') is not null) and (p_follow_up is null or p_follow_up<(now() at time zone 'Africa/Nairobi')::date) then raise exception 'followUpDateRequired'; end if;
 select * into v from charm.visits where id=p_id for update;
 if not found or v.salesperson_id<>a then raise exception 'forbidden'; end if;
 if p_owner is not null and not exists(select 1 from charm.users u where u.id=p_owner and u.active and (u.role='salesperson' or u.role='admin')) then raise exception 'invalid'; end if;
 old:=charm.claim(p_key,'visit_report',jsonb_build_array(p_id,p_discussion,p_outcome,p_feedback,p_opportunities,p_next,p_follow_up,p_owner)); if old is not null then return; end if;
 if v.check_out_at is not null or v.report_submitted_at is not null then raise exception 'visitAlreadyClosed'; end if;
 opportunity_text:=nullif(trim(p_opportunities),''); followup_text:=nullif(trim(p_next),'');
 update charm.visits set discussion=trim(p_discussion),outcome=p_outcome,client_feedback=trim(p_feedback),sales_opportunities=opportunity_text,notes=trim(p_discussion),next_action=followup_text,follow_up_date=p_follow_up,follow_up_owner=coalesce(p_owner,a),report_submitted_at=clock_timestamp(),check_out_at=clock_timestamp(),updated_at=now() where id=p_id;
 if opportunity_text is not null then
  insert into charm.sales_opportunities(visit_id,client_id,salesperson_id,title)
  values(v.id,v.client_id,v.salesperson_id,opportunity_text)
  on conflict(visit_id) do update set title=excluded.title,updated_at=now();
 else
  delete from charm.sales_opportunities where visit_id=v.id;
 end if;
 if followup_text is not null and p_follow_up is not null then
  insert into charm.sales_followups(visit_id,client_id,salesperson_id,assigned_to,action,due_on)
  values(v.id,v.client_id,v.salesperson_id,coalesce(p_owner,a),followup_text,p_follow_up)
  on conflict(visit_id) do update set assigned_to=excluded.assigned_to,action=excluded.action,due_on=excluded.due_on,updated_at=now();
 else
  delete from charm.sales_followups where visit_id=v.id;
 end if;
 perform charm.finish(p_key,p_id); perform charm.audit('reportSubmitted','visits',p_id);
 perform charm.audit('checkedOut','visits',p_id);
end $$;
revoke all on function charm.submit_visit_report(uuid,bigint,text,text,text,text,text,date,bigint) from public,anon,authenticated;
grant execute on function charm.submit_visit_report(uuid,bigint,text,text,text,text,text,date,bigint) to authenticated;

notify pgrst,'reload schema';
commit;
