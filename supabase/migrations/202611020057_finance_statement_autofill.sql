-- Bank / M-Pesa reconciliation must reflect the money that actually moved.
-- Every recorded cash movement now appears as a statement line automatically, so the
-- screen is a worklist of what still needs a bank confirmation instead of an empty form.
begin;

create or replace view charm.finance_statement_feed with(security_invoker=true) as
 select l.id,l.occurred_at,l.account_id,acc.name as account_name,l.kind,l.direction,l.reference,l.amount,l.id as ledger_id,l.statement_id,
  case when l.statement_id is not null then 'reconciled' else 'unmatched' end status,'system'::text source
  from charm.finance_cashbook l join charm.finance_accounts acc on acc.id=l.account_id
 union all
 select s.id,(s.occurred_at at time zone 'Africa/Nairobi')::timestamptz,s.account_id,acc.name,'imported'::text,s.direction,s.reference,s.amount,s.ledger_id,s.id,'unmatched'::text,'imported'::text
  from charm.finance_statement_lines s join charm.finance_accounts acc on acc.id=s.account_id where s.ledger_id is null;
grant select on charm.finance_statement_feed to authenticated;

-- charm.finance_register (statements branch) and charm.finance_statement (the self-reconciling
-- import) are defined in 202611030059_direct_finance_flow.sql and read this view.

notify pgrst,'reload schema';
commit;
