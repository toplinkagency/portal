-- TLA 5.7.7: initial guarded document API. Feature remains disabled.
begin;
create function tla_notes.actor() returns uuid language plpgsql stable security invoker set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
 if v_owner is null or public.tla_session_allowed(false) is distinct from true then
  raise exception using errcode='42501',message='TLA_NOTES_ACCESS_DENIED';
 end if;
 if not exists(select 1 from tla_notes.settings where singleton and enabled) then
  raise exception using errcode='42501',message='TLA_NOTES_DISABLED';
 end if;
 return v_owner;
end $$;

-- Initial safe document format: paragraphs/headings containing text and line breaks.
-- Further block types must extend this validator and its tests before release.
create function tla_notes.validate_content(p_doc jsonb) returns void language plpgsql immutable set search_path='' as $$
declare b jsonb; n jsonb; m jsonb;
begin
 if p_doc is null or jsonb_typeof(p_doc) is distinct from 'object' or p_doc->>'type' is distinct from 'doc'
 or jsonb_typeof(p_doc->'content') is distinct from 'array' or (p_doc - 'type' - 'content') <> '{}'::jsonb
 or octet_length(p_doc::text)>1048576 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 if jsonb_array_length(p_doc->'content')>2000 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 for b in select value from jsonb_array_elements(p_doc->'content') loop
  if jsonb_typeof(b) is distinct from 'object' or coalesce(b->>'type','') not in ('paragraph','heading')
  or (b - 'type' - 'content' - 'attrs') <> '{}'::jsonb then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  if b->>'type'='heading' then
   if coalesce(b->'attrs','{}'::jsonb) not in ('{"level":1}'::jsonb,'{"level":2}'::jsonb,'{"level":3}'::jsonb) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  elsif b ? 'attrs' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  if jsonb_typeof(coalesce(b->'content','[]'::jsonb)) is distinct from 'array' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
  for n in select value from jsonb_array_elements(coalesce(b->'content','[]'::jsonb)) loop
   if n='{"type":"hardBreak"}'::jsonb then continue; end if;
   if jsonb_typeof(n) is distinct from 'object' or n->>'type' is distinct from 'text' or jsonb_typeof(n->'text') is distinct from 'string'
   or length(n->>'text')=0 or (n - 'type' - 'text' - 'marks')<>'{}'::jsonb
   or jsonb_typeof(coalesce(n->'marks','[]'::jsonb)) is distinct from 'array' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   for m in select value from jsonb_array_elements(coalesce(n->'marks','[]'::jsonb)) loop
    if m not in ('{"type":"bold"}'::jsonb,'{"type":"italic"}'::jsonb,'{"type":"underline"}'::jsonb,'{"type":"strike"}'::jsonb,'{"type":"code"}'::jsonb) then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
   end loop;
  end loop;
 end loop;
end $$;

create function public.tla_notes_status() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.tla_session_allowed(false) is distinct from true then raise insufficient_privilege; end if;
 return exists(select 1 from tla_notes.settings where singleton and enabled);
end $$;

