-- Explicit department handoffs for orders, production, customer receipts and travel.
begin;

-- Logistics owns raw materials, production and finished-goods operations.
create or replace function charm.production_admin() returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(charm.production_role() in ('admin','logistics_manager'),false)
$$;
create or replace function charm.production_reader() returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(charm.production_role() in ('admin','finance_officer','logistics_manager'),false)
$$;
create or replace function charm.production_scaled_bom(p_formula bigint,p_target numeric)
returns table(material_id bigint,code text,name text,unit text,quantity numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.production_admin() then raise exception 'forbidden';end if;
 return query with recursive bom(formula_id,scale,path) as (
  select f.id,p_target/f.yield_liters,array[f.id]::bigint[] from charm.production_formulas f where f.id=p_formula and f.status='approved'
  union all
  select i.child_formula_id,b.scale*i.quantity/f.yield_liters,b.path||i.child_formula_id
  from bom b join charm.production_formula_items i on i.formula_id=b.formula_id join charm.production_formulas f on f.id=i.child_formula_id
  where i.child_formula_id is not null and f.status='approved' and not i.child_formula_id=any(b.path)
 )
 select m.id,m.code,m.name,m.base_unit,sum(charm.production_convert(m.id,i.quantity,i.unit)*b.scale)
 from bom b join charm.production_formula_items i on i.formula_id=b.formula_id join charm.production_materials m on m.id=i.material_id
 group by m.id,m.code,m.name,m.base_unit;
end$$;
create or replace function charm.production_start_batch(p_formula bigint,p_target numeric) returns bigint
language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();f charm.production_formulas;id bigint;component record;required numeric;available numeric;
begin
 if not charm.production_admin() then raise exception 'forbidden';end if;
 if p_target is null or p_target<=0 then raise exception 'invalid';end if;
 select * into f from charm.production_formulas where id=p_formula and status='approved';if not found then raise exception 'formulaNotApproved';end if;
 for component in select * from charm.production_scaled_bom(p_formula,p_target) loop
  select coalesce(sum(quantity_base),0) into available from charm.production_stock_movements where material_id=component.material_id;
  if available<component.quantity then raise exception 'insufficientStock';end if;
 end loop;
 insert into charm.production_batches(formula_id,target_liters,started_by) values(p_formula,p_target,a) returning production_batches.id into id;
 for component in select * from charm.production_scaled_bom(p_formula,p_target) loop
  insert into charm.production_stock_movements(material_id,batch_id,kind,quantity_base,reference,actor_id)
  values(component.material_id,id,'consumption',-component.quantity,'batch:'||id,a);
 end loop;
 perform charm.audit('batchStarted','production_batches',id,jsonb_build_object('formula_id',p_formula,'target_liters',p_target));return id;
end$$;

-- Approval by Logistics only releases the order to Finance; invoicing is a
-- separate Finance action, never an automatic side effect of Logistics approval.
drop trigger if exists finance_auto_sales_invoice on charm.orders;
create or replace function charm.finance_issue_sales_invoice(p_order bigint,p_tax_rate numeric,p_terms_days integer,p_batch_lot text,p_etims_control text default '')
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();o charm.orders;inv bigint;subtotal numeric;tax numeric;role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') then raise exception 'forbidden';end if;
 select * into o from charm.orders where id=p_order and status='confirmed';if not found then raise exception 'confirmedOrderRequired';end if;
 if p_tax_rate not between 0 and 1 or p_terms_days not between 0 and 365 then raise exception 'invalid';end if;
 if p_batch_lot<>'' and not exists(select 1 from charm.production_batches where lot_number=p_batch_lot and status='released') then raise exception 'invalidLot';end if;
 if exists(select 1 from charm.finance_sales_invoices where order_id=p_order and status<>'void') then raise exception 'invoiceExists';end if;
 select coalesce(sum(line_total),0) into subtotal from charm.order_items where order_id=p_order;tax:=round(subtotal*p_tax_rate,2);
 insert into charm.finance_sales_invoices(invoice_number,order_id,client_id,batch_lot,subtotal,tax_rate,tax_amount,total,etims_control,etims_status,credit_terms_days,due_date,issued_by)
 values('CHM-INV-'||to_char(clock_timestamp() at time zone 'Africa/Nairobi','YYYYMMDD')||'-'||lpad(nextval('charm.finance_sales_invoice_seq')::text,6,'0'),p_order,o.client_id,nullif(p_batch_lot,''),subtotal,p_tax_rate,tax,subtotal+tax,coalesce(p_etims_control,''),case when coalesce(p_etims_control,'')='' then 'unavailable' else 'queued' end,p_terms_days,(now() at time zone 'Africa/Nairobi')::date+p_terms_days,a) returning id into inv;
 insert into charm.finance_operating_entries(direction,category,amount,occurred_on,description,reference,invoice_id,created_by) values('revenue','sales',subtotal,(now() at time zone 'Africa/Nairobi')::date,'Order '||p_order,'invoice:'||inv,inv,a);
 if tax>0 then insert into charm.finance_operating_entries(direction,category,amount,occurred_on,description,reference,invoice_id,created_by) values('revenue','tax',tax,(now() at time zone 'Africa/Nairobi')::date,'Tax on order '||p_order,'invoice-tax:'||inv,inv,a);end if;
 perform charm.audit('salesInvoiceIssued','finance_sales_invoices',inv,jsonb_build_object('order_id',p_order,'batch_lot',p_batch_lot,'tax',tax,'etims_control',p_etims_control));
 perform charm.finance_notify(null,'salesInvoiceIssued','sales-invoice:'||inv,array['admin','finance_officer'],false);return inv;
end$$;
create or replace function charm.finance_record_etims(p_invoice bigint,p_control text,p_status text,p_response jsonb default '{}')
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') or p_status not in ('queued','submitted','accepted','rejected','unavailable') then raise exception 'invalid';end if;
 update charm.finance_sales_invoices set etims_control=coalesce(nullif(p_control,''),etims_control),etims_status=p_status,etims_response=coalesce(p_response,'{}') where id=p_invoice and status<>'void';
 if not found then raise exception 'notFound';end if;
 perform charm.audit('eTimsStatus','finance_sales_invoices',p_invoice,jsonb_build_object('status',p_status,'control',p_control));
end$$;
create or replace function charm.finance_assign_invoice_lot(p_invoice bigint,p_lot text)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') then raise exception 'forbidden';end if;
 if not exists(select 1 from charm.production_batches where lot_number=p_lot and status='released') then raise exception 'invalidLot';end if;
 update charm.finance_sales_invoices set batch_lot=p_lot,etims_status='unavailable' where id=p_invoice and status='issued' and (batch_lot is null or batch_lot='');
 if not found then raise exception 'invoiceLocked';end if;
 perform charm.audit('invoiceBatchAssigned','finance_sales_invoices',p_invoice,jsonb_build_object('batch_lot',p_lot));
end$$;
create or replace function charm.finance_set_invoice_settings(p_tax_rate numeric,p_terms_days integer)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') then raise exception 'forbidden';end if;
 if p_tax_rate not between 0 and 1 or p_terms_days not between 0 and 365 then raise exception 'invalid';end if;
 update charm.finance_invoice_settings set tax_rate=p_tax_rate,credit_terms_days=p_terms_days,updated_by=a,updated_at=now() where id=true;
 perform charm.audit('invoiceSettingsUpdated','finance_invoice_settings',1,jsonb_build_object('tax_rate',p_tax_rate,'credit_terms_days',p_terms_days));
end$$;

-- Finance, rather than the admin approval threshold, reviews every submitted travel request.
create or replace function charm.decide_travel_request(p_id bigint,p_decision text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();e charm.expenses;funding_id bigint;
begin
 if not exists(select 1 from charm.users u where u.id=charm.actor() and u.active and u.role in ('admin','finance_officer')) then raise exception 'forbidden';end if;
 if p_decision not in ('approve','reject','return') then raise exception 'invalid';end if;
 select * into e from charm.expenses where id=p_id for update;
 if not found then raise exception 'notFound';end if;
 if e.salesperson_id=a then raise exception 'selfApproval';end if;
 if e.status not in ('pending_approval','pending','finance_review') then raise exception 'alreadyReviewed';end if;
 if p_decision in ('reject','return') and coalesce(length(trim(p_reason)),0)<3 then raise exception 'reasonRequired';end if;
 update charm.expenses set status=case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end,
  decided_by=a,decided_at=now(),decision_reason=nullif(trim(p_reason),''),finance_review_required=false,updated_at=now() where id=p_id;
 if p_decision='approve' then
  perform charm.travel_finance_request(p_id);
  select r.id into funding_id from charm.finance_requests r where r.source_expense_id=p_id and r.status='pending' order by r.id desc limit 1;
  if funding_id is not null then perform charm.finance_review_request(funding_id,'approved',null,e.total_estimated::text);end if;
 end if;
 perform charm.audit('travel_request_finance_'||p_decision,'expenses',p_id,jsonb_build_object('reason',p_reason));
end$$;
create or replace function charm.finance_decide_travel_request(p_id bigint,p_decision text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
begin perform charm.decide_travel_request(p_id,p_decision,p_reason);end$$;

-- A cashier's customer receipt is a pending entry. Finance independently verifies it.
alter table charm.finance_invoice_payment_entries drop constraint if exists finance_invoice_payment_entries_entered_role_check;
alter table charm.finance_invoice_payment_entries add constraint finance_invoice_payment_entries_entered_role_check
 check(entered_role in ('admin','finance_officer','cashier'));
create or replace function charm.finance_customer_payment_options() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from charm.users u where u.id=charm.actor() and u.active and u.role in ('admin','finance_officer','cashier')) then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'client_name',c.name,'invoice_id',i.id,'invoice_number',i.invoice_number,'total',i.total::text,'paid',coalesce(p.paid,0)::text,'balance',greatest(i.total-coalesce(p.paid,0)-coalesce(p.pending,0),0)::text) order by o.id desc)
  from charm.finance_sales_invoices i join charm.orders o on o.id=i.order_id join charm.clients c on c.id=i.client_id
  left join lateral(select sum(amount) filter(where status='verified') paid,sum(amount) filter(where status='pending') pending from charm.payments where order_id=o.id)p on true
  where i.status in ('issued','paid') and i.total>coalesce(p.paid,0)+coalesce(p.pending,0)),'[]'::jsonb);
