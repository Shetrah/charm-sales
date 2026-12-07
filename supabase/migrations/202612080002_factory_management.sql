begin;
-- Extend the existing material/finished-goods ledger; no historical stock is copied.
create table charm.factory_warehouses(id bigserial primary key,code text unique not null,name text not null,kind text not null check(kind in ('raw','packaging','preform','bottle','finished')));
insert into charm.factory_warehouses(code,name,kind) values ('RM','Raw Material Warehouse','raw'),('PK','Outer Packaging Warehouse','packaging'),('PF','Bottle Preform Warehouse','preform'),('BT','Finished Bottle Warehouse','bottle'),('FG','Finished Goods Warehouse','finished');
alter table charm.production_materials add column warehouse_id bigint references charm.factory_warehouses(id);
alter table charm.production_materials disable trigger workspace_activity_notify;
update charm.production_materials set warehouse_id=(select id from charm.factory_warehouses where code=case when category='packaging' then 'PK' else 'RM' end);
alter table charm.production_materials enable trigger workspace_activity_notify;
alter table charm.production_materials alter column warehouse_id set not null;
create table charm.factory_delegations(id bigserial primary key,user_id bigint not null references charm.users(id),appointed_by bigint not null references charm.users(id),starts_at timestamptz not null,ends_at timestamptz,revoked_at timestamptz,reason text not null,created_at timestamptz not null default now(),check(ends_at is null or ends_at>starts_at));
create index factory_delegations_user on charm.factory_delegations(user_id,starts_at);
create function charm.factory_delegated() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from charm.factory_delegations d where d.user_id=charm.actor() and d.revoked_at is null and d.starts_at<=now() and (d.ends_at is null or d.ends_at>now())) $$;
-- Keep existing logistics role permissions; explicit appointments add production only.
create or replace function charm.production_admin() returns boolean language sql stable security definer set search_path='' as $$ select coalesce(charm.production_role() in ('admin','logistics_manager'),false) or charm.factory_delegated() $$;
create or replace function charm.production_reader() returns boolean language sql stable security definer set search_path='' as $$ select charm.production_admin() or coalesce(charm.production_role()='finance_officer',false) $$;
create function charm.factory_access() returns jsonb language sql stable security definer set search_path='' as $$ select jsonb_build_object('read',charm.production_reader(),'write',charm.production_admin(),'appoint',charm.is_admin()) $$;
create function charm.factory_appoint(p_user bigint,p_start timestamptz,p_end timestamptz,p_reason text) returns bigint language plpgsql security definer set search_path='' as $$ declare a bigint:=charm.require_admin(); n bigint; begin
 if p_user=a or p_start is null or (p_end is not null and p_end<=greatest(p_start,now())) or nullif(trim(p_reason),'') is null or not exists(select 1 from charm.users where id=p_user and active) then raise exception 'invalid';end if;
 perform pg_advisory_xact_lock(p_user);
 update charm.factory_delegations set revoked_at=now() where user_id=p_user and revoked_at is null and (ends_at is null or ends_at>now());
 insert into charm.factory_delegations(user_id,appointed_by,starts_at,ends_at,reason) values(p_user,a,p_start,p_end,p_reason) returning id into n;
 perform charm.audit('factoryDelegated','factory_delegations',n,jsonb_build_object('user_id',p_user,'ends_at',p_end));return n;end $$;
create function charm.factory_revoke(p_id bigint) returns void language plpgsql security definer set search_path='' as $$ begin perform charm.require_admin();update charm.factory_delegations set revoked_at=now() where id=p_id and revoked_at is null;if not found then raise exception 'notFound';end if;perform charm.audit('factoryRevoked','factory_delegations',p_id,'{}');end $$;
create function charm.factory_material_location() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if new.warehouse_id is null then select id into new.warehouse_id from charm.factory_warehouses where code=case when new.category='packaging' then 'PK' else 'RM' end;end if;
 if not exists(select 1 from charm.factory_warehouses where id=new.warehouse_id and kind<>'finished' and (kind not in ('preform','bottle') or new.base_unit='unit')) then raise exception 'invalidWarehouse';end if;
 if tg_op='UPDATE' and (old.warehouse_id<>new.warehouse_id or old.base_unit<>new.base_unit) and exists(select 1 from charm.inventory_transactions where material_id=old.id) then raise exception 'stockLocationLocked';end if;return new;end $$;
