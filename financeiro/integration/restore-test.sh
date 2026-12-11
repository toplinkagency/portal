#!/usr/bin/env bash
# CI-only disposable database. Never accepts database URLs or a production target.
set -euo pipefail
export PGPASSWORD=local_test_only
stage="$(mktemp -d)"
chmod 700 "$stage"
trap 'rm -rf "$stage"' EXIT
db=(-h 127.0.0.1 -p 5432 -U postgres)
pg_dump "${db[@]}" -Fc --no-owner -f "$stage/finance.dump" finance_test
pg_dump "${db[@]}" -s -f "$stage/schema.sql" finance_test
pg_dump "${db[@]}" -a -f "$stage/data.sql" finance_test
node tools/disaster-recovery/check-finance-coverage.cjs "$stage/schema.sql" "$stage/data.sql"
node financeiro/integration/restore-roundtrip.cjs "$stage"
cmp "$stage/finance.dump" "$stage/restored.dump"
createdb "${db[@]}" finance_restore
pg_restore "${db[@]}" --exit-on-error --no-owner -d finance_restore "$stage/restored.dump"
# Deterministic values and identifiers from synthetic data only. No raw cell values in logs.
query="select jsonb_build_object('expenses',(select count(*) from tla_finance.expenses),'payments',(select sum(allocated_amount) from tla_finance.payments),'profiles',(select count(*) from tla_finance.payment_profiles),'audit',(select count(*) from tla_finance.audit),'snapshot',(select md5(tla_finance.snapshot()::text)));"
for name in finance_test finance_restore; do
  psql "${db[@]}" -XAt -v ON_ERROR_STOP=1 -d "$name" -c "$query" > "$stage/$name.json"
done
cmp "$stage/finance_test.json" "$stage/finance_restore.json"
# RPC privilege and secret storage after restore.
psql "${db[@]}" -XAt -v ON_ERROR_STOP=1 -d finance_restore -c "select case when has_function_privilege('anon','public.tla_finance_payment_list(uuid,date,date)','EXECUTE') or has_table_privilege('authenticated','tla_finance.payment_profiles','SELECT') then 1 else 0 end" | grep -qx 0
echo 'Encrypted dump decrypted, restored to separate database and compared.'