end$$;
create or replace function charm.finance_record_invoice_payment(p_key uuid,p_invoice bigint,p_amount text,p_reference text,p_date date,p_account bigint,p_confirmed boolean)
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;inv charm.finance_sales_invoices;ord charm.orders;v numeric;paid numeric;pending numeric;id bigint;received timestamptz;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer','cashier') then raise exception 'forbidden';end if;
 if p_key is null or p_confirmed is distinct from true then raise exception 'paymentConfirmationRequired';end if;
 if coalesce(p_amount,'') !~ '^\d{1,12}(\.\d{1,2})?$' or coalesce(length(trim(p_reference)),0) not between 1 and 200 or p_date is null or p_date>(now() at time zone 'Africa/Nairobi')::date then raise exception 'invalid';end if;
 v:=p_amount::numeric;if v<=0 or not exists(select 1 from charm.finance_accounts where id=p_account and active) then raise exception 'invalid';end if;
 select * into inv from charm.finance_sales_invoices where id=p_invoice for update;
 if inv.id is null or inv.status not in ('issued','paid') then raise exception 'invoiceLocked';end if;
 select * into ord from charm.orders where id=inv.order_id for update;
 if ord.status<>'confirmed' then raise exception 'confirmedOrderRequired';end if;
 select coalesce(sum(amount) filter(where status='verified'),0),coalesce(sum(amount) filter(where status='pending'),0) into paid,pending from charm.payments where order_id=ord.id;
 if paid+pending+v>inv.total then raise exception 'overpayment';end if;
 received:=p_date::timestamp at time zone 'Africa/Nairobi';
 insert into charm.payments(submission_key,order_id,submitted_by,amount,reference,status,received_at,created_at,updated_at)
 values(p_key,ord.id,a,v,trim(p_reference),'pending',received,now(),now()) returning payments.id into id;
 insert into charm.finance_invoice_payment_entries(payment_id,account_id,entered_role) values(id,p_account,case when role_name='admin' then 'finance_officer' else role_name end);
 perform charm.audit('invoicePaymentRecorded','payments',id,jsonb_build_object('invoice_id',inv.id,'order_id',ord.id,'amount',v,'reference',trim(p_reference),'received_at',received,'account_id',p_account,'entered_role',role_name));
 return id;
