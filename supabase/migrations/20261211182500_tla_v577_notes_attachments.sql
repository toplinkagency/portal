-- TLA 5.7.7 private attachments: reserve quota, server-mediated bytes, no public/signed URLs.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('tla-notes-private','tla-notes-private',false,15728640,array['application/octet-stream']);
-- Restrictive policies fence this bucket even if another module has broad permissive policies.
create policy tla_notes_no_direct_objects on storage.objects as restrictive for all to anon,authenticated
using(bucket_id<>'tla-notes-private') with check(bucket_id<>'tla-notes-private');
create policy tla_notes_no_direct_bucket on storage.buckets as restrictive for all to anon,authenticated
using(id<>'tla-notes-private') with check(id<>'tla-notes-private');

create table tla_notes.attachments(
 id uuid primary key,
 owner_id uuid not null,
 document_id uuid not null,
 filename text not null check(length(filename) between 1 and 180),
 mime text not null,
 bytes bigint not null check(bytes between 1 and 15728640),
 object_path text generated always as (owner_id::text||'/'||document_id::text||'/'||id::text) stored,
 status text not null default 'pending' check(status in ('pending','uploading','ready','failed','deleting')),
 operation_token uuid,
 sha256 text check(sha256 ~ '^[0-9a-f]{64}$'),
 removed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(object_path),
 foreign key(owner_id,document_id) references tla_notes.documents(owner_id,id) on delete restrict,
 check((status in ('uploading','deleting'))=(operation_token is not null)),
 check(status<>'ready' or sha256 is not null)
);
create index notes_attachments_owner_idx on tla_notes.attachments(owner_id,document_id,created_at,id);
alter table tla_notes.attachments enable row level security;
revoke all on tla_notes.attachments from public,anon,authenticated;

create function tla_notes.attachment_mime(p_name text) returns text language sql immutable strict set search_path='' as $$
 select case lower(regexp_replace(p_name,'^.*\.',''))
 when 'png' then 'image/png' when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg' when 'gif' then 'image/gif' when 'webp' then 'image/webp'
 when 'pdf' then 'application/pdf' when 'txt' then 'text/plain' when 'csv' then 'text/csv'
 when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
 when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
 else null end
$$;
create function public.tla_notes_attachment_reserve(p_id uuid,p_document uuid,p_filename text,p_bytes bigint)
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
 select least(attachment_max_bytes,15728640),owner_max_bytes into v_max,v_quota from tla_notes.settings where singleton;
 if p_bytes>v_max then raise exception using errcode='22023',message='TLA_NOTES_FILE_LIMIT'; end if;
 select coalesce(sum(bytes),0),count(*) into v_used,v_count from tla_notes.attachments where owner_id=v_owner;
 if v_used+p_bytes>v_quota or v_count>=1000 then raise exception using errcode='22023',message='TLA_NOTES_QUOTA'; end if;
 insert into tla_notes.attachments(id,owner_id,document_id,filename,mime,bytes)
 values(p_id,v_owner,p_document,btrim(p_filename),v_mime,p_bytes) returning * into v_row;
 return to_jsonb(v_row)-'operation_token';
end $$;

create function public.tla_notes_attachments(p_document uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if not exists(select 1 from tla_notes.documents where id=p_document and owner_id=v_owner) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return (select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(a)-'owner_id'-'operation_token'-'object_path'-'sha256' order by a.created_at,a.id) from tla_notes.attachments a where a.owner_id=v_owner and a.document_id=p_document),'[]'::jsonb),
 'used_bytes',(select coalesce(sum(bytes),0) from tla_notes.attachments where owner_id=v_owner),
 'max_bytes',s.owner_max_bytes,'file_max_bytes',least(s.attachment_max_bytes,15728640)) from tla_notes.settings s where singleton);
end $$;

