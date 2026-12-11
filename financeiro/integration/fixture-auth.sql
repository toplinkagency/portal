-- Disposable vanilla PostgreSQL fixture. No production connection, no real Supabase Auth.
-- Models only the account/session contract required by the Financeiro gateway.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable set search_path='' as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.admin_users(user_id uuid primary key,role text not null,is_active boolean not null,account_status text not null,must_change_password boolean not null);
create table public.finance_test_sessions(sid uuid primary key,user_id uuid not null,created_at timestamptz not null,active_at timestamptz not null,revoked boolean not null default false);
create function public.tla_session_allowed(p_onboarding boolean default false) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.finance_test_sessions s where s.sid=nullif(current_setting('request.jwt.claim.sid',true),'')::uuid and s.user_id=auth.uid() and not s.revoked and s.created_at>statement_timestamp()-interval '30 days' and s.active_at>statement_timestamp()-interval '7 days')
$$;
insert into public.admin_users values
 ('00000000-0000-0000-0000-000000000001','super_admin',true,'active',false),
 ('00000000-0000-0000-0000-000000000002','organizer',true,'active',false),
 ('00000000-0000-0000-0000-000000000003','super_admin',false,'blocked',false),
 ('00000000-0000-0000-0000-000000000004','super_admin',true,'active',true);
insert into public.finance_test_sessions values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',now(),now(),false),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',now(),now(),false),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',now()-interval '31 days',now(),false),
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',now(),now(),true),
 ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',now()-interval '9 days',now()-interval '8 days',false),
 ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003',now(),now(),false),
 ('10000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000004',now(),now(),false),
 ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000001',now(),now(),false);

create table public.events(id uuid primary key,name text not null,event_date date not null);
insert into public.events values('20000000-0000-0000-0000-000000000001','Evento Operacional Demo','2026-12-09');