create trigger factory_material_location before insert or update on charm.production_materials for each row execute function charm.factory_material_location();
create table charm.factory_orders(id bigserial primary key,request_id uuid unique not null,kind text not null check(kind in ('bottle','final')),source text not null check(source in ('stock','order','management')),customer_order_id bigint references charm.orders(id),formula_id bigint references charm.production_formulas(id),product_id bigint references charm.products(id),output_material_id bigint references charm.production_materials(id),planned integer not null check(planned>0),accepted integer,rejected integer,actual_liters numeric,stage text not null default 'planned' check(stage in ('planned','approved','mixing','filling','qc_hold','released','rejected','completed','cancelled')),due_on date not null,notes text not null default '',quality_notes text,created_by bigint not null references charm.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),check((kind='bottle' and output_material_id is not null and product_id is null and formula_id is null) or (kind='final' and product_id is not null and formula_id is not null and output_material_id is null)));
create table charm.factory_order_inputs(order_id bigint references charm.factory_orders(id),material_id bigint references charm.production_materials(id),required numeric(18,6) not null check(required>0),actual numeric(18,6),primary key(order_id,material_id));
alter table charm.production_stock_movements add column factory_order_id bigint references charm.factory_orders(id);
create table charm.factory_adjustments(id bigserial primary key,request_id uuid unique not null,material_id bigint not null references charm.production_materials(id),quantity numeric(18,6) not null check(quantity<>0),reason text not null,actor_id bigint not null references charm.users(id),created_at timestamptz not null default now());
alter table charm.production_stock_movements add column factory_adjustment_id bigint references charm.factory_adjustments(id);
-- Reuse receipt lot accounting and existing canonical mirror, including for factory consumption.
create or replace function charm.production_stock_guard() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op<>'INSERT' then raise exception 'stockLedgerImmutable';end if;perform pg_advisory_xact_lock(new.material_id);
 if new.kind='receipt' then if new.quantity_base<=0 or new.batch_id is not null or new.supplier_lot='' then raise exception 'invalidReceipt';end if;
 elsif new.kind='consumption' then
  if new.quantity_base>=0 or ((new.batch_id is not null)::int+(new.factory_order_id is not null)::int+(new.factory_adjustment_id is not null)::int)<>1 or new.reference !~ '^receipt:[0-9]+$' then raise exception 'invalidMovement';end if;
  if not exists(select 1 from charm.production_stock_movements r where r.id=substring(new.reference from 9)::bigint and r.material_id=new.material_id and r.kind='receipt' and r.supplier_lot=new.supplier_lot and r.expiry_date is not distinct from new.expiry_date and r.retest_date is not distinct from new.retest_date and (r.expiry_date is null or r.expiry_date>=(now() at time zone 'Africa/Nairobi')::date) and (r.retest_date is null or r.retest_date>=(now() at time zone 'Africa/Nairobi')::date) and r.quantity_base+coalesce((select sum(c.quantity_base) from charm.production_stock_movements c where c.reference='receipt:'||r.id and c.kind='consumption'),0)+new.quantity_base>=0) then raise exception 'insufficientValidStock';end if;
 else raise exception 'invalidMovement';end if;return new;end $$;
