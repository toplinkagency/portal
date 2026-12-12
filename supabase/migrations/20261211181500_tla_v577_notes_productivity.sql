-- TLA 5.7.7: private search, version recovery, templates and preferences.
begin;
create function tla_notes.plain_text(p_content jsonb) returns text
language sql immutable strict set search_path='' as $$
 select coalesce(string_agg(n->>'text',' '),'') from jsonb_path_query(p_content,'strict $.** ? (@.type == "text")','{}'::jsonb,true) n
$$;
alter table tla_notes.documents add column plain_text text generated always as (tla_notes.plain_text(content)) stored;
create index notes_documents_fts_idx on tla_notes.documents using gin(to_tsvector('simple'::regconfig,tla_notes.normalize(title||' '||plain_text)));
alter table tla_notes.templates add column revision bigint not null default 1 check(revision>0);

create function public.tla_notes_search(p_query text default '',p_view text default 'active',p_notebook uuid default null,p_tags uuid[] default null,p_sort text default 'updated',p_limit int default 50,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_query text; v_ts tsquery;
begin
 if p_query is null or length(p_query)>200 or p_view is null or p_view not in ('active','quick','pinned','favorites','archive','trash')
 or p_sort is null or p_sort not in ('updated','created','title_asc','title_desc','manual') or p_limit is null or p_limit not between 1 and 100
 or p_offset is null or p_offset not between 0 and 100000 or coalesce(cardinality(p_tags),0)>20 then raise invalid_parameter_value; end if;
 if p_notebook is not null and not exists(select 1 from tla_notes.notebooks where owner_id=v_owner and id=p_notebook) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if exists(select 1 from unnest(p_tags) t(id) where t.id is null or not exists(select 1 from tla_notes.tags g where g.owner_id=v_owner and g.id=t.id)) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 v_query:=tla_notes.normalize(p_query);
 v_ts:=plainto_tsquery('simple'::regconfig,v_query);
 return (with recursive folders(id) as (
  select p_notebook where p_notebook is not null
  union select n.id from tla_notes.notebooks n join folders f on n.parent_id=f.id where n.owner_id=v_owner
 ), matched as (
 select d.id,d.notebook_id,d.title,d.revision,d.pinned,d.favorite,d.created_at,d.updated_at,d.archived_at,d.deleted_at,d.sort_order,
 left(d.plain_text,240) as preview,
 (select coalesce(jsonb_agg(dt.tag_id order by dt.tag_id),'[]'::jsonb) from tla_notes.document_tags dt where dt.owner_id=v_owner and dt.document_id=d.id) as tags,
 case when v_query<>'' and strpos(tla_notes.normalize(d.title),v_query)>0 then 2 when v_query<>'' and to_tsvector('simple'::regconfig,tla_notes.normalize(d.title||' '||d.plain_text))@@v_ts then 1 else 0 end as relevance
 from tla_notes.documents d
 where d.owner_id=v_owner
 and (p_notebook is null or d.notebook_id in (select id from folders))
 and (p_tags is null or not exists(select 1 from unnest(p_tags) t(id) where not exists(select 1 from tla_notes.document_tags dt where dt.owner_id=v_owner and dt.document_id=d.id and dt.tag_id=t.id)))
 and case p_view when 'trash' then d.deleted_at is not null when 'archive' then d.deleted_at is null and d.archived_at is not null else d.deleted_at is null and d.archived_at is null and case p_view when 'quick' then d.notebook_id is null when 'pinned' then d.pinned when 'favorites' then d.favorite else true end end
 and (v_query='' or strpos(tla_notes.normalize(d.title||' '||d.plain_text),v_query)>0
 or to_tsvector('simple'::regconfig,tla_notes.normalize(d.title||' '||d.plain_text))@@v_ts
 or exists(select 1 from tla_notes.document_tags dt join tla_notes.tags t on t.owner_id=dt.owner_id and t.id=dt.tag_id where dt.owner_id=v_owner and dt.document_id=d.id and strpos(tla_notes.normalize(t.name),v_query)>0)
 or exists(with recursive ancestors(id,parent_id,name) as (select n.id,n.parent_id,n.name from tla_notes.notebooks n where n.owner_id=v_owner and n.id=d.notebook_id union select n.id,n.parent_id,n.name from tla_notes.notebooks n join ancestors a on n.id=a.parent_id where n.owner_id=v_owner) select 1 from ancestors a where strpos(tla_notes.normalize(a.name),v_query)>0))
 ), page as (
 select * from matched order by pinned desc,relevance desc,
 case when p_sort='created' then created_at end desc,
 case when p_sort='title_asc' then tla_notes.normalize(title) end asc,
 case when p_sort='title_desc' then tla_notes.normalize(title) end desc,
 case when p_sort='manual' then sort_order end asc,updated_at desc,id
 limit p_limit offset p_offset
 ) select coalesce(jsonb_agg(to_jsonb(page)-'relevance'-'sort_order'),'[]'::jsonb) from page);
end $$;

create function public.tla_notes_history(p_id uuid,p_limit int default 50,p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if p_limit is null or p_limit not between 1 and 100 then raise invalid_parameter_value; end if;
 if not exists(select 1 from tla_notes.documents where owner_id=v_owner and id=p_id) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(v) order by v.revision desc),'[]'::jsonb) from (
 select revision,title,created_at from tla_notes.versions where owner_id=v_owner and document_id=p_id and (p_before is null or revision<p_before) order by revision desc limit p_limit) v);
