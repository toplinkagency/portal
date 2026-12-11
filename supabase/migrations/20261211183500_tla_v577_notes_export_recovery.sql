-- TLA 5.7.7: private export snapshots, short-lived attachment grants, retention candidates.
begin;
create or replace function public.tla_security_begin(p_operation text,p_target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int; owner uuid:=auth.uid();
begin
 if not public.tla_session_allowed() or p_target is null or p_operation is null or (p_operation not in
 ('delete_event','delete_account','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all','notes_export')
 and p_operation !~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise insufficient_privilege; end if;
 if p_operation='notes_export' then
  if p_target<>owner then raise insufficient_privilege;end if;
  perform tla_notes.actor();
 elsif not exists(select from public.admin_users where user_id=owner and role='super_admin') and not (
 (p_operation='revoke_others' and p_target=owner) or (p_operation='revoke_one' and exists(select from auth.sessions where id=p_target and user_id=owner))) then raise insufficient_privilege; end if;
 insert into tla_security.attempts as a values(owner,now(),1) on conflict(owner_id) do update set
 started=case when a.started<=now()-interval '15 minutes' then now() else a.started end,
 attempts=case when a.started<=now()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into n;
 if n>5 then return jsonb_build_object('limited',true); end if;
 insert into tla_security.history(owner_id,actor,event) values(owner,owner,'verification_requested');
 return jsonb_build_object('owner',owner,'session',tla_security.sid());
end $$;

create table tla_notes.export_grants(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.admin_users(user_id) on delete restrict,
 session_id uuid not null,
 attachment_ids uuid[] not null,
 expires_at timestamptz not null default now()+interval '15 minutes',
 created_at timestamptz not null default now()
);
create index notes_export_grants_expiry on tla_notes.export_grants(expires_at);
alter table tla_notes.export_grants enable row level security;
revoke all on tla_notes.export_grants from public,anon,authenticated;

create function public.tla_notes_export(p_proof uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_data jsonb; v_ticket uuid; v_ids uuid[]; v_bytes bigint; v_count bigint;
begin
 -- A single-use existing security proof, bound to the caller's session and self target.
 perform public.tla_security_consume(p_proof,'notes_export',v_owner);
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57735));
 delete from tla_notes.export_grants where owner_id=v_owner and expires_at<=clock_timestamp();
 if exists(select 1 from tla_notes.export_grants where owner_id=v_owner and created_at>statement_timestamp()-interval '30 seconds') then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_RATE';end if;
 -- Fail closed instead of silently truncating a large archive.
 select coalesce(sum(octet_length(content::text)),0),count(*) into v_bytes,v_count from (
  select content from tla_notes.documents where owner_id=v_owner union all
  select content from tla_notes.versions where owner_id=v_owner union all
  select content from tla_notes.templates where owner_id=v_owner
 ) q;
 if v_bytes>25165824 or v_count>20000 then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_LIMIT';end if;
 -- All data in the manifest is captured by one statement, including archived/trashed records.
 select jsonb_build_object(
  'format','tla-notes-export-v1','exported_at',statement_timestamp(),
  'notebooks',(select coalesce(jsonb_agg(to_jsonb(n)-'owner_id' order by n.id),'[]'::jsonb) from tla_notes.notebooks n where n.owner_id=v_owner),
  'documents',(select coalesce(jsonb_agg(to_jsonb(d)-'owner_id'-'plain_text' order by d.id),'[]'::jsonb) from tla_notes.documents d where d.owner_id=v_owner),
  'tags',(select coalesce(jsonb_agg(to_jsonb(t)-'owner_id' order by t.id),'[]'::jsonb) from tla_notes.tags t where t.owner_id=v_owner),
  'document_tags',(select coalesce(jsonb_agg(to_jsonb(t)-'owner_id' order by t.document_id,t.tag_id),'[]'::jsonb) from tla_notes.document_tags t where t.owner_id=v_owner),
  'versions',(select coalesce(jsonb_agg(to_jsonb(v)-'owner_id' order by v.document_id,v.revision),'[]'::jsonb) from tla_notes.versions v where v.owner_id=v_owner),
  'templates',(select coalesce(jsonb_agg(to_jsonb(t)-'owner_id' order by t.id),'[]'::jsonb) from tla_notes.templates t where t.owner_id=v_owner),
  'reminders',(select coalesce(jsonb_agg(to_jsonb(r)-'owner_id' order by r.id),'[]'::jsonb) from tla_notes.reminders r where r.owner_id=v_owner),
  'preferences',(select to_jsonb(p)-'owner_id' from tla_notes.preferences p where p.owner_id=v_owner),
  'attachments',(select coalesce(jsonb_agg(to_jsonb(a)-'owner_id'-'operation_token'-'object_path' order by a.id),'[]'::jsonb) from tla_notes.attachments a where a.owner_id=v_owner)
 ) into v_data;
 if octet_length(v_data::text)>33554432 then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_LIMIT';end if;
 select coalesce(array_agg((a->>'id')::uuid),array[]::uuid[]),coalesce(sum((a->>'bytes')::bigint),0) into v_ids,v_bytes
 from jsonb_array_elements(v_data->'attachments') a where a->>'status'='ready';
 if v_bytes>104857600 or cardinality(v_ids)>1000 then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_LIMIT';end if;
 insert into tla_notes.export_grants(owner_id,session_id,attachment_ids) values(v_owner,tla_security.sid(),v_ids) returning id into v_ticket;
 return jsonb_build_object('ticket',v_ticket,'manifest',v_data);
end $$;

create function public.tla_notes_export_attachment(p_ticket uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 if not exists(select 1 from tla_notes.export_grants g where g.id=p_ticket and g.owner_id=v_owner and g.session_id=tla_security.sid() and g.expires_at>statement_timestamp() and p_id=any(g.attachment_ids)) then raise exception using errcode='P0002',message='TLA_NOTES_EXPORT_NOT_FOUND';end if;
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner and status='ready';
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 return to_jsonb(v_row)-'operation_token';
end $$;

create function public.tla_notes_export_close(p_ticket uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 delete from tla_notes.export_grants where id=p_ticket and owner_id=v_owner and session_id=tla_security.sid();
end $$;

-- Non-destructive release inventory. Physical deletion must be coordinated with immutable backup and Storage cleanup.
create function tla_notes.retention_inventory() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'expired_versions',(select count(*) from tla_notes.versions where created_at<statement_timestamp()-make_interval(days=>s.history_days)),
  'expired_trashed_notes',(select count(*) from tla_notes.documents where deleted_at<statement_timestamp()-make_interval(days=>s.trash_days)),
  'expired_removed_attachments',(select count(*) from tla_notes.attachments where removed_at<statement_timestamp()-make_interval(days=>s.trash_days)),
  'stale_uploads',(select count(*) from tla_notes.attachments where status in ('pending','failed','uploading','deleting') and updated_at<statement_timestamp()-interval '24 hours'),
  'unreferenced_objects',(select count(*) from storage.objects o where o.bucket_id='tla-notes-private' and not exists(select 1 from tla_notes.attachments a where a.object_path=o.name)),
  'missing_ready_objects',(select count(*) from tla_notes.attachments a where a.status='ready' and not exists(select 1 from storage.objects o where o.bucket_id='tla-notes-private' and o.name=a.object_path))
 ) from tla_notes.settings s where singleton
$$;

revoke all on function tla_notes.retention_inventory() from public,anon,authenticated;
revoke all on function public.tla_notes_export(uuid),public.tla_notes_export_attachment(uuid,uuid),public.tla_notes_export_close(uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_export(uuid),public.tla_notes_export_attachment(uuid,uuid),public.tla_notes_export_close(uuid) to authenticated;
commit;