revoke insert,update,delete on charm.production_stock_movements from authenticated;
create function charm.factory_usable(p_material bigint) returns numeric language sql stable security definer set search_path='' as $$ select greatest(0,least(charm.production_stock_balance(p_material),coalesce(sum(r.quantity_base+coalesce((select sum(c.quantity_base) from charm.production_stock_movements c where c.reference='receipt:'||r.id and c.kind='consumption'),0)),0))) from charm.production_stock_movements r where r.material_id=p_material and r.kind='receipt' and (r.expiry_date is null or r.expiry_date>=(now() at time zone 'Africa/Nairobi')::date) and (r.retest_date is null or r.retest_date>=(now() at time zone 'Africa/Nairobi')::date) $$;
create function charm.factory_reserved(p_material bigint,p_exclude bigint default null) returns numeric language sql stable security definer set search_path='' as $$ select coalesce(sum(i.required),0) from charm.factory_order_inputs i join charm.factory_orders o on o.id=i.order_id where i.material_id=p_material and o.stage in ('approved','mixing','filling') and o.id is distinct from p_exclude $$;
create function charm.factory_create_order(p_request uuid,p_kind text,p_source text,p_order bigint,p_formula bigint,p_input bigint,p_output bigint,p_planned integer,p_due date,p_notes text) returns bigint language plpgsql security definer set search_path='' as $$ declare a bigint:=charm.require_actor();n bigint;pid bigint;volume numeric;begin
 if not charm.production_admin() then raise exception 'forbidden';end if;if p_request is null or p_planned is null or p_planned<=0 or p_due is null then raise exception 'invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));select id into n from charm.factory_orders where request_id=p_request and created_by=a;if found then return n;end if;
 if p_kind='final' then select p.id,p.volume_ml into pid,volume from charm.production_formulas f join charm.products p on p.id=f.product_id where f.id=p_formula and f.status='approved' and p.active and p.volume_ml>0;if not found then raise exception 'formulaNotApproved';end if;
 elsif p_kind='bottle' then if not exists(select 1 from charm.production_materials m join charm.factory_warehouses w on w.id=m.warehouse_id where m.id=p_input and m.active and w.kind='preform') or not exists(select 1 from charm.production_materials m join charm.factory_warehouses w on w.id=m.warehouse_id where m.id=p_output and m.active and w.kind='bottle') then raise exception 'invalidWarehouse';end if;
 else raise exception 'invalid';end if;
 if p_source='order' and (p_kind<>'final' or not exists(select 1 from charm.orders o join charm.order_items i on i.order_id=o.id where o.id=p_order and o.status='confirmed' and i.product_id=pid)) then raise exception 'confirmedOrderRequired';end if;
 insert into charm.factory_orders(request_id,kind,source,customer_order_id,formula_id,product_id,output_material_id,planned,due_on,notes,created_by) values(p_request,p_kind,p_source,case when p_source='order' then p_order end,case when p_kind='final' then p_formula end,pid,case when p_kind='bottle' then p_output end,p_planned,p_due,coalesce(p_notes,''),a) returning id into n;
 if p_kind='bottle' then insert into charm.factory_order_inputs values(n,p_input,p_planned,null);else
 insert into charm.factory_order_inputs(order_id,material_id,required) select n,b.material_id,case when b.unit='unit' then ceil(b.quantity) else round(b.quantity,6) end from charm.production_scaled_bom(p_formula,p_planned*volume/1000) b;
 if not exists(select 1 from charm.factory_order_inputs i join charm.production_materials m on m.id=i.material_id join charm.factory_warehouses w on w.id=m.warehouse_id where i.order_id=n and w.kind='bottle' and i.required>=p_planned) or not exists(select 1 from charm.factory_order_inputs i join charm.production_materials m on m.id=i.material_id join charm.factory_warehouses w on w.id=m.warehouse_id where i.order_id=n and w.kind='raw') then raise exception 'formulaRequiresRawAndBottles';end if;end if;
 perform charm.audit('factoryPlanCreated','factory_orders',n,jsonb_build_object('kind',p_kind,'planned',p_planned));return n;end $$;
