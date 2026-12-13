#!/usr/bin/env bash
# Production schema only. No rows, role-password dumps, Storage data, or production mutation in this test.
set -euo pipefail
umask 077
repo="$PWD"
stage="$(mktemp -d)"
trap 'cd "$stage"; supabase stop --no-backup >/dev/null 2>&1 || true; cd "$repo"; rm -rf "$stage"' EXIT
[[ -n "${TLA_BACKUP_DB_URL:-}" ]] || { echo "Missing existing backup database secret"; exit 1; }
# The live privilege gate runs read-only BEFORE the dump; never fix live ACLs from a rehearsal.
if ! PGOPTIONS='-c default_transaction_read_only=on' psql -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=terse "$TLA_BACKUP_DB_URL" -f "$repo/financeiro/integration/v110-release-privileges.sql" >"$stage/live-gate.out" 2>"$stage/live-gate.err"; then
  echo "Live Finance privilege gate failed (read-only)"
  grep -oE 'FIN(110|117)_[A-Z_]+(: [0-9]+)?' "$stage/live-gate.err" | sort -u | head -8 || true
  exit 1
fi
# Check the two target gates independently against the real production privileges.
gate_sql="select (not has_function_privilege('authenticated','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and not has_function_privilege('anon','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and not has_function_privilege('service_role','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.tla_security_consume(uuid,text,uuid)','EXECUTE') and not has_function_privilege('anon','public.tla_security_consume(uuid,text,uuid)','EXECUTE') and not has_function_privilege('service_role','public.tla_security_consume(uuid,text,uuid)','EXECUTE'))::int"
PGOPTIONS='-c default_transaction_read_only=on' psql -XAt -v ON_ERROR_STOP=1 "$TLA_BACKUP_DB_URL" -c "$gate_sql" | grep -qx 1
echo 'Live production RPC privilege boundary verified (read-only).'
# Export the authoritative effective ACL for the exact functions under test, independent of pg_dump default privileges.
PGOPTIONS='-c default_transaction_read_only=on' psql -XqAt -v ON_ERROR_STOP=1 "$TLA_BACKUP_DB_URL" -f "$repo/financeiro/integration/v112-export-rehearsal-acls.sql" >"$stage/live-acl.sql"
test -s "$stage/live-acl.sql"
# The existing backup connection is used only for the schema export and read-only metadata checks.
supabase db dump --db-url "$TLA_BACKUP_DB_URL" -f "$stage/events-schema.sql" >"$stage/dump.log" 2>&1 || { echo "Production schema-only export failed (details not printed)"; exit 1; }
unset TLA_BACKUP_DB_URL
test -s "$stage/events-schema.sql"
cd "$stage"
supabase init >/dev/null
supabase start --exclude studio,imgproxy,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit >"$stage/start.log" 2>&1 || { echo "Local stack startup failed"; exit 1; }
supabase status -o json >"$stage/status.json"
db="$(node -e 'const u=JSON.parse(require("fs").readFileSync(process.argv[1])).DB_URL;if(!["localhost","127.0.0.1","[::1]"].includes(new URL(u).hostname))process.exit(1);process.stdout.write(u)' "$stage/status.json")"
# Do not echo SQL or SQL bodies; SQLSTATE and line number only if a restore fails.
run_file(){
  if ! psql -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY="$(if [[ "$(basename "$1")" == "v110-release-privileges.sql" || "$(basename "$1")" == "v117-release-privileges.sql" ]]; then echo terse; else echo sqlstate; fi)" "$db" -f "$1" >"$stage/sql.out" 2>"$stage/sql.err"; then
    echo "Schema rehearsal failed at $(basename "$1")"
    grep -oE ':[0-9]+: ERROR:  [0-9A-Z]{5}' "$stage/sql.err" | head -8 || true
    # The privilege gate contains only constant error labels and integer counts.
    # Never print production-schema dump errors, SQL bodies, DETAIL, or CONTEXT.
    if [[ "$(basename "$1")" == "v110-release-privileges.sql" ]]; then
      grep -oE 'FIN(110|117)_[A-Z_]+(: [0-9]+)?' "$stage/sql.err" | sort -u | head -8 || true
    fi
    exit 1
  fi
}
run_file "$stage/events-schema.sql"
cd "$repo"
# pg_dump restores against local Supabase defaults, which can add EXECUTE grants to
# functions with owner-only production ACLs. Reconstruct the verified production ACL
# in the disposable clone only. Require the exact same gate before AND after migration.
run_file "$stage/live-acl.sql"
run_file financeiro/integration/v110-release-privileges.sql
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "$gate_sql" | grep -qx 1
run_file financeiro/integration/v117-schema-fingerprint.sql
cp "$stage/sql.out" "$stage/before"
run_file financeiro/integration/v117-advance-reminders-draft.sql
run_file financeiro/integration/v117-income-draft.sql
run_file financeiro/integration/v117-schema-fingerprint.sql
if ! cmp -s "$stage/before" "$stage/sql.out"; then
  echo "Unexpected schema/ACL changes (1=functions, 2=tables, 3=RLS, 4=constraints, 5=columns)"
  awk 'NR==FNR{before[FNR]=$0;next}before[FNR]!=$0{print "Fingerprint mismatch at section " FNR}' "$stage/before" "$stage/sql.out"
  exit 1
