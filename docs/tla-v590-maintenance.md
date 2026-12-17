# TLA V5.9.0 — Maintenance & Emergency Control Center (candidate)

One consolidated PR; never deploy or apply this candidate until full backend coverage is proved. V5.8.0 remains operational.

Implemented in this branch:
- Private module state and immutable-by-API audit table; seven scopes, five modes, UTC scheduling, optimistic revisions, manual emergency release, server clock evaluation.
- Existing live session + Super Admin checks and dedicated one-use password proof; no bypass of normal recovery access.
- Statement-level write guard on 63 explicitly enumerated business tables from live read-only catalog; global row locking serializes activation with guarded writes. Backup, security and audit tables are deliberately excluded.
- Public status response exposes only public event state or global emergency. Admin controls, public status page and availability refresh. Private external-copy history (latest 50 operator declarations; not a Google Drive verification). Issue #99 grid fix.

Release blockers:
1. The shared event tables are deliberately guarded by both public/admin scopes; distinguish trusted public, administrative and automation call origins before claiming module independence. Audit the deployed public Edge Functions that are not in the repository. Classify Storage signed URL issuance, Realtime, cron and service-role paths; maintenance/emergency must also block scoped reads where required. No claim of instant interruption of already completed operations.
2. Admin access control is represented as state only; do not activate until admin role/entry gates are implemented and tested with recovery exceptions. Finance and notes need dedicated maintenance UX and draft preservation. Public read-only UI needs action-level gating; database writes are separately blocked by SQL. Public main content may already have loaded before status; frontend is not an authorization boundary.
3. Candidate SQL is in operations, not migrations. Generate reviewed migration via Supabase CLI on isolated clone, verify exact existing security_begin definition and grants, inventory/ACLs, regression, races, and full backup before applying. No production SQL has been run.
4. Verify Edge Function history deployment and expand Security Center evidence; the history currently shows most recent 50 declarations, not full pagination. Complete version/changelog coordination (Admin, Events, Financeiro independent).
5. Preserve rollback through authenticated emergency controls and offline owner SQL procedure. Rollback must not delete existing data or history. Test the actual iOS and Android access flows and native evidence.

No new paid services. No global authentication bypass. Do not merge this draft until release blockers are closed.

## Isolated candidate checks

The new PR workflow runs SQL in a disposable PostgreSQL fixture with no production credentials. Stubbed authentication and proof fixtures validate the candidate contract, not production identity integration; exact-schema rehearsal remains required. No test result may be represented as operational proof before CI completes.

## Data API integration candidate

The existing PostgREST pre-request hook now preserves session checks and evaluates scoped availability for classified REST/RPC paths. Shared event writes distinguish trusted database roles and classified request paths; unclassified direct/owner paths retain the conservative dual guard. A signed-in minimal module-status RPC and Financeiro maintenance error mapping are included. Fixture tests cover both directions of public/admin separation and preservation of recovery controls. Exact-schema and actual Edge request verification remain required. Live catalog inspection found no tables in the supabase_realtime publication; public banner/mascot assets remain independently public. Storage, signed URLs, service-role orchestration and scheduled jobs must be reviewed separately; the Data API hook alone cannot guarantee coverage. Do not apply to production or publish this candidate.

## Storage, Edge and draft containment (candidate)

- Live database review confirmed the administrative role is `organizer`, not `admin`; the minimal module-status authorization and fixture now use the production role. Financeiro remains Super Admin only.
- Authenticated Storage writes to banner, mascot and notes buckets are narrowed by restrictive RLS, without granting new access or blocking public assets. Existing private bucket denial remains. The attachment Edge gateway checks maintenance before service-role access, before claims and before returning downloads. A request already in the external Storage phase can still finish or fail during activation; reconciliation of attachment claims is a remaining exact-schema/real-gateway test. Previously issued public URLs and cached content cannot be revoked by this feature.
- Account creation and management Edge gateways check operational state; first-login/password recovery and session revocation remain available. Account management is conservatively unavailable in read-only pending action-specific classification. No production Edge deployment yet.
- Financeiro preserves an active form on PT503 within the current page; Notes retains its editor/draft handling and offers an availability message when reopening. No claim that all unsaved data survives reload, sign-out or browser termination.
- Live scheduler inventory: event automation, Financeiro reminders and Notes reminders require explicit pause/resume behavior; recovery/capacity and security retention must stay active. Existing database guards prevent covered writes but do not yet guarantee clean scheduler skips or cross-service atomicity. No cron definitions or production schedules changed.
- Remaining release blockers: exact-schema rehearsal, complete live Edge entrypoint/cron inventory and integration tests, action-specific read-only UX, authentication entry behavior, security evidence/history pagination and versioned release preparation. Keep the PR draft. The fixture is not a production rehearsal.

