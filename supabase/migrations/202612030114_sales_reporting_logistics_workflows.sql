-- Persist salesperson visit summaries for Admin reporting and route sample/return handling to Logistics.
begin;

create table if not exists charm.daily_visit_reports(
 id bigserial primary key,
 salesperson_id bigint not null references charm.users(id),
 report_date date not null,
 language text not null check(language in ('en','zh')),
 summary text not null check(length(trim(summary)) between 1 and 12000),
 source text not null check(source in ('ai','deterministic')),
 visit_ids bigint[] not null default '{}',
 metrics jsonb not null default '{}'::jsonb,
 generated_at timestamptz not null default now(),
 unique(salesperson_id,report_date)
);
create index if not exists daily_visit_reports_date_idx on charm.daily_visit_reports(report_date desc,salesperson_id);
alter table charm.daily_visit_reports enable row level security;
create policy daily_visit_reports_read on charm.daily_visit_reports for select to authenticated using(charm.is_admin() or salesperson_id=charm.actor());
revoke all on charm.daily_visit_reports from public,anon;
grant select on charm.daily_visit_reports to authenticated;
create or replace function charm.submit_daily_visit_report(p_date date,p_language text,p_summary text,p_source text,p_visit_ids bigint[],p_metrics jsonb default '{}')
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();rid bigint;valid_count integer;unique_count integer;
begin
 if p_language not in ('en','zh') or p_source not in ('ai','deterministic') or length(trim(coalesce(p_summary,''))) not between 1 and 12000 then raise exception 'invalid';end if;
 if not exists(select 1 from charm.users where id=a and active and role='salesperson') then raise exception 'forbidden';end if;
 if coalesce(cardinality(p_visit_ids),0)=0 then raise exception 'visitsRequired';end if;
 select count(distinct v.id),count(distinct v.id) into valid_count,unique_count from charm.visits v
 where v.id=any(p_visit_ids) and v.salesperson_id=a and v.report_submitted_at is not null
 and (v.check_in_at at time zone 'Africa/Nairobi')::date=p_date;
 if valid_count<>cardinality(p_visit_ids) or unique_count<>cardinality(p_visit_ids) then raise exception 'invalidVisits';end if;
 insert into charm.daily_visit_reports(salesperson_id,report_date,language,summary,source,visit_ids,metrics,generated_at)
 values(a,p_date,p_language,trim(p_summary),p_source,p_visit_ids,coalesce(p_metrics,'{}'),now())
 on conflict(salesperson_id,report_date) do update set language=excluded.language,summary=excluded.summary,source=excluded.source,visit_ids=excluded.visit_ids,metrics=excluded.metrics,generated_at=now()
 returning id into rid;
 return rid;
end$$;
revoke all on function charm.submit_daily_visit_report(date,text,text,text,bigint[],jsonb) from public,anon;
grant execute on function charm.submit_daily_visit_report(date,text,text,text,bigint[],jsonb) to authenticated;

-- Let Logistics read and manage the sales fulfilment queues and operating stock.
create policy sales_stock_logistics_insert on charm.sales_finished_stock for insert to authenticated with check(charm.logistics_desk() and created_by=charm.actor());
drop policy if exists sales_sample_admin_update on charm.sales_sample_requests;
create policy sales_sample_logistics_read on charm.sales_sample_requests for select to authenticated using(charm.logistics_desk());
drop policy if exists sales_return_admin_update on charm.sales_returns;
create policy sales_return_logistics_read on charm.sales_returns for select to authenticated using(charm.logistics_desk());

alter table charm.sales_returns add column if not exists evidence_path text;
alter table charm.sales_returns add column if not exists logistics_status text not null default 'awaiting_receipt' check(logistics_status in ('awaiting_receipt','received','replacement_prepared','closed','rejected'));
alter table charm.sales_returns add column if not exists logistics_notes text not null default '';
alter table charm.sales_returns add column if not exists replacement_reference text;
alter table charm.sales_returns add column if not exists logistics_received_by bigint references charm.users(id);
alter table charm.sales_returns add column if not exists logistics_received_at timestamptz;
alter table charm.sales_sample_requests add column if not exists released_by bigint references charm.users(id);

