-- Administrative authorization supplements Supabase Auth. All dates come from the server.
create schema tla_security;
revoke all on schema tla_security from public, anon, authenticated;
create table tla_security.devices (
  id uuid primary key, owner_id uuid not null, started_at timestamptz not null,
  active_at timestamptz not null, revoked_at timestamptz, reason text,
  browser text, platform text
);
create index devices_owner_started on tla_security.devices(owner_id,started_at desc);
create table tla_security.cutoffs (owner_id uuid primary key, since timestamptz not null);
create table tla_security.history (
  id bigint generated always as identity primary key, happened_at timestamptz not null default now(),
  owner_id uuid not null, actor uuid, session_id uuid, event text not null
);
create index history_owner_time on tla_security.history(owner_id,happened_at desc,id desc);
create index history_time on tla_security.history(happened_at);
create table tla_security.proofs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, session_id uuid not null,
  operation text not null, target uuid not null, expires timestamptz not null default now()+interval '5 minutes'
);
create index proofs_expiry on tla_security.proofs(expires);
create table tla_security.attempts (owner_id uuid primary key, started timestamptz not null, attempts int not null);
revoke all on all tables in schema tla_security from public, anon, authenticated;
alter table tla_security.devices enable row level security;
alter table tla_security.cutoffs enable row level security;
alter table tla_security.history enable row level security;
alter table tla_security.proofs enable row level security;
alter table tla_security.attempts enable row level security;

-- A missing activity record always falls back to original login. Token refresh is not human activity.
insert into tla_security.devices(id,owner_id,started_at,active_at)
select s.id,s.user_id,s.created_at,s.created_at from auth.sessions s
join public.admin_users a on a.user_id=s.user_id where s.created_at > now()-interval '720 hours';

create function tla_security.sid() returns uuid language sql stable set search_path='' as $$
 select nullif(auth.jwt()->>'session_id','')::uuid
$$;
create function public.tla_session_allowed(p_onboarding boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (select from auth.sessions s join public.admin_users a on a.user_id=s.user_id
 left join tla_security.devices d on d.id=s.id left join tla_security.cutoffs c on c.owner_id=s.user_id
 where s.id=tla_security.sid() and s.user_id=auth.uid()
 and s.created_at > statement_timestamp()-interval '720 hours'
 and coalesce(d.active_at,s.created_at) > statement_timestamp()-interval '168 hours'
 and (s.not_after is null or s.not_after>statement_timestamp())
 and (c.since is null or s.created_at>c.since) and d.revoked_at is null
 and a.role in ('super_admin','organizer') and (
 (a.is_active and a.account_status='active' and not a.must_change_password)
 or (p_onboarding and a.role='organizer' and a.account_status='pending_password' and a.must_change_password)))
$$;
revoke all on function public.tla_session_allowed(boolean) from public,anon;
grant execute on function public.tla_session_allowed(boolean) to authenticated;
create function public.tla_session_denial() returns text language sql stable security definer set search_path='' as $$
 select coalesce((select case
 when a.account_status in ('blocked','suspended') then 'blocked'
 when d.reason='idle_expired' then 'idle' when d.reason='absolute_expired' then 'absolute'
 when d.revoked_at is not null or c.since>=s.created_at then 'revoked'
 when s.created_at<=statement_timestamp()-interval '720 hours' then 'absolute'
 when coalesce(d.active_at,s.created_at)<=statement_timestamp()-interval '168 hours' then 'idle'
 else 'revoked' end from auth.sessions s left join public.admin_users a on a.user_id=s.user_id
 left join tla_security.devices d on d.id=s.id left join tla_security.cutoffs c on c.owner_id=s.user_id
 where s.user_id=auth.uid() and s.id=tla_security.sid()),'revoked')
$$;
revoke all on function public.tla_session_denial() from public,anon;
grant execute on function public.tla_session_denial() to authenticated;
create function public.tla_session_pre_request() returns void language plpgsql stable security invoker set search_path='' as $$
begin
 if current_user='authenticated' and not public.tla_session_allowed(
 current_setting('request.path',true) in ('/rpc/tla_admin_login_state_v2','/rpc/tla_session_allowed')) then
  raise exception using errcode='PT401',message='TLA_SESSION_ENDED',detail=public.tla_session_denial();
 end if;
end $$;
-- PostgREST invokes its hook as all three gateway roles.
grant execute on function public.tla_session_pre_request() to anon,authenticated,service_role;

create function public.tla_session_touch(p_activity boolean default false,p_browser text default null,p_platform text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare s auth.sessions%rowtype; inserted int;
begin
 select * into s from auth.sessions where user_id=auth.uid() and id=tla_security.sid();
 if s.id is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(s.user_id::text,56));
 if not public.tla_session_allowed() then return false; end if;
 insert into tla_security.devices(id,owner_id,started_at,active_at)
 values(s.id,s.user_id,s.created_at,s.created_at) on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=1 then insert into tla_security.history(owner_id,actor,session_id,event) values(s.user_id,s.user_id,s.id,'login'); end if;
 update tla_security.devices set browser=coalesce(browser,case when p_browser in ('Chrome','Edge','Safari','Firefox','Outro') then p_browser end),
 platform=coalesce(platform,case when p_platform in ('Windows','Android','iOS','macOS','Linux','Outro') then p_platform end),
 active_at=case when p_activity then statement_timestamp() else active_at end
 where id=s.id and (browser is null and p_browser is not null or p_activity and active_at<=statement_timestamp()-interval '5 minutes');
 return true;
end $$;

create function public.tla_security_history(p_owner uuid,p_before timestamptz default null,p_before_id bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_owner is null or not public.tla_session_allowed() or (p_owner<>auth.uid() and not exists
   (select from public.admin_users where user_id=auth.uid() and role='super_admin')) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(to_jsonb(h) order by h.happened_at desc,h.id desc),'[]') from (
   select happened_at,event,id from tla_security.history where owner_id=p_owner and happened_at>now()-interval '30 days'
   and (p_before is null or (happened_at,id)<(p_before,p_before_id))
   order by happened_at desc,id desc limit 51) h);
