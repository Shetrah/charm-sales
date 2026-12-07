begin;
-- HR needs the same minimal employment identity projection as Admin to review
-- salesperson-linked travel without opening the full user directory.
create or replace function charm.field_sales_employment_identity()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_id bigint:=charm.require_actor();
begin
 return coalesce((select jsonb_agg(jsonb_build_object('source_user_id',u.id,'name',coalesce(e.full_name,u.name),'employee_number',e.employee_number) order by lower(coalesce(e.full_name,u.name)))
  from charm.users u left join charm.payroll_employees e on e.source_user_id=u.id
  where u.role='salesperson' and (charm.is_admin() or charm.hr_operator() or u.id=actor_id)),'[]'::jsonb);
end $$;
revoke execute on function charm.field_sales_employment_identity() from public,anon;
grant execute on function charm.field_sales_employment_identity() to authenticated;

-- Admin or HR is the single business approver for travel. The approval also
-- creates/approves the linked finance request under the existing budget rules.
create or replace function charm.finance_review_request(p_id bigint,p_decision text,p_reason text,p_amount text default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.finance_lock_actor();r charm.finance_requests;b charm.finance_budgets;v numeric;used numeric;role_name text;travel charm.expenses;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 select * into r from charm.finance_requests where id=p_id for update;
 if r.id is null then raise exception 'notFound';end if;
 if role_name='finance_officer' and r.source_expense_id is not null then raise exception 'forbidden';end if;
 if role_name='hr' then
  if r.source_expense_id is null or p_decision not in ('approved','rejected','returned') then raise exception 'forbidden';end if;
  select * into travel from charm.expenses where id=r.source_expense_id for update;
  if travel.id is null or travel.status<>p_decision or travel.decided_by<>a then raise exception 'forbidden';end if;
 end if;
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
end $$;

create or replace function charm.decide_travel_request(p_id bigint,p_decision text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();e charm.expenses;funding_id bigint;role_name text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','hr') then raise exception 'forbidden';end if;
 if p_decision not in ('approve','reject','return') then raise exception 'invalid';end if;
 select * into e from charm.expenses where id=p_id for update;
 if not found then raise exception 'notFound';end if;
 if e.salesperson_id=a then raise exception 'selfApproval';end if;
 if e.status not in ('pending_approval','pending','finance_review') then raise exception 'alreadyReviewed';end if;
 if p_decision in ('reject','return') and coalesce(length(trim(p_reason)),0)<3 then raise exception 'reasonRequired';end if;
 update charm.expenses set status=case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end,
  decided_by=a,decided_at=now(),decision_reason=nullif(trim(p_reason),''),finance_review_required=false,updated_at=now() where id=p_id;
 if p_decision='approve' then perform charm.travel_finance_request(p_id);end if;
 select r.id into funding_id from charm.finance_requests r where r.source_expense_id=p_id and r.status='pending' order by r.id desc limit 1;
 if funding_id is not null then
  perform charm.finance_review_request(funding_id,case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end,p_reason,case when p_decision='approve' then e.total_estimated::text else null end);
 end if;
 perform charm.audit('travel_request_'||case p_decision when 'approve' then 'approved' else p_decision end,'expenses',p_id,jsonb_build_object('reason',p_reason,'approver_role',role_name));
end $$;

create or replace function charm.finance_decide_travel_request(p_id bigint,p_decision text,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
begin perform charm.decide_travel_request(p_id,p_decision,p_reason);end $$;

-- Cashier releases only approved travel expenses linked to the approved trip.
-- Existing ledger, balance, idempotency and audit behavior is retained.
create or replace function charm.finance_disburse(
 p_key uuid,p_id bigint,p_account bigint,p_amount text,p_reference text,p_date timestamptz,p_proof bigint,p_confirmed boolean
) returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.finance_lock_actor();r charm.finance_requests;payee charm.finance_payees;staff_name text;role_name text;
 typed text:=lower(trim(coalesce(p_amount,'')));v numeric;paid numeric;outstanding numeric;unsettled numeric;old bigint;id bigint;balance numeric;snapshot jsonb;final_status text;
begin
 select u.role::text into role_name from charm.users u where u.id=a and u.active;
 if role_name not in ('admin','finance_officer','cashier') then raise exception 'forbidden';end if;
 old:=charm.claim(p_key,'finance_disburse',jsonb_build_array(p_id,p_account,typed,p_reference,p_date,p_proof,p_confirmed));if old is not null then return old;end if;
 select * into r from charm.finance_requests where id=p_id for update;
 if r.id is null then raise exception 'notFound';end if;
 if role_name='cashier' and (r.kind not in ('expense','staff') or r.source_expense_id is null or not exists(
  select 1 from charm.expenses e where e.id=r.source_expense_id and e.status in ('approved','in_progress','completed') and e.purpose is not null and e.origin is not null and e.destination is not null
   and e.decided_by=r.approved_by and r.approved_by is not null
   and exists(select 1 from charm.plans pl where pl.travel_request_id=e.id)
 )) then raise exception 'forbidden';end if;
 if r.status not in ('approved','part_paid') or r.approved_amount is null or r.approved_at is null or r.approved_by is null or r.approved_by=r.owner_id or r.budget_id is null then raise exception 'financeLocked';end if;
 if r.kind='staff' and a=r.owner_id then raise exception 'selfApproval';end if;
 if p_confirmed is distinct from true or coalesce(length(trim(p_reference)),0) not between 1 and 200 or p_date is null or p_date>now() or p_date<date_trunc('minute',r.approved_at) then raise exception 'paymentConfirmationRequired';end if;
 if not exists(select 1 from charm.finance_accounts where id=p_account and active) then raise exception 'invalid';end if;
 if p_proof is not null and not exists(select 1 from charm.finance_documents where id=p_proof and request_id=p_id and kind='payment' and uploaded_by=a) then raise exception 'invalid';end if;
 select coalesce(sum(amount),0) into paid from charm.finance_disbursements where request_id=p_id;
 outstanding:=r.approved_amount-paid;v:=case when typed='' then outstanding else charm.finance_money(p_amount) end;
 if v<=0 or paid+v>r.approved_amount then raise exception 'overpayment';end if;
 if r.kind='expense' then
  select * into payee from charm.finance_payees where id=r.payee_id;
  snapshot:=jsonb_build_object('name',coalesce(nullif(trim(payee.name),''),nullif(trim(coalesce(r.recipient,'')),''),'Expense recipient'),'details',coalesce(nullif(payee.details,''),'Recipient recorded with payment'),'kind','expense');
 elsif r.kind='staff' then
  select name into staff_name from charm.users where id=r.owner_id and active;
  if staff_name is null then raise exception 'staffInactive';end if;
  select * into payee from charm.finance_payees where staff_id=r.owner_id;
  snapshot:=jsonb_build_object('name',coalesce(payee.name,staff_name),'details',coalesce(nullif(payee.details,''),'Staff payment'),'kind','staff','staff_id',r.owner_id);
 else
  select * into payee from charm.finance_payees where id=r.payee_id;
  snapshot:=jsonb_build_object('name',coalesce(nullif(trim(payee.name),''),nullif(trim(coalesce(r.recipient,'')),''),'Supplier / recipient'),'details',coalesce(nullif(payee.details,''),'Recipient recorded with payment'),'kind',r.kind,'payee_id',r.payee_id);
 end if;
 if r.kind='staff' then
  select coalesce(sum(d.paid-coalesce(e.settled,0)),0) into unsettled from charm.finance_requests x
  join lateral(select coalesce(sum(amount),0) paid from charm.finance_disbursements where request_id=x.id)d on true
  join lateral(select coalesce(sum(amount),0) settled from charm.finance_accountability where request_id=x.id and status='accepted')e on true
  where x.owner_id=r.owner_id and x.kind='staff' and x.id<>p_id and x.status<>'closed';
  if unsettled>0 then raise exception 'advanceOutstanding';end if;
 end if;
 perform 1 from charm.finance_accounts where id=p_account for update;
 select coalesce(sum(case when direction='in' then amount else -amount end),0) into balance from charm.finance_cashbook where account_id=p_account;
 if balance<v then raise exception 'insufficientFunds';end if;
 insert into charm.finance_disbursements(request_id,account_id,amount,reference,paid_at,payee_snapshot,proof_id,recorded_by)
 values(p_id,p_account,v,trim(p_reference),p_date,snapshot,p_proof,a) returning id into id;
 insert into charm.finance_ledger(request_id,account_id,direction,amount,kind,reference,occurred_at,recorded_by,disbursement_id)
 values(p_id,p_account,'out',v,case when r.kind='staff' then 'advance' when r.kind='expense' then 'expense' else 'supplier' end,trim(p_reference),p_date,a,id);
 final_status:=case when paid+v=r.approved_amount then 'closed' else 'part_paid' end;
 update charm.finance_requests set status=final_status,updated_at=now() where id=p_id;
 perform charm.audit('financeDisbursed','finance_requests',p_id,jsonb_build_object('disbursement_id',id,'amount',v,'account_id',p_account,'reference',trim(p_reference),'recipient',snapshot->>'name','status',final_status));
 perform charm.finance_notify(p_id,'financeDisbursed','disbursement:'||id,array['admin']);return charm.finish(p_key,id);
end $$;

create or replace function charm.cashier_travel_release_register(p_from date,p_to date,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb;total bigint;
begin
 if not charm.is_cashier() or p_from is null or p_to is null or p_to<p_from or p_page is null or p_page<1 or p_page>10000 then raise exception 'forbidden';end if;
 select count(*) into total from charm.finance_requests r join charm.expenses e on e.id=r.source_expense_id
  where r.kind in ('expense','staff') and r.source_expense_id is not null and exists(select 1 from charm.plans pl where pl.travel_request_id=e.id) and e.status in ('approved','in_progress','completed') and e.purpose is not null and e.origin is not null and e.destination is not null and e.decided_by=r.approved_by
   and r.status in ('approved','part_paid','closed') and r.required_date between p_from and p_to;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.required_date,x.id),'[]'::jsonb) into rows from (
  select r.id,r.owner_id,u.name owner_name,emp.employee_number employee_number,r.kind,r.amount::text amount,r.approved_amount::text approved_amount,
   coalesce(sum(d.amount),0)::text paid,greatest(r.approved_amount-coalesce(sum(d.amount),0),0)::text outstanding,
   r.purpose,r.required_date,r.accountability_due,r.status,r.approved_at,r.source_expense_id,
   e.date travel_date,e.purpose travel_purpose,e.origin,e.destination,e.total_estimated::text total_estimated,
   p.id itinerary_id,p.title itinerary_title,p.date itinerary_date
  from charm.finance_requests r join charm.expenses e on e.id=r.source_expense_id
  join charm.users u on u.id=r.owner_id
  left join charm.payroll_employees emp on emp.source_user_id=u.id
  left join charm.finance_disbursements d on d.request_id=r.id
  left join lateral(select pl.id,pl.title,pl.date from charm.plans pl where pl.travel_request_id=e.id order by pl.id desc limit 1)p on true
  where r.kind in ('expense','staff') and e.decided_by=r.approved_by and exists(select 1 from charm.plans pl where pl.travel_request_id=e.id) and e.status in ('approved','in_progress','completed') and r.status in ('approved','part_paid','closed')
   and r.required_date between p_from and p_to
  group by r.id,u.name,emp.employee_number,e.id,p.id,p.title,p.date order by r.required_date,r.id limit 100 offset (p_page-1)*100
 ) x;
 return jsonb_build_object('rows',rows,'total',total);
end $$;

revoke all on function charm.decide_travel_request(bigint,text,text),charm.finance_decide_travel_request(bigint,text,text),
 charm.finance_disburse(uuid,bigint,bigint,text,text,timestamptz,bigint,boolean),charm.cashier_travel_release_register(date,date,integer)
 from public,anon,authenticated;
grant execute on function charm.decide_travel_request(bigint,text,text),charm.finance_decide_travel_request(bigint,text,text),
 charm.finance_disburse(uuid,bigint,bigint,text,text,timestamptz,bigint,boolean),charm.cashier_travel_release_register(date,date,integer)
 to authenticated;


drop policy if exists hr_travel_request_scope on charm.expenses;
create policy hr_travel_request_scope on charm.expenses for select to authenticated using(charm.hr_operator() and purpose is not null and origin is not null and destination is not null);
drop policy if exists hr_travel_itinerary_scope on charm.plans;
create policy hr_travel_itinerary_scope on charm.plans for select to authenticated using(charm.hr_operator() and exists(select 1 from charm.expenses e where e.id=plans.travel_request_id and e.purpose is not null and e.origin is not null and e.destination is not null));
drop policy if exists hr_travel_stops_scope on charm.plan_stops;
create policy hr_travel_stops_scope on charm.plan_stops for select to authenticated using(charm.hr_operator() and exists(select 1 from charm.plans p join charm.expenses e on e.id=p.travel_request_id where p.id=plan_id and e.purpose is not null and e.origin is not null and e.destination is not null));
drop policy if exists hr_travel_items_scope on charm.travel_request_items;
create policy hr_travel_items_scope on charm.travel_request_items for select to authenticated using(charm.hr_operator() and exists(select 1 from charm.expenses e where e.id=request_id and e.purpose is not null and e.origin is not null and e.destination is not null));
drop policy if exists hr_travel_documents_scope on charm.travel_request_documents;
create policy hr_travel_documents_scope on charm.travel_request_documents for select to authenticated using(charm.hr_operator() and exists(select 1 from charm.expenses e where e.id=request_id and e.purpose is not null and e.origin is not null and e.destination is not null));
drop policy if exists hr_travel_clients_scope on charm.clients;
create policy hr_travel_clients_scope on charm.clients for select to authenticated using(charm.hr_operator() and (exists(select 1 from charm.expenses e where e.client_id=clients.id and e.purpose is not null and e.origin is not null and e.destination is not null) or exists(select 1 from charm.plan_stops s join charm.plans p on p.id=s.plan_id join charm.expenses e on e.id=p.travel_request_id where s.client_id=clients.id and e.purpose is not null and e.origin is not null and e.destination is not null)));
drop policy if exists hr_travel_files_read on storage.objects;
create policy hr_travel_files_read on storage.objects for select to authenticated using(bucket_id='charm-private' and charm.hr_operator() and name ~ '^travel/[0-9]+/' and exists(select 1 from charm.expenses e where e.id=split_part(name,'/',2)::bigint and e.status in ('pending_approval','pending','finance_review','approved','in_progress','completed')));

notify pgrst,'reload schema';
commit;
