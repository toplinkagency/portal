-- TLA 5.7.7: bounded, structured rich document grammar. No raw HTML.
begin;
create function tla_notes.validate_node(p_node jsonb,p_parent text,p_depth int,p_sections int)
returns void language plpgsql immutable set search_path='' as $$
declare t text; a jsonb; c jsonb; n jsonb; m jsonb; mt text; v_url text; allowed text[];
begin
 if p_depth>16 or p_sections>5 or jsonb_typeof(p_node) is distinct from 'object' then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 t:=p_node->>'type'; a:=p_node->'attrs'; c:=p_node->'content';
 allowed:=case p_parent
 when 'root' then array['doc']
 when 'doc' then array['paragraph','heading','bulletList','orderedList','taskList','section','table','blockquote']
 when 'section' then array['paragraph','heading','bulletList','orderedList','taskList','section','table','blockquote']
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
create or replace function tla_notes.validate_content(p_doc jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if p_doc is null or octet_length(p_doc::text)>1048576 then raise exception using errcode='22023',message='TLA_NOTES_INVALID_CONTENT'; end if;
 perform tla_notes.validate_node(p_doc,'root',0,0);
 if exists(select 1 from jsonb_path_query(p_doc,'strict $.** ? (@.type == "taskItem")','{}'::jsonb,true) x group by x->'attrs'->>'id' having count(*)>1) then raise exception using errcode='22023',message='TLA_NOTES_DUPLICATE_TASK'; end if;
end $$;
create or replace function tla_notes.plain_text(p_content jsonb) returns text
language sql immutable strict set search_path='' as $$
 select coalesce(string_agg(case n->>'type' when 'section' then n->'attrs'->>'title' else n->>'text' end,' '),'') from jsonb_path_query(p_content,'strict $.** ? (@.type == "text" || @.type == "section")','{}'::jsonb,true) n
$$;
create or replace function public.tla_notes_create(p_id uuid,p_title text,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_id is null or p_title is null or length(p_title)>500 then raise invalid_parameter_value; end if;
 perform tla_notes.validate_content(p_content);
 if btrim(p_title)='' and btrim(tla_notes.plain_text(p_content))='' then raise exception using errcode='22023',message='TLA_NOTES_EMPTY'; end if;
 insert into tla_notes.documents(id,owner_id,title,content) values(p_id,v_owner,p_title,p_content)
 on conflict(id) do nothing returning * into v_doc;
 if not found then
  select * into v_doc from tla_notes.documents where id=p_id and owner_id=v_owner;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 end if;
 return to_jsonb(v_doc)-'owner_id';
end $$;


revoke all on function tla_notes.validate_node(jsonb,text,int,int) from public,anon,authenticated;
commit;
