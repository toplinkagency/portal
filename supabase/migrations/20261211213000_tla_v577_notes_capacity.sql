-- TLA 5.7.7: private workspace capacity, aggregate-only administration and release gate.
begin;
alter table tla_notes.settings add column revision bigint not null default 1 check(revision>0);
alter table tla_notes.settings add column release_ready boolean not null default false;
create table tla_notes.capacity_audit(
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 created_at timestamptz not null default now(),
 old_settings jsonb not null,
 new_settings jsonb not null
);
alter table tla_notes.capacity_audit enable row level security;
revoke all on tla_notes.capacity_audit from public,anon,authenticated;
create function tla_notes.capacity_actor() returns uuid
language plpgsql stable security invoker set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
 if v_owner is null or public.tla_session_allowed(false) is distinct from true or not exists(select 1 from public.admin_users where user_id=v_owner and role='super_admin' and is_active and account_status='active' and not must_change_password) then raise insufficient_privilege;end if;
 return v_owner;
end $$;
create or replace function public.tla_security_begin(p_operation text,p_target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int; owner uuid:=auth.uid();
begin
 if not public.tla_session_allowed() or p_target is null or p_operation is null or (p_operation not in
 ('delete_event','delete_account','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all','notes_export','notes_capacity')
 and p_operation !~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise insufficient_privilege; end if;
 if p_operation='notes_export' then
  if p_target<>owner then raise insufficient_privilege;end if;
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


create or replace function public.tla_notes_attachment_reserve(p_id uuid,p_document uuid,p_filename text,p_bytes bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_mime text; v_row tla_notes.attachments%rowtype; v_max bigint; v_quota bigint; v_used bigint; v_count bigint;
begin
 if p_id is null or p_document is null or p_filename is null or length(btrim(p_filename)) not between 1 and 180 or p_filename ~ '[[:cntrl:]/]' or strpos(p_filename,chr(92))>0 or p_bytes is null or p_bytes<1 then raise invalid_parameter_value; end if;
 v_mime:=tla_notes.attachment_mime(btrim(p_filename));
 if v_mime is null then raise exception using errcode='22023',message='TLA_NOTES_FILE_TYPE'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57725));
 if not exists(select 1 from tla_notes.documents where id=p_document and owner_id=v_owner and archived_at is null and deleted_at is null) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner;
 if found then
  if v_row.document_id<>p_document or v_row.filename<>btrim(p_filename) or v_row.bytes<>p_bytes then raise invalid_parameter_value; end if;
  return to_jsonb(v_row)-'operation_token';
 end if;
 select least(attachment_max_bytes,15728640),owner_max_bytes into v_max,v_quota from tla_notes.settings where singleton and enabled for share;
 if not found then raise insufficient_privilege;end if;
 if p_bytes>v_max then raise exception using errcode='22023',message='TLA_NOTES_FILE_LIMIT'; end if;
 select coalesce(sum(bytes),0),count(*) into v_used,v_count from tla_notes.attachments where owner_id=v_owner;
 if v_used+p_bytes>v_quota or v_count>=1000 then raise exception using errcode='22023',message='TLA_NOTES_QUOTA'; end if;
 insert into tla_notes.attachments(id,owner_id,document_id,filename,mime,bytes)
 values(p_id,v_owner,p_document,btrim(p_filename),v_mime,p_bytes) returning * into v_row;
 return to_jsonb(v_row)-'operation_token';
end $$;


create function public.tla_notes_my_capacity() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 return (select jsonb_build_object('used_bytes',coalesce(a.used,0),'ready_bytes',coalesce(a.ready,0),'removed_bytes',coalesce(a.removed,0),'reserved_bytes',coalesce(a.reserved,0),'file_max_bytes',least(s.attachment_max_bytes,15728640),'max_bytes',s.owner_max_bytes,'documents',(select count(*) from tla_notes.documents where owner_id=v_owner),'notebooks',(select count(*) from tla_notes.notebooks where owner_id=v_owner),'versions',(select count(*) from tla_notes.versions where owner_id=v_owner),'templates',(select count(*) from tla_notes.templates where owner_id=v_owner),'reminders',(select count(*) from tla_notes.reminders where owner_id=v_owner),'trash_days',s.trash_days,'history_days',s.history_days)
 from tla_notes.settings s cross join lateral (select sum(bytes) used,sum(bytes) filter(where status='ready' and removed_at is null) ready,sum(bytes) filter(where status='ready' and removed_at is not null) removed,sum(bytes) filter(where status<>'ready') reserved from tla_notes.attachments where owner_id=v_owner) a where s.singleton);
end $$;
create function public.tla_notes_capacity() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform tla_notes.capacity_actor();
 return (select jsonb_build_object(
 'settings',to_jsonb(s)-'singleton',
 'documents',(select count(*) from tla_notes.documents),
 'notebooks',(select count(*) from tla_notes.notebooks),
 'versions',(select count(*) from tla_notes.versions),
 'templates',(select count(*) from tla_notes.templates),
 'reminders',(select count(*) from tla_notes.reminders),
 'owners_with_notes',(select count(distinct owner_id) from tla_notes.documents),
 'attachments',(select count(*) from tla_notes.attachments),
 'charged_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments),
 'ready_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments where status='ready'),
 'removed_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments where status='ready' and removed_at is not null),
 'reserved_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments where status<>'ready'),
 'database_bytes',(select coalesce(sum(pg_total_relation_size(c.oid)),0) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='tla_notes' and c.relkind='r'),
 'owners_at_80',(select count(*) from (select owner_id from tla_notes.attachments group by owner_id having sum(bytes)*100>=s.owner_max_bytes*80) q),
 'owners_at_90',(select count(*) from (select owner_id from tla_notes.attachments group by owner_id having sum(bytes)*100>=s.owner_max_bytes*90) q),
 'owners_at_100',(select count(*) from (select owner_id from tla_notes.attachments group by owner_id having sum(bytes)>=s.owner_max_bytes) q),
 'retention',tla_notes.retention_inventory(),
 'collected_at',statement_timestamp()
 ) from tla_notes.settings s where singleton);
end $$;
create function public.tla_notes_capacity_update(p_expected bigint,p_file_mib int,p_owner_mib int,p_enabled boolean,p_proof uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.capacity_actor(); v_old tla_notes.settings%rowtype;v_new tla_notes.settings%rowtype;
begin
 if p_expected is null or p_file_mib is null or p_file_mib not between 1 and 15 or p_owner_mib is null or p_owner_mib not between p_file_mib and 100 or p_enabled is null then raise invalid_parameter_value;end if;
 select * into v_old from tla_notes.settings where singleton for update;
 if v_old.revision<>p_expected then return jsonb_build_object('status','conflict','revision',v_old.revision);end if;
 if p_enabled and not v_old.enabled and not v_old.release_ready then raise exception using errcode='22023',message='TLA_NOTES_RELEASE_NOT_READY';end if;
 perform public.tla_security_consume(p_proof,'notes_capacity',v_owner);
 update tla_notes.settings set attachment_max_bytes=p_file_mib::bigint*1048576,owner_max_bytes=p_owner_mib::bigint*1048576,enabled=p_enabled,revision=revision+1 where singleton returning * into v_new;
 insert into tla_notes.capacity_audit(actor_id,old_settings,new_settings) values(v_owner,to_jsonb(v_old)-'singleton',to_jsonb(v_new)-'singleton');
 return jsonb_build_object('status','saved','settings',to_jsonb(v_new)-'singleton');
end $$;
revoke all on function tla_notes.capacity_actor() from public,anon,authenticated;
revoke all on function public.tla_notes_my_capacity(),public.tla_notes_capacity(),public.tla_notes_capacity_update(bigint,int,int,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_my_capacity(),public.tla_notes_capacity(),public.tla_notes_capacity_update(bigint,int,int,boolean,uuid) to authenticated;
commit;