end $$;
revoke all on function public.tla_security_history(uuid,timestamptz,bigint) from public,anon;
grant execute on function public.tla_security_history(uuid,timestamptz,bigint) to authenticated;

create function public.tla_security_sessions(p_owner uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare owner uuid:=coalesce(p_owner,auth.uid()); devices jsonb; history jsonb;
begin
 if not public.tla_session_allowed() or (owner<>auth.uid() and not exists(select from public.admin_users where user_id=auth.uid() and role='super_admin'))
 then raise insufficient_privilege; end if;
 with all_devices as (
 select s.id,s.created_at,coalesce(d.active_at,s.created_at) active_at,d.browser,d.platform,
 case when d.reason in ('idle_expired','absolute_expired') then false
      else d.revoked_at is not null or coalesce(c.since>=s.created_at,false) end revoked,s.not_after
 from auth.sessions s left join tla_security.devices d on d.id=s.id
 left join tla_security.cutoffs c on c.owner_id=s.user_id where s.user_id=owner and s.created_at>now()-interval '30 days'
 union all
 select d.id,d.started_at,d.active_at,d.browser,d.platform,true,null from tla_security.devices d
 where d.owner_id=owner and d.started_at>now()-interval '30 days' and not exists(select from auth.sessions s where s.id=d.id)
 ), states as (select *,least(created_at+interval '720 hours',active_at+interval '168 hours',not_after) expires from all_devices)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'current',id=tla_security.sid(),'started',created_at,'activity',active_at,
 'expires',expires,'browser',browser,'platform',platform,'status',case when revoked then 'revoked' when expires<=now() then 'expired' else 'active' end)
 order by (id=tla_security.sid()) desc,active_at desc),'[]') into devices from states;
 history:=public.tla_security_history(owner);
 return jsonb_build_object('devices',devices,'history',history);
end $$;

