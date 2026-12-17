#!/usr/bin/env bash
set -euo pipefail
umask 077
# No production credentials are available in this step.
test -z "${TLA_BACKUP_DB_URL:-}"
test -z "${TLA_BACKUP_SERVICE_ROLE_KEY:-}"
stage="$RUNNER_TEMP/tla-schema-rehearsal"
vault="$GITHUB_WORKSPACE/vault"
reviewed="$GITHUB_WORKSPACE/reviewed"
mkdir -p "$stage/local"
cd "$stage/local"
supabase init >"$stage/init.log" 2>&1
supabase start --exclude studio,imgproxy,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit >"$stage/start.log" 2>&1 || { echo "Disposable Supabase startup failed"; exit 1; }
supabase status -o json >"$stage/status.json"
db="$(node -e 'const u=JSON.parse(require("fs").readFileSync(process.argv[1])).DB_URL;if(!["localhost","127.0.0.1","[::1]"].includes(new URL(u).hostname))process.exit(1);process.stdout.write(u)' "$stage/status.json")"
run_file(){
 local verbosity=sqlstate
 case "$(basename "$1")" in security-boundary.sql|v1110-release-privileges.sql) verbosity=terse;; esac
 if ! psql -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY="$verbosity" "$db" -f "$1" >"$2" 2>"$stage/local.err"; then
   echo "Local schema gate failed: $(basename "$1")"
   grep -oE ':[0-9]+: ERROR:  [0-9A-Z]{5}' "$stage/local.err" | head -8 || true
   if [[ "$verbosity" == terse ]]; then
     grep -oE 'ERROR:  (FINANCE_SCHEMA_MISSING|FINANCE_PRIVATE_TABLE_BOUNDARY|FINANCE_PRIVATE_SCHEMA_BOUNDARY|FINANCE_RPC_BOUNDARY|SECURITY_CONSUME_BOUNDARY|VAULT_ATTESTATION_BOUNDARY|FIN(110|117|119|1110)_[A-Z_]+)(: [0-9]+)?' "$stage/local.err" | head -8 || true
   fi
   exit 1
 fi
}
run_file "$stage/schema.sql" "$stage/local.out"
run_file "$stage/live-acl.sql" "$stage/local.out"
# Restore authoritative direct schema/table ACLs lost or added by local defaults.
# Only this loopback clone receives generated DDL; the live workflow merely exports metadata.
run_file "$stage/live-relation-acl.sql" "$stage/local.out"
run_file "$vault/rehearsal/security-boundary.sql" "$stage/local.out"
run_file "$reviewed/financeiro/integration/v1110-release-privileges.sql" "$stage/local.out"
run_file "$vault/rehearsal/effective-acl.sql" "$stage/clone-effective-acl.json"
cmp -s "$stage/live-effective-acl.json" "$stage/clone-effective-acl.json" || { echo "Effective production and clone ACLs differ"; exit 1; }
mode="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).mode' "$stage/request.json")"
if [[ "$mode" == pilot ]]; then
  # The attestation table is already deployed. Recreate it ONLY in the empty local clone.
  # No CASCADE; a new dependent object must fail the pilot, not be silently removed.
  printf '%s\n' 'drop table public.tla_backup_external_copies;' >"$stage/local-fixture-reset.sql"
  run_file "$vault/rehearsal/pilot-fingerprint.sql" "$stage/before.json"
  run_file "$stage/local-fixture-reset.sql" "$stage/local.out"
  run_file "$stage/migration.sql" "$stage/local.out"
  run_file "$vault/rehearsal/pilot-fingerprint.sql" "$stage/after.json"
  cmp -s "$stage/before.json" "$stage/after.json" || { echo "Protected schema changed during pilot"; exit 1; }
  run_file "$reviewed/tests/tla-v5715-attestation.sql" "$stage/attestation.out"
  grep -qx VAULT_ATTESTATION_ACL_AND_IDEMPOTENCY_OK "$stage/attestation.out"
  run_file "$vault/rehearsal/effective-acl.sql" "$stage/after-effective.json"
  cmp -s "$stage/live-effective-acl.json" "$stage/after-effective.json" || { echo "Pilot ACLs changed"; exit 1; }
elif [[ "$mode" == candidate ]]; then
  run_file "$stage/pre_gate.sql" "$stage/local.out"
  run_file "$stage/fingerprint.sql" "$stage/before.json"
  test -s "$stage/before.json"
  run_file "$stage/migration.sql" "$stage/local.out"
  run_file "$stage/post_gate.sql" "$stage/local.out"
  run_file "$stage/fingerprint.sql" "$stage/after.json"
  cmp -s "$stage/before.json" "$stage/after.json" || { echo "Reviewed protected fingerprint changed"; exit 1; }
else exit 1
fi
run_file "$vault/rehearsal/security-boundary.sql" "$stage/local.out"
# Do not accept evidence if production source changed during this rehearsal.
base="$(git ls-remote https://github.com/toplinkagency/portal.git refs/heads/main | cut -f1)"
test "$base" = "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).base_sha' "$stage/request.json")"
STAGE="$stage" node <<'NODE'
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const stage=process.env.STAGE,read=n=>fs.readFileSync(path.join(stage,n)),hash=n=>crypto.createHash("sha256").update(read(n)).digest("hex");
const q=JSON.parse(read("request.json"));
const r={...q,finished_utc:new Date().toISOString(),production_gate:"READ_ONLY_PASSED",schema_only:true,
 live_acl_sha256:hash("live-effective-acl.json"),clone_acl_sha256:hash("clone-effective-acl.json"),
 protected_before_sha256:hash("before.json"),protected_after_sha256:hash("after.json"),
 local_migration:"PASSED",post_gate:"PASSED",production_migration_applied:false,release_authorized:false,restore_status:"NOT_RESTORE_TESTED"};
fs.writeFileSync(path.join(stage,"receipt.json"),JSON.stringify(r,null,2)+"\n",{mode:0o600});
NODE
echo "PRIVATE_SCHEMA_REHEARSAL_PASSED — no production migration, no data restore."
