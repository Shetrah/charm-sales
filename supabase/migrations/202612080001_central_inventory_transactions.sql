-- One append-only inventory transaction ledger for production materials and
-- finished goods. Existing domain rows remain the source documents and are
-- mirrored atomically with stable source references for auditability.
begin;

create table charm.inventory_transactions(
 id bigserial primary key,
 material_id bigint references charm.production_materials(id),
 product_id bigint references charm.products(id),
 movement_type text not null check(movement_type in ('receipt','consumption','adjustment','dispatch')),
 quantity numeric(18,6) not null check(quantity<>0),
 unit text not null,
 reference text not null default '',
 lot_number text not null default '',
 expires_on date,
 retest_on date,
 detail text not null default '',
 source_table text not null,
 source_id bigint not null,
 actor_id bigint not null references charm.users(id),
 occurred_at timestamptz not null,
 created_at timestamptz not null default now(),
 check((material_id is not null)::int+(product_id is not null)::int=1),
 unique(source_table,source_id)
);
create index inventory_transactions_material_time on charm.inventory_transactions(material_id,occurred_at desc) where material_id is not null;
create index inventory_transactions_product_time on charm.inventory_transactions(product_id,occurred_at desc) where product_id is not null;
alter table charm.inventory_transactions enable row level security;
revoke all on charm.inventory_transactions from public,anon,authenticated;
grant select on charm.inventory_transactions to authenticated;
create policy inventory_transactions_read on charm.inventory_transactions for select to authenticated using(charm.actor() is not null);

create function charm.inventory_transactions_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'inventoryLedgerImmutable';end $$;
create trigger inventory_transactions_immutable before update or delete on charm.inventory_transactions
for each row execute function charm.inventory_transactions_immutable();

create function charm.inventory_record_production_movement() returns trigger
language plpgsql security definer set search_path='' as $$
declare m charm.production_materials;
begin
 select * into m from charm.production_materials where id=new.material_id;
 insert into charm.inventory_transactions(material_id,movement_type,quantity,unit,reference,lot_number,expires_on,retest_on,detail,source_table,source_id,actor_id,occurred_at)
 values(new.material_id,new.kind,new.quantity_base,m.base_unit,new.reference,new.supplier_lot,new.expiry_date,new.retest_date,new.notes,'production_stock_movements',new.id,new.actor_id,new.created_at)
 on conflict(source_table,source_id) do nothing;
 return new;
end $$;
create trigger production_movement_to_inventory after insert on charm.production_stock_movements
for each row execute function charm.inventory_record_production_movement();

create function charm.inventory_record_finished_stock() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into charm.inventory_transactions(product_id,movement_type,quantity,unit,reference,lot_number,expires_on,detail,source_table,source_id,actor_id,occurred_at)
 values(new.product_id,case when new.reference like 'manual-count:%' then 'adjustment' when new.quantity<0 then 'adjustment' else 'receipt' end,
  new.quantity,'bottle',coalesce(nullif(new.reference,''),'Finished goods'),new.lot_number,new.expires_on,'Finished goods stock entry','sales_finished_stock',new.id,new.created_by,new.created_at)
 on conflict(source_table,source_id) do nothing;
 return new;
end $$;
create trigger finished_stock_to_inventory after insert on charm.sales_finished_stock
for each row execute function charm.inventory_record_finished_stock();

create function charm.inventory_record_delivered_stock() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='delivered' and old.status is distinct from new.status then
  insert into charm.inventory_transactions(product_id,movement_type,quantity,unit,reference,lot_number,detail,source_table,source_id,actor_id,occurred_at)
  select i.product_id,'dispatch',-(i.quantity*case when i.unit='carton' then p.carton else 1 end),'bottle',new.delivery_number,'',c.name,
   'sales_delivery_items',i.id,coalesce(charm.actor(),new.created_by),coalesce(new.delivered_at,now())
  from charm.sales_delivery_items i join charm.products p on p.id=i.product_id join charm.clients c on c.id=new.client_id
  where i.delivery_id=new.id
  on conflict(source_table,source_id) do nothing;
 end if;
 return new;