end$$;
create or replace function charm.finance_review_customer_payment(p_id bigint,p_decision text,p_confirmed boolean,p_account bigint default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();role_name text;p charm.payments;o charm.orders;entry charm.finance_invoice_payment_entries;paid numeric;inv charm.finance_sales_invoices;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') then raise exception 'forbidden';end if;
 if p_decision not in ('verify','reject') then raise exception 'invalidPaymentDecision';end if;
 if p_confirmed is distinct from true then raise exception 'paymentConfirmationRequired';end if;
 select * into p from charm.payments where id=p_id for update;if p.id is null or p.status<>'pending' then raise exception 'financeLocked';end if;
 select * into o from charm.orders where id=p.order_id for update;if o.id is null or o.status<>'confirmed' then raise exception 'financeLocked';end if;
 select * into entry from charm.finance_invoice_payment_entries where payment_id=p_id;
 if entry.payment_id is not null and entry.entered_role not in ('cashier','salesperson','admin','finance_officer') then raise exception 'financeLocked';end if;
 if (entry.payment_id is not null and entry.entered_role=role_name) or p.submitted_by=a then raise exception 'selfApproval';end if;
 if p_decision='reject' then update charm.payments set status='rejected',verified_by=a,verified_at=now(),updated_at=now() where id=p_id;
  perform charm.audit('rejected','payments',p_id,jsonb_build_object('reference',p.reference,'amount',p.amount));return;end if;
 if not exists(select 1 from charm.finance_accounts where id=coalesce(entry.account_id,p_account) and active) then raise exception 'invalid';end if;
 select coalesce(sum(amount),0) into paid from charm.payments where order_id=p.order_id and status='verified';
 if paid+p.amount>o.total then raise exception 'overpayment';end if;
 update charm.payments set status='verified',verified_by=a,verified_at=now(),updated_at=now() where id=p_id;
 insert into charm.finance_receipt_allocations(payment_id,ledger_id,account_id,reference,confirmed_by)
 select p_id,l.id,coalesce(entry.account_id,p_account),p.reference,a from charm.finance_ledger l where l.customer_payment_id=p_id on conflict(payment_id) do nothing;
 select * into inv from charm.finance_sales_invoices where order_id=p.order_id for update;
 if inv.id is not null and paid+p.amount>=inv.total then update charm.finance_sales_invoices set status='paid' where id=inv.id;end if;
 perform charm.audit('verified','payments',p_id,jsonb_build_object('account_id',coalesce(entry.account_id,p_account),'reference',p.reference,'amount',p.amount));
end$$;

create or replace function charm.finance_customer_payment_register(p_from date,p_to date,p_status text default '',p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb;total bigint;role_name text;
begin
 if not charm.finance_reader() or p_from is null or p_to is null or p_to<p_from or p_page is null or p_page<1 or p_page>10000 then raise exception 'invalid';end if;
 select u.role::text into role_name from charm.users u where u.id=charm.actor() and u.active;
 select count(*) into total from charm.payments p where (p.received_at at time zone 'Africa/Nairobi')::date between p_from and p_to and (p_status='' or p.status=p_status);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc),'[]'::jsonb) into rows from (
  select p.id,p.order_id,c.name client_name,i.invoice_number,p.amount::text amount,p.reference,p.status,p.received_at,p.proof_path,p.verified_at,
   coalesce(a.account_id,e.account_id) account_id,coalesce(e.entered_role,case when p.submitted_by=charm.actor() then role_name else 'salesperson' end) entered_role,
   (p.status='pending' and p.submitted_by<>charm.actor() and role_name in ('admin','finance_officer') and
    (e.payment_id is null or e.entered_role in ('cashier','salesperson') or
     (e.entered_role='admin' and role_name='finance_officer') or
     (e.entered_role='finance_officer' and role_name='admin'))) can_verify
  from charm.payments p join charm.orders o on o.id=p.order_id join charm.clients c on c.id=o.client_id
  left join charm.finance_sales_invoices i on i.order_id=o.id left join charm.finance_receipt_allocations a on a.payment_id=p.id
  left join charm.finance_invoice_payment_entries e on e.payment_id=p.id
  where (p.received_at at time zone 'Africa/Nairobi')::date between p_from and p_to and (p_status='' or p.status=p_status)
  order by p.id desc limit 100 offset (p_page-1)*100
 ) x;
 return jsonb_build_object('rows',rows,'total',total);
