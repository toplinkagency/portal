#!/usr/bin/env bash
set -eu
tmp=$(mktemp -d)
trap 'rm -f "$tmp"/{supabase,docker,sleep,auth-start.log,count,report}; rmdir "$tmp"' EXIT
cat >"$tmp/supabase" <<'STUB'
#!/usr/bin/env bash
if [[ $1 == stop ]]; then exit 0; fi
n=$(cat "$RUNNER_TEMP/count"); echo "$((n+1))" >"$RUNNER_TEMP/count"
if [[ "$n" == 1 && "$MODE" == recover ]]; then exit 0; fi
printf '%s\n' 'QA_REDACTION_CANARY'
case "$MODE" in config) echo "invalid config";; port) echo "bind: address already in use";; permission) echo "permission denied";; unknown) echo "unclassified";; *) echo "health check timed out";; esac
exit 17
STUB
printf '#!/usr/bin/env bash\nexit 0\n' >"$tmp/docker"
cp "$tmp/docker" "$tmp/sleep"
chmod +x "$tmp"/{supabase,docker,sleep}
for case in 'recover:2:0' 'timeout:2:17' 'unknown:1:17' 'config:1:17' 'permission:1:17' 'port:2:17'; do
  IFS=: read -r mode calls expected <<< "$case"
  echo 0 >"$tmp/count"
  code=0
  PATH="$tmp:$PATH" RUNNER_TEMP="$tmp" MODE="$mode" bash "$GITHUB_WORKSPACE/tools/start-session-qa.sh" >"$tmp/report" 2>&1 || code=$?
  [[ $code == "$expected" && $(cat "$tmp/count") == "$calls" ]]
  if grep -q QA_REDACTION_CANARY "$tmp/report"; then exit 1; fi
done
echo 'Startup diagnostics, redaction and bounded retry verified.'