end $$;
create trigger delivered_stock_to_inventory after update of status on charm.sales_deliveries
for each row execute function charm.inventory_record_delivered_stock();

-- Idempotent historical import. Source identifiers make reruns safe.
insert into charm.inventory_transactions(material_id,movement_type,quantity,unit,reference,lot_number,expires_on,retest_on,detail,source_table,source_id,actor_id,occurred_at)
select s.material_id,s.kind,s.quantity_base,m.base_unit,s.reference,s.supplier_lot,s.expiry_date,s.retest_date,s.notes,'production_stock_movements',s.id,s.actor_id,s.created_at
from charm.production_stock_movements s join charm.production_materials m on m.id=s.material_id
on conflict(source_table,source_id) do nothing;
insert into charm.inventory_transactions(product_id,movement_type,quantity,unit,reference,lot_number,expires_on,detail,source_table,source_id,actor_id,occurred_at)
select s.product_id,case when s.reference like 'manual-count:%' or s.quantity<0 then 'adjustment' else 'receipt' end,s.quantity,'bottle',
 coalesce(nullif(s.reference,''),'Finished goods'),s.lot_number,s.expires_on,'Finished goods stock entry','sales_finished_stock',s.id,s.created_by,s.created_at
from charm.sales_finished_stock s
on conflict(source_table,source_id) do nothing;
insert into charm.inventory_transactions(product_id,movement_type,quantity,unit,reference,detail,source_table,source_id,actor_id,occurred_at)
select i.product_id,'dispatch',-(i.quantity*case when i.unit='carton' then p.carton else 1 end),'bottle',d.delivery_number,c.name,
 'sales_delivery_items',i.id,d.created_by,coalesce(d.delivered_at,d.updated_at,d.created_at)
from charm.sales_delivery_items i join charm.sales_deliveries d on d.id=i.delivery_id join charm.products p on p.id=i.product_id join charm.clients c on c.id=d.client_id
where d.status='delivered'
on conflict(source_table,source_id) do nothing;

create or replace function charm.production_stock_balance(p_material bigint) returns numeric
language sql stable security definer set search_path='' as $$
 select coalesce(sum(quantity),0) from charm.inventory_transactions where material_id=p_material
$$;
create or replace function charm.production_inventory_balances() returns table(material_id bigint,quantity numeric,below_reorder boolean)
language sql stable security definer set search_path='' as $$
 select m.id,coalesce(sum(s.quantity),0),coalesce(sum(s.quantity),0)<m.reorder_point
 from charm.production_materials m left join charm.inventory_transactions s on s.material_id=m.id
 where charm.production_admin() or charm.production_reader()
 group by m.id,m.reorder_point
$$;

create or replace function charm.sales_atp() returns table(product_id bigint,sku text,packaging_type text,finished_stock bigint,scheduled_stock bigint,available_quantity bigint,next_ready_on date)
language sql stable security definer set search_path='' as $$
 select p.id,p.sku,p.packaging_type,coalesce(s.qty,0)::bigint,coalesce(b.qty,0)::bigint,
  greatest(coalesce(s.qty,0)+coalesce(b.qty,0)-coalesce(c.qty,0),0)::bigint,b.next_on
 from charm.products p
 left join lateral(select sum(quantity) qty from charm.inventory_transactions x where x.product_id=p.id and (x.expires_on is null or x.expires_on>=(now() at time zone 'Africa/Nairobi')::date)) s on true
 left join lateral(select sum(scheduled_quantity) qty,min(ready_on) filter(where ready_on>=(now() at time zone 'Africa/Nairobi')::date) next_on from charm.sales_batch_schedule x where x.product_id=p.id and x.status in ('scheduled','ready') and ready_on>=(now() at time zone 'Africa/Nairobi')::date) b on true
 left join lateral(select sum(i.quantity*case when i.unit='carton' then p.carton else 1 end) qty from charm.order_items i join charm.orders o on o.id=i.order_id where i.product_id=p.id and o.status='confirmed' and not exists(select 1 from charm.sales_deliveries d where d.order_id=o.id and d.status='delivered')) c on true
 where p.active and charm.actor() is not null
