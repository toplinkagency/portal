-- TLA 5.7.7: bounded retention of historical text and trash without attachments.
-- Physical Storage deletion is intentionally excluded until a separate reviewed lifecycle worker exists.
begin;
alter table tla_notes.settings add column retention_enabled boolean not null default false;
alter table tla_notes.settings add column backup_verified_at timestamptz;
create table tla_notes.retention_audit(
 id bigint generated always as identity primary key,
 action text not null check(action in ('manual_document_purge','expired_document_purge','expired_versions_prune')),
 owner_id uuid,
 document_id uuid,
 affected_count integer not null check(affected_count>0),
 created_at timestamptz not null default now()
);
alter table tla_notes.retention_audit enable row level security;
revoke all on tla_notes.retention_audit from public,anon,authenticated;
revoke all on sequence tla_notes.retention_audit_id_seq from public,anon,authenticated;
create index notes_trash_retention_idx on tla_notes.documents(deleted_at,id) where deleted_at is not null;

create function tla_notes.retention_ready() returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled and release_ready and retention_enabled and backup_verified_at is not null
  and backup_verified_at<=statement_timestamp() and backup_verified_at>statement_timestamp()-interval '7 days'
 from tla_notes.settings where singleton),false)
$$;

create or replace function public.tla_security_begin(p_operation text,p_target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int; owner uuid:=auth.uid();
begin
 if not public.tla_session_allowed() or p_target is null or p_operation is null or (p_operation not in
 ('delete_event','delete_account','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all','notes_export','notes_capacity','notes_purge')
 and p_operation !~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise insufficient_privilege; end if;
 if p_operation='notes_export' then
  if p_target<>owner then raise insufficient_privilege;end if;
  perform tla_notes.actor();
 elsif p_operation='notes_purge' then
  if not exists(select 1 from tla_notes.documents where id=p_target and owner_id=owner and deleted_at is not null) then raise insufficient_privilege;end if;
  perform tla_notes.actor();
 elsif p_operation='notes_capacity' then
  if p_target<>owner then raise insufficient_privilege;end if;
  perform tla_notes.capacity_actor();
 elsif not exists(select from public.admin_users where user_id=owner and role='super_admin') and not (
 (p_operation='revoke_others' and p_target=owner) or (p_operation='revoke_one' and exists(select from auth.sessions where id=p_target and user_id=owner))) then raise insufficient_privilege; end if;
 insert into tla_security.attempts as a values(owner,now(),1) on conflict(owner_id) do update set
 started=case when a.started<=now()-interval '15 minutes' then now() else a.started end,
 attempts=case when a.started<=now()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into n;
 if n>5 then return jsonb_build_object('limited',true); end if;
 insert into tla_security.history(owner_id,actor,event) values(owner,owner,'verification_requested');
 return jsonb_build_object('owner',owner,'session',tla_security.sid());
end $$;




create function public.tla_notes_purge_preview(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype; v_att bigint; v_days int;
begin
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_id;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 select count(*) into v_att from tla_notes.attachments where owner_id=v_owner and document_id=p_id;
 select trash_days into v_days from tla_notes.settings where singleton;
 return jsonb_build_object('revision',d.revision,'attachments',v_att,'expires_at',d.deleted_at+make_interval(days=>v_days),
 'status',case when d.deleted_at is null then 'not_trashed'
 when v_att>0 then 'attachments_protected'
 when not tla_notes.retention_ready() then 'retention_paused'
 when exists(select 1 from tla_notes.export_grants where owner_id=v_owner and expires_at>statement_timestamp()) then 'export_active'
 else 'eligible' end);
end $$;

create function public.tla_notes_purge(p_id uuid,p_expected bigint,p_proof uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype;
begin
 if p_id is null or p_expected is null or p_expected<1 then raise invalid_parameter_value;end if;
 -- Lock configuration first, preserving the ability to suspend cleanup globally.
 perform 1 from tla_notes.settings where singleton for share;
 if not tla_notes.retention_ready() then return jsonb_build_object('status','retention_paused');end if;
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 if d.revision<>p_expected then return jsonb_build_object('status','conflict','revision',d.revision);end if;
 if d.deleted_at is null then return jsonb_build_object('status','not_trashed');end if;
 if exists(select 1 from tla_notes.attachments where owner_id=v_owner and document_id=p_id) then return jsonb_build_object('status','attachments_protected');end if;
 if exists(select 1 from tla_notes.export_grants where owner_id=v_owner and expires_at>statement_timestamp()) then return jsonb_build_object('status','export_active');end if;
 perform public.tla_security_consume(p_proof,'notes_purge',p_id);
 -- The existing restrictive attachment FK is a final guard against concurrent reservations.
 delete from tla_notes.documents where owner_id=v_owner and id=p_id;
 insert into tla_notes.retention_audit(action,owner_id,document_id,affected_count) values('manual_document_purge',v_owner,p_id,1);
 return jsonb_build_object('status','purged');
end $$;

-- Runs only as the privileged scheduled database owner, never as a public or service-role RPC.
create function tla_notes.process_retention(p_batch int default 100) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v_settings tla_notes.settings%rowtype; v_versions int:=0; v_documents int:=0;
begin
 if p_batch is null or p_batch not between 1 and 500 then raise invalid_parameter_value;end if;
 if not pg_try_advisory_xact_lock(57745::bigint) then return jsonb_build_object('status','busy','versions',0,'documents',0);end if;
 select * into v_settings from tla_notes.settings where singleton for share;
 if not tla_notes.retention_ready() then return jsonb_build_object('status','retention_paused','versions',0,'documents',0);end if;
 -- Lock parent documents so a concurrent restore or edit cannot race a version prune.
 with candidates as (
  select v.owner_id,v.document_id,v.revision from tla_notes.versions v
  join tla_notes.documents d on d.owner_id=v.owner_id and d.id=v.document_id
  where v.created_at<statement_timestamp()-make_interval(days=>v_settings.history_days)
   and not exists(select 1 from tla_notes.export_grants g where g.owner_id=v.owner_id and g.expires_at>statement_timestamp())
  order by v.created_at,v.document_id,v.revision limit p_batch for update of d,v skip locked
 )
 delete from tla_notes.versions v using candidates c where v.owner_id=c.owner_id and v.document_id=c.document_id and v.revision=c.revision;
 get diagnostics v_versions=row_count;
 if v_versions>0 then insert into tla_notes.retention_audit(action,affected_count) values('expired_versions_prune',v_versions);end if;
 with candidates as (
  select d.owner_id,d.id from tla_notes.documents d
  where d.deleted_at<statement_timestamp()-make_interval(days=>v_settings.trash_days)
    and not exists(select 1 from tla_notes.attachments a where a.owner_id=d.owner_id and a.document_id=d.id)
    and not exists(select 1 from tla_notes.export_grants g where g.owner_id=d.owner_id and g.expires_at>statement_timestamp())
  order by d.deleted_at,d.id limit p_batch for update of d skip locked
 ), removed as (
  delete from tla_notes.documents d using candidates c where d.owner_id=c.owner_id and d.id=c.id
   and not exists(select 1 from tla_notes.attachments a where a.owner_id=d.owner_id and a.document_id=d.id)
  returning d.owner_id,d.id
 )
 insert into tla_notes.retention_audit(action,owner_id,document_id,affected_count)
 select 'expired_document_purge',owner_id,id,1 from removed;
 get diagnostics v_documents=row_count;
 return jsonb_build_object('status','processed','versions',v_versions,'documents',v_documents);
end $$;

revoke all on function tla_notes.retention_ready(),tla_notes.process_retention(int) from public,anon,authenticated,service_role;
revoke all on function public.tla_notes_purge_preview(uuid),public.tla_notes_purge(uuid,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_purge_preview(uuid),public.tla_notes_purge(uuid,bigint,uuid) to authenticated;
commit;
