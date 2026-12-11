# Financeiro V1.0.0-rc.2 — Release gate
**Status: development; publication prohibited until explicit approval and all required gates pass.**
## Deploy/rollback
- Never merge the development branch or activate Financeiro in the normal Pages build while the gate is open. SQL drafts are not automatic migrations.
- Approve deployment separately. Generate reviewed migrations in an isolated Supabase environment, then validate schema grants, RLS, RPCs, session policy, advisors, indexes, logs/retention, and existing Events regressions. Use no production data in QA.
- Deploy additive DB changes before the private UI. Confirm unauthorized requests cannot read even when the static page is accessible. Enable the Admin link only for Super Admin and keep finance data outside public/PWA caches.
- Reuse the disaster backup encryption and verify the actual production backup includes tla_finance schema/data (including profiles, requests, ledger and reminders). Never upload plaintext or copy real bank details to CI. Confirm restore on a separate environment.
- Schedule reminders only after scheduler owner/grants have been reviewed. The review SQL is not a production migration. Rollback scheduler independently.
- If the UI release fails, disable the Financeiro entry and revert the frontend. Keep the financial database and valid payments intact; no DROP SCHEMA, no destructive rollback, no overwriting newer valid payments with a stale backup.
- Complete authorized initial beneficiaries and legacy import preview/reconciliation in private environment only. Never infer payment dates or send real data to the repository.
## Required validation
- See SECURITY-REVIEW.md for the beta.2 controls and outstanding gates. No production authorization is implied by a green CI result.
- SQL contracts (disposable), parallel connections, encrypted dump/restore, Excel reader, browser QA across engines and widths, actual local Auth/REST (all on synthetic fixtures).
- Local Auth uses exact checked-in session authorization and touch functions against real JWTs, with minimal admin/events fixtures; it does not prove full production compatibility.
- Remaining before production: real-device evidence on Android/iOS/Windows, end-to-end Admin login with all real migrations, actual Edge confirmation runtime, security advisors/log policy, production backup scope, full-snapshot scalability, legacy import ledger/date-unknown handling, and explicit release approval.
- A failed gate must be fixed and re-run; historical failed commits remain red. Record the exact tested commit.

## RC.1 — Release acceptance and migration preparation
- Generate the ordered review manifest locally: `node financeiro/integration/release-manifest.cjs`. Its hashes identify the twelve exact SQL drafts and related integration files. It does not create active migrations or deploy anything.
- Before release: after approval, create migration names using the installed CLI (`supabase migration new`), stage reviewed SQL in that order, rehearse against a disposable full Events schema, run advisors, and verify migration history. Do not copy fixture/test SQL into migrations. Do not run `db push` until the explicit production decision.
- The local Auth suite now exercises the actual Edge runtime and actual pg_cron worker; test schedule uses one-minute cadence in a disposable local stack only. Production remains 15 minutes and is not installed. Results must be read from the exact commit CI, not inferred from code.
- Admin preview hides the link on logout and first-password views and checks the current authorized Super Admin role before showing or following return navigation. Full Events/Admin stack still requires homologation.
- Before restoring a real backup, revoke outstanding confirmation proofs (delete all rows in tla_finance.confirmations and confirmation_attempts in the isolated recovery environment), and invalidate restored administrative sessions using the approved Events recovery procedure. Never restore over newer valid payments.
- Full-snapshot scalability, real devices, production privacy/log review and approved migration remain blockers. RC.1 is not a production release.

RC.1 optimization: periodic authenticated revision check avoids downloading historical records when unchanged. The initial load, full export and mutation snapshots still require a bounded data architecture before high-volume production.

## RC.2 bounded history
- Browser reads/mutations now use scoped workbench RPCs; full-history legacy browser grants revoked. Workbench returns unresolved expenses (2,000 cap), report loads activity OR payment month (5,000 expense cap), planning loads selected/prior month per person (100 per month), event presentations load matching date (500 cap). History pages keep exact filtered aggregates. Limits reject excess rather than truncate or create incomplete reports.
- Remaining scalability: all financial event details and catalog entries are still included in scoped responses; open-workbench and report limits require further pagination/aggregation for larger agencies. The 2,000 open-record cap can block workbench mutations and must be monitored before release. Legacy full snapshot remains private for restore verification only. No silent loss of accounting data.
- Native device and full Events schema tests are still required. A hosted isolated environment is not provisioned. The repository's migration history starts with an upgrade (V4.7.1), not an independently proven clean base schema; do not assume applying it to an empty Supabase instance reproduces production.

- Homologação local descartável disponível como modo opt-in no script de QA; veja HOMOLOGATION.md. Não é ambiente hospedado, nem prova de homologação do Admin completo.

- Homologação automatizada ponta a ponta adicionada: navegador Chromium + Supabase real local + Edge. Evidência exigida no job homologation-e2e; não substitui dispositivos físicos nem schema Events completo.

## Official release authorization (2026-12-11)
The owner explicitly approved the official publication, deferring manual user acceptance, physical device checks and historical import to after deployment. All technical gates remain mandatory. PR #69 must stay unmerged until fresh encrypted backup and schema-only rehearsal pass, all CI succeeds, and the atomic backend migration, restricted RPC grants, Edge Function and scheduler are verified. No production data is used in acceptance tests. The official build is opt-in via TLA_FINANCE_RELEASE=1 only in the Pages workflow; default build remains Events-only. Rollback disables that flag and reverts the UI deployment, preserving the additive financial schema and all legitimate payments. The published Financeiro version is 1.0.0 only after successful Pages deployment and read-only smoke tests. Do not claim a publication date before verified deployment.

## Production backend applied — 2026-12-11
- Fresh encrypted pre-migration backup and full schema-only rehearsal: workflow 48795366449 (both jobs passed); release CI 48795366490 (4/4 passed).
- Applied atomic migration 20261211135017_tla_finance_v100_initial; 19 private tables, RLS, nine authenticated RPCs, no anonymous RPC grants and service-only confirmation issuer verified. Events schema fingerprint before/after matched (0454fed49e9c11efb684025415276766).
- Edge Function tla-finance-security v1 ACTIVE, JWT verification enabled; migration 20261211135131_tla_finance_v100_reminder_schedule installed one active job every 15 minutes under postgres. No financial records or legacy data imported.
- Production advisors report no ERROR entries. Finance warnings are expected authenticated SECURITY DEFINER RPCs with live Super Admin checks, RLS with no direct policies on the private schema, and informational index findings; existing Events warnings were not altered.
- Post-migration encrypted backup and read-only public backend smoke must pass before merging PR #69. The two migration files in supabase/migrations mirror the migration records generated by the Supabase API; do not reapply them to this production database. UI not yet published.
