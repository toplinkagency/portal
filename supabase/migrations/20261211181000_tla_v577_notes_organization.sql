-- TLA 5.7.7: private notebook hierarchy and tags.
begin;
alter table tla_notes.notebooks add column revision bigint not null default 1 check(revision>0);
alter table tla_notes.tags add column revision bigint not null default 1 check(revision>0);

-- Serialize structural mutations per owner, including moves across branches.
create function tla_notes.lock_organization(p_owner uuid) returns void
language sql volatile security invoker set search_path='' as $$
 select pg_advisory_xact_lock(hashtextextended(p_owner::text,57703));
$$;
create function tla_notes.assert_active_folder(p_owner uuid,p_id uuid) returns void
language plpgsql stable security invoker set search_path='' as $$
begin
 if p_id is not null and not exists(select 1 from tla_notes.notebooks where owner_id=p_owner and id=p_id and archived_at is null and deleted_at is null) then
  raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND';
 end if;
end $$;

create function public.tla_notes_organization() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 return jsonb_build_object(
 'notebooks',(select coalesce(jsonb_agg(to_jsonb(n)-'owner_id' order by n.sort_order,n.name,n.id),'[]'::jsonb) from tla_notes.notebooks n where n.owner_id=v_owner),
 'tags',(select coalesce(jsonb_agg(to_jsonb(t)-'owner_id' order by t.name,t.id),'[]'::jsonb) from tla_notes.tags t where t.owner_id=v_owner));
end $$;