create function charm.factory_advance(p_id bigint,p_action text,p_actual jsonb default null,p_accepted integer default null,p_rejected integer default null,p_liters numeric default null,p_notes text default '') returns void language plpgsql security definer set search_path='' as $$ declare a bigint:=charm.require_actor();o charm.factory_orders;i record;r record;q numeric;remaining numeric;take_qty numeric;next_stage text;volume numeric;begin
 if not charm.production_admin() then raise exception 'forbidden';end if;select * into o from charm.factory_orders where id=p_id for update;if not found then raise exception 'notFound';end if;
 if p_action='approve' and o.stage='planned' then
 for i in select * from charm.factory_order_inputs where order_id=p_id order by material_id loop perform pg_advisory_xact_lock(i.material_id);if charm.factory_usable(i.material_id)-charm.factory_reserved(i.material_id,p_id)<i.required then raise exception 'insufficientStock';end if;end loop;next_stage:='approved';
 elsif p_action='start' and o.stage='approved' then next_stage:='mixing';
 elsif p_action='fill' and o.kind='final' and o.stage='mixing' then next_stage:='filling';
 elsif p_action='cancel' and o.stage in ('planned','approved') then next_stage:='cancelled';
 elsif p_action='submit' and ((o.kind='bottle' and o.stage='mixing') or (o.kind='final' and o.stage='filling')) then
 if p_accepted is null or p_rejected is null or p_accepted<0 or p_rejected<0 or p_accepted+p_rejected<=0 or jsonb_typeof(p_actual) is distinct from 'object' then raise exception 'invalid';end if;
 if o.kind='final' then select volume_ml into volume from charm.products where id=o.product_id;if p_liters is null or p_liters<((p_accepted+p_rejected)*volume/1000) then raise exception 'insufficientLiquidOutput';end if;end if;
 for i in select x.*,m.base_unit,w.kind warehouse_kind from charm.factory_order_inputs x join charm.production_materials m on m.id=x.material_id join charm.factory_warehouses w on w.id=m.warehouse_id where x.order_id=p_id order by x.material_id loop
  perform pg_advisory_xact_lock(i.material_id);q:=(p_actual->>i.material_id::text)::numeric;
  if q is null or q<0 or (i.base_unit='unit' and q<>trunc(q)) or (o.kind='bottle' and q<>p_accepted+p_rejected) or (o.kind='final' and i.warehouse_kind='bottle' and q<p_accepted+p_rejected) or (o.kind='final' and i.warehouse_kind='raw' and q<=0) then raise exception 'invalidConsumption';end if;
  if q>charm.factory_usable(i.material_id)-charm.factory_reserved(i.material_id,p_id) then raise exception 'insufficientStock';end if;remaining:=q;
  for r in select s.*,s.quantity_base+coalesce((select sum(c.quantity_base) from charm.production_stock_movements c where c.reference='receipt:'||s.id and c.kind='consumption'),0) available from charm.production_stock_movements s where s.material_id=i.material_id and s.kind='receipt' and (s.expiry_date is null or s.expiry_date>=(now() at time zone 'Africa/Nairobi')::date) and (s.retest_date is null or s.retest_date>=(now() at time zone 'Africa/Nairobi')::date) order by s.expiry_date nulls last,s.id loop
   exit when remaining<=0;take_qty:=least(remaining,r.available);if take_qty<=0 then continue;end if;
   insert into charm.production_stock_movements(material_id,factory_order_id,kind,quantity_base,reference,supplier_lot,expiry_date,retest_date,notes,actor_id) values(i.material_id,p_id,'consumption',-take_qty,'receipt:'||r.id,r.supplier_lot,r.expiry_date,r.retest_date,'Factory order '||p_id,a);remaining:=remaining-take_qty;
  end loop;if remaining>0 then raise exception 'insufficientValidStock';end if;update charm.factory_order_inputs set actual=q where order_id=p_id and material_id=i.material_id;
 end loop;update charm.factory_orders set accepted=p_accepted,rejected=p_rejected,actual_liters=p_liters where id=p_id;next_stage:='qc_hold';
 elsif p_action in ('release','reject') and o.stage='qc_hold' then if p_action='release' and coalesce(o.accepted,0)<=0 then raise exception 'invalidOutput';end if;if nullif(trim(p_notes),'') is null then raise exception 'qualityNotesRequired';end if;next_stage:=case when p_action='release' then 'released' else 'rejected' end;update charm.factory_orders set quality_notes=p_notes where id=p_id;
 elsif p_action='receive' and o.stage='released' then
 if o.accepted<=0 then raise exception 'invalid';end if;
 if o.kind='bottle' then insert into charm.production_stock_movements(material_id,factory_order_id,kind,quantity_base,reference,supplier_lot,notes,actor_id) values(o.output_material_id,p_id,'receipt',o.accepted,'factory:'||p_id,'FO-'||p_id,'Accepted bottle production',a);
 else insert into charm.sales_finished_stock(product_id,lot_number,quantity,reference,created_by) values(o.product_id,'FO-'||p_id,o.accepted,'factory:'||p_id,a);end if;next_stage:='completed';
 else raise exception 'invalidTransition';end if;
 update charm.factory_orders set stage=next_stage,updated_at=now() where id=p_id;perform charm.audit('factoryOrderTransition','factory_orders',p_id,jsonb_build_object('action',p_action,'stage',next_stage,'notes',p_notes));end $$;
