#!/usr/bin/env bash
# Exact schema rehearsal; no production writes, no row dump in this job.
set -euo pipefail
umask 077
repo="$PWD"
stage="$(mktemp -d)"
trap 'cd "$stage"; supabase stop --no-backup >/dev/null 2>&1 || true; cd "$repo"; rm -rf "$stage"' EXIT
[[ -n "${TLA_BACKUP_DB_URL:-}" ]] || { echo "Backup DB secret unavailable"; exit 1; }
migration="$repo/supabase/migrations/20261212133000_tla_v579_notes_inline_images.sql"
# Confirm exact predecessor definitions and live private schema boundaries without user data.
gate="select (not has_schema_privilege('authenticated','tla_notes','USAGE') and not has_schema_privilege('anon','tla_notes','USAGE') and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='tla_notes' and c.relkind='r' and not c.relrowsecurity) and to_regprocedure('public.tla_notes_recover_image_copy(uuid,uuid,text,jsonb)') is null and (select md5(prosrc) from pg_proc where oid='tla_notes.validate_node(jsonb,text,integer,integer)'::regprocedure)='c60df4bdd614806601f59a6244123fd9' and (select md5(prosrc) from pg_proc where oid='tla_notes.plain_text(jsonb)'::regprocedure)='2bf39e1cea1b2c15f8e7937c5c8570a9' and (select md5(prosrc) from pg_proc where oid='public.tla_notes_attachment_state(uuid,text)'::regprocedure)='14e66a0688ea7576a5d6eaf8946d9780' and (select md5(prosrc) from pg_proc where oid='public.tla_notes_duplicate(uuid,uuid,bigint,bigint)'::regprocedure)='ac7a3ae1b5213932936399d52803cef8')::int"
PGOPTIONS='-c default_transaction_read_only=on' psql -XAt -v ON_ERROR_STOP=1 "$TLA_BACKUP_DB_URL" -c "$gate" | grep -qx 1
echo "Live predecessor and private schema verified (read-only)."
supabase db dump --db-url "$TLA_BACKUP_DB_URL" -f "$stage/schema.sql" >"$stage/dump.log" 2>&1 || { echo "Schema-only export failed"; exit 1; }
unset TLA_BACKUP_DB_URL
test -s "$stage/schema.sql"
cd "$stage"
supabase init >/dev/null
supabase start --exclude studio,imgproxy,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit >"$stage/start.log" 2>&1 || { echo "Disposable stack startup failed"; exit 1; }
supabase status -o json >"$stage/status.json"
db="$(node -e 'const u=JSON.parse(require("fs").readFileSync(process.argv[1])).DB_URL;if(!["localhost","127.0.0.1","[::1]"].includes(new URL(u).hostname))process.exit(1);process.stdout.write(u)' "$stage/status.json")"
run_file(){
 if ! psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "$db" -f "$1" >"$stage/sql.out" 2>"$stage/sql.err"; then
  echo "Schema rehearsal failed at $(basename "$1")"
  grep -oE ':[0-9]+: ERROR:  [0-9A-Z]{5}' "$stage/sql.err" | head -8 || true
  exit 1
 fi
}
run_file "$stage/schema.sql"
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "$gate" | grep -qx 1
# Compare all pre-existing table/RLS/policy definitions and unaffected function bodies.
fingerprint="select md5(coalesce(string_agg(s,E'\n' order by s),'')) from (select n.nspname||'.'||c.relname||':'||c.relrowsecurity||':'||c.relforcerowsecurity||':'||coalesce(c.relacl::text,'') as s from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','tla_notes','tla_finance') and c.relkind='r' union all select schemaname||'.'||tablename||':'||policyname||':'||coalesce(qual,'')||':'||coalesce(with_check,'')||':'||roles::text||':'||cmd||':'||permissive from pg_policies where schemaname in ('public','tla_notes','tla_finance')) x"
before="$(psql -XAt -v ON_ERROR_STOP=1 "$db" -c "$fingerprint")"
run_file "$migration"
after="$(psql -XAt -v ON_ERROR_STOP=1 "$db" -c "$fingerprint")"
[[ "$before" == "$after" ]] || { echo "Unexpected table ACL or RLS change"; exit 1; }
post="select (not has_schema_privilege('authenticated','tla_notes','USAGE') and not has_schema_privilege('anon','tla_notes','USAGE') and has_function_privilege('authenticated','public.tla_notes_recover_image_copy(uuid,uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.tla_notes_recover_image_copy(uuid,uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','tla_notes.assert_document_images()','EXECUTE') and not (select prosecdef from pg_proc where oid='tla_notes.assert_document_images()'::regprocedure) and (select count(*)=2 from pg_trigger where tgrelid='tla_notes.documents'::regclass and tgname in ('notes_image_schema','notes_image_refs_guard') and not tgisinternal and not tgdeferrable) and exists(select 1 from pg_constraint where conrelid='tla_notes.templates'::regclass and conname='notes_templates_no_image_refs' and convalidated))::int"
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "$post" | grep -qx 1
echo "PASS: exact V5.7.9 migration rehearsed against production schema; table ACL/RLS preserved and new RPC/trigger constraints checked."
