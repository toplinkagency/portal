-- PROPOSTA NÃO APLICADA. Run only on an isolated development database after review.
-- Production remains inaccessible until an explicit reviewed gateway is implemented.
begin;
create schema tla_finance;
revoke all on schema tla_finance from public, anon, authenticated, service_role;
create table tla_finance.methods (
 id uuid primary key default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 100),
 value_type text not null check(value_type in ('money','coins')), archived_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 version bigint not null default 1
);
create unique index finance_method_name on tla_finance.methods(lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));
create table tla_finance.categories (
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 description text check(length(description)<=300), archived_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),version bigint not null default 1
);
create unique index finance_category_name on tla_finance.categories(lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));
create table tla_finance.beneficiaries (
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 poppo_id text check(poppo_id ~ '^[0-9]{1,30}$'),category_id uuid references tla_finance.categories(id) on delete restrict,
 method_id uuid references tla_finance.methods(id) on delete restrict,archived_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),version bigint not null default 1
);
create unique index finance_beneficiary_poppo on tla_finance.beneficiaries(poppo_id) where poppo_id is not null;
create table tla_finance.settings (
 singleton boolean primary key default true check(singleton), coins_per_usd numeric(20,6) not null default 9900 check(coins_per_usd>0),
 payable_after_days integer not null default 1 check(payable_after_days>=0),
 due_after_days integer not null default 5 check(due_after_days>=payable_after_days),
 reminder_lead_days integer not null default 1 check(reminder_lead_days>=0),
 reminder_time time not null default '09:00', updated_at timestamptz not null default now(), version bigint not null default 1
);
create table tla_finance.audit (
 id bigint generated always as identity primary key, actor uuid not null, action text not null,
 entity text not null, entity_id uuid, before_state jsonb, after_state jsonb, recorded_at timestamptz not null default now()
);
-- Private schema, no client grants or policies until gateway and tests are reviewed.
alter table tla_finance.methods enable row level security;
alter table tla_finance.categories enable row level security;
alter table tla_finance.beneficiaries enable row level security;
alter table tla_finance.settings enable row level security;
alter table tla_finance.audit enable row level security;
revoke all on all tables in schema tla_finance from public,anon,authenticated,service_role;
revoke all on all sequences in schema tla_finance from public,anon,authenticated,service_role;
-- Reuse live account + session check, never trust UI or user_metadata.
create function tla_finance.assert_super_admin() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.tla_session_allowed(false) or not exists(
 select 1 from public.admin_users a where a.user_id=auth.uid() and a.role='super_admin'
 and a.is_active and a.account_status='active' and not a.must_change_password
 ) then raise insufficient_privilege; end if;
end $$;
revoke all on function tla_finance.assert_super_admin() from public,anon,authenticated,service_role;
insert into tla_finance.methods(name,value_type) values ('PIX','money'),('Revolut','money'),('PayPal','money'),('Wise','money'),('MB WAY','money'),('Transferência bancária','money'),('Moedas Poppo','coins');
insert into tla_finance.categories(name) values ('Eventos'),('Influencers'),('Marketing'),('Design'),('Apoio Lives'),('Treinamentos'),('Publicidade'),('VAR'),('Psicologia');
insert into tla_finance.settings(singleton) values(true);
commit;