## Auth/Storage regression and scheduler candidate

The existing disposable Auth/Storage workflow previously omitted the new availability RPC, so real Edge uploads correctly returned HTTP 503. It now installs the original control SQL section, rather than a permissive mock. The real attachment suite tests denied upload in Notes read-only/maintenance, inherited Admin read-only, global emergency, and successful resume; verifies no object or reservation change on denial; and retains all existing ownership and integrity checks. The notes-only restored schema remains independent of cross-module trigger dependencies; the full trigger set is tested in the separate PostgreSQL candidate QA.

Scheduled work uses a private wrapper holding the global and scoped state locks, returns paused without invoking business entrypoints when restricted, and resumes on the next existing scheduled interval. Automation conservatively pauses if either event scope is restricted. Financial security-proof expiry cleanup remains active even while reminder work is paused. The separate guarded cron binding candidate uses the three observed live definitions, rejects drift and leaves job IDs, schedules and active flags unchanged; it has not been applied or exercised against the production scheduler. Full-schema rehearsal and remaining cross-service tests remain release blockers.

## Private exact-schema review package

Candidate mode of the existing private Schema and Permission Rehearsal receives a manifest under `docs/backup-vault/reviews/v590-maintenance.json`. Its migration is an exact copy of the candidate SQL; the pre-gate rejects drift in the four existing session/proof functions, absent relations and worker entrypoints. The post-gate checks 63 trigger definitions, private ACLs, RLS, public projection, global denial on empty statements, and scheduler pause, inside a rolled-back transaction. The protected fingerprint includes pre-existing application functions, tables, columns, constraints, policies (including Storage), and triggers, excluding only the new objects and the two intentional function body changes (their ACLs remain compared). The existing Vault tooling performs the local schema-only rehearsal with no production credentials in the SQL execution step. Scheduler binding remains separate because cron jobs are data not guaranteed by a schema-only clone. This is not a production migration or release authorization. No production changes.

## Final release integration follow-up

The approved schema SQL is also present at `supabase/migrations/20261217173000_tla_v590_maintenance.sql` with identical Git blob bytes; the review manifest now uses the canonical migration directory already supported by the private preflight workflow. This avoids expanding private workflow privileges or its path allowlist. The public read-only view blocks registration, waitlist and withdrawal action forms without clearing their inputs or hiding consultation. A dashboard emergency shortcut preselects the global mode in the existing authenticated form; it never bypasses the mandatory reason, password proof or revision check. The Security Center displays observed redundancy, scheduled copy evidence and reported ZIP digest availability. These indicators do not verify archive contents or credential rotation. The candidate must be revalidated at its new exact SHA; do not apply or dispatch production preflight until the remaining release gates and storage capacity are satisfied.

## Release coordination

Candidate versions are Admin 5.9.0, Events 5.7.14, Financeiro 1.1.14; password-reset version remains 5.7.13. The full external attestation history is accessible in bounded pages (50 per request), ordered by backup artifact identifier. The SQL migration bytes remain unchanged from the private rehearsal. This does not substitute for the pre-migration encrypted backup bound to the exact final commit, or the remaining integration checks.

Cutover: retain a verified external copy and sufficient private redundancy; create the existing private preflight artifact for the canonical migration and exact final SHA. Verify the receipt and protected schema checks. Do not deploy frontend fail-closed status checks before their backend exists. Verify existing authorization, recovery endpoints, module states, scheduler bindings and Edge dependency versions; publish only after the backend and smoke checks are approved. Keep all module states online initially. If a restrictive mode causes problems, restore the affected state to online using authorized controls or the database owner recovery procedure, preserving an audit record. Never drop tables or overwrite historical records as a quick rollback. Roll back Edge/frontend to the known previous revisions if needed; leave additive schema intact until a separately reviewed rollback. No production changes are performed by this commit.
