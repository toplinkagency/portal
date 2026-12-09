#!/usr/bin/env bash
# Run only in the throwaway Supabase project created by the Actions job.
set -eu
umask 077
log="${RUNNER_TEMP:?}/auth-start.log"
for attempt in 1 2; do
  if supabase start -x studio,postgres-meta,logflare,vector,supavisor,imgproxy,realtime >"$log" 2>&1; then
    exit 0
  else
    code=$?
  fi
  # Print only fixed diagnostic categories and container states. CLI output
  # can contain credentials, even when startup fails.
  transient=0
  if grep -Eiq 'invalid config|failed to parse|unknown (flag|option)' "$log"; then
    reason='invalid CLI configuration or option'
  elif grep -Eiq 'address already in use|port is already allocated' "$log"; then
    reason='local test port in use'; transient=1
  elif grep -Eiq 'permission denied|access denied' "$log"; then
    reason='local or registry access denied'
  elif grep -Eiq 'too many requests|toomanyrequests|rate limit|429' "$log"; then
    reason='registry rate limit'; transient=1
  elif grep -Eiq 'timed? ?out|timeout|context deadline exceeded|unhealthy|health check|not ready' "$log"; then
    reason='service readiness or timeout'; transient=1
  elif grep -Eiq 'unexpected EOF|connection reset|TLS handshake|temporary failure|service unavailable|bad gateway|gateway timeout|retrying.*second' "$log"; then
    reason='temporary download or network failure'; transient=1
  else
    reason='unclassified startup error'
  fi
  printf 'Supabase startup %d/2 exited %d (%s).\n' "$attempt" "$code" "$reason" >&2
  docker ps -a --filter 'name=supabase_' --format '{{.Names}} {{.State}} {{.Status}}' || true
  if [[ "$attempt" == 2 || "$transient" == 0 ]]; then exit "$code"; fi
  # No migrations or fixtures have been applied yet. Keep downloaded images.
  supabase stop --no-backup >/dev/null 2>&1 || true
  sleep 12
done