$$;

create or replace function charm.logistics_inventory_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not charm.logistics_desk() then raise exception 'forbidden';end if;
 select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(x) order by x.category,x.capacity,x.sku),'[]'::jsonb),'updated_at',now()) into result
 from (
  select p.id product_id,p.sku,p.category,p.capacity,p.fragrance,p.packaging_type,p.volume_ml,p.carton,
   coalesce(s.on_hand,0)::bigint on_hand,coalesce(s.saleable,0)::bigint saleable,coalesce(r.reserved,0)::bigint reserved,
   greatest(coalesce(s.saleable,0)-coalesce(r.reserved,0),0)::bigint available,coalesce(q.scheduled,0)::bigint scheduled
  from charm.products p
  left join lateral(select coalesce(sum(x.quantity),0) on_hand,
   coalesce(sum(x.quantity) filter(where x.expires_on is null or x.expires_on>=(now() at time zone 'Africa/Nairobi')::date),0) saleable
   from charm.inventory_transactions x where x.product_id=p.id) s on true
  left join lateral(select coalesce(sum(i.quantity*case when i.unit='carton' then p.carton else 1 end),0) reserved from charm.order_items i join charm.orders o on o.id=i.order_id
   where i.product_id=p.id and o.status='confirmed' and not exists(select 1 from charm.sales_deliveries d where d.order_id=o.id and d.status='delivered')) r on true
  left join lateral(select coalesce(sum(sc.scheduled_quantity),0) scheduled from charm.sales_batch_schedule sc where sc.product_id=p.id and sc.status in ('scheduled','ready') and sc.ready_on>=(now() at time zone 'Africa/Nairobi')::date) q on true
  where p.active
 ) x;
 return result;
end $$;

create or replace function charm.sales_inventory_ledger(p_limit integer default 60) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if charm.actor() is null then raise exception 'unauthorized';end if;
 if p_limit is null or p_limit not between 1 and 200 then raise exception 'invalid';end if;
 return jsonb_build_object('rows',(
  select coalesce(jsonb_agg(jsonb_build_object('occurred_at',x.occurred_at,'kind',x.movement_type,'reference',x.reference,'sku',p.sku,
   'product',p.category||' · '||p.capacity,'quantity',x.quantity::integer,'unit',x.unit,'detail',coalesce(nullif(x.detail,''),x.reference)) order by x.occurred_at desc,x.id desc),'[]'::jsonb)
  from (select * from charm.inventory_transactions where product_id is not null order by occurred_at desc,id desc limit p_limit) x
  join charm.products p on p.id=x.product_id
  where charm.is_admin() or x.movement_type<>'dispatch' or exists(select 1 from charm.sales_delivery_items i join charm.sales_deliveries d on d.id=i.delivery_id where i.id=x.source_id and d.salesperson_id=charm.actor())
 ));
end $$;

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='charm' and tablename='inventory_transactions') then
  execute 'alter publication supabase_realtime add table charm.inventory_transactions';
 end if;
end $$;

revoke all on function charm.inventory_transactions_immutable(),charm.inventory_record_production_movement(),charm.inventory_record_finished_stock(),charm.inventory_record_delivered_stock() from public,anon,authenticated;
revoke all on function charm.sales_inventory_ledger(integer) from public,anon,authenticated;
grant execute on function charm.sales_inventory_ledger(integer) to authenticated;
notify pgrst,'reload schema';
commit;
