-- TLA 5.7.9 additive private inline image grammar and same-document ownership.
-- Production requires encrypted backup and exact schema rehearsal; this draft is not applied.
begin;
do $$
begin
 if (select md5(prosrc) from pg_proc where oid='tla_notes.validate_node(jsonb,text,integer,integer)'::regprocedure) is distinct from 'c60df4bdd614806601f59a6244123fd9'
 or (select md5(prosrc) from pg_proc where oid='tla_notes.plain_text(jsonb)'::regprocedure) is distinct from '2bf39e1cea1b2c15f8e7937c5c8570a9'
 or (select md5(prosrc) from pg_proc where oid='public.tla_notes_attachment_state(uuid,text)'::regprocedure) is distinct from '14e66a0688ea7576a5d6eaf8946d9780'
 or (select md5(prosrc) from pg_proc where oid='public.tla_notes_duplicate(uuid,uuid,bigint,bigint)'::regprocedure) is distinct from 'ac7a3ae1b5213932936399d52803cef8' then
  raise exception 'TLA_NOTES_SCHEMA_DRIFT: review exact deployed function bodies';
 end if;
end $$;
create or replace function tla_notes.validate_node(p_node jsonb,p_parent text,p_depth int,p_sections int)
returns void language plpgsql immutable set search_path='' as $$
declare t text; a jsonb; c jsonb; n jsonb; m jsonb; mt text; v_url text; allowed text[];
begin
 if p_depth>16 or p_sections>5 or jsonb_typeof(p_node) is distinct from 'object' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 t:=p_node->>'type'; a:=p_node->'attrs'; c:=p_node->'content';
 allowed:=case p_parent
 when 'root' then array['doc']
 when 'doc' then array['paragraph','heading','bulletList','orderedList','taskList','section','table','blockquote','image']
 when 'section' then array['paragraph','heading','bulletList','orderedList','taskList','section','table','blockquote','image']
 when 'paragraph' then array['text','hardBreak']
 when 'heading' then array['text','hardBreak']
 when 'blockquote' then array['paragraph']
 when 'bulletList' then array['listItem']
 when 'orderedList' then array['listItem']
 when 'listItem' then array['paragraph','bulletList','orderedList']
 when 'taskList' then array['taskItem']
 when 'taskItem' then array['paragraph']
 when 'table' then array['tableRow']
 when 'tableRow' then array['tableCell','tableHeader']
 when 'tableCell' then array['paragraph']
 when 'tableHeader' then array['paragraph']
 else array[]::text[] end;
 if t is null or not(t=any(allowed)) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if t='image' then
  if (p_node-'type'-'attrs')<>'{}'::jsonb or jsonb_typeof(a) is distinct from 'object'
   or (a-'attachmentId'-'alt')<>'{}'::jsonb or coalesce(a->>'attachmentId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   or jsonb_typeof(a->'alt') is distinct from 'string' or length(a->>'alt')>180 then
   raise exception using errcode='22023',message='TLA_NOTES_INVALID_IMAGE';end if;
  return;
 end if;
 if t='text' then
  if (p_node-'type'-'text'-'marks')<>'{}'::jsonb or jsonb_typeof(p_node->'text') is distinct from 'string' or length(p_node->>'text')=0
   or jsonb_typeof(coalesce(p_node->'marks','[]'::jsonb)) is distinct from 'array' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  if jsonb_array_length(coalesce(p_node->'marks','[]'::jsonb))>9 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  for m in select value from jsonb_array_elements(coalesce(p_node->'marks','[]'::jsonb)) loop
   mt:=m->>'type';
   if jsonb_typeof(m) is distinct from 'object' or mt is null then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   if mt in ('bold','italic','underline','strike','code') then
    if (m-'type')<>'{}'::jsonb then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   elsif mt in ('color','highlight') then
    if (m-'type'-'attrs')<>'{}'::jsonb or jsonb_typeof(m->'attrs') is distinct from 'object' or ((m->'attrs')-'color'::text)<>'{}'::jsonb
    or coalesce(m->'attrs'->>'color','') !~ '^#[0-9A-Fa-f]{6}$' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   elsif mt='link' then
    v_url:=m->'attrs'->>'href';
    if (m-'type'-'attrs')<>'{}'::jsonb or jsonb_typeof(m->'attrs') is distinct from 'object' or ((m->'attrs')-'href'::text)<>'{}'::jsonb
    or v_url is null or length(v_url)>2048 or v_url !~* '^https?://[^[:space:]<>]+$' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   else raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(coalesce(p_node->'marks','[]'::jsonb)) x group by x->>'type' having count(*)>1) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  return;
 end if;
 if t='hardBreak' then
  if p_node<>'{"type":"hardBreak"}'::jsonb then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;return;
 end if;
 if (p_node-'type'-'attrs'-'content')<>'{}'::jsonb then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if t='heading' then
  if coalesce(a,'{}'::jsonb) not in ('{"level":1}'::jsonb,'{"level":2}'::jsonb,'{"level":3}'::jsonb) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 elsif t='section' then
  if jsonb_typeof(a) is distinct from 'object' or (a-'title')<>'{}'::jsonb or jsonb_typeof(a->'title') is distinct from 'string' or length(a->>'title')>200 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  p_sections:=p_sections+1;if p_sections>5 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 elsif t='taskItem' then
  if jsonb_typeof(a) is distinct from 'object' or (a-'id'-'checked')<>'{}'::jsonb or coalesce(a->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(a->'checked') is distinct from 'boolean' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 elsif p_node ? 'attrs' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT';
 end if;
 if jsonb_typeof(coalesce(c,'[]'::jsonb)) is distinct from 'array' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if t='doc' and c is null then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if t in ('table','tableRow','tableCell','tableHeader','bulletList','orderedList','listItem','taskList','taskItem','blockquote') and jsonb_array_length(coalesce(c,'[]'::jsonb))=0 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if jsonb_array_length(coalesce(c,'[]'::jsonb))>2000 or (t='table' and jsonb_array_length(c)>100) or (t='tableRow' and jsonb_array_length(c)>20) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if t='table' then
  if exists(select 1 from jsonb_array_elements(c) r where jsonb_typeof(r->'content') is distinct from 'array') then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  if exists(select 1 from jsonb_array_elements(c) r where jsonb_array_length(r->'content')<>jsonb_array_length(c->0->'content')) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 end if;
 for n in select value from jsonb_array_elements(coalesce(c,'[]'::jsonb)) loop perform tla_notes.validate_node(n,t,p_depth+1,p_sections);end loop;
end $$;
create or replace function tla_notes.plain_text(p_content jsonb) returns text
language sql immutable strict set search_path='' as $$
 select coalesce(string_agg(case n->>'type' when 'section' then n->'attrs'->>'title' when 'image' then n->'attrs'->>'alt' else n->>'text' end,' '),'') from jsonb_path_query(p_content,'strict $.** ? (@.type == "text" || @.type == "section" || @.type == "image")','{}'::jsonb,true) n
$$;

-- A logical root attachment ID remains stable when existing duplicate RPC creates
-- a new same-owner alias. No URL or physical storage path is stored in the document.
create function tla_notes.image_ids(p_content jsonb) returns uuid[]
language sql immutable strict set search_path='' as $$
 select coalesce(array_agg(distinct (n->'attrs'->>'attachmentId')::uuid),array[]::uuid[])
 from jsonb_path_query(p_content,'strict $.** ? (@.type == "image")','{}'::jsonb,true) n
$$;
create function tla_notes.replace_removed_image(p_node jsonb,p_id uuid) returns jsonb
language plpgsql immutable strict set search_path='' as $$
declare child jsonb; children jsonb:='[]'::jsonb;
begin
 if p_node->>'type'='image' and (p_node->'attrs'->>'attachmentId')::uuid=p_id then
  return jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text','[Imagem removida: '||coalesce(nullif(p_node->'attrs'->>'alt',''),'imagem')||']')));
 end if;
 if jsonb_typeof(p_node->'content') is distinct from 'array' then return p_node;end if;
 for child in select value from jsonb_array_elements(p_node->'content') loop
  children:=children||jsonb_build_array(tla_notes.replace_removed_image(child,p_id));
 end loop;
 return jsonb_set(p_node,'{content}',children,false);
end $$;
create function tla_notes.mark_image_schema() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if cardinality(tla_notes.image_ids(new.content))>0 then new.content_schema_version:=greatest(new.content_schema_version,2);end if;
 return new;
end $$;
create trigger notes_image_schema before insert or update of content on tla_notes.documents
for each row execute function tla_notes.mark_image_schema();

-- Immediate SECURITY INVOKER validation runs inside the existing authorized write RPC.
-- PostgreSQL versions before 18 can execute deferred events under the commit-time role.
-- Duplicate/recovery stage the document, create its aliases, then set the final content
-- in the same transaction. No direct schema or table privileges are granted.
create function tla_notes.assert_document_images() returns trigger
language plpgsql security invoker set search_path='' as $$
declare refs uuid[];
begin
 if tg_op='UPDATE' and new.content is not distinct from old.content and new.owner_id=old.owner_id then return null;end if;
 refs:=tla_notes.image_ids(new.content);
 if cardinality(refs)=0 then return null;end if;
 if exists(select 1 from unnest(refs) r(id) where not exists(
  select 1 from tla_notes.attachments a join tla_notes.attachments root
   on root.owner_id=a.owner_id and root.id=coalesce(a.source_attachment_id,a.id)
  where a.owner_id=new.owner_id and a.document_id=new.id and coalesce(a.source_attachment_id,a.id)=r.id
   and a.status='ready' and a.removed_at is null and a.purge_token is null
   and a.mime in ('image/png','image/jpeg','image/gif','image/webp')
   and root.source_attachment_id is null and root.status='ready' and root.purge_token is null
   and root.sha256=a.sha256 and root.bytes=a.bytes and root.mime=a.mime
 )) then raise exception using errcode='22023',message='TLA_NOTES_IMAGE_UNAVAILABLE';end if;
 return null;
end $$;
create trigger notes_image_refs_guard after insert or update of content,owner_id on tla_notes.documents
for each row execute function tla_notes.assert_document_images();

-- A template has no private attachment association. Preserve text placeholders in UI;
-- reject any forged media references at the database boundary.
alter table tla_notes.templates add constraint notes_templates_no_image_refs
 check(cardinality(tla_notes.image_ids(content))=0) not valid;
alter table tla_notes.templates validate constraint notes_templates_no_image_refs;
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
 if p_action='remove' and not exists(
  select 1 from tla_notes.attachments a where a.owner_id=v_owner and a.document_id=v_row.document_id
   and a.status='ready' and a.removed_at is null and a.purge_token is null
   and coalesce(a.source_attachment_id,a.id)=coalesce(v_row.source_attachment_id,v_row.id)) then
  update tla_notes.documents set content=tla_notes.replace_removed_image(content,coalesce(v_row.source_attachment_id,v_row.id))
   where owner_id=v_owner and id=v_row.document_id
   and coalesce(v_row.source_attachment_id,v_row.id)=any(tla_notes.image_ids(content));
 end if;
 return to_jsonb(v_row)-'operation_token'-'purge_token';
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
 values(p_new_id,v_owner,d.notebook_id,left(d.title,490)||' (cópia)',case when cardinality(tla_notes.image_ids(d.content))>0 then '{"type":"doc","content":[]}'::jsonb else d.content end,d.content_schema_version)
 on conflict(id) do nothing returning * into n;
 if not found then
  select * into n from tla_notes.documents where owner_id=v_owner and id=p_new_id;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
 end if;
 insert into tla_notes.document_tags(owner_id,document_id,tag_id) select v_owner,p_new_id,tag_id from tla_notes.document_tags where owner_id=v_owner and document_id=p_id;
 insert into tla_notes.attachments(id,owner_id,document_id,filename,mime,bytes,status,sha256,source_attachment_id)
 select gen_random_uuid(),v_owner,p_new_id,filename,mime,bytes,'ready',sha256,coalesce(source_attachment_id,id) from tla_notes.attachments where owner_id=v_owner and document_id=p_id and id=any(v_ids);
 if n.content is distinct from d.content then
  update tla_notes.documents set content=d.content where id=p_new_id and owner_id=v_owner returning * into n;
 end if;
 return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
end $$;

-- Create a separate recovery copy atomically with only the referenced image aliases.
-- Original note and its current revision are never overwritten.
create function public.tla_notes_recover_image_copy(p_source_id uuid,p_new_id uuid,p_title text,p_content jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype; n tla_notes.documents%rowtype; refs uuid[]; chosen uuid[]; v_bytes bigint; v_count bigint; v_used bigint; v_total bigint; v_quota bigint;
begin
 if p_source_id is null or p_new_id is null or p_source_id=p_new_id or p_title is null or length(p_title)>500 then raise invalid_parameter_value;end if;
 perform tla_notes.validate_content(p_content);
 refs:=tla_notes.image_ids(p_content);
 if cardinality(refs)=0 then raise invalid_parameter_value;end if;
 perform tla_notes.lock_organization(v_owner);
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text,57725));
 select * into n from tla_notes.documents where owner_id=v_owner and id=p_new_id;
 if found then
  if n.title is distinct from p_title or n.content is distinct from p_content then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
 end if;
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_source_id and deleted_at is null for update;
 if not found then return jsonb_build_object('status','images_unavailable');end if;
 select coalesce(array_agg(x.id),array[]::uuid[]),coalesce(sum(x.bytes),0),count(*) into chosen,v_bytes,v_count from (
  select distinct on (coalesce(a.source_attachment_id,a.id)) a.id,a.bytes
  from tla_notes.attachments a join tla_notes.attachments root on root.owner_id=a.owner_id and root.id=coalesce(a.source_attachment_id,a.id)
  where a.owner_id=v_owner and a.document_id=d.id and coalesce(a.source_attachment_id,a.id)=any(refs)
   and a.status='ready' and a.removed_at is null and a.purge_token is null
   and a.mime in ('image/png','image/jpeg','image/gif','image/webp')
   and root.source_attachment_id is null and root.status='ready' and root.purge_token is null
   and root.bytes=a.bytes and root.sha256=a.sha256 and root.mime=a.mime
  order by coalesce(a.source_attachment_id,a.id),a.id
 ) x;
 if v_count<>cardinality(refs) then return jsonb_build_object('status','images_unavailable');end if;
 select owner_max_bytes into v_quota from tla_notes.settings where singleton and enabled for share;
 if not found then raise insufficient_privilege;end if;
 select coalesce(sum(bytes),0),count(*) into v_used,v_total from tla_notes.attachments where owner_id=v_owner;
 if v_used+v_bytes>v_quota or v_total+v_count>1000 then raise exception using errcode='22023',message='TLA_NOTES_QUOTA';end if;
 insert into tla_notes.documents(id,owner_id,title,content,content_schema_version)
 values(p_new_id,v_owner,p_title,'{"type":"doc","content":[]}'::jsonb,2) returning * into n;
 insert into tla_notes.attachments(id,owner_id,document_id,filename,mime,bytes,status,sha256,source_attachment_id)
 select gen_random_uuid(),v_owner,p_new_id,filename,mime,bytes,'ready',sha256,coalesce(source_attachment_id,id)
 from tla_notes.attachments where owner_id=v_owner and document_id=d.id and id=any(chosen);
 update tla_notes.documents set content=p_content where id=p_new_id and owner_id=v_owner returning * into n;
 return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
end $$;
revoke all on function tla_notes.image_ids(jsonb),tla_notes.replace_removed_image(jsonb,uuid),tla_notes.mark_image_schema(),tla_notes.assert_document_images() from public,anon,authenticated;
revoke all on function public.tla_notes_recover_image_copy(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tla_notes_recover_image_copy(uuid,uuid,text,jsonb) to authenticated;
do $$
begin
 if has_schema_privilege('authenticated','tla_notes','USAGE') or has_schema_privilege('anon','tla_notes','USAGE') then
  raise exception 'TLA_NOTES_PRIVATE_SCHEMA_EXPOSED';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