create table charm.factory_stock_targets(product_id bigint primary key references charm.products(id),target integer not null check(target>=0));
create function charm.factory_target(p_product bigint,p_target integer) returns void language plpgsql security definer set search_path='' as $$ begin if not charm.production_admin() then raise exception 'forbidden';end if;insert into charm.factory_stock_targets values(p_product,p_target) on conflict(product_id) do update set target=excluded.target;perform charm.audit('factoryTarget','products',p_product,jsonb_build_object('target',p_target));end $$;
create function charm.factory_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$ begin if not charm.production_reader() then raise exception 'forbidden';end if;return jsonb_build_object(
 'warehouses',(select jsonb_agg(to_jsonb(w) order by id) from charm.factory_warehouses w),
 'materials',(select coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object('stock',charm.production_stock_balance(m.id),'usable',charm.factory_usable(m.id),'reserved',charm.factory_reserved(m.id)) order by m.name),'[]') from charm.production_materials m where active),
 'products',(select coalesce(jsonb_agg(to_jsonb(x) order by sku),'[]') from (select p.id,p.sku,p.category,p.capacity,p.volume_ml,coalesce(t.target,0) target,coalesce(s.stock,0) stock,coalesce(s.usable,0) usable,coalesce(d.demand,0) demand,coalesce(f.incoming,0)+coalesce(b.incoming,0) incoming from charm.products p left join charm.factory_stock_targets t on t.product_id=p.id left join lateral(select sum(quantity) stock,sum(quantity) filter(where expires_on is null or expires_on>=(now() at time zone 'Africa/Nairobi')::date) usable from charm.inventory_transactions where product_id=p.id)s on true left join lateral(select sum(i.quantity*case when i.unit='carton' then p.carton else 1 end) demand from charm.order_items i join charm.orders o on o.id=i.order_id where i.product_id=p.id and o.status='confirmed' and not exists(select 1 from charm.sales_deliveries v where v.order_id=o.id and v.status='delivered'))d on true left join lateral(select sum(case when stage in ('qc_hold','released') then accepted else planned end) incoming from charm.factory_orders where product_id=p.id and stage in ('planned','approved','mixing','filling','qc_hold','released'))f on true left join lateral(select sum(scheduled_quantity) incoming from charm.sales_batch_schedule where product_id=p.id and status in ('scheduled','ready'))b on true where p.active)x),
 'formulas',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',product_name,'version',version,'product_id',product_id)),'[]') from charm.production_formulas where status='approved' and charm.production_admin()),
 'orders',(select coalesce(jsonb_agg(to_jsonb(o)||jsonb_build_object('inputs',case when charm.production_admin() then (select coalesce(jsonb_agg(to_jsonb(i) order by material_id),'[]') from charm.factory_order_inputs i where i.order_id=o.id) else '[]'::jsonb end) order by o.id desc),'[]') from charm.factory_orders o),
 'movements',(select coalesce(jsonb_agg(to_jsonb(x) order by id desc),'[]') from (select id,material_id,product_id,movement_type,quantity,unit,reference,lot_number,occurred_at,detail from charm.inventory_transactions order by id desc limit 150)x),
 'delegations',case when charm.is_admin() then (select coalesce(jsonb_agg(to_jsonb(d)||jsonb_build_object('name',u.name) order by d.id desc),'[]') from charm.factory_delegations d join charm.users u on u.id=d.user_id) else '[]' end,
 'people',case when charm.is_admin() then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'role',role) order by name),'[]') from charm.users where active and id<>charm.actor()) else '[]' end);end $$;
