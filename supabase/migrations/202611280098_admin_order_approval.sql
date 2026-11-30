begin;
-- Extend approve_order to allow central administrators in addition to logistics managers.
-- All existing validation is preserved: self-approval, alreadyReviewed, reasonRequired,
-- order locking, status transitions, and audit. The logistics_manager capability is unchanged.
create or replace function charm.approve_order(
  p_id                bigint,
  p_confirm           boolean,
  p_reason            text    default null,
  p_contract_reviewed boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a         bigint := charm.require_actor();
  o         charm.orders;
  role_name text;
begin
  select role into role_name from charm.users where users.id = a and active;
  if coalesce(role_name, '') not in ('logistics_manager', 'admin') then
    raise exception 'forbidden';
  end if;
  if p_confirm is null then raise exception 'invalid'; end if;
  select * into o from charm.orders where orders.id = p_id for update;
  if not found then raise exception 'notFound'; end if;
  if o.submitted_by = a or (o.submitted_by is null and o.salesperson_id = a) then
    raise exception 'selfApproval';
  end if;
  if o.status <> 'pending' then raise exception 'alreadyReviewed'; end if;
  if not p_confirm and coalesce(length(trim(p_reason)), 0) not between 1 and 1000 then
    raise exception 'reasonRequired';
  end if;
  update charm.orders
    set status               = case when p_confirm then 'confirmed' else 'rejected' end,
        contract_status      = case when p_confirm then 'approved'  else 'rejected' end,
        contract_approved_at = case when p_confirm then now() end,
        contract_approved_by = case when p_confirm then a end,
        confirmed_at         = case when p_confirm then now() end,
        confirmed_by         = case when p_confirm then a end,
        reason               = nullif(trim(p_reason), ''),
        updated_at           = now()
  where orders.id = p_id;
  perform charm.audit(
    case when p_confirm then 'confirmed' else 'rejected' end,
    'orders', p_id,
    jsonb_build_object(
      'contract_required', false,
      'reviewed_by', a,
      'role', role_name
    )
  );
end$$;
notify pgrst, 'reload schema';
commit;
