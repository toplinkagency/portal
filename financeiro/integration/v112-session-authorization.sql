-- V1.1.2 candidate. Replaces only the existing private confirmation gate.
-- Explicit null means session-authorized; supplied legacy proofs still require exact binding.
create or replace function tla_finance.consume_confirmation(p_proof uuid,p_operation text,p_target uuid,p_values jsonb)
returns void language plpgsql set search_path='' as $$
declare v_id uuid;
begin
 perform tla_finance.assert_super_admin();
 if p_proof is null and p_target is not null and p_operation in ('beneficiary:save','profile:save','profile:delete','catalog:delete','catalog:settings','expense:reverse','plan:cancel','event:budget','event:movement','event:reverse','event:sponsor_edit','event:allocation_edit','event:payout') then
  insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'session_authorized','critical_operations',p_target,jsonb_build_object('operation',p_operation,'authorization','active_super_admin_session'));
  return;
 end if;
 delete from tla_finance.confirmations where id=p_proof and actor=auth.uid() and session_id=tla_security.sid()
 and operation=p_operation and target=p_target and payload_hash=tla_finance.confirmation_hash(p_values)
 and verified_at is not null and expires_at>clock_timestamp() returning id into v_id;
 if v_id is null then raise exception using errcode='P0001',message='FINANCE_CONFIRMATION_REQUIRED';end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'confirmed','critical_operations',p_target,jsonb_build_object('operation',p_operation));
end $$;
revoke all on function tla_finance.consume_confirmation(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
