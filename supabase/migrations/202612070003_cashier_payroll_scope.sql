begin;

-- Keep HR's historical Finance compatibility, but expose cashier's actual role
-- so Finance RPCs do not accidentally grant the entire Finance permission set.
create or replace function charm.is_cashier() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select u.role='cashier' and u.active from charm.users u where u.id=charm.actor()),false)
$$;
revoke all on function charm.is_cashier() from public,anon;
grant execute on function charm.is_cashier() to authenticated;
create or replace function charm.finance_role() returns text
language sql stable security definer set search_path='' as $$
 select case when u.role='hr' then 'finance_officer' else u.role::text end
 from charm.users u where u.id=charm.actor()
$$;

-- Preserve the legacy role mapping, but do not let it turn cashier into a
-- general Finance reader/operator for summary, register, or approval RPCs.
create or replace function charm.finance_reader() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(not charm.is_cashier() and charm.finance_role() in ('admin','finance_officer'),false)
$$;
create or replace function charm.finance_operator() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(not charm.is_cashier() and charm.finance_role() in ('admin','finance_officer'),false)
$$;

-- Cashier still needs invoice choices to record an incoming payment.
create or replace function charm.finance_customer_payment_options() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.finance_role() in ('admin','finance_officer') or charm.is_cashier()) then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'client_name',c.name,'invoice_id',i.id,'invoice_number',i.invoice_number,'total',i.total::text,'paid',coalesce(p.paid,0)::text,'balance',greatest(i.total-coalesce(p.paid,0)-coalesce(p.pending,0),0)::text) order by o.id desc)
  from charm.finance_sales_invoices i join charm.orders o on o.id=i.order_id join charm.clients c on c.id=o.client_id
  left join lateral(select sum(amount) filter(where status='verified') paid,sum(amount) filter(where status='pending') pending from charm.payments where order_id=o.id)p on true
  where i.status in ('issued','paid') and i.total>coalesce(p.paid,0)+coalesce(p.pending,0)),'[]'::jsonb);
end $$;

-- Prevent the compatibility finance_reader() RLS policies from granting
-- cashiers broad direct-table reads. Their required views are served by the
-- purpose-limited security-definer RPCs below and existing operational RPCs.
do $$ declare tab text; begin
 foreach tab in array array['clients','orders','payments','payroll_employees','payroll_slips',
  'finance_accounts','finance_payees','finance_ledger','finance_receipt_allocations',
  'finance_invoice_payment_entries','finance_budgets','finance_statement_lines',
  'finance_disbursements','finance_accountability','finance_documents','finance_sales_invoices'] loop
  if to_regclass('charm.'||tab) is not null then
   execute format('drop policy if exists cashier_direct_read_block on charm.%I',tab);
   execute format('create policy cashier_direct_read_block on charm.%I as restrictive for select to authenticated using (not charm.is_cashier())',tab);
  end if;
 end loop;
end $$;
drop policy if exists cashier_direct_read_block on charm.users;
create policy cashier_direct_read_block on charm.users as restrictive for select to authenticated
 using(not charm.is_cashier() or id=charm.actor());
do $$ declare tab text; begin
 for tab in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='charm' and c.relkind in ('r','p') and left(c.relname,8)='finance_' and c.relname<>'finance_notifications'
 loop
  execute format('drop policy if exists cashier_direct_read_block on charm.%I',tab);
  execute format('create policy cashier_direct_read_block on charm.%I as restrictive for select to authenticated using (not charm.is_cashier())',tab);
 end loop;
end $$;

-- Cashiers may inspect proof only for payments they submitted.
drop policy if exists charm_files_read on storage.objects;
create policy charm_files_read on storage.objects for select to authenticated
 using(bucket_id='charm-private' and (charm.file_access(name) or charm.production_sds_access(name,false) or charm.sales_return_file_access(name,false) or
  ((charm.finance_reader() or charm.is_cashier()) and split_part(name,'/',1)='payments' and split_part(name,'/',2) ~ '^\d+$' and exists(
   select 1 from charm.payments p where p.id=split_part(name,'/',2)::bigint and (not charm.is_cashier() or p.submitted_by=charm.actor())
  ))));

-- Cashiers may see the minimum fields needed to pay an approved payslip.
-- Salary preparation and detailed payroll reporting remain HR/Finance/Admin.
create or replace function charm.payroll_slips(p_period date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.hr_operator() or charm.finance_reader() or charm.is_cashier()) then raise exception 'forbidden';end if;
 if p_period is null or extract(day from p_period)<>1 then raise exception 'invalid';end if;
 if exists(select 1 from charm.users u where u.id=charm.actor() and u.role='cashier' and u.active) then
  return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'employee_id',s.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
   'period',s.period,'net_pay',s.net_pay::text,'status',s.status,'paid_on',s.paid_on,'payment_reference',s.payment_reference) order by lower(e.full_name))
   from charm.payroll_slips s join charm.payroll_employees e on e.id=s.employee_id where s.period=p_period),'[]'::jsonb);
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'employee_id',s.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
  'department',e.department,'period',s.period,'basic_salary',s.basic_salary::text,'allowances',s.allowances::text,'deductions',s.deductions::text,'net_pay',s.net_pay::text,
  'status',s.status,'created_by',s.created_by,'created_at',s.created_at,'paid_by',s.paid_by,'paid_on',s.paid_on,'account_id',s.account_id,'account_name',acc.name,
  'payment_reference',s.payment_reference) order by lower(e.full_name)) from charm.payroll_slips s join charm.payroll_employees e on e.id=s.employee_id
  left join charm.finance_accounts acc on acc.id=s.account_id where s.period=p_period),'[]'::jsonb);
end $$;

