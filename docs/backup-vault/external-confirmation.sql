-- PREPARATION ONLY: create a migration with Supabase CLI and review in isolated DB before applying.
-- The Edge Function validates an active Super Admin and the GitHub artifact on every write.
begin;
create table public.tla_backup_external_copies (
 repository text not null check (repository='toplinkagency/portal-backups'),
 artifact_id bigint not null check (artifact_id>0),
 run_id bigint not null check (run_id>0),
 artifact_created_at timestamptz not null,
 artifact_expires_at timestamptz not null check (artifact_expires_at>artifact_created_at),
 zip_digest text check (zip_digest is null or zip_digest ~ '^sha256:[a-f0-9]{64}$'),
 confirmed_by uuid not null,
 confirmed_at timestamptz not null default now(),
 primary key(repository,artifact_id)
);
alter table public.tla_backup_external_copies enable row level security;
revoke all on table public.tla_backup_external_copies from public,anon,authenticated,service_role;
grant select,insert on table public.tla_backup_external_copies to service_role;
comment on table public.tla_backup_external_copies is 'Manual attestation of an external encrypted backup, not verification of Google Drive. Server-only insert and read.';
commit;
