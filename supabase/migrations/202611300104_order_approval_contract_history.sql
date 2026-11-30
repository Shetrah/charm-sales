-- 202611140082 rewrote approve_order without 202610270041's contract version
-- bookkeeping, so approvals and rejections stopped appearing in the contract
-- history and every superseded version looked merely replaced. Keep the widened
-- approver rules (logistics manager or admin, no contract gate) and restore the
-- per-version outcome record.
begin;

create or replace function charm.approve_order(
  p_id                bigint,
  p_confirm           boolean,
  p_reason            text    default null,
  p_contract_reviewed boolean default false
)
returns void language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor(); o charm.orders; role_name text;
begin
  select role into role_name from charm.users where users.id=a and active;
  if coalesce(role_name,'') not in ('logistics_manager','admin') then raise exception 'forbidden'; end if;
  if p_confirm is null then raise exception 'invalid'; end if;
  select * into o from charm.orders where orders.id=p_id for update;
  if not found then raise exception 'notFound'; end if;
  if o.submitted_by=a or (o.submitted_by is null and o.salesperson_id=a) then raise exception 'selfApproval'; end if;
  if o.status<>'pending' then raise exception 'alreadyReviewed'; end if;
  if not p_confirm and coalesce(length(trim(p_reason)),0) not between 1 and 1000 then raise exception 'reasonRequired'; end if;
  update charm.orders
    set status=case when p_confirm then 'confirmed' else 'rejected' end,
        contract_status=case when p_confirm then 'approved' else 'rejected' end,
        contract_approved_at=case when p_confirm then now() end,
        contract_approved_by=case when p_confirm then a end,
        confirmed_at=case when p_confirm then now() end,
        confirmed_by=case when p_confirm then a end,
        reason=nullif(trim(p_reason),''),
        updated_at=now()
  where orders.id=p_id;
  update charm.order_contract_versions
    set status=case when p_confirm then 'approved' else 'rejected' end
    where order_id=p_id and version=o.contract_version;
  perform charm.audit(case when p_confirm then 'confirmed' else 'rejected' end,'orders',p_id,
    jsonb_build_object('contract_required',false,'reviewed_by',a,'role',role_name,
      'contract_version',o.contract_version));
end$$;

revoke execute on function charm.approve_order(bigint,boolean,text,boolean) from public,anon;
grant execute on function charm.approve_order(bigint,boolean,text,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
