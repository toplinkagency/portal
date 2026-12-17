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