create or replace function charm.sales_return_file_access(p_path text,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare rid bigint;owner_id bigint;
begin
 if charm.actor() is null or split_part(p_path,'/',1)<>'returns' or split_part(p_path,'/',2)!~'^\d+$' or p_path!~'^returns/[0-9]+/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$' then return false;end if;
 rid:=split_part(p_path,'/',2)::bigint;
 select submitted_by into owner_id from charm.sales_returns where id=rid;
 if owner_id is null then return false;end if;
 return case when p_write then owner_id=charm.actor() else owner_id=charm.actor() or charm.logistics_desk() end;
end$$;
drop policy if exists charm_files_read on storage.objects;
create policy charm_files_read on storage.objects for select to authenticated using(bucket_id='charm-private' and (charm.file_access(name) or charm.production_sds_access(name,false) or charm.sales_return_file_access(name,false) or (charm.finance_reader() and split_part(name,'/',1)='payments' and split_part(name,'/',2) ~ '^\d+$' and exists(select 1 from charm.payments where id=split_part(name,'/',2)::bigint))));
drop policy if exists charm_files_insert on storage.objects;
create policy charm_files_insert on storage.objects for insert to authenticated with check(bucket_id='charm-private' and (charm.file_access(name,true) or charm.production_sds_access(name,true) or charm.sales_return_file_access(name,true)));

create or replace function charm.sales_return_attach_evidence(p_id bigint,p_path text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from charm.sales_returns where id=p_id and submitted_by=charm.require_actor() and status='submitted') then raise exception 'forbidden';end if;
 if not charm.sales_return_file_access(p_path,true) or split_part(p_path,'/',2)::bigint<>p_id or not exists(select 1 from storage.objects where bucket_id='charm-private' and name=p_path) then raise exception 'mediaUploadRequired';end if;
 update charm.sales_returns set evidence_path=p_path,updated_at=now() where id=p_id;
end$$;
revoke all on function charm.sales_return_file_access(text,boolean) from public,anon;
grant execute on function charm.sales_return_file_access(text,boolean) to authenticated;
revoke all on function charm.sales_return_attach_evidence(bigint,text) from public,anon;
grant execute on function charm.sales_return_attach_evidence(bigint,text) to authenticated;

create or replace function charm.logistics_sample_decide(p_id bigint,p_status text,p_feedback text default '')
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();s charm.sales_sample_requests;
begin
 if not charm.logistics_desk() then raise exception 'forbidden';end if;
 select * into s from charm.sales_sample_requests where id=p_id for update;
 if not found then raise exception 'notFound';end if;
 if not ((s.status='requested' and p_status in ('approved','rejected')) or (s.status='approved' and p_status in ('sent','rejected')) or (s.status='sent' and p_status in ('feedback_received','closed'))) then raise exception 'invalidTransition';end if;
 update charm.sales_sample_requests set status=p_status,feedback=coalesce(p_feedback,''),reviewed_by=a,released_by=case when p_status='sent' then a else released_by end,sent_at=case when p_status='sent' then now() else sent_at end,updated_at=now() where id=p_id;
 perform charm.audit('logistics_sample_'||p_status,'sales_sample_requests',p_id,jsonb_build_object('feedback',p_feedback));
end$$;
revoke all on function charm.logistics_sample_decide(bigint,text,text) from public,anon;
grant execute on function charm.logistics_sample_decide(bigint,text,text) to authenticated;

create or replace function charm.logistics_return_update(p_id bigint,p_status text,p_notes text default '',p_replacement_reference text default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();r charm.sales_returns;
begin
 if not charm.logistics_desk() then raise exception 'forbidden';end if;
 select * into r from charm.sales_returns where id=p_id for update;
 if not found then raise exception 'notFound';end if;
 if not ((r.logistics_status='awaiting_receipt' and p_status in ('received','rejected')) or (r.logistics_status='received' and p_status in ('replacement_prepared','rejected')) or (r.logistics_status='replacement_prepared' and p_status='closed')) then raise exception 'invalidTransition';end if;
 if p_status='replacement_prepared' and coalesce(length(trim(p_replacement_reference)),0)<2 then raise exception 'replacementReferenceRequired';end if;
 update charm.sales_returns set logistics_status=p_status,logistics_notes=coalesce(p_notes,''),replacement_reference=case when p_status='replacement_prepared' then trim(p_replacement_reference) else replacement_reference end,logistics_received_by=case when p_status='received' then a else logistics_received_by end,logistics_received_at=case when p_status='received' then now() else logistics_received_at end,updated_at=now() where id=p_id;
 perform charm.audit('logistics_return_'||p_status,'sales_returns',p_id,jsonb_build_object('notes',p_notes,'replacement_reference',p_replacement_reference));
end$$;
revoke all on function charm.logistics_return_update(bigint,text,text,text) from public,anon;
grant execute on function charm.logistics_return_update(bigint,text,text,text) to authenticated;

-- Persist promotional units and the charged quantity on order lines. Invoice
-- totals already use line_total, so active offers flow through to invoices.
alter table charm.order_items add column if not exists paid_quantity integer;
alter table charm.order_items add column if not exists promotion_name text;
alter table charm.order_items add column if not exists promotional_free_quantity integer not null default 0;
update charm.order_items set paid_quantity=quantity where paid_quantity is null;
create or replace function charm.save_order_draft(p_key uuid,p_id bigint,p_client bigint,p_due date,p_items jsonb,p_customer_type text)
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_sales_writer(); c charm.clients; p charm.products; item jsonb; v_id bigint; old bigint; qty integer; price numeric; raw_price text; v_total numeric:=0; locked boolean:=false; free_qty integer; promo text; segment text; offer record; units integer;
begin
 if p_id is null then old:=charm.claim(p_key,'order_draft',jsonb_build_object('client',p_client,'due',p_due,'items',p_items,'customer_type',p_customer_type));if old is not null then return old;end if;end if;
 if p_customer_type not in ('wholesaler','retailer') or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'invalid';end if;
 select * into c from charm.clients where clients.id=p_client for share;if not found or not charm.can_access(c.salesperson_id) then raise exception 'forbidden';end if;segment:=c.customer_segment;
 if p_id is not null then select contract_status='submitted' into locked from charm.orders where orders.id=p_id and charm.can_access(orders.salesperson_id);if locked then raise exception 'contractLocked';end if;end if;
 for item in select value from jsonb_array_elements(p_items) loop
  select * into p from charm.products where products.id=(item->>'product_id')::bigint and active;if not found or item->>'unit' not in ('bottle','carton') then raise exception 'invalid';end if;
  if coalesce(item->>'quantity','') !~ '^\d+$' then raise exception 'invalidQuantity';end if;qty:=(item->>'quantity')::integer;if qty not between 1 and 100000 then raise exception 'invalidQuantity';end if;
  raw_price:=nullif(trim(coalesce(item->>'unit_price','')),'');if raw_price is null then price:=charm.product_price_on(p.id,p_customer_type,item->>'unit');if price is null then raise exception 'priceRequired';end if;else price:=charm.money(raw_price);end if;
  v_total:=v_total+qty*price;
 end loop;
 if p_id is null then
  insert into charm.orders(submission_key,client_id,salesperson_id,submitted_by,total,due_date,status,customer_type,created_at,updated_at) values(p_key,p_client,c.salesperson_id,a,v_total,p_due,'draft',p_customer_type,now(),now()) returning orders.id into v_id;
 else
  select orders.id into v_id from charm.orders where orders.id=p_id and orders.status='draft' and charm.can_access(orders.salesperson_id) for update;if v_id is null then raise exception 'forbidden';end if;
  update charm.orders set client_id=p_client,total=v_total,due_date=p_due,customer_type=p_customer_type,updated_at=now() where orders.id=v_id;delete from charm.order_items where order_items.order_id=v_id;
 end if;
 for item in select value from jsonb_array_elements(p_items) loop
  select * into p from charm.products where products.id=(item->>'product_id')::bigint;
  qty:=(item->>'quantity')::integer;raw_price:=nullif(trim(coalesce(item->>'unit_price','')),'');if raw_price is null then price:=charm.product_price_on(p.id,p_customer_type,item->>'unit');else price:=charm.money(raw_price);end if;
  free_qty:=0;promo:=null;
  select sp.* into offer from charm.sales_promotions sp where sp.active and sp.unit=item->>'unit' and sp.starts_on<=(now() at time zone 'Africa/Nairobi')::date and sp.ends_on>=(now() at time zone 'Africa/Nairobi')::date and (sp.product_id is null or sp.product_id=p.id) and (sp.customer_segment is null or sp.customer_segment=segment) order by (sp.product_id is not null) desc,(sp.customer_segment is not null) desc,sp.id limit 1;
  if found then free_qty:=(qty/offer.buy_quantity)*offer.free_quantity;promo:=offer.name;end if;
  units:=qty+free_qty;
  insert into charm.order_items(order_id,product_id,product_description,unit,quantity,unit_price,line_total,paid_quantity,promotion_name,promotional_free_quantity)
  values(v_id,p.id,concat(p.category,' ',p.capacity,' ',p.fragrance,case when promo is null then '' else ' · '||promo||' ('||free_qty||' free)' end),item->>'unit',units,price,qty*price,qty,promo,free_qty);
 end loop;
 perform charm.audit(case when p_id is null then 'draft_created' else 'draft_updated' end,'orders',v_id);
 if p_id is null then return charm.finish(p_key,v_id);end if;return v_id;
end$$;
revoke all on function charm.save_order_draft(uuid,bigint,bigint,date,jsonb,text) from public,anon;
grant execute on function charm.save_order_draft(uuid,bigint,bigint,date,jsonb,text) to authenticated;



create or replace function charm.sales_prevent_duplicate_return_compensation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='credited' and old.logistics_status in ('replacement_prepared','closed') then raise exception 'replacementAlreadyIssued';end if;
 return new;
end$$;
drop trigger if exists sales_prevent_duplicate_return_compensation on charm.sales_returns;
create trigger sales_prevent_duplicate_return_compensation before update of status on charm.sales_returns for each row execute function charm.sales_prevent_duplicate_return_compensation();

create or replace function charm.sales_ops_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare who bigint; rec record; ev text;
begin
 if tg_op='UPDATE' and coalesce(to_jsonb(old)->>'status','')=coalesce(to_jsonb(new)->>'status','') and coalesce(to_jsonb(old)->>'feedback','')=coalesce(to_jsonb(new)->>'feedback','') and coalesce(to_jsonb(old)->>'logistics_status','')=coalesce(to_jsonb(new)->>'logistics_status','') then return new;end if;
 who:=coalesce(nullif(to_jsonb(new)->>'requested_by','')::bigint,nullif(to_jsonb(new)->>'submitted_by','')::bigint);
 ev:=case when tg_table_name='sales_sample_requests' then 'sampleNeedsAttention' else 'returnNeedsAttention' end;
 for rec in select id from charm.users where active and id<>coalesce(charm.actor(),-1) and (role in ('admin','logistics_manager') or id=who) loop
  insert into charm.finance_notifications(recipient_id,request_id,event,event_key,entity,entity_id) values(rec.id,null,ev,tg_table_name||':'||new.id||':'||ev||':'||rec.id, tg_table_name,new.id) on conflict do nothing;
 end loop;return new;
end$$;

notify pgrst,'reload schema';
commit;