create function public.tla_notes_list(p_view text default 'active',p_limit int default 50,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if p_view is null or p_view not in ('active','quick','pinned','favorites','archive','trash') or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 100000 then raise invalid_parameter_value; end if;
 return (select coalesce(jsonb_agg(to_jsonb(d) order by d.pinned desc,d.updated_at desc,d.id),'[]'::jsonb) from (
 select id,notebook_id,title,revision,pinned,favorite,created_at,updated_at,archived_at,deleted_at
 from tla_notes.documents where owner_id=v_owner and
 case p_view when 'trash' then deleted_at is not null
 when 'archive' then deleted_at is null and archived_at is not null
 else deleted_at is null and archived_at is null and
 case p_view when 'quick' then notebook_id is null when 'pinned' then pinned when 'favorites' then favorite else true end end
 order by pinned desc,updated_at desc,id limit p_limit offset p_offset) d);
end $$;

create function public.tla_notes_read(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc jsonb;
begin
 select to_jsonb(d)-'owner_id' into v_doc from tla_notes.documents d where id=p_id and owner_id=v_owner;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return v_doc;
end $$;

create function public.tla_notes_create(p_id uuid,p_title text,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_id is null or p_title is null or length(p_title)>500 then raise invalid_parameter_value; end if;
 perform tla_notes.validate_content(p_content);
 if btrim(p_title)='' and not exists(select 1 from jsonb_path_query(p_content,'$.content[*].content[*] ? (@.type == "text")') as q where btrim(q->>'text')<>'') then raise exception using errcode='22023',message='TLA_NOTES_EMPTY'; end if;
 insert into tla_notes.documents(id,owner_id,title,content) values(p_id,v_owner,p_title,p_content)
 on conflict(id) do nothing returning * into v_doc;
 if not found then
  select * into v_doc from tla_notes.documents where id=p_id and owner_id=v_owner;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 end if;
 return to_jsonb(v_doc)-'owner_id';
end $$;

create function public.tla_notes_save(p_id uuid,p_expected bigint,p_title text,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_expected is null or p_expected<1 or p_title is null or length(p_title)>500 then raise invalid_parameter_value; end if;
 perform tla_notes.validate_content(p_content);
 select * into v_doc from tla_notes.documents where id=p_id and owner_id=v_owner for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_doc.revision<>p_expected then
  return jsonb_build_object('status','conflict','revision',v_doc.revision);
 end if;
 if v_doc.deleted_at is not null or v_doc.archived_at is not null then return jsonb_build_object('status','inactive','revision',v_doc.revision); end if;
 if v_doc.title=p_title and v_doc.content=p_content then return jsonb_build_object('status','saved','revision',v_doc.revision,'updated_at',v_doc.updated_at); end if;
 -- Preserve a snapshot on the first change and at most once per five minutes thereafter.
 if not exists(select 1 from tla_notes.versions where owner_id=v_owner and document_id=p_id and created_at>statement_timestamp()-interval '5 minutes') then
  insert into tla_notes.versions(owner_id,document_id,revision,title,content,content_schema_version)
  values(v_owner,p_id,v_doc.revision,v_doc.title,v_doc.content,v_doc.content_schema_version) on conflict do nothing;
 end if;
 update tla_notes.documents set title=p_title,content=p_content,revision=revision+1,updated_at=clock_timestamp()
 where id=p_id and owner_id=v_owner returning * into v_doc;
 return jsonb_build_object('status','saved','revision',v_doc.revision,'updated_at',v_doc.updated_at);
end $$;

create function public.tla_notes_state(p_id uuid,p_expected bigint,p_action text) returns jsonb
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
 update tla_notes.documents set
  pinned=case p_action when 'pin' then true when 'unpin' then false else pinned end,
  favorite=case p_action when 'favorite' then true when 'unfavorite' then false else favorite end,
  archived_at=case p_action when 'archive' then clock_timestamp() when 'unarchive' then null else archived_at end,
  deleted_at=case p_action when 'trash' then clock_timestamp() when 'restore' then null else deleted_at end,
  revision=revision+1,updated_at=clock_timestamp()
 where id=p_id and owner_id=v_owner returning * into v_doc;
 return jsonb_build_object('status','saved','document',to_jsonb(v_doc)-'owner_id');
end $$;

revoke all on function tla_notes.actor(),tla_notes.validate_content(jsonb) from public,anon,authenticated;
revoke all on function public.tla_notes_status(),public.tla_notes_list(text,int,int),public.tla_notes_read(uuid),public.tla_notes_create(uuid,text,jsonb),public.tla_notes_save(uuid,bigint,text,jsonb),public.tla_notes_state(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.tla_notes_status(),public.tla_notes_list(text,int,int),public.tla_notes_read(uuid),public.tla_notes_create(uuid,text,jsonb),public.tla_notes_save(uuid,bigint,text,jsonb),public.tla_notes_state(uuid,bigint,text) to authenticated;
commit;