drop policy inventory_transactions_read on charm.inventory_transactions;
create policy inventory_transactions_read on charm.inventory_transactions for select to authenticated using(charm.actor() is not null and (product_id is not null or charm.production_reader()));
-- New tables are RPC-written only. Publish changes for existing realtime invalidation.
do $$ declare t text;begin foreach t in array array['factory_warehouses','factory_delegations','factory_orders','factory_order_inputs','factory_stock_targets','factory_adjustments'] loop execute format('alter table charm.%I enable row level security',t);execute format('revoke all on charm.%I from public,anon,authenticated',t);execute format('grant select on charm.%I to authenticated',t);if t='factory_delegations' then execute 'create policy factory_read on charm.factory_delegations for select to authenticated using(charm.is_admin() or user_id=charm.actor())';elsif t='factory_order_inputs' then execute 'create policy factory_read on charm.factory_order_inputs for select to authenticated using(charm.production_admin())';else execute format('create policy factory_read on charm.%I for select to authenticated using(charm.production_reader())',t);end if;if exists(select 1 from pg_publication where pubname='supabase_realtime') then execute format('alter publication supabase_realtime add table charm.%I',t);end if;end loop;end $$;
revoke all on function charm.factory_delegated(),charm.factory_access(),charm.factory_appoint(bigint,timestamptz,timestamptz,text),charm.factory_revoke(bigint),charm.factory_material_location(),charm.factory_usable(bigint),charm.factory_reserved(bigint,bigint),charm.factory_create_order(uuid,text,text,bigint,bigint,bigint,bigint,integer,date,text),charm.factory_advance(bigint,text,jsonb,integer,integer,numeric,text),charm.factory_target(bigint,integer),charm.factory_snapshot() from public,anon,authenticated;
grant execute on function charm.factory_access(),charm.factory_appoint(bigint,timestamptz,timestamptz,text),charm.factory_revoke(bigint),charm.factory_create_order(uuid,text,text,bigint,bigint,bigint,bigint,integer,date,text),charm.factory_advance(bigint,text,jsonb,integer,integer,numeric,text),charm.factory_target(bigint,integer),charm.factory_snapshot() to authenticated;

create table charm.factory_receipt_requests(request_id uuid primary key,actor_id bigint not null references charm.users(id),movement_id bigint references charm.production_stock_movements(id));
alter table charm.factory_receipt_requests enable row level security;
revoke all on charm.factory_receipt_requests from public,anon,authenticated;
create function charm.factory_receive(p_request uuid,p_material bigint,p_quantity numeric,p_reference text,p_lot text,p_expiry date default null) returns bigint language plpgsql security definer set search_path='' as $$ declare a bigint:=charm.require_actor();n bigint;begin
 if not charm.production_admin() then raise exception 'forbidden';end if;if p_request is null or p_quantity is null or p_quantity<=0 or nullif(trim(p_lot),'') is null or nullif(trim(p_reference),'') is null then raise exception 'invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));select movement_id into n from charm.factory_receipt_requests where request_id=p_request and actor_id=a;if found then return n;end if;
 n:=charm.production_receive_stock(p_material,p_quantity,p_reference,'Factory warehouse receipt',p_lot,p_expiry,null);insert into charm.factory_receipt_requests values(p_request,a,n);return n;end $$;
