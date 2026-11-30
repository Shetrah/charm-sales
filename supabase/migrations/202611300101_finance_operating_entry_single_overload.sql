-- Migration 0070 added an eighth (p_subcategory) parameter as a new overload instead of
-- replacing the original signature, so a seven-argument call matched both functions and
-- Postgres reported "finance_record_operating_entry(...) is not unique". Keep the one
-- current definition; its defaulted tail still accepts seven-argument callers.
begin;

drop function if exists charm.finance_record_operating_entry(text,text,numeric,date,text,text,bigint);

notify pgrst,'reload schema';
commit;
