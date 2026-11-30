-- Migration 0070 rewrote the company expense totals and dropped the finance guard that
-- 0060 declared, so any signed-in salesperson could read the whole company's spend.
-- The totals are re-issued with that check restored; the figures themselves are unchanged.
begin;

create or replace function charm.finance_expense_totals(p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a bigint:=charm.require_finance();result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>3660 then raise exception 'invalid';end if;
 select jsonb_build_object(
  'today',coalesce(sum(amount) filter(where classification='expense' and expense_on=(now() at time zone 'Africa/Nairobi')::date),0)::text,
  'week',coalesce(sum(amount) filter(where classification='expense' and expense_on between (now() at time zone 'Africa/Nairobi')::date-(extract(isodow from (now() at time zone 'Africa/Nairobi')::date)::int-1) and (now() at time zone 'Africa/Nairobi')::date),0)::text,
  'month',coalesce(sum(amount) filter(where classification='expense' and expense_on between date_trunc('month',(now() at time zone 'Africa/Nairobi')::date)::date and (now() at time zone 'Africa/Nairobi')::date),0)::text,
  'year',coalesce(sum(amount) filter(where classification='expense' and extract(year from expense_on)=extract(year from (now() at time zone 'Africa/Nairobi')::date)),0)::text,
  'period',coalesce(sum(amount) filter(where classification='expense' and expense_on between p_from and p_to),0)::text,
  'costOfSales',coalesce(sum(amount) filter(where classification='cost_of_sales' and expense_on between p_from and p_to),0)::text,
  'advances',coalesce(sum(amount) filter(where classification='advance' and expense_on between p_from and p_to and source_type is distinct from 'travel' and not exists(select 1 from charm.finance_requests tr where tr.id=fl.source_id and tr.source_expense_id is not null)),0)::text,
  'committed',coalesce(sum(amount) filter(where classification='committed' and expense_on between p_from and p_to),0)::text,
  'unpaid',coalesce(sum(outstanding) filter(where classification in ('expense','committed') and expense_on between p_from and p_to),0)::text,
  'paidAmount',coalesce(sum(amount) filter(where classification='expense' and payment_status='paid' and expense_on between p_from and p_to),0)::text,
  'records',count(*) filter(where classification='expense' and expense_on between p_from and p_to))
 into result from charm.finance_expense_lines fl;
 result:=result||jsonb_build_object(
  'categories',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select category_name,sum(amount)::text amount from charm.finance_expense_lines where classification='expense' and expense_on between p_from and p_to group by category_name order by category_name)x),
  'departments',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select coalesce(department_name,'Unassigned') department_name,sum(amount)::text amount from charm.finance_expense_lines where classification='expense' and expense_on between p_from and p_to group by 1 order by 1)x),
  'sources',(select coalesce(jsonb_agg(to_jsonb(x) order by classification),'[]') from(
   select case when source_type='travel' or source_type='advance' and exists(select 1 from charm.finance_requests tr where tr.id=fl.source_id and tr.source_expense_id is not null) then 'expense' else classification end classification,
    sum(amount)::text amount from charm.finance_expense_lines fl where expense_on between p_from and p_to
   group by 1)x),
  'trend',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select to_char(expense_on,'YYYY-MM') as "month",sum(amount)::text amount from charm.finance_expense_lines where classification='expense' and expense_on between p_from and p_to group by 1 order by 1)x),
  'pending',coalesce((select jsonb_build_object('count',count(*),'amount',coalesce(sum(amount),0)::text) from charm.finance_requests where status='pending' and required_date between p_from and p_to),'{"count":0,"amount":"0"}'),
  'approved',coalesce((select jsonb_build_object('count',count(*),'amount',coalesce(sum(approved_amount),0)::text) from charm.finance_requests where status='approved' and required_date between p_from and p_to),'{"count":0,"amount":"0"}'),
  'settled',coalesce((select jsonb_build_object('count',count(*),'amount',coalesce(sum(approved_amount),0)::text) from charm.finance_requests where status in ('part_paid','paid','closed') and required_date between p_from and p_to),'{"count":0,"amount":"0"}'),
  'cashOut',(select coalesce(sum(amount),0)::text from charm.finance_cashbook where direction='out' and kind<>'opening' and (occurred_at at time zone 'Africa/Nairobi')::date between p_from and p_to),
  'cashIn',(select coalesce(sum(amount),0)::text from charm.finance_cashbook where direction='in' and kind<>'opening' and (occurred_at at time zone 'Africa/Nairobi')::date between p_from and p_to),
  'balance',(select coalesce(sum(case when direction='in' then amount else -amount end),0)::text from charm.finance_cashbook),
  'receivable',(select coalesce(sum(balance),0)::text from charm.order_balances where balance>0),
  'payable',(select coalesce(sum(outstanding),0)::text from charm.finance_request_balances where kind='supplier' and outstanding>0));
 return result||jsonb_build_object('cashOutByKind',jsonb_build_object('advance','0','supplier','0','purchase','0','expense','0')||coalesce((select jsonb_object_agg(k,v::text) from(
  select case when l.kind='advance' and r.source_expense_id is not null then 'expense' when l.kind='advance' then 'advance' when l.kind='expense' then 'expense'
   when exists(select 1 from charm.finance_supplier_invoices si where si.request_id=l.request_id and si.po_id is not null) then 'purchase' else 'supplier' end k,sum(l.amount) v
  from charm.finance_cashbook l left join charm.finance_requests r on r.id=l.request_id
  where l.direction='out' and l.kind<>'opening' and (l.occurred_at at time zone 'Africa/Nairobi')::date between p_from and p_to group by 1)x),'{}'));
end$$;

revoke execute on function charm.finance_expense_totals(date,date) from public,anon;
grant execute on function charm.finance_expense_totals(date,date) to authenticated;

notify pgrst,'reload schema';
commit;
