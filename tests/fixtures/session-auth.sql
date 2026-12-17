-- Disposable Supabase stack. Auth, PostgREST, Storage and the scheduler are real.
-- Only unrelated legacy event/account routines are represented by their signatures.
create extension if not exists pg_cron;
create table public.admin_users (
  user_id uuid primary key references auth.users on delete cascade,
  role text not null, is_active boolean not null default true,
  account_status text not null default 'active', must_change_password boolean not null default false
);
alter table public.admin_users enable row level security;
grant select,insert on public.admin_users to service_role;
create function public.tla_v420_delete_event(uuid,text) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.tla_v42_delete_draft_event(uuid,text) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.tla_v42_set_admin_status(uuid,text,text) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.tla_v4_set_organizer_access(uuid,uuid,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.tla_admin_login_state_v2() returns setof public.admin_users
language sql stable security definer set search_path='' as $$select * from public.admin_users where user_id=auth.uid()$$;

-- Exact production role predicate used by operational status; no authorization stub.
create or replace function public.tla_v49_is_super_admin() returns boolean language sql stable security definer set search_path='' as $function$
 select exists(select 1 from public.admin_users a where a.user_id=auth.uid() and a.role='super_admin' and a.is_active=true and a.account_status='active' and a.must_change_password=false)
$function$;
