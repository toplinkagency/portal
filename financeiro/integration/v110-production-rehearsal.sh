#!/usr/bin/env bash
# Production schema only. No rows, role-password dumps, Storage data, or production mutation in this test.
set -euo pipefail
umask 077
repo="$PWD"
stage="$(mktemp -d)"
trap 'cd "$stage"; supabase stop --no-backup >/dev/null 2>&1 || true; cd "$repo"; rm -rf "$stage"' EXIT
[[ -n "${TLA_BACKUP_DB_URL:-}" ]] || { echo "Missing existing backup database secret"; exit 1; }
# The existing backup connection is used only for the schema export.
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
  if ! psql -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY="$(if [[ "$(basename "$1")" == "v110-release-privileges.sql" ]]; then echo terse; else echo sqlstate; fi)" "$db" -f "$1" >"$stage/sql.out" 2>"$stage/sql.err"; then
    echo "Schema rehearsal failed at $(basename "$1")"
    grep -oE ':[0-9]+: ERROR:  [0-9A-Z]{5}' "$stage/sql.err" | head -8 || true
    # The privilege gate contains only constant error labels and integer counts.
    # Never print production-schema dump errors, SQL bodies, DETAIL, or CONTEXT.
    if [[ "$(basename "$1")" == "v110-release-privileges.sql" ]]; then
      grep -oE 'FIN110_[A-Z_]+(: [0-9]+)?' "$stage/sql.err" | sort -u | head -8 || true
    fi
    exit 1
  fi
}
run_file "$stage/events-schema.sql"
cd "$repo"
run_file financeiro/integration/existing-schema-fingerprint.sql
cp "$stage/sql.out" "$stage/before"
run_file financeiro/integration/v110-draft.sql
run_file financeiro/integration/v110-release-privileges.sql
run_file financeiro/integration/existing-schema-fingerprint.sql
cmp -s "$stage/before" "$stage/sql.out" || { echo "Existing Events definitions changed"; exit 1; }
# Prove the same CLI dump workflow sees the two added relation tables and all historical Financeiro tables.
supabase db dump --db-url "$db" -f "$stage/finance-schema.sql" >"$stage/dump.log" 2>&1
supabase db dump --db-url "$db" -f "$stage/finance-data.sql" --use-copy --data-only -s tla_finance >"$stage/dump.log" 2>&1
node tools/disaster-recovery/check-finance-coverage.cjs "$stage/finance-schema.sql" "$stage/finance-data.sql"
echo "Live V1.0 schema restored locally; V1.1 migration, privileges, unchanged Events definitions and backup coverage verified."
