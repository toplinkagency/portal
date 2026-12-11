# Beta.2 security review — no production changes
## Controls implemented
- Private schema and revoked table grants. Only narrowly scoped authenticated RPCs; live Super Admin check and session recheck.
- Critical mutations require a proof issued after Auth password verification. Bound to actor, session, operation, target, exact canonical JSON payload and expected version. Proof expires after five minutes, consumed transactionally on success; failed transaction rolls back consumption. Attempts are rate-limited (five per fifteen minutes before successful verification). Passwords are never stored by Financeiro.
- Existing internal functions moved to private schema; unauthenticated/direct execution denied. Proof omitted from request/audit payloads. PII profiles not in general snapshot or Excel.
- Page history API enforces 1–100 results, 40 default; keyset rather than offset, date/id order.
- Backup coverage script requires all finance tables in both SQL schema and COPY data when live finance schema exists. Restore test uses synthetic data. Never print raw dump or export contents.
## Mandatory release checks not yet certified
1. Run actual deployed Edge function with local/isolated browser, test wrong password, valid password, rate limit, expired proof, reuse and logout. Confirm local allowed origin and CORS configured explicitly; do not broaden to wildcard.
2. Run Supabase security/performance advisors on isolated complete Events schema, including actual Auth, roles, pre-request hook, private schema privileges and exposed API. Verify error/statement/parameter logging cannot retain identifiers, passwords or RPC bodies. Logs and encrypted backups require access/retention review.
3. Full snapshot still returns all historical expenses for aggregates and planning. Page API only bounds history/agenda card queries; replace full snapshot with bounded reports/summary/read-by-id before high-volume production. Measure network and memory, not only SQL.
4. Production backup check remains branch-only until release; restore rehearsal must invalidate all confirmation proofs and sessions. No destructive rollback or stale restore over valid payments.
5. Install scheduler only with explicit production authorization. Verify job execution without portal open, missed-cycle behavior and cleanup. No background job configured in production.
6. Confirm native Android/iOS/Windows devices, existing Events regression, secure menu and production build flags. Never merge/deploy before approval.
7. Legacy preview is private and read-only; mapping real workbook, deduplication/reconciliation and unknown paid-date ledger import remain approval gates.

## RC.1 evidence scope
Actual Edge runtime and pg_cron worker are included in the disposable local stack acceptance workflow. The test probes origin denial, wrong password, organizer denial, valid proof, changed payload, expiry, replay, rate limit and revoked session. It also checks reminder creation without any portal or reminder RPC. Production service configuration, full-schema advisors, native devices and logging remain unverified. No production service or job was created.

Periodic refresh uses a 32-character token with a live server authorization check; changes to audit, calendar and operational events invalidate it. It is not a cache permission or replacement for bounded history. Initial/mutation snapshots remain a release blocker.

## RC.2
Scoped browser RPCs and private legacy gateways; date-scoped historical reports preserve cash across activity months. SQL and UI contract tests verify no access to legacy browser gateways. Remaining limits: unresolved rows, event history and monthly report export. Production log and full-schema advisors still require separate approval/review.