fi
run_file financeiro/integration/v117-release-privileges.sql
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "select (not has_function_privilege('authenticated','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and not has_function_privilege('anon','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and not has_function_privilege('service_role','tla_finance.consume_confirmation(uuid,text,uuid,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.tla_security_consume(uuid,text,uuid)','EXECUTE') and not has_function_privilege('anon','public.tla_security_consume(uuid,text,uuid)','EXECUTE') and not has_function_privilege('service_role','public.tla_security_consume(uuid,text,uuid)','EXECUTE'))::int" | grep -qx 1
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "select (position('session_authorized' in pg_get_functiondef('tla_finance.consume_confirmation(uuid,text,uuid,jsonb)'::regprocedure))>0 and position('session_authorized_' in pg_get_functiondef('public.tla_security_consume(uuid,text,uuid)'::regprocedure))>0)::int" | grep -qx 1
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "select (not has_function_privilege('anon','tla_finance.method_currencies(text,text,text[])','EXECUTE') and not has_function_privilege('authenticated','tla_finance.method_currencies(text,text,text[])','EXECUTE') and not has_function_privilege('service_role','tla_finance.method_currencies(text,text,text[])','EXECUTE') and (select count(*) from information_schema.columns where table_schema='tla_finance' and ((table_name='methods' and column_name='allowed_currencies') or (table_name='payments' and column_name in ('fx_source','fx_quote_date'))))=3 and (select count(*) from pg_constraint where connamespace='tla_finance'::regnamespace and conname in ('finance_method_currencies_valid','finance_payment_fx_provenance') and convalidated)=2)::int" | grep -qx 1
psql -XAt -v ON_ERROR_STOP=1 "$db" -c "select ((select count(*) from information_schema.columns where table_schema='tla_finance' and ((table_name='expenses' and column_name='scheduled_payment_date') or (table_name='event_sponsors' and column_name in ('partner_id','cash_target_usd','cash_due_date'))))=4 and (select count(*) from pg_constraint where connamespace='tla_finance'::regnamespace and conname in ('finance_expense_schedule_date_valid','finance_reminder_kind_v117','finance_sponsor_cash_target','event_sponsors_partner_id_fkey') and convalidated)=4 and (select count(*) from tla_finance.income_categories)=4)::int" | grep -qx 1
echo 'V1.1.7 exact schema rehearsal passed: existing column definitions, ACLs, RLS, constraints and unrelated functions preserved.'