revoke all on function charm.factory_receive(uuid,bigint,numeric,text,text,date) from public,anon,authenticated;
grant execute on function charm.factory_receive(uuid,bigint,numeric,text,text,date) to authenticated;
create function charm.factory_add_warehouse(p_code text,p_name text,p_kind text) returns bigint language plpgsql security definer set search_path='' as $$ declare n bigint;begin perform charm.require_admin();if p_kind='finished' or nullif(trim(p_code),'') is null or nullif(trim(p_name),'') is null then raise exception 'invalid';end if;insert into charm.factory_warehouses(code,name,kind) values(upper(trim(p_code)),trim(p_name),p_kind) returning id into n;perform charm.audit('warehouseCreated','factory_warehouses',n,'{}');return n;end $$;
revoke all on function charm.factory_add_warehouse(text,text,text) from public,anon,authenticated;grant execute on function charm.factory_add_warehouse(text,text,text) to authenticated;
create or replace function charm.production_start_batch(p_formula bigint,p_target numeric) returns bigint
language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();batch_id bigint;item record;
begin
 if not charm.production_admin() then raise exception 'forbidden';end if;
 if p_target is null or p_target<=0 then raise exception 'invalid';end if;
 if not exists(select 1 from charm.production_formulas f join charm.products p on p.id=f.product_id and p.active and p.volume_ml>0 where f.id=p_formula and f.status='approved') then raise exception 'productionProductMappingRequired';end if;
 for item in select distinct b.material_id from charm.production_scaled_bom(p_formula,p_target) b order by b.material_id loop perform pg_advisory_xact_lock(item.material_id);end loop;
 if not exists(select 1 from charm.production_formula_items where formula_id=p_formula) then raise exception 'formulaEmpty';end if;
 for item in select * from charm.production_scaled_bom(p_formula,p_target) order by material_id loop
  if charm.factory_usable(item.material_id)-charm.factory_reserved(item.material_id)<item.quantity then raise exception 'insufficientStock';end if;
 end loop;
 insert into charm.production_batches(formula_id,target_liters,started_by) values(p_formula,p_target,a) returning id into batch_id;
 for item in select * from charm.production_scaled_bom(p_formula,p_target) order by material_id loop
  declare lot record;remaining numeric:=item.quantity;take_quantity numeric;
  begin
   for lot in select receipt.id,receipt.reference,receipt.supplier_lot,receipt.expiry_date,receipt.retest_date,
      receipt.quantity_base+coalesce(sum(consume.quantity_base),0) available
     from charm.production_stock_movements receipt left join charm.production_stock_movements consume on consume.reference='receipt:'||receipt.id::text and consume.kind='consumption'
     where receipt.material_id=item.material_id and receipt.kind='receipt'
      and (receipt.expiry_date is null or receipt.expiry_date>=(now() at time zone 'Africa/Nairobi')::date)
      and (receipt.retest_date is null or receipt.retest_date>=(now() at time zone 'Africa/Nairobi')::date)
     group by receipt.id,receipt.reference,receipt.supplier_lot,receipt.expiry_date,receipt.retest_date,receipt.quantity_base
     having receipt.quantity_base+coalesce(sum(consume.quantity_base),0)>0
     order by receipt.expiry_date nulls last,receipt.retest_date nulls last,receipt.id loop
    exit when remaining<=0;take_quantity:=least(remaining,lot.available);
    insert into charm.production_stock_movements(material_id,batch_id,kind,quantity_base,reference,supplier_lot,expiry_date,retest_date,notes,actor_id)
    values(item.material_id,batch_id,'consumption',-take_quantity,'receipt:'||lot.id::text,lot.supplier_lot,lot.expiry_date,lot.retest_date,'Batch '||batch_id||' FIFO lot consumption',a);
    remaining:=remaining-take_quantity;
   end loop;
   if remaining>0 then raise exception 'insufficientValidStock';end if;
  end;
 end loop;
 return batch_id;
end $$;

create or replace function charm.logistics_link_formula_product(p_formula bigint,p_product bigint)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();f charm.production_formulas;p charm.products;
begin
 if not charm.production_admin() then raise exception 'forbidden';end if;
 select * into f from charm.production_formulas where id=p_formula for update;
 if not found then raise exception 'notFound';end if;
 select * into p from charm.products where id=p_product and active for share;
 if not found or coalesce(p.volume_ml,0)<=0 then raise exception 'invalid';end if;
 if exists(select 1 from charm.production_batches b where b.formula_id=f.id and b.status='mixing') or exists(select 1 from charm.factory_orders o where o.formula_id=f.id) then raise exception 'batchLocked';end if;
 update charm.production_formulas set product_id=p.id where id=f.id;
 perform charm.audit('productionFormulaProductLinked','production_formulas',f.id,jsonb_build_object('product_id',p.id,'sku',p.sku));
