# V5.7.17 — Final Security Cutover (release candidate)

**Do not merge until the private schema pilot, CI and account billing controls have been validated.** The private backup pilot #6 succeeded; the private daily backup and manual attestation are operational. The schema-only pilot is a distinct check, not a functional data restore.

Private schema workflow: toplinkagency/portal-backups, commit 92f4000d961ff35dbf7c122ea964ee8e2afd3627. Use main, mode pilot, all other inputs empty. The private repo's SCHEMA-REHEARSAL.md describes the release-specific candidate manifest and required evidence. Templates in schema-rehearsal/ are audit-only and are never executed as public workflows. The live schema and credential remain confined to the private runner. Production read-only metadata verified on 17 Dec 2026: 31 Finance tables, zero RLS/direct table violations, zero anon Finance RPC grants, 12 authenticated RPCs, one service-role RPC, zero authenticated RPC security-definition violations, 20 ACL-inventory functions, security consume boundary intact. This is not yet a completed private rehearsal.

The candidate archives ten historical public workflows, leaves 11 non-privileged workflows active, changes the Admin to use private operational metadata only, keeps public history as a link and retains the central external-copy confirmation, checksum and recovery actions. Public cleanup is QA-only; previous backups are not explicitly deleted by the cleanup tool. Native retention still expires artifacts.

## Owner and release checklist
1. Confirm a successful private schema-only pilot receipt and review the current candidate CI.
2. Confirm two recent private backups, actual scheduled run, recent external copy and separately stored keys. Confirm the GitHub Free budget/capacity; 14 daily backups at current size need approximately 1.20 GB simultaneous storage, plus manual/preflight backups. No billing data is inferred from artifact occupancy.
3. Merge only the reviewed candidate with all checks green. Verify Pages publication and the private dashboard, download, Google Drive, alerts and recovery link.
4. Disable the ten old workflows in the public Actions settings (including old branches) and remove only TLA_BACKUP_DB_URL, TLA_BACKUP_SUPABASE_URL, TLA_BACKUP_SERVICE_ROLE_KEY and TLA_BACKUP_PASSPHRASE from the PUBLIC repository. The connector cannot perform these settings operations; owner must confirm. Review organization/environment grants and other branches. Never remove the private equivalents or the Supabase vault read token.
5. Confirm the private daily workflow still succeeds after revocation, including Notes backup timestamp. Never restore the public secrets to solve a private failure. Keep historic encrypted files and keys until safe expiry/external preservation.
6. All future migrations must use the private reviewed schema rehearsal and fresh exact preflight backup, both matching current base, candidate, operation and SQL hash. Neither receipt by itself authorizes production writes. No functional restore rehearsal is required.

This candidate does not change production schema, rotate credentials, start paid services or explicitly delete historic artifacts.

## Private schema pilot #1 — correction
Run 50048923994 passed the live read-only security gates and schema export, then failed the disposable-clone boundary (P0001); the exact failing predicate was not printed. The revised private workflow exports and replays the authoritative scoped relation and schema ACLs only on the local clone. Live metadata verification generated 33 scoped revocations and two service_role grants (SELECT/INSERT on the attestation table); no column ACLs exist in scope. No production ACL is changed. All gates and effective ACL equality checks remain required. Disposable PostgreSQL CI adds a drift/reconciliation and unexpected-grant negative test. A new private pilot on the corrected commit is required.
