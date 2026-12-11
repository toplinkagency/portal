-- Test-only adapter for vanilla PostgreSQL. Actual Supabase uses the existing tla_security.sid().
create schema tla_security;
revoke all on schema tla_security from public,anon,authenticated,service_role;
create function tla_security.sid() returns uuid language sql stable set search_path='' as $$
 select nullif(current_setting('request.jwt.claim.sid',true),'')::uuid
$$;
revoke all on function tla_security.sid() from public,anon,authenticated,service_role;
