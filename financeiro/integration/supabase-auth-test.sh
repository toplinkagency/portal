#!/usr/bin/env bash
# Disposable Supabase stack, never link to the hosted project. No production secrets.
set -euo pipefail
repo="$PWD"
mode="${1:-}"
if [[ -n "$mode" && "$mode" != "--preview" && "$mode" != "--acceptance" ]]; then echo "Unsupported mode"; exit 1; fi
if [[ "$mode" == "--preview" && "${GITHUB_ACTIONS:-}" == "true" ]]; then echo "Interactive preview disabled in CI"; exit 1; fi
localdir="$(mktemp -d)"
chmod 700 "$localdir"
trap 'cd "$localdir"; supabase stop --no-backup >/dev/null 2>&1 || true; cd "$repo"; rm -rf "$localdir"' EXIT
cd "$localdir"
supabase init >/dev/null
mkdir -p supabase/functions
cp -R "$repo/supabase/functions/tla-finance-security" "$repo/supabase/functions/_shared" supabase/functions/
if [[ "$mode" == "--preview" || "$mode" == "--acceptance" ]]; then
  # Change only the disposable function copy: the repository production origin stays fixed.
  sed -i 's|const site="https://toplinkagency.github.io";|const site="http://127.0.0.1:8765";|' supabase/functions/tla-finance-security/index.ts
fi
printf '\n[functions.tla-finance-security]\nverify_jwt = true\n' >> supabase/config.toml
# Keep API gateway, Auth, REST and DB. The test uses the actual local Edge runtime.
supabase start --exclude studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta,mailpit >/dev/null
supabase status -o json > "$localdir/status.json"
chmod 600 "$localdir/status.json"
cd "$repo"
if [[ "$mode" == "--acceptance" ]]; then
  node financeiro/integration/supabase-auth-test.mjs "$localdir/status.json" --acceptance "$localdir/site"
  node financeiro/integration/homologation-e2e.cjs "$localdir/site"
elif [[ "$mode" == "--preview" ]]; then
  node financeiro/integration/supabase-auth-test.mjs "$localdir/status.json" --preview "$localdir/site"
  printf '\nHomologação fictícia: http://127.0.0.1:8765/events/admin.html\nSuper Admin: super@example.invalid\nOrganizador: organizer@example.invalid\nSenha de teste: Only-local-fixture-passphrase-2026!\nCtrl+C para encerrar e remover a base descartável. Não utilize dados reais.\n\n'
  python3 -m http.server 8765 --bind 127.0.0.1 --directory "$localdir/site"
else
  node financeiro/integration/supabase-auth-test.mjs "$localdir/status.json"
fi
