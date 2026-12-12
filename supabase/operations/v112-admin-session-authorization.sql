-- ADMIN: session authorization for approved operations only; no proof is minted.
-- Every original mutation still validates its own target, role, owner and invariants.
create or replace function public.tla_security_consume(p_proof uuid,p_operation text,p_target uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid(); v_super boolean;
begin
 if not public.tla_session_allowed() or v_owner is null then raise insufficient_privilege;end if;
 if p_proof is null and p_target is not null and p_operation is not null and
 (p_operation in ('delete_event','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all','notes_export','notes_capacity','notes_purge') or p_operation ~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
  select exists(select from public.admin_users where user_id=v_owner and role='super_admin' and is_active and account_status='active' and not must_change_password) into v_super;
  if p_operation='notes_export' then
   if p_target<>v_owner then raise insufficient_privilege;end if;
   perform tla_notes.actor();
  elsif p_operation='notes_purge' then
   perform tla_notes.actor();
   if not exists(select from tla_notes.documents where id=p_target and owner_id=v_owner and deleted_at is not null) then raise insufficient_privilege;end if;
  elsif p_operation='notes_capacity' then
   if p_target<>v_owner then raise insufficient_privilege;end if;
   perform tla_notes.capacity_actor();
  elsif p_operation='revoke_others' then
   if p_target<>v_owner then raise insufficient_privilege;end if;
  elsif p_operation='revoke_one' then
   if not exists(select from auth.sessions where id=p_target and (user_id=v_owner or v_super)) then raise insufficient_privilege;end if;
  elsif not v_super then raise insufficient_privilege;
  end if;
  insert into tla_security.history(owner_id,actor,session_id,event) values(v_owner,v_owner,tla_security.sid(),'session_authorized_'||p_operation);
  return;
 end if;
 -- delete_account and every unknown operation continue to require a real single-use proof.
 delete from tla_security.proofs where id=p_proof and owner_id=v_owner and session_id=tla_security.sid()
 and operation=p_operation and target=p_target and expires>clock_timestamp();
 if not found then raise exception using errcode='42501',message='Confirmação de palavra-passe necessária.';end if;
 insert into tla_security.history(owner_id,actor,session_id,event) values(v_owner,v_owner,tla_security.sid(),'authorized_'||p_operation);
end $$;
revoke all on function public.tla_security_consume(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_security_consume(uuid,text,uuid) to authenticated;