create function public.tla_security_begin(p_operation text,p_target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n int; owner uuid:=auth.uid();
begin
 if not public.tla_session_allowed() or p_target is null or p_operation is null or (p_operation not in
 ('delete_event','delete_account','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all')
 and p_operation !~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise insufficient_privilege; end if;
 if not exists(select from public.admin_users where user_id=owner and role='super_admin') and not (
 (p_operation='revoke_others' and p_target=owner) or (p_operation='revoke_one' and exists(select from auth.sessions where id=p_target and user_id=owner))) then raise insufficient_privilege; end if;
 insert into tla_security.attempts as a values(owner,now(),1) on conflict(owner_id) do update set
 started=case when a.started<=now()-interval '15 minutes' then now() else a.started end,
 attempts=case when a.started<=now()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into n;
 if n>5 then return jsonb_build_object('limited',true); end if;
 insert into tla_security.history(owner_id,actor,event) values(owner,owner,'verification_requested');
 return jsonb_build_object('owner',owner,'session',tla_security.sid());
end $$;
-- Issuance is server-only after the identity provider has verified the password.
create function public.tla_security_verification_failed(p_owner uuid,p_session uuid) returns void language sql volatile security definer set search_path='' as $$
 insert into tla_security.history(owner_id,actor,session_id,event) values(p_owner,p_owner,p_session,'verification_failed')
$$;
revoke all on function public.tla_security_verification_failed(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tla_security_verification_failed(uuid,uuid) to service_role;
create function public.tla_security_issue(p_owner uuid,p_session uuid,p_operation text,p_target uuid) returns uuid
language sql volatile security definer set search_path='' as $$
 insert into tla_security.history(owner_id,actor,session_id,event) values(p_owner,p_owner,p_session,'verification_success');
 insert into tla_security.proofs(owner_id,session_id,operation,target) values(p_owner,p_session,p_operation,p_target) returning id
$$;
revoke all on function public.tla_security_issue(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.tla_security_issue(uuid,uuid,text,uuid) to service_role;
create function public.tla_security_consume(p_proof uuid,p_operation text,p_target uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.tla_session_allowed() then raise insufficient_privilege; end if;
 delete from tla_security.proofs where id=p_proof and owner_id=auth.uid() and session_id=tla_security.sid()
 and operation=p_operation and target=p_target and expires>clock_timestamp();
 if not found then raise exception using errcode='42501',message='Confirmação de palavra-passe necessária.'; end if;
 insert into tla_security.history(owner_id,actor,session_id,event) values(auth.uid(),auth.uid(),tla_security.sid(),'authorized_'||p_operation);
end $$;
create function public.tla_security_revoke(p_operation text,p_target uuid,p_proof uuid default null) returns integer
language plpgsql security definer set search_path='' as $$
declare owner uuid; n int;
begin
 if not public.tla_session_allowed() or p_operation is null or p_operation not in ('logout','revoke_one','revoke_all','revoke_others') then raise insufficient_privilege; end if;
 if p_operation='logout' then owner:=auth.uid(); p_target:=tla_security.sid();
 elsif p_operation='revoke_one' then select user_id into owner from auth.sessions where id=p_target;
 else owner:=p_target; end if;
 if owner is null or (owner<>auth.uid() and not exists(select from public.admin_users where user_id=auth.uid() and role='super_admin'))
 or (p_operation='revoke_others' and owner<>auth.uid()) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner::text,56));
 if p_operation<>'logout' then perform public.tla_security_consume(p_proof,p_operation,p_target); end if;
 if p_operation='revoke_all' then
 insert into tla_security.cutoffs values(owner,clock_timestamp()) on conflict(owner_id) do update set since=excluded.since;
 end if;
 insert into tla_security.devices as d(id,owner_id,started_at,active_at,revoked_at,reason)
 select s.id,owner,s.created_at,s.created_at,clock_timestamp(),p_operation from auth.sessions s where s.user_id=owner
 and case p_operation when 'revoke_all' then true when 'revoke_others' then s.id<>tla_security.sid() else s.id=p_target end
 on conflict(id) do update set revoked_at=excluded.revoked_at,reason=excluded.reason where d.revoked_at is null;
 get diagnostics n=row_count;
 insert into tla_security.history(owner_id,actor,session_id,event) values(owner,auth.uid(),tla_security.sid(),p_operation);
 return n;
end $$;

create function tla_security.invalidate_account() returns trigger language plpgsql security definer set search_path='' as $$
declare owner uuid; why text;
begin
 if tg_table_schema='auth' then owner:=new.id; why:='password_changed';
 elsif tg_op='DELETE' then owner:=old.user_id; why:='account_deleted';
 else
  owner:=new.user_id;
  why:=case when new.account_status is distinct from old.account_status then
    case new.account_status when 'blocked' then 'account_blocked' when 'suspended' then 'account_suspended'
      when 'active' then 'account_activated' when 'pending_password' then 'password_reset' else 'account_changed' end
    when new.role is distinct from old.role then 'permissions_changed'
    when new.must_change_password and not old.must_change_password then 'password_reset'
    else 'account_changed' end;
 end if;
 if tg_table_schema='auth' and not exists(select from public.admin_users where user_id=owner) then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner::text,56));
 insert into tla_security.cutoffs values(owner,clock_timestamp()) on conflict(owner_id) do update set since=excluded.since;
 insert into tla_security.history(owner_id,actor,event) values(owner,auth.uid(),why);
 return null;
end $$;
create trigger tla_security_account_change after update of account_status,is_active,must_change_password,role on public.admin_users
for each row when ((old.account_status,old.is_active,old.must_change_password,old.role) is distinct from (new.account_status,new.is_active,new.must_change_password,new.role))
execute function tla_security.invalidate_account();
create trigger tla_security_account_removed after delete on public.admin_users for each row execute function tla_security.invalidate_account();
create trigger tla_security_password_change after update of encrypted_password on auth.users for each row
when (old.encrypted_password is distinct from new.encrypted_password) execute function tla_security.invalidate_account();

-- Legacy entry points keep their names and rules. Only the checked wrapper is exposed.
alter function public.tla_v420_delete_event(uuid,text) set schema tla_security;
alter function public.tla_v42_delete_draft_event(uuid,text) set schema tla_security;
alter function public.tla_v42_set_admin_status(uuid,text,text) set schema tla_security;
alter function public.tla_v4_set_organizer_access(uuid,uuid,boolean) set schema tla_security;
create function public.tla_v4_set_organizer_access(p_event_id uuid,p_user_id uuid,p_can_manage boolean,p_proof uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$begin
 if p_user_id is null or p_can_manage is null then raise insufficient_privilege; end if;
 perform public.tla_security_consume(p_proof,(case when p_can_manage then 'grant' else 'revoke' end)||'_event_access:'||p_user_id::text,p_event_id);
 return tla_security.tla_v4_set_organizer_access(p_event_id,p_user_id,p_can_manage); end$$;
create function public.tla_v420_delete_event(p_event_id uuid,p_confirm_slug text,p_proof uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$begin
 perform public.tla_security_consume(p_proof,'delete_event',p_event_id);
 return tla_security.tla_v420_delete_event(p_event_id,p_confirm_slug); end$$;
create function public.tla_v42_delete_draft_event(p_event_id uuid,p_confirm_slug text,p_proof uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$begin
 perform public.tla_security_consume(p_proof,'delete_event',p_event_id);
 return tla_security.tla_v42_delete_draft_event(p_event_id,p_confirm_slug); end$$;
create function public.tla_v42_set_admin_status(p_target_user_id uuid,p_next_status text,p_reason text,p_proof uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$begin
 perform public.tla_security_consume(p_proof,'status_'||p_next_status,p_target_user_id);
 return tla_security.tla_v42_set_admin_status(p_target_user_id,p_next_status,p_reason); end$$;

do $$declare f regprocedure;begin
 foreach f in array array['public.tla_session_touch(boolean,text,text)'::regprocedure,'public.tla_security_sessions(uuid)'::regprocedure,
 'public.tla_security_begin(text,uuid)'::regprocedure,'public.tla_security_consume(uuid,text,uuid)'::regprocedure,
 'public.tla_security_revoke(text,uuid,uuid)'::regprocedure,'public.tla_v420_delete_event(uuid,text,uuid)'::regprocedure,
 'public.tla_v42_delete_draft_event(uuid,text,uuid)'::regprocedure,'public.tla_v42_set_admin_status(uuid,text,text,uuid)'::regprocedure,
 'public.tla_v4_set_organizer_access(uuid,uuid,boolean,uuid)'::regprocedure]
 loop execute format('revoke all on function %s from public, anon',f);execute format('grant execute on function %s to authenticated',f);end loop;
end$$;
-- Restrictive policies compose with every existing permissive Storage policy.
create policy tla_security_storage on storage.objects as restrictive for all to authenticated
using (bucket_id not in ('tla-event-banners','tla-neo-poses') or (select public.tla_session_allowed()))
with check (bucket_id not in ('tla-event-banners','tla-neo-poses') or (select public.tla_session_allowed()));

create function tla_security.cleanup() returns void language plpgsql security definer set search_path='' as $$
begin
 with due as (select id,owner_id,least(active_at+interval '168 hours',started_at+interval '720 hours') ended,
 case when active_at+interval '168 hours'<=started_at+interval '720 hours' then 'idle_expired' else 'absolute_expired' end cause
 from tla_security.devices where revoked_at is null and least(active_at+interval '168 hours',started_at+interval '720 hours')<=now()
 order by started_at limit 10000 for update skip locked), marked as (
 update tla_security.devices d set revoked_at=due.ended,reason=due.cause from due where d.id=due.id
 returning d.owner_id,d.id,d.revoked_at,d.reason)
 insert into tla_security.history(owner_id,session_id,happened_at,event) select owner_id,id,revoked_at,reason from marked;
 delete from tla_security.history where id in (select id from tla_security.history where happened_at<now()-interval '30 days' order by happened_at limit 10000);
 delete from tla_security.devices where id in (select id from tla_security.devices where started_at<now()-interval '30 days' limit 10000);
 delete from tla_security.proofs where id in (select id from tla_security.proofs where expires<=now() limit 10000);
 delete from tla_security.attempts where started<now()-interval '1 day';
 delete from tla_security.cutoffs where since<now()-interval '30 days';
end $$;
revoke all on all functions in schema tla_security from public,anon,authenticated;
select cron.schedule('tla-security-retention','17 3 * * *','select tla_security.cleanup()');
-- Refuse to replace an unrelated PostgREST hook.
do $$begin
 if exists(select from pg_db_role_setting s, unnest(s.setconfig) cfg where cfg like 'pgrst.db_pre_request=%' and cfg <> 'pgrst.db_pre_request=public.tla_session_pre_request') then
 raise exception 'An existing PostgREST hook requires explicit composition';end if;
end$$;
alter role authenticator set pgrst.db_pre_request='public.tla_session_pre_request';
notify pgrst,'reload config';
notify pgrst,'reload schema';
