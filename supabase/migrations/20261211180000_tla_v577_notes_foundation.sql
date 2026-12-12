-- TLA 5.7.7: private notes storage foundation. Not a complete release.
-- Feature remains disabled; no client/API privileges are granted.
begin;
create schema tla_notes;
revoke all on schema tla_notes from public, anon, authenticated;
create table tla_notes.settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  attachment_max_bytes bigint not null default 15728640 check(attachment_max_bytes > 0),
  owner_max_bytes bigint not null default 104857600 check(owner_max_bytes >= attachment_max_bytes),
  trash_days integer not null default 30 check(trash_days between 1 and 365),
  history_days integer not null default 90 check(history_days between 1 and 365)
);
insert into tla_notes.settings default values;
create table tla_notes.notebooks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.admin_users(user_id) on delete restrict,
  parent_id uuid,
  name text not null check(length(btrim(name)) between 1 and 120),
  color text check(color ~ '^#[0-9A-Fa-f]{6}$'),
  icon text,
  sort_order bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  unique(owner_id,id),
  foreign key(owner_id,parent_id) references tla_notes.notebooks(owner_id,id) on delete restrict,
  check(parent_id is distinct from id)
);
create table tla_notes.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.admin_users(user_id) on delete restrict,
  notebook_id uuid,
  title text not null default '' check(length(title)<=500),
  content jsonb not null default '{"type":"doc","content":[]}'::jsonb
    check(jsonb_typeof(content)='object' and coalesce(content->>'type','')='doc' and octet_length(content::text)<=1048576),
  content_schema_version integer not null default 1 check(content_schema_version>0),
  revision bigint not null default 1 check(revision>0),
  pinned boolean not null default false,
  favorite boolean not null default false,
  sort_order bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  unique(owner_id,id),
  foreign key(owner_id,notebook_id) references tla_notes.notebooks(owner_id,id) on delete restrict
);
create index notes_documents_active_idx on tla_notes.documents(owner_id,updated_at desc,id) where archived_at is null and deleted_at is null;
create index notes_documents_notebook_idx on tla_notes.documents(owner_id,notebook_id);
create index notes_notebooks_parent_idx on tla_notes.notebooks(owner_id,parent_id);
create table tla_notes.tags (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.admin_users(user_id) on delete restrict,
  name text not null check(length(btrim(name)) between 1 and 80),
  color text check(color ~ '^#[0-9A-Fa-f]{6}$'),
  unique(owner_id,id)
);
create unique index notes_tags_name_idx on tla_notes.tags(owner_id,lower(btrim(name)));
create table tla_notes.document_tags (
  owner_id uuid not null,
  document_id uuid not null,
  tag_id uuid not null,
  primary key(owner_id,document_id,tag_id),
  foreign key(owner_id,document_id) references tla_notes.documents(owner_id,id) on delete cascade,
  foreign key(owner_id,tag_id) references tla_notes.tags(owner_id,id) on delete cascade
);
create index notes_document_tags_tag_idx on tla_notes.document_tags(owner_id,tag_id);
create table tla_notes.versions (
  owner_id uuid not null,
  document_id uuid not null,
  revision bigint not null check(revision>0),
  title text not null check(length(title)<=500),
  content jsonb not null check(jsonb_typeof(content)='object' and coalesce(content->>'type','')='doc' and octet_length(content::text)<=1048576),
  content_schema_version integer not null check(content_schema_version>0),
  created_at timestamptz not null default now(),
  primary key(owner_id,document_id,revision),
  foreign key(owner_id,document_id) references tla_notes.documents(owner_id,id) on delete cascade
);
create index notes_versions_retention_idx on tla_notes.versions(created_at);
create table tla_notes.templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.admin_users(user_id) on delete restrict,
  name text not null check(length(btrim(name)) between 1 and 120),
  content jsonb not null check(jsonb_typeof(content)='object' and coalesce(content->>'type','')='doc' and octet_length(content::text)<=1048576),
  content_schema_version integer not null default 1 check(content_schema_version>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table tla_notes.preferences (
  owner_id uuid primary key references public.admin_users(user_id) on delete restrict,
  view_mode text not null default 'list' check(view_mode in ('list','cards')),
  sort_mode text not null default 'updated' check(sort_mode in ('updated','created','title_asc','title_desc','manual')),
  timezone text,
  updated_at timestamptz not null default now()
);
-- Defense in depth: no client policies or grants until validated RPCs exist.
alter table tla_notes.settings enable row level security;
alter table tla_notes.notebooks enable row level security;
alter table tla_notes.documents enable row level security;
alter table tla_notes.tags enable row level security;
alter table tla_notes.document_tags enable row level security;
alter table tla_notes.versions enable row level security;
alter table tla_notes.templates enable row level security;
alter table tla_notes.preferences enable row level security;
revoke all on all tables in schema tla_notes from public, anon, authenticated;
revoke all on all sequences in schema tla_notes from public, anon, authenticated;
alter default privileges in schema tla_notes revoke all on tables from public, anon, authenticated;
alter default privileges in schema tla_notes revoke execute on functions from public, anon, authenticated;
commit;
