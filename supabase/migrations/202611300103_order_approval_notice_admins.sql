-- Order approval widened to administrators in 202611280098, but the pending-order
-- notice still reached only logistics managers, so an approver's queue could hold
-- work their notifications never mention. Route pending orders to every approver
-- and keep the confirmed-order handoff to the fulfilment desk.
begin;

create or replace function charm.notify_workspace_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare payload jsonb:=to_jsonb(new);previous jsonb:=case when tg_op='UPDATE' then to_jsonb(old) else '{}'::jsonb end;
 actor bigint:=charm.actor();owner_id bigint;client_owner bigint;record_id bigint;state text;managers boolean;finance boolean;
 recipient record;event_name text;event_token text;
begin
 record_id:=nullif(payload->>'id','')::bigint;
 owner_id:=coalesce(nullif(payload->>'salesperson_id','')::bigint,nullif(payload->>'submitted_by','')::bigint,
  nullif(payload->>'user_id','')::bigint,nullif(payload->>'owner_id','')::bigint,
  nullif(payload->>'created_by','')::bigint,nullif(payload->>'started_by','')::bigint);
 client_owner:=(select c.salesperson_id from charm.clients c where c.id=nullif(payload->>'client_id','')::bigint);
 state:=coalesce(payload->>'status','');
 if tg_op='UPDATE' and (tg_table_name in ('clients','visits','reports','workdays') or coalesce(previous->>'status','')=state) then return new;end if;
 event_name:=case when tg_op='INSERT' then tg_table_name||'_submitted' else coalesce(nullif(state,''),tg_table_name||'_updated') end;
 event_token:=tg_table_name||':'||record_id||':'||tg_op||':'||coalesce(nullif(state,''),to_char(clock_timestamp(),'YYYYMMDDHH24MISSMS'));
 managers:=tg_table_name in ('clients','orders','payments','production_materials','production_formulas','production_batches');
 finance:=tg_table_name in ('payments','production_materials','production_formulas','production_batches','finance_batch_costs','finance_purchase_orders','finance_goods_receipts','finance_supplier_invoices','finance_sales_invoices','finance_operating_entries');
 for recipient in select distinct u.id from charm.users u where u.active and u.id<>coalesce(actor,-1)
  and (u.id=owner_id or u.id=client_owner
   or (managers and u.role='admin' and not (tg_table_name='orders' and state='pending'))
   or (tg_table_name='orders' and state='pending' and u.role in ('logistics_manager','admin'))
   or (finance and u.role in ('admin','finance_officer','finance_manager'))
   or (tg_table_name in ('production_materials','production_formulas','production_batches') and u.role='finance_officer')
   or (tg_table_name='orders' and state='confirmed' and u.role='logistics_manager')
   or (tg_table_name in ('expenses','plans','reports') and state in ('pending','approved','rejected') and u.role='admin'))
 loop
  insert into charm.finance_notifications(recipient_id,request_id,event,event_key,entity,entity_id)
  values(recipient.id,null,event_name,event_token||':'||recipient.id,tg_table_name,record_id) on conflict do nothing;
 end loop;
 if tg_table_name='production_batches' and state='released' then
  insert into charm.finance_notifications(recipient_id,request_id,event,event_key,entity,entity_id)
  select distinct o.salesperson_id,null::bigint,event_name,'batch-released:'||record_id||':'||o.salesperson_id,'production_batches',record_id
  from charm.orders o join charm.finance_sales_invoices v on v.order_id=o.id
  where o.status='confirmed' and coalesce(v.batch_lot,'')='' and o.salesperson_id<>coalesce(actor,-1) on conflict do nothing;
 end if;
 return new;
end$$;

revoke execute on function charm.notify_workspace_activity() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