create function public.tla_notes_attachment_access(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return to_jsonb(v_row)-'operation_token';
end $$;

-- Removed ready files remain recoverable and continue counting toward quota. Physical lifecycle follows retention/backup work.
create function public.tla_notes_attachment_state(p_id uuid,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.attachments%rowtype;
begin
 if p_action is null or p_action not in ('remove','restore') then raise invalid_parameter_value; end if;
 select * into v_row from tla_notes.attachments where id=p_id and owner_id=v_owner for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_row.status<>'ready' or not exists(select 1 from tla_notes.documents where owner_id=v_owner and id=v_row.document_id and archived_at is null and deleted_at is null) then raise invalid_parameter_value; end if;
 update tla_notes.attachments set removed_at=case when p_action='remove' then coalesce(removed_at,clock_timestamp()) else null end,updated_at=clock_timestamp()
 where id=p_id and owner_id=v_owner returning * into v_row;
 return to_jsonb(v_row)-'operation_token';
end $$;

-- These two endpoints are service-role only, and invoked only after caller authorization in the Edge Function.
create function public.tla_notes_attachment_claim(p_owner uuid,p_id uuid,p_action text,p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_row tla_notes.attachments%rowtype;
begin
 if p_owner is null or p_id is null or p_token is null or p_action is null or p_action not in ('upload','discard') then raise invalid_parameter_value; end if;
 if not exists(select 1 from tla_notes.settings where singleton and enabled) then raise insufficient_privilege; end if;
 select * into v_row from tla_notes.attachments where owner_id=p_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_row.status not in ('pending','failed') then raise exception using errcode='22023',message='TLA_NOTES_ATTACHMENT_BUSY'; end if;
 if p_action='upload' and not exists(select 1 from tla_notes.documents where owner_id=p_owner and id=v_row.document_id and archived_at is null and deleted_at is null) then raise insufficient_privilege; end if;
 update tla_notes.attachments set status=case when p_action='upload' then 'uploading' else 'deleting' end,operation_token=p_token,updated_at=clock_timestamp()
 where owner_id=p_owner and id=p_id returning * into v_row;
 return to_jsonb(v_row);
end $$;

create function public.tla_notes_attachment_finish(p_owner uuid,p_id uuid,p_token uuid,p_result text,p_sha256 text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row tla_notes.attachments%rowtype; v_meta jsonb;
begin
 if p_result is null or p_result not in ('ready','failed','discarded') then raise invalid_parameter_value; end if;
 select * into v_row from tla_notes.attachments where owner_id=p_owner and id=p_id and operation_token=p_token for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 select metadata into v_meta from storage.objects where bucket_id='tla-notes-private' and name=v_row.object_path;
 if p_result='ready' then
  if v_row.status<>'uploading' or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or v_meta is null or coalesce(v_meta->>'size','')<>v_row.bytes::text then raise invalid_parameter_value; end if;
 elsif p_result='discarded' then
  if v_row.status<>'deleting' or v_meta is not null then raise invalid_parameter_value; end if;
  delete from tla_notes.attachments where owner_id=p_owner and id=p_id;
  return jsonb_build_object('status','discarded');
 end if;
 update tla_notes.attachments set status=p_result,operation_token=null,sha256=case when p_result='ready' then p_sha256 else null end,updated_at=clock_timestamp()
 where owner_id=p_owner and id=p_id returning * into v_row;
 return to_jsonb(v_row)-'operation_token';
end $$;

revoke all on function tla_notes.attachment_mime(text) from public,anon,authenticated;
revoke all on function public.tla_notes_attachment_reserve(uuid,uuid,text,bigint),public.tla_notes_attachments(uuid),public.tla_notes_attachment_access(uuid),public.tla_notes_attachment_state(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_attachment_reserve(uuid,uuid,text,bigint),public.tla_notes_attachments(uuid),public.tla_notes_attachment_access(uuid),public.tla_notes_attachment_state(uuid,text) to authenticated;
revoke all on function public.tla_notes_attachment_claim(uuid,uuid,text,uuid),public.tla_notes_attachment_finish(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.tla_notes_attachment_claim(uuid,uuid,text,uuid),public.tla_notes_attachment_finish(uuid,uuid,uuid,text,text) to service_role;
create or replace function public.tla_notes_search(p_query text default '',p_view text default 'active',p_notebook uuid default null,p_tags uuid[] default null,p_sort text default 'updated',p_limit int default 50,p_offset int default 0)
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
 or exists(select 1 from tla_notes.attachments a where a.owner_id=v_owner and a.document_id=d.id and a.status='ready' and a.removed_at is null and strpos(tla_notes.normalize(a.filename),v_query)>0)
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


commit;
