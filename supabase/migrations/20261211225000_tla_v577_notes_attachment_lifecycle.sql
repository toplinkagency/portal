-- TLA 5.7.7: immutable same-owner attachment references, version snapshots and gated cleanup.
begin;
alter table tla_notes.attachments add column source_attachment_id uuid;
alter table tla_notes.attachments add column purge_token uuid;
alter table tla_notes.attachments add column purge_started_at timestamptz;
alter table tla_notes.attachments add constraint notes_attachment_owner_id_unique unique(owner_id,id);
alter table tla_notes.attachments add constraint notes_attachment_source_fk foreign key(owner_id,source_attachment_id) references tla_notes.attachments(owner_id,id) on delete restrict;
alter table tla_notes.attachments add constraint notes_attachment_source_check check(source_attachment_id is null or (source_attachment_id<>id and status='ready'));
alter table tla_notes.attachments add constraint notes_attachment_purge_check check((purge_token is null)=(purge_started_at is null));
create index notes_attachment_source_idx on tla_notes.attachments(owner_id,source_attachment_id) where source_attachment_id is not null;
alter table tla_notes.versions add column attachment_ids uuid[] not null default array[]::uuid[];
create index notes_version_attachments_idx on tla_notes.versions using gin(attachment_ids);
alter table tla_notes.retention_audit drop constraint retention_audit_action_check;
alter table tla_notes.retention_audit add constraint retention_audit_action_check check(action in ('manual_document_purge','expired_document_purge','expired_versions_prune','expired_attachment_purge','expired_reference_prune','expired_reservation_prune'));

create function tla_notes.capture_attachment_snapshot() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 select coalesce(array_agg(id order by id),array[]::uuid[]) into new.attachment_ids from tla_notes.attachments
 where owner_id=new.owner_id and document_id=new.document_id and status='ready' and removed_at is null and purge_token is null;
 return new;
end $$;
create trigger notes_capture_attachment_snapshot before insert on tla_notes.versions for each row execute function tla_notes.capture_attachment_snapshot();