create or replace function charm.payroll_payment_history(p_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() and (exists(select 1 from charm.users u where u.id=charm.actor() and u.role='cashier') or charm.finance_role() not in ('admin','finance_officer')) then raise exception 'forbidden';end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'employee_id',s.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
  'department',e.department,'period',s.period,'basic_salary',s.basic_salary::text,'allowances',s.allowances::text,'deductions',s.deductions::text,'net_pay',s.net_pay::text,
  'status',s.status,'created_by',s.created_by,'created_at',s.created_at,'paid_by',s.paid_by,'paid_on',s.paid_on,'account_id',s.account_id,'account_name',acc.name,
  'payment_reference',s.payment_reference) order by s.paid_on desc,lower(e.full_name)) from charm.payroll_slips s join charm.payroll_employees e on e.id=s.employee_id
  left join charm.finance_accounts acc on acc.id=s.account_id where s.status='paid' and s.paid_on>=p_month and s.paid_on<(p_month+interval '1 month')::date),'[]'::jsonb);
end $$;

-- The shared metadata endpoint is used by cashier collection forms too. Limit
-- the cashier response to fields needed to choose a receiving/payment account.
create or replace function charm.finance_metadata() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform charm.require_actor();
 if exists(select 1 from charm.users u where u.id=charm.actor() and u.role='cashier' and u.active) then
  return jsonb_build_object(
   'categories','[]'::jsonb,'departments','[]'::jsonb,'accounts','[]'::jsonb,
   'refund_accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'method',method) order by name),'[]'::jsonb) from charm.finance_accounts where active),
   'payees','[]'::jsonb,'staff','[]'::jsonb);
 end if;
 return jsonb_build_object(
  'categories',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_categories c where active),
  'departments',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_departments c where active),
  'accounts',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('balance',(select coalesce(sum(case when direction='in' then amount else -amount end),0)::text from charm.finance_cashbook where account_id=c.id)) order by name),'[]') from charm.finance_accounts c where active and (charm.finance_reader() or charm.hr_operator())),
  'refund_accounts',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_accounts c where active),
  'payees',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_payees c where staff_id=charm.actor() or charm.finance_reader()),
  'staff',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active) order by name),'[]') from charm.users where charm.finance_reader()));
end $$;

-- Cashier history is scoped to the authenticated cashier's own submissions.
-- Finance keeps using finance_customer_payment_register for the full review queue.
create or replace function charm.finance_cashier_payment_register(p_from date,p_to date,p_status text default '',p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; total bigint; summary jsonb;
begin
 if not exists(select 1 from charm.users u where u.id=charm.actor() and u.role='cashier' and u.active) or p_from is null or p_to is null or p_to<p_from or p_page is null or p_page<1 or p_page>10000 then raise exception 'forbidden';end if;
 select count(*) into total from charm.payments p
  where p.submitted_by=charm.actor() and (p.received_at at time zone 'Africa/Nairobi')::date between p_from and p_to and (p_status='' or p.status=p_status);
 select jsonb_build_object(
  'verified_total',coalesce(sum(p.amount) filter(where p.status='verified'),0)::text,
  'pending_total',coalesce(sum(p.amount) filter(where p.status='pending'),0)::text,
  'verified_count',count(*) filter(where p.status='verified'),
  'pending_count',count(*) filter(where p.status='pending'),
  'cash_verified_total',coalesce(sum(p.amount) filter(where p.status='verified' and ac.method='Cash'),0)::text,
  'mpesa_verified_total',coalesce(sum(p.amount) filter(where p.status='verified' and ac.method='M-Pesa'),0)::text
 ) into summary from charm.payments p
  left join charm.finance_receipt_allocations a on a.payment_id=p.id
  left join charm.finance_invoice_payment_entries e on e.payment_id=p.id
  left join charm.finance_ledger l on l.customer_payment_id=p.id
  left join charm.finance_accounts ac on ac.id=coalesce(a.account_id,e.account_id,l.account_id)
  where p.submitted_by=charm.actor() and (p.received_at at time zone 'Africa/Nairobi')::date between p_from and p_to and (p_status='' or p.status=p_status);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc),'[]'::jsonb) into rows from (
  select p.id,p.order_id,c.name client_name,i.invoice_number,p.amount::text amount,p.reference,p.status,p.received_at,p.proof_path,p.verified_at,
   ac.name account_name,ac.method payment_method,true cashier_view
  from charm.payments p join charm.orders o on o.id=p.order_id join charm.clients c on c.id=o.client_id
  left join charm.finance_sales_invoices i on i.order_id=o.id
  left join charm.finance_receipt_allocations a on a.payment_id=p.id
  left join charm.finance_invoice_payment_entries e on e.payment_id=p.id
  left join charm.finance_ledger l on l.customer_payment_id=p.id
  left join charm.finance_accounts ac on ac.id=coalesce(a.account_id,e.account_id,l.account_id)
  where p.submitted_by=charm.actor() and (p.received_at at time zone 'Africa/Nairobi')::date between p_from and p_to and (p_status='' or p.status=p_status)
  order by p.id desc limit 100 offset (p_page-1)*100
 ) x;
 return jsonb_build_object('rows',rows,'total',total,'summary',summary);
end $$;

revoke all on function charm.payroll_slips(date),charm.payroll_payment_history(date),charm.finance_metadata() from public,anon,authenticated;
grant execute on function charm.payroll_slips(date),charm.payroll_payment_history(date),charm.finance_metadata() to authenticated;
revoke all on function charm.finance_cashier_payment_register(date,date,text,integer) from public,anon,authenticated;
grant execute on function charm.finance_cashier_payment_register(date,date,text,integer) to authenticated;

notify pgrst,'reload schema';
commit;
