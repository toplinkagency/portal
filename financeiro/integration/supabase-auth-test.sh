#!/usr/bin/env bash
# Disposable Supabase stack, never link to the hosted project. No production secrets.
set -euo pipefail
repo="$PWD"
localdir="$(mktemp -d)"
chmod 700 "$localdir"
trap 'cd "$localdir"; supabase stop --no-backup >/dev/null 2>&1 || true; cd "$repo"; rm -rf "$localdir"' EXIT
cd "$localdir"
supabase init >/dev/null
mkdir -p supabase/functions
cp -R "$repo/supabase/functions/tla-finance-security" "$repo/supabase/functions/_shared" supabase/functions/
printf '\n[functions.tla-finance-security]\nverify_jwt = true\n' >> supabase/config.toml
# Keep API gateway, Auth, REST and DB. The test uses the actual local Edge runtime.
supabase start --exclude studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta,mailpit >/dev/null
supabase status -o json > "$localdir/status.json"
chmod 600 "$localdir/status.json"
cd "$repo"
node financeiro/integration/supabase-auth-test.mjs "$localdir/status.json"