create function tla_notes.snapshot_attachment_change(p_owner uuid,p_document uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare d tla_notes.documents%rowtype;
begin
 select * into d from tla_notes.documents where owner_id=p_owner and id=p_document for update;
 if not found then raise no_data_found;end if;
 insert into tla_notes.versions(owner_id,document_id,revision,title,content,content_schema_version)
 values(p_owner,p_document,d.revision,d.title,d.content,d.content_schema_version) on conflict do nothing;
 update tla_notes.documents set revision=revision+1,updated_at=clock_timestamp() where owner_id=p_owner and id=p_document;
end $$;

create function tla_notes.attachment_payload(a tla_notes.attachments) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare root tla_notes.attachments%rowtype;
begin
 if a.purge_token is not null then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 if a.source_attachment_id is null then return to_jsonb(a)-'operation_token'-'purge_token';end if;
 select * into root from tla_notes.attachments where owner_id=a.owner_id and id=a.source_attachment_id and source_attachment_id is null and status='ready' and purge_token is null;
 if not found or root.bytes<>a.bytes or root.sha256 is distinct from a.sha256 then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 return (to_jsonb(a)-'operation_token'-'purge_token')||jsonb_build_object('object_path',root.object_path);
end $$;

create or replace function public.tla_notes_attachment_access(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return tla_notes.attachment_payload(v_row);
end $$;
create or replace function public.tla_notes_export_attachment(p_ticket uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 if not exists(select 1 from tla_notes.export_grants g where g.id=p_ticket and g.owner_id=v_owner and g.session_id=tla_security.sid() and g.expires_at>statement_timestamp() and p_id=any(g.attachment_ids)) then raise exception using errcode='P0002',message='TLA_NOTES_EXPORT_NOT_FOUND';end if;
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner and status='ready';
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 return tla_notes.attachment_payload(v_row);
end $$;
create or replace function public.tla_notes_export(p_proof uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_data jsonb; v_ticket uuid; v_ids uuid[]; v_bytes bigint; v_count bigint;
begin
 -- A single-use existing security proof, bound to the caller's session and self target.
 perform public.tla_security_consume(p_proof,'notes_export',v_owner);
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57735));
 delete from tla_notes.export_grants where owner_id=v_owner and expires_at<=clock_timestamp();
 if exists(select 1 from tla_notes.attachments where owner_id=v_owner and purge_token is not null) then raise exception using errcode='22023',message='TLA_NOTES_CLEANUP_ACTIVE';end if;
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
  'attachments',(select coalesce(jsonb_agg(to_jsonb(a)-'owner_id'-'operation_token'-'object_path'-'purge_token' order by a.id),'[]'::jsonb) from tla_notes.attachments a where a.owner_id=v_owner)
 ) into v_data;
 if octet_length(v_data::text)>33554432 then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_LIMIT';end if;
 select coalesce(array_agg((a->>'id')::uuid),array[]::uuid[]),coalesce(sum((a->>'bytes')::bigint),0) into v_ids,v_bytes
 from jsonb_array_elements(v_data->'attachments') a where a->>'status'='ready';
 if v_bytes>104857600 or cardinality(v_ids)>1000 then raise exception using errcode='22023',message='TLA_NOTES_EXPORT_LIMIT';end if;
 insert into tla_notes.export_grants(owner_id,session_id,attachment_ids) values(v_owner,tla_security.sid(),v_ids) returning id into v_ticket;
 return jsonb_build_object('ticket',v_ticket,'manifest',v_data);
end $$;
create or replace function public.tla_notes_attachment_state(p_id uuid,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 if p_action is null or p_action not in ('remove','restore') then raise invalid_parameter_value; end if;
 perform 1 from tla_notes.documents d join tla_notes.attachments a on a.owner_id=d.owner_id and a.document_id=d.id where a.id=p_id and a.owner_id=v_owner for update of d;
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_row.status<>'ready' or v_row.purge_token is not null or not exists(select 1 from tla_notes.documents where owner_id=v_owner and id=v_row.document_id and archived_at is null and deleted_at is null) then raise invalid_parameter_value; end if;
 if (p_action='remove' and v_row.removed_at is not null) or (p_action='restore' and v_row.removed_at is null) then return to_jsonb(v_row)-'operation_token'-'purge_token';end if;
 perform tla_notes.snapshot_attachment_change(v_owner,v_row.document_id);
 update tla_notes.attachments set removed_at=case when p_action='remove' then coalesce(removed_at,clock_timestamp()) else null end,updated_at=clock_timestamp()
 where id=p_id and owner_id=v_owner returning * into v_row;
 return to_jsonb(v_row)-'operation_token'-'purge_token';
end $$;
create or replace function public.tla_notes_attachment_finish(p_owner uuid,p_id uuid,p_token uuid,p_result text,p_sha256 text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row tla_notes.attachments%rowtype; v_meta jsonb;
begin
 if p_result is null or p_result not in ('ready','failed','discarded') then raise invalid_parameter_value; end if;
 perform 1 from tla_notes.documents d join tla_notes.attachments a on a.owner_id=d.owner_id and a.document_id=d.id where a.id=p_id and a.owner_id=p_owner for update of d;
 select * into v_row from tla_notes.attachments where owner_id=p_owner and id=p_id and operation_token=p_token and source_attachment_id is null and purge_token is null for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 select metadata into v_meta from storage.objects where bucket_id='tla-notes-private' and name=v_row.object_path;
 if p_result='ready' then
  if v_row.status<>'uploading' or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or v_meta is null or coalesce(v_meta->>'size','')<>v_row.bytes::text then raise invalid_parameter_value; end if;
  perform tla_notes.snapshot_attachment_change(p_owner,v_row.document_id);
 elsif p_result='discarded' then
  if v_row.status<>'deleting' or v_meta is not null then raise invalid_parameter_value; end if;
  delete from tla_notes.attachments where owner_id=p_owner and id=p_id;
  return jsonb_build_object('status','discarded');
 end if;
 update tla_notes.attachments set status=p_result,operation_token=null,sha256=case when p_result='ready' then p_sha256 else null end,updated_at=clock_timestamp()
 where owner_id=p_owner and id=p_id returning * into v_row;
 return to_jsonb(v_row)-'operation_token';
end $$;
create or replace function public.tla_notes_duplicate(p_id uuid,p_new_id uuid,p_expected bigint,p_version bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype; v tla_notes.versions%rowtype; n tla_notes.documents%rowtype; v_ids uuid[]; v_bytes bigint; v_count bigint; v_used bigint; v_total bigint; v_quota bigint;
begin
 if p_new_id is null or p_new_id=p_id or p_expected is null or p_expected<1 then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57725));
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if d.revision<>p_expected then return jsonb_build_object('status','conflict','revision',d.revision); end if;
 if d.deleted_at is not null then return jsonb_build_object('status','inactive','revision',d.revision); end if;
 select coalesce(array_agg(id order by id),array[]::uuid[]) into v_ids from tla_notes.attachments where owner_id=v_owner and document_id=p_id and status='ready' and removed_at is null and purge_token is null;
 if exists(select 1 from tla_notes.attachments where owner_id=v_owner and document_id=p_id and (status in ('uploading','deleting') or purge_token is not null)) then raise exception using errcode='22023',message='TLA_NOTES_ATTACHMENT_BUSY';end if;
 if p_version is not null then
  select * into v from tla_notes.versions where owner_id=v_owner and document_id=p_id and revision=p_version;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  d.title:=v.title; d.content:=v.content; d.content_schema_version:=v.content_schema_version;v_ids:=v.attachment_ids;
 end if;
 perform tla_notes.validate_content(d.content);
 perform tla_notes.assert_active_folder(v_owner,d.notebook_id);
 select * into n from tla_notes.documents where owner_id=v_owner and id=p_new_id;
 if found then return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');end if;
 select coalesce(sum(a.bytes),0),count(*) into v_bytes,v_count from tla_notes.attachments a join tla_notes.attachments root on root.owner_id=a.owner_id and root.id=coalesce(a.source_attachment_id,a.id) where a.owner_id=v_owner and a.document_id=p_id and a.id=any(v_ids) and a.status='ready' and a.purge_token is null and root.status='ready' and root.purge_token is null and root.source_attachment_id is null;
 if v_count<>cardinality(v_ids) then raise exception using errcode='22023',message='TLA_NOTES_ATTACHMENT_UNAVAILABLE';end if;
 select owner_max_bytes into v_quota from tla_notes.settings where singleton and enabled for share;
 if not found then raise insufficient_privilege;end if;
 select coalesce(sum(bytes),0),count(*) into v_used,v_total from tla_notes.attachments where owner_id=v_owner;
 if v_used+v_bytes>v_quota or v_total+v_count>1000 then raise exception using errcode='22023',message='TLA_NOTES_QUOTA';end if;
 insert into tla_notes.documents(id,owner_id,notebook_id,title,content,content_schema_version)
 values(p_new_id,v_owner,d.notebook_id,left(d.title,490)||' (cópia)',d.content,d.content_schema_version)
 on conflict(id) do nothing returning * into n;
 if not found then
  select * into n from tla_notes.documents where owner_id=v_owner and id=p_new_id;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
 end if;
 insert into tla_notes.document_tags(owner_id,document_id,tag_id) select v_owner,p_new_id,tag_id from tla_notes.document_tags where owner_id=v_owner and document_id=p_id;
 insert into tla_notes.attachments(id,owner_id,document_id,filename,mime,bytes,status,sha256,source_attachment_id)
 select gen_random_uuid(),v_owner,p_new_id,filename,mime,bytes,'ready',sha256,coalesce(source_attachment_id,id) from tla_notes.attachments where owner_id=v_owner and document_id=p_id and id=any(v_ids);
 return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
end $$;
create or replace function public.tla_notes_restore_version(p_id uuid,p_expected bigint,p_revision bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype; v tla_notes.versions%rowtype;
begin
 if p_expected is null or p_expected<1 or p_revision is null or p_revision<1 then raise invalid_parameter_value; end if;
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if d.revision<>p_expected then return jsonb_build_object('status','conflict','revision',d.revision); end if;
 if d.archived_at is not null or d.deleted_at is not null then return jsonb_build_object('status','inactive','revision',d.revision); end if;
 select * into v from tla_notes.versions where owner_id=v_owner and document_id=p_id and revision=p_revision;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 perform tla_notes.validate_content(v.content);
 if exists(select 1 from tla_notes.attachments where owner_id=v_owner and document_id=p_id and (purge_token is not null or status in ('uploading','deleting'))) or exists(select 1 from unnest(v.attachment_ids) x(id) where not exists(select 1 from tla_notes.attachments a join tla_notes.attachments root on root.owner_id=a.owner_id and root.id=coalesce(a.source_attachment_id,a.id) where a.id=x.id and a.owner_id=v_owner and a.document_id=p_id and a.status='ready' and a.purge_token is null and root.status='ready' and root.purge_token is null)) then raise exception using errcode='22023',message='TLA_NOTES_ATTACHMENT_UNAVAILABLE';end if;
 insert into tla_notes.versions(owner_id,document_id,revision,title,content,content_schema_version) values(v_owner,p_id,d.revision,d.title,d.content,d.content_schema_version) on conflict do nothing;
 update tla_notes.attachments set removed_at=case when id=any(v.attachment_ids) then null else coalesce(removed_at,clock_timestamp()) end,updated_at=clock_timestamp() where owner_id=v_owner and document_id=p_id and status='ready';
 update tla_notes.documents set title=v.title,content=v.content,content_schema_version=v.content_schema_version,revision=d.revision+1,updated_at=clock_timestamp()
 where owner_id=v_owner and id=p_id returning * into d;
 return jsonb_build_object('status','saved','document',to_jsonb(d)-'owner_id'-'plain_text');
end $$;
create or replace function public.tla_notes_state(p_id uuid,p_expected bigint,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_expected is null or p_expected<1 or p_action is null or p_action not in ('pin','unpin','favorite','unfavorite','archive','unarchive','trash','restore') then raise invalid_parameter_value; end if;
 select * into v_doc from tla_notes.documents where id=p_id and owner_id=v_owner for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_doc.revision<>p_expected then return jsonb_build_object('status','conflict','revision',v_doc.revision); end if;
 if (v_doc.deleted_at is not null and p_action<>'restore') or (v_doc.archived_at is not null and p_action not in ('unarchive','trash','restore')) then
  return jsonb_build_object('status','inactive','revision',v_doc.revision);
 end if;
 if p_action='restore' and exists(select 1 from tla_notes.attachments where owner_id=v_owner and document_id=p_id and purge_token is not null) then return jsonb_build_object('status','cleanup_active','revision',v_doc.revision);end if;
 update tla_notes.documents set
  pinned=case p_action when 'pin' then true when 'unpin' then false else pinned end,
  favorite=case p_action when 'favorite' then true when 'unfavorite' then false else favorite end,
  archived_at=case p_action when 'archive' then clock_timestamp() when 'unarchive' then null else archived_at end,
  deleted_at=case p_action when 'trash' then clock_timestamp() when 'restore' then null else deleted_at end,
  revision=revision+1,updated_at=clock_timestamp()
 where id=p_id and owner_id=v_owner returning * into v_doc;
 return jsonb_build_object('status','saved','document',to_jsonb(v_doc)-'owner_id');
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
  if v_row.source_attachment_id is not null or v_row.purge_token is not null or v_row.document_id<>p_document or v_row.filename<>btrim(p_filename) or v_row.bytes<>p_bytes then raise invalid_parameter_value; end if;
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
create function public.tla_notes_create_in_folder(p_id uuid,p_title text,p_content jsonb,p_notebook uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_id is null or p_title is null or length(p_title)>500 then raise invalid_parameter_value; end if;
 perform tla_notes.validate_content(p_content);
 if btrim(p_title)='' and btrim(tla_notes.plain_text(p_content))='' then raise exception using errcode='22023',message='TLA_NOTES_EMPTY'; end if;
 perform tla_notes.lock_organization(v_owner);
 perform tla_notes.assert_active_folder(v_owner,p_notebook);
 insert into tla_notes.documents(id,owner_id,title,content,notebook_id) values(p_id,v_owner,p_title,p_content,p_notebook)
 on conflict(id) do nothing returning * into v_doc;
 if not found then
  select * into v_doc from tla_notes.documents where id=p_id and owner_id=v_owner;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 end if;
 return to_jsonb(v_doc)-'owner_id';
end $$;

-- The cleanup worker is a separate, explicitly authorized operation, not a browser endpoint.
-- Advisory lock ordering matches quota and export, then document and attachment row locks.
create function public.tla_notes_cleanup_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare a tla_notes.attachments%rowtype; d tla_notes.documents%rowtype; s tla_notes.settings%rowtype; candidate record; cutoff timestamptz; t uuid;
begin
 select * into s from tla_notes.settings where singleton;
 if not tla_notes.retention_ready() then return jsonb_build_object('status','retention_paused');end if;
 cutoff:=statement_timestamp()-make_interval(days=>s.trash_days);
 -- Prefer logical references so roots become eligible only after their last reference is removed.
 for candidate in select x.owner_id,x.document_id,x.id from tla_notes.attachments x join tla_notes.documents n on n.owner_id=x.owner_id and n.id=x.document_id
  where ((x.status='ready' and (x.removed_at<cutoff or n.deleted_at<cutoff) and (x.purge_token is null or x.purge_started_at<statement_timestamp()-interval '15 minutes'))
     or (x.status in ('pending','failed') and x.updated_at<statement_timestamp()-interval '24 hours' and not exists(select 1 from storage.objects o where o.bucket_id='tla-notes-private' and o.name=x.object_path)))
  and not exists(select 1 from tla_notes.versions v where v.owner_id=x.owner_id and v.document_id=x.document_id and v.attachment_ids @> array[x.id])
  and not exists(select 1 from tla_notes.attachments alias where alias.owner_id=x.owner_id and alias.source_attachment_id=x.id)
  and not exists(select 1 from tla_notes.export_grants g where g.owner_id=x.owner_id and g.expires_at>statement_timestamp())
  order by (x.source_attachment_id is null),x.updated_at,x.id limit 50
 loop
  -- Transaction-scoped try-lock avoids waiting behind interactive edits.
  if not pg_try_advisory_xact_lock(hashtextextended(candidate.owner_id::text,57725)) then continue;end if;
  if not pg_try_advisory_xact_lock(hashtextextended(candidate.owner_id::text,57735)) then continue;end if;
  select * into d from tla_notes.documents where owner_id=candidate.owner_id and id=candidate.document_id for update skip locked;
  if not found then continue;end if;
  select * into a from tla_notes.attachments where owner_id=candidate.owner_id and id=candidate.id for update skip locked;
  if not found then continue;end if;
  select * into s from tla_notes.settings where singleton for share;
  if not tla_notes.retention_ready() then return jsonb_build_object('status','retention_paused');end if;
  cutoff:=statement_timestamp()-make_interval(days=>s.trash_days);
  if exists(select 1 from tla_notes.versions v where v.owner_id=a.owner_id and v.document_id=a.document_id and v.attachment_ids @> array[a.id]) or exists(select 1 from tla_notes.attachments x where x.owner_id=a.owner_id and x.source_attachment_id=a.id) or exists(select 1 from tla_notes.export_grants g where g.owner_id=a.owner_id and g.expires_at>statement_timestamp()) then continue;end if;
  if a.status in ('pending','failed') and a.updated_at<statement_timestamp()-interval '24 hours' and not exists(select 1 from storage.objects o where o.bucket_id='tla-notes-private' and o.name=a.object_path) then
   delete from tla_notes.attachments where id=a.id and owner_id=a.owner_id;
   insert into tla_notes.retention_audit(action,owner_id,document_id,affected_count) values('expired_reservation_prune',a.owner_id,a.document_id,1);
   return jsonb_build_object('status','reservation_pruned');
  end if;
  if a.status<>'ready' or (a.removed_at is null or a.removed_at>=cutoff) and (d.deleted_at is null or d.deleted_at>=cutoff) or (a.purge_token is not null and a.purge_started_at>=statement_timestamp()-interval '15 minutes') then continue;end if;
  if s.backup_verified_at<a.updated_at or s.backup_verified_at<coalesce(d.deleted_at,a.removed_at) then continue;end if;
  if a.source_attachment_id is not null then
   delete from tla_notes.attachments where id=a.id and owner_id=a.owner_id;
   insert into tla_notes.retention_audit(action,owner_id,document_id,affected_count) values('expired_reference_prune',a.owner_id,a.document_id,1);
   return jsonb_build_object('status','reference_pruned');
  end if;
  t:=gen_random_uuid();
  update tla_notes.attachments set purge_token=t,purge_started_at=clock_timestamp() where owner_id=a.owner_id and id=a.id;
  return jsonb_build_object('status','claimed','id',a.id,'token',t,'object_path',a.object_path);
 end loop;
 return jsonb_build_object('status','empty');
end $$;
create function public.tla_notes_cleanup_finish(p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a tla_notes.attachments%rowtype;
begin
 select * into a from tla_notes.attachments where id=p_id and purge_token=p_token and source_attachment_id is null for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 -- This call never deletes storage metadata. Only the Storage API removes the object.
 if exists(select 1 from storage.objects where bucket_id='tla-notes-private' and name=a.object_path) then raise exception using errcode='22023',message='TLA_NOTES_OBJECT_PRESENT';end if;
 if exists(select 1 from tla_notes.versions v where v.owner_id=a.owner_id and v.document_id=a.document_id and v.attachment_ids @> array[a.id]) then raise invalid_parameter_value;end if;
 delete from tla_notes.attachments where id=a.id and owner_id=a.owner_id;
 insert into tla_notes.retention_audit(action,owner_id,document_id,affected_count) values('expired_attachment_purge',a.owner_id,a.document_id,1);
 return jsonb_build_object('status','purged');
end $$;

create or replace function tla_notes.retention_inventory() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'expired_versions',(select count(*) from tla_notes.versions where created_at<statement_timestamp()-make_interval(days=>s.history_days)),
 'expired_trashed_notes',(select count(*) from tla_notes.documents where deleted_at<statement_timestamp()-make_interval(days=>s.trash_days)),
 'expired_removed_attachments',(select count(*) from tla_notes.attachments where removed_at<statement_timestamp()-make_interval(days=>s.trash_days)),
 'stale_uploads',(select count(*) from tla_notes.attachments where status in ('pending','failed','uploading','deleting') and updated_at<statement_timestamp()-interval '24 hours'),
 'unreferenced_objects',(select count(*) from storage.objects o where o.bucket_id='tla-notes-private' and not exists(select 1 from tla_notes.attachments a where a.source_attachment_id is null and a.object_path=o.name)),
 'missing_ready_objects',(select count(*) from tla_notes.attachments a where a.status='ready' and a.source_attachment_id is null and not exists(select 1 from storage.objects o where o.bucket_id='tla-notes-private' and o.name=a.object_path)),
 'pending_physical_cleanup',(select count(*) from tla_notes.attachments where purge_token is not null)
 ) from tla_notes.settings s where singleton
$$;

revoke all on function tla_notes.capture_attachment_snapshot(),tla_notes.snapshot_attachment_change(uuid,uuid),tla_notes.attachment_payload(tla_notes.attachments) from public,anon,authenticated,service_role;
revoke all on function public.tla_notes_create_in_folder(uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_create_in_folder(uuid,text,jsonb,uuid) to authenticated;
revoke all on function public.tla_notes_cleanup_claim(),public.tla_notes_cleanup_finish(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_cleanup_claim(),public.tla_notes_cleanup_finish(uuid,uuid) to service_role;
-- The ADMIN only needs the count, never note titles or task content.
create function public.tla_notes_unread_count() returns bigint
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 perform tla_notes.process_reminders(v_owner);
 return (select count(*) from tla_notes.reminders r join tla_notes.documents d on d.owner_id=r.owner_id and d.id=r.document_id where r.owner_id=v_owner and r.status='due' and r.read_at is null and d.archived_at is null and d.deleted_at is null and tla_notes.reminder_eligible(d.content,r.task_id));
end $$;
create or replace function public.tla_notes_attachments(p_document uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if not exists(select 1 from tla_notes.documents where id=p_document and owner_id=v_owner) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';end if;
 return (select jsonb_build_object('items',coalesce((select jsonb_agg((to_jsonb(a)-'owner_id'-'operation_token'-'object_path'-'sha256'-'purge_token')||jsonb_build_object('cleanup_pending',a.purge_token is not null) order by a.created_at,a.id) from tla_notes.attachments a where a.owner_id=v_owner and a.document_id=p_document),'[]'::jsonb),
 'used_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments where owner_id=v_owner),
 'max_bytes',s.owner_max_bytes,'file_max_bytes',least(s.attachment_max_bytes,15728640)) from tla_notes.settings s where singleton);
end $$;
revoke all on function public.tla_notes_unread_count() from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_unread_count() to authenticated;

commit;