end$$;


-- Admin-authorized corrections post signed ledger events and never overwrite a balance.
create function charm.factory_adjust(p_request uuid,p_material bigint,p_quantity numeric,p_reason text,p_lot text default null) returns bigint language plpgsql security definer set search_path='' as $$ declare a bigint:=charm.require_admin();n bigint;r record;remaining numeric;take_qty numeric;u text;begin
 if p_request is null or p_quantity is null or p_quantity=0 or nullif(trim(p_reason),'') is null then raise exception 'invalid';end if;
 select base_unit into u from charm.production_materials where id=p_material and active;if not found or (u='unit' and p_quantity<>trunc(p_quantity)) then raise exception 'invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));select id into n from charm.factory_adjustments where request_id=p_request and actor_id=a;if found then return n;end if;
 perform pg_advisory_xact_lock(p_material);if p_quantity<0 and -p_quantity>charm.factory_usable(p_material)-charm.factory_reserved(p_material) then raise exception 'insufficientStock';end if;
 insert into charm.factory_adjustments(request_id,material_id,quantity,reason,actor_id) values(p_request,p_material,p_quantity,trim(p_reason),a) returning id into n;
 if p_quantity>0 then
 if nullif(trim(p_lot),'') is null then raise exception 'invalidLot';end if;
 insert into charm.production_stock_movements(material_id,factory_adjustment_id,kind,quantity_base,reference,supplier_lot,notes,actor_id) values(p_material,n,'receipt',p_quantity,'adjustment:'||n,p_lot,p_reason,a);
 else remaining:=-p_quantity;
 for r in select s.*,s.quantity_base+coalesce((select sum(c.quantity_base) from charm.production_stock_movements c where c.reference='receipt:'||s.id and c.kind='consumption'),0) available from charm.production_stock_movements s where s.material_id=p_material and s.kind='receipt' and (s.expiry_date is null or s.expiry_date>=(now() at time zone 'Africa/Nairobi')::date) and (s.retest_date is null or s.retest_date>=(now() at time zone 'Africa/Nairobi')::date) order by s.expiry_date nulls last,s.id loop
 exit when remaining<=0;take_qty:=least(remaining,r.available);if take_qty<=0 then continue;end if;
 insert into charm.production_stock_movements(material_id,factory_adjustment_id,kind,quantity_base,reference,supplier_lot,expiry_date,retest_date,notes,actor_id) values(p_material,n,'consumption',-take_qty,'receipt:'||r.id,r.supplier_lot,r.expiry_date,r.retest_date,'Adjustment '||n||': '||p_reason,a);remaining:=remaining-take_qty;
 end loop;if remaining>0 then raise exception 'insufficientValidStock';end if;end if;
 perform charm.audit('factoryStockAdjusted','factory_adjustments',n,jsonb_build_object('material_id',p_material,'quantity',p_quantity,'reason',p_reason));return n;end $$;
create or replace function charm.inventory_record_production_movement() returns trigger language plpgsql security definer set search_path='' as $$ declare m charm.production_materials;begin
 select * into m from charm.production_materials where id=new.material_id;
 insert into charm.inventory_transactions(material_id,movement_type,quantity,unit,reference,lot_number,expires_on,retest_on,detail,source_table,source_id,actor_id,occurred_at) values(new.material_id,case when new.factory_adjustment_id is not null then 'adjustment' else new.kind end,new.quantity_base,m.base_unit,new.reference,new.supplier_lot,new.expiry_date,new.retest_date,new.notes,'production_stock_movements',new.id,new.actor_id,new.created_at) on conflict(source_table,source_id) do nothing;return new;end $$;
revoke all on function charm.factory_adjust(uuid,bigint,numeric,text,text) from public,anon,authenticated;grant execute on function charm.factory_adjust(uuid,bigint,numeric,text,text) to authenticated;
notify pgrst,'reload schema';commit;