create function public.tla_notes_notebook(p_action text,p_id uuid,p_expected bigint default null,p_name text default null,p_parent uuid default null,p_color text default null,p_icon text default null,p_order bigint default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.notebooks%rowtype; v_depth int; v_height int;
begin
 if p_id is null or p_action is null or p_action not in ('create','update','archive','unarchive','trash','restore') then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 if p_action='create' then
  select * into v_row from tla_notes.notebooks where id=p_id and owner_id=v_owner;
  if found then return jsonb_build_object('status','saved','notebook',to_jsonb(v_row)-'owner_id'); end if;
 else
  select * into v_row from tla_notes.notebooks where id=p_id and owner_id=v_owner for update;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  if p_expected is null or p_expected<>v_row.revision then return jsonb_build_object('status','conflict','revision',v_row.revision); end if;
 end if;
 if p_action in ('create','update') then
  if p_name is null or length(btrim(p_name)) not between 1 and 120 or p_order is null or (p_icon is not null and p_icon not in ('folder','book','briefcase','calendar','star','heart','tag','file','wallet','lightbulb')) then raise invalid_parameter_value; end if;
  if p_action='update' and (v_row.archived_at is not null or v_row.deleted_at is not null) then return jsonb_build_object('status','inactive','revision',v_row.revision); end if;
  perform tla_notes.assert_active_folder(v_owner,p_parent);
  if p_parent=p_id then raise exception using errcode='22023',message='TLA_NOTES_HIERARCHY'; end if;
  with recursive ancestors(id,parent_id,depth) as (
   select n.id,n.parent_id,1 from tla_notes.notebooks n where n.owner_id=v_owner and n.id=p_parent
   union all select n.id,n.parent_id,a.depth+1 from ancestors a join tla_notes.notebooks n on n.owner_id=v_owner and n.id=a.parent_id where a.depth<4
  ) select coalesce(max(depth),0),coalesce(bool_or(id=p_id),false)::int into v_depth,v_height from ancestors;
  if v_height=1 then raise exception using errcode='22023',message='TLA_NOTES_HIERARCHY'; end if;
  with recursive descendants(id,depth) as (
   select p_id,1 union all select n.id,d.depth+1 from descendants d join tla_notes.notebooks n on n.owner_id=v_owner and n.parent_id=d.id where d.depth<4
  ) select max(depth) into v_height from descendants;
  if v_depth+v_height>3 then raise exception using errcode='22023',message='TLA_NOTES_HIERARCHY'; end if;
  if p_action='create' then
   insert into tla_notes.notebooks(id,owner_id,parent_id,name,color,icon,sort_order)
   values(p_id,v_owner,p_parent,btrim(p_name),p_color,p_icon,p_order) on conflict(id) do nothing returning * into v_row;
   if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  else
   update tla_notes.notebooks set parent_id=p_parent,name=btrim(p_name),color=p_color,icon=p_icon,sort_order=p_order,revision=revision+1,updated_at=clock_timestamp()
   where id=p_id and owner_id=v_owner returning * into v_row;
  end if;
 else
  -- Until subtree state semantics are implemented, refuse nonempty folder removal.
  if p_action in ('archive','trash') and (exists(select 1 from tla_notes.notebooks where owner_id=v_owner and parent_id=p_id) or exists(select 1 from tla_notes.documents where owner_id=v_owner and notebook_id=p_id)) then
   return jsonb_build_object('status','not_empty','revision',v_row.revision);
  end if;
  if (v_row.deleted_at is not null and p_action<>'restore') or (v_row.archived_at is not null and p_action not in ('unarchive','trash','restore')) then return jsonb_build_object('status','inactive','revision',v_row.revision); end if;
  if p_action in ('restore','unarchive') then perform tla_notes.assert_active_folder(v_owner,v_row.parent_id); end if;
  update tla_notes.notebooks set archived_at=case p_action when 'archive' then clock_timestamp() when 'unarchive' then null else archived_at end,
   deleted_at=case p_action when 'trash' then clock_timestamp() when 'restore' then null else deleted_at end,
   revision=revision+1,updated_at=clock_timestamp()
   where id=p_id and owner_id=v_owner returning * into v_row;
 end if;
 return jsonb_build_object('status','saved','notebook',to_jsonb(v_row)-'owner_id');
end $$;

create function public.tla_notes_move(p_id uuid,p_expected bigint,p_notebook uuid,p_order bigint default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype;
begin
 if p_expected is null or p_expected<1 or p_order is null then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 select * into v_doc from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_doc.revision<>p_expected then return jsonb_build_object('status','conflict','revision',v_doc.revision); end if;
 if v_doc.deleted_at is not null or v_doc.archived_at is not null then return jsonb_build_object('status','inactive','revision',v_doc.revision); end if;
 perform tla_notes.assert_active_folder(v_owner,p_notebook);
 update tla_notes.documents set notebook_id=p_notebook,sort_order=p_order,revision=revision+1,updated_at=clock_timestamp()
 where owner_id=v_owner and id=p_id returning * into v_doc;
 return jsonb_build_object('status','saved','document',to_jsonb(v_doc)-'owner_id');
end $$;

-- Portuguese/Latin accent-insensitive normalization without an extension dependency.
create function tla_notes.normalize(p_text text) returns text language sql immutable strict set search_path='' as $$
 select translate(lower(btrim(p_text)),'áàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucn')
$$;
drop index tla_notes.notes_tags_name_idx;
create unique index notes_tags_name_idx on tla_notes.tags(owner_id,tla_notes.normalize(name));

create function public.tla_notes_tag(p_action text,p_id uuid,p_expected bigint default null,p_name text default null,p_color text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_row tla_notes.tags%rowtype;
begin
 if p_id is null or p_action is null or p_action not in ('create','update','delete') then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 if p_action='create' then
  select * into v_row from tla_notes.tags where owner_id=v_owner and id=p_id;
  if found then return jsonb_build_object('status','saved','tag',to_jsonb(v_row)-'owner_id'); end if;
 else
  select * into v_row from tla_notes.tags where owner_id=v_owner and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
  if p_expected is null or p_expected<>v_row.revision then return jsonb_build_object('status','conflict','revision',v_row.revision); end if;
 end if;
 if p_action='delete' then
  -- Lock affected documents in deterministic order and invalidate stale clients.
  perform d.id from tla_notes.documents d join tla_notes.document_tags dt on dt.owner_id=d.owner_id and dt.document_id=d.id
   where dt.owner_id=v_owner and dt.tag_id=p_id order by d.id for update of d;
  update tla_notes.documents d set revision=d.revision+1,updated_at=clock_timestamp()
   where d.owner_id=v_owner and exists(select 1 from tla_notes.document_tags dt where dt.owner_id=v_owner and dt.document_id=d.id and dt.tag_id=p_id);
  delete from tla_notes.tags where owner_id=v_owner and id=p_id;
  return jsonb_build_object('status','deleted');
 end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 80 then raise invalid_parameter_value; end if;
 if p_action='create' then
  insert into tla_notes.tags(id,owner_id,name,color) values(p_id,v_owner,btrim(p_name),p_color) on conflict(id) do nothing returning * into v_row;
  if not found then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 else
  update tla_notes.tags set name=btrim(p_name),color=p_color,revision=revision+1 where owner_id=v_owner and id=p_id returning * into v_row;
 end if;
 return jsonb_build_object('status','saved','tag',to_jsonb(v_row)-'owner_id');
end $$;

create function public.tla_notes_assign_tag(p_id uuid,p_expected bigint,p_tag uuid,p_attach boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor(); v_doc tla_notes.documents%rowtype; v_changed int;
begin
 if p_expected is null or p_expected<1 or p_tag is null or p_attach is null then raise invalid_parameter_value; end if;
 perform tla_notes.lock_organization(v_owner);
 select * into v_doc from tla_notes.documents where owner_id=v_owner and id=p_id for update;
 if not found or not exists(select 1 from tla_notes.tags where owner_id=v_owner and id=p_tag) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 if v_doc.revision<>p_expected then return jsonb_build_object('status','conflict','revision',v_doc.revision); end if;
 if v_doc.deleted_at is not null or v_doc.archived_at is not null then return jsonb_build_object('status','inactive','revision',v_doc.revision); end if;
 if p_attach then insert into tla_notes.document_tags values(v_owner,p_id,p_tag) on conflict do nothing;
 else delete from tla_notes.document_tags where owner_id=v_owner and document_id=p_id and tag_id=p_tag; end if;
 get diagnostics v_changed=row_count;
 if v_changed>0 then update tla_notes.documents set revision=revision+1,updated_at=clock_timestamp() where owner_id=v_owner and id=p_id returning * into v_doc; end if;
 return jsonb_build_object('status','saved','revision',v_doc.revision);
end $$;

create function public.tla_notes_document_tags(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_owner uuid:=tla_notes.actor();
begin
 if not exists(select 1 from tla_notes.documents where owner_id=v_owner and id=p_id) then raise exception using errcode='P0002',message='TLA_NOTES_NOT_FOUND'; end if;
 return (select coalesce(jsonb_agg(tag_id order by tag_id),'[]'::jsonb) from tla_notes.document_tags where owner_id=v_owner and document_id=p_id);
end $$;

revoke all on function tla_notes.lock_organization(uuid),tla_notes.assert_active_folder(uuid,uuid),tla_notes.normalize(text) from public,anon,authenticated;
revoke all on function public.tla_notes_organization(),public.tla_notes_notebook(text,uuid,bigint,text,uuid,text,text,bigint),public.tla_notes_move(uuid,bigint,uuid,bigint),public.tla_notes_tag(text,uuid,bigint,text,text),public.tla_notes_assign_tag(uuid,bigint,uuid,boolean),public.tla_notes_document_tags(uuid) from public,anon,authenticated;
grant execute on function public.tla_notes_organization(),public.tla_notes_notebook(text,uuid,bigint,text,uuid,text,text,bigint),public.tla_notes_move(uuid,bigint,uuid,bigint),public.tla_notes_tag(text,uuid,bigint,text,text),public.tla_notes_assign_tag(uuid,bigint,uuid,boolean),public.tla_notes_document_tags(uuid) to authenticated;
commit;