end $$;
create function public.tla_notes_version(p_id uuid,p_revision bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row jsonb;
begin
 select to_jsonb(v)-'owner_id' into v_row from tla_notes.versions v where owner_id=v_owner and document_id=p_id and revision=p_revision;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return v_row;
end $$;
create function public.tla_notes_restore_version(p_id uuid,p_expected bigint,p_revision bigint) returns jsonb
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
 insert into tla_notes.versions(owner_id,document_id,revision,title,content,content_schema_version) values(v_owner,p_id,d.revision,d.title,d.content,d.content_schema_version) on conflict do nothing;
 update tla_notes.documents set title=v.title,content=v.content,content_schema_version=v.content_schema_version,revision=d.revision+1,updated_at=clock_timestamp()
 where owner_id=v_owner and id=p_id returning * into d;
 return jsonb_build_object('status','saved','document',to_jsonb(d)-'owner_id'-'plain_text');
end $$;

create function public.tla_notes_duplicate(p_id uuid,p_new_id uuid,p_expected bigint,p_version bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); d tla_notes.documents%rowtype; v tla_notes.versions%rowtype; n tla_notes.documents%rowtype;
begin
 if p_new_id is null or p_new_id=p_id or p_expected is null or p_expected<1 then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 select * into d from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if d.revision<>p_expected then return jsonb_build_object('status','conflict','revision',d.revision); end if;
 if d.deleted_at is not null then return jsonb_build_object('status','inactive','revision',d.revision); end if;
 if p_version is not null then
  select * into v from tla_notes.versions where owner_id=v_owner and document_id=p_id and revision=p_version;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  d.title:=v.title; d.content:=v.content; d.content_schema_version:=v.content_schema_version;
 end if;
 perform tla_notes.validate_content(d.content);
 perform tla_notes.assert_active_folder(v_owner,d.notebook_id);
 insert into tla_notes.documents(id,owner_id,notebook_id,title,content,content_schema_version)
 values(p_new_id,v_owner,d.notebook_id,left(d.title,490)||' (cópia)',d.content,d.content_schema_version)
 on conflict(id) do nothing returning * into n;
 if not found then
  select * into n from tla_notes.documents where owner_id=v_owner and id=p_new_id;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
 end if;
 insert into tla_notes.document_tags(owner_id,document_id,tag_id) select v_owner,p_new_id,tag_id from tla_notes.document_tags where owner_id=v_owner and document_id=p_id;
 return jsonb_build_object('status','saved','document',to_jsonb(n)-'owner_id'-'plain_text');
end $$;

create function public.tla_notes_templates(p_limit int default 50,p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 100000 then raise invalid_parameter_value; end if;
 return (select coalesce(jsonb_agg(to_jsonb(t) order by t.name,t.id),'[]'::jsonb) from (select id,name,revision,created_at,updated_at from tla_notes.templates where owner_id=v_owner order by name,id limit p_limit offset p_offset) t);
end $$;
create function public.tla_notes_template(p_action text,p_id uuid,p_expected bigint default null,p_name text default null,p_content jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.templates%rowtype;
begin
 if p_id is null or p_action is null or p_action not in ('read','create','update','delete') then raise invalid_parameter_value; end if;
 if p_action='read' then
  select * into v_row from tla_notes.templates where owner_id=v_owner and id=p_id;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  return jsonb_build_object('status','saved','template',to_jsonb(v_row)-'owner_id');
 end if;
 if p_action<>'create' then
  select * into v_row from tla_notes.templates where owner_id=v_owner and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  if p_expected is null or p_expected<>v_row.revision then return jsonb_build_object('status','conflict','revision',v_row.revision); end if;
 end if;
 if p_action='delete' then delete from tla_notes.templates where owner_id=v_owner and id=p_id; return jsonb_build_object('status','deleted'); end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 120 then raise invalid_parameter_value; end if;
 perform tla_notes.validate_content(p_content);
 if p_action='create' then
  insert into tla_notes.templates(id,owner_id,name,content) values(p_id,v_owner,btrim(p_name),p_content) on conflict(id) do nothing returning * into v_row;
  if not found then
   select * into v_row from tla_notes.templates where owner_id=v_owner and id=p_id;
   if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  end if;
 else
  update tla_notes.templates set name=btrim(p_name),content=p_content,revision=revision+1,updated_at=clock_timestamp() where owner_id=v_owner and id=p_id returning * into v_row;
 end if;
 return jsonb_build_object('status','saved','template',to_jsonb(v_row)-'owner_id');
end $$;

create function public.tla_notes_preferences(p_view text default null,p_sort text default null,p_timezone text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.preferences%rowtype;
begin
 if p_view is not null and p_view not in ('list','cards') or p_sort is not null and p_sort not in ('updated','created','title_asc','title_desc','manual') or p_timezone is not null and not exists(select 1 from pg_timezone_names where name=p_timezone) then raise invalid_parameter_value; end if;
 if p_view is not null or p_sort is not null or p_timezone is not null then
 insert into tla_notes.preferences as p(owner_id,view_mode,sort_mode,timezone) values(v_owner,coalesce(p_view,'list'),coalesce(p_sort,'updated'),p_timezone)
 on conflict(owner_id) do update set view_mode=coalesce(p_view,p.view_mode),sort_mode=coalesce(p_sort,p.sort_mode),timezone=coalesce(p_timezone,p.timezone),updated_at=clock_timestamp() returning * into v_row;
 else
 select * into v_row from tla_notes.preferences where owner_id=v_owner;
 if not found then return jsonb_build_object('view_mode','list','sort_mode','updated','timezone',null); end if;
 end if;
 return to_jsonb(v_row)-'owner_id';
end $$;

revoke all on function tla_notes.plain_text(jsonb) from public,anon,authenticated;
revoke all on function public.tla_notes_search(text,text,uuid,uuid[],text,int,int),public.tla_notes_history(uuid,int,bigint),public.tla_notes_version(uuid,bigint),public.tla_notes_restore_version(uuid,bigint,bigint),public.tla_notes_duplicate(uuid,uuid,bigint,bigint),public.tla_notes_templates(int,int),public.tla_notes_template(text,uuid,bigint,text,jsonb),public.tla_notes_preferences(text,text,text) from public,anon,authenticated;
grant execute on function public.tla_notes_search(text,text,uuid,uuid[],text,int,int),public.tla_notes_history(uuid,int,bigint),public.tla_notes_version(uuid,bigint),public.tla_notes_restore_version(uuid,bigint,bigint),public.tla_notes_duplicate(uuid,uuid,bigint,bigint),public.tla_notes_templates(int,int),public.tla_notes_template(text,uuid,bigint,text,jsonb),public.tla_notes_preferences(text,text,text) to authenticated;
commit;