end$$;

-- Finance approves the budgeted travel advance; the cashier later pays it.
create or replace function charm.finance_review_request(p_id bigint,p_decision text,p_reason text,p_amount text default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.finance_lock_actor();r charm.finance_requests;b charm.finance_budgets;v numeric;used numeric;role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer') then raise exception 'forbidden';end if;
 select * into r from charm.finance_requests where id=p_id for update;if r.id is null then raise exception 'notFound';end if;
 if r.owner_id=a then raise exception 'selfApproval';end if;
 if r.status<>'pending' or p_decision is null or p_decision not in ('approved','returned','rejected') then raise exception 'financeLocked';end if;
 if p_decision<>'approved' and coalesce(length(trim(p_reason)),0) not between 1 and 2000 then raise exception 'reasonRequired';end if;
 if p_decision='approved' then
  v:=charm.finance_money(p_amount);if v>r.amount then raise exception 'overpayment';end if;
  select * into b from charm.finance_budgets where category_id=r.category_id and month=date_trunc('month',r.required_date)::date for update;
  if b.id is null then raise exception 'budgetMissing';end if;
  used:=charm.finance_budget_committed(b.id);if used+v>b.amount then raise exception 'budgetExceeded';end if;
 end if;
 update charm.finance_requests set status=p_decision,reason=nullif(trim(p_reason),''),approved_amount=v,approved_by=a,approved_at=now(),budget_id=b.id,updated_at=now() where id=p_id;
 if r.source_expense_id is not null and p_decision in ('approved','rejected') then
  update charm.expenses set status=p_decision,reviewed_by=a,reviewed_at=now(),updated_at=now() where id=r.source_expense_id and status='pending';
 end if;
 perform charm.audit('financeDecision','finance_requests',p_id,jsonb_build_object('decision',p_decision,'reason',p_reason,'approved_amount',v,'before_status',r.status));
 perform charm.finance_notify(p_id,p_decision,'decision:'||p_id||':'||now(),case when p_decision='approved' then array['cashier'] else '{}'::text[] end);
end$$;

revoke all on function charm.finance_customer_payment_options(),charm.finance_record_invoice_payment(uuid,bigint,text,text,date,bigint,boolean),charm.finance_review_customer_payment(bigint,text,boolean,bigint),charm.finance_customer_payment_register(date,date,text,integer),charm.finance_review_request(bigint,text,text,text) from public,anon;
grant execute on function charm.finance_customer_payment_options(),charm.finance_record_invoice_payment(uuid,bigint,text,text,date,bigint,boolean),charm.finance_review_customer_payment(bigint,text,boolean,bigint),charm.finance_customer_payment_register(date,date,text,integer),charm.finance_review_request(bigint,text,text,text) to authenticated;
revoke all on function charm.decide_travel_request(bigint,text,text),charm.finance_decide_travel_request(bigint,text,text) from public,anon;
grant execute on function charm.decide_travel_request(bigint,text,text),charm.finance_decide_travel_request(bigint,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
