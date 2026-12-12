# TLA Events 5.7.7 — Release candidate checklist

Status: DRAFT — no production publication, no live migrations, no scheduler or destructive cleanup enabled.

## Required gates (do not claim a pass before evidence)
- All eight PR workflows green on the final SHA; native catalog before/after retained.
- Real disposable Auth, PostgREST, Storage and Edge tests, including cross-owner and Super Admin denial, revocation, conflicts, references, password proofs and cleanup.
- Real encrypted notes SQL/bytes restored to an independent disposable database and private bucket; actual reference consistency and SHA-256 verified.
- Browser QA Chromium, Firefox, WebKit and widths 320–1920; native Android Chrome and Safari simulator Notes fixture (candidate workflows capture actual native screenshots with synthetic RPC data). Simulator evidence is not a physical-device or installed-PWA proof.
- Native installed Admin PWA evidence for Windows, iOS and Android must be recorded before release; existing installation tests alone do not prove Notes operation.
- Verify all approved requirements, especially remaining native installed QA, performance targets, direct personalized-model editing, comprehensive reminder notifications, and attachment/retention edge cases. Any unmet requirement requires an explicit documented release decision, not a silent downgrade.
- Confirm admin-account deletion retention policy (private notes owner FKs are restrictive), test isolated full-auth restore and migration compatibility with current main and current database schema.
- Review SQL and Edge functions, run advisors in disposable environment, confirm schema and permission grants. CLI unavailable in chat environment; CI evidence required.
- Run changelog validator and inspect organizer summary. Publication metadata is absent until successful deployment of exact SHA.

## Controlled publication
1. Freeze release SHA; confirm all checks and approved remaining scope.
2. Run existing encrypted backup against current production with its established workflow; verify checksum, archive integrity and isolated recovery evidence. Record actual measured RPO/RTO, not estimates disguised as tests.
3. Apply staged migrations in order and deploy the private attachment Edge function with existing authentication configuration; keep enabled=false, release_ready=false, retention_enabled=false.
4. Verify schema, permissions, private bucket and actual backup coverage with Notes tables. No data or credentials in logs or artifacts.
5. Merge and deploy Pages, including Financeiro integration; verify published SHA, assets and version. Do not mark the changelog publication until success.
6. Perform limited authenticated production smoke on synthetic test records only (no destructive production tests). Verify private access, Admin/Financeiro navigation and rollback.
7. Only after all gates, set release_ready=true through reviewed privileged operation, then activate via authorized Super Admin configuration. Reminder cron and retention/cleanup have separate reviewed operations; do not activate destructive cleanup until verified fresh backup plus recovery exercise and approved lifecycle scope.
8. Verify actual reminders, private storage, admin capacity, backup and feature flag. Monitor errors and resource usage without note text.

## Rollback
Disable Notes via capacity config or privileged feature flag. Stop reminder and retention schedules and do not invoke cleanup. Leave new private data/schema intact; revert Pages to previous proven build and restore prior Edge version only if required. No DROP, blanket deletion or rollback migration that destroys new user data. If a cleanup lease is interrupted, reconcile the specific operation through the guarded worker; never remove storage metadata directly.

## Outstanding limitations at candidate preparation
Physical device/installed-PWA proof and full production-like restore not yet established. Cleanup retains root objects while referenced and preserves version snapshots; interrupted uploading/deleting reservations and unreferenced Storage objects remain review-only. An attached note cannot be manually purged immediately until its protected references and history are resolved. Logical aliases are charged to quota even though physical bytes are shared, intentionally preserving export memory bounds. No OS push, no full offline and no E2EE; workspace and Admin notifications are personal. No actual production authorization or publication implied by this file.
