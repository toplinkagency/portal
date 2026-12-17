# TLA V5.8.0 — Advanced Disaster Recovery & Security Center

Status: architecture proposal; not a release or evidence of implemented functionality.
Base: V5.7.17. Preserve independent Events and Financeiro versions.

## Architecture and operational constraints

- Existing Admin frontend, existing authenticated Super Admin Edge Function and existing private vault. No new service, paid resource, privileged public workflow, or production restore endpoint.
- Keep the 350 MB operational target, 450 MB conservative upload ceiling, four-day native retention and daily Europe/Lisbon schedule. These thresholds are local policy, not billing evidence.
- Preserve the existing external-copy append-only attestation and session controls. Do not require a complete functional restoration rehearsal to enable backups.
- Keep self-contained encrypted backups and the existing archive format; no deduplication requiring unavailable dependent artifacts.
- Distinguish GitHub ZIP digest, encrypted payload checksum, archive integrity, table coverage, and functional restoration evidence. A successful workflow alone cannot establish recoverability.

## Priority 1 — private retention and continuity

Current capacity check is non-destructive and runs before upload; pruning requires a successful new upload. This can create a circular capacity block. A proposed guarded pre-upload maintenance path must use a separate job with actions:write and no database or encryption credentials; the upload job remains actions:read. Do not execute public candidate code with production credentials.

1. Produce and locally verify an encrypted archive, calculate a conservative upload reservation, and inspect complete fresh metadata.
2. First attempt to use available headroom. If insufficient, calculate an explicit bounded pre-upload plan without counting the pending archive as a usable copy.
3. Require a current external attestation; preserve the two newest distinct verified usable copies, the most recent usable scheduled copy, and protected manual/preflight evidence. Unknown purpose defaults to protected. Require expiry margin and independently verify the surviving set, not just artifact count.
4. Only delete an older eligible superseded artifact when a complete safe plan can meet the reservation; recheck metadata, expiry and relevant run evidence immediately before each deletion. Serialize all vault artifact-writing workflows or account for competing reservations. Stop on mismatch, failed inventory, missing evidence, ambiguity or no safe plan. Do not delete artifacts simply to meet a test.
5. Keep post-upload pruning as a bounded secondary operation with its existing security boundaries. Log IDs, policy reasons and before/after capacity privately, without secrets. Do not treat native expiration or repository occupancy as immediate billing credit.
6. Classify legacy artifacts only using trustworthy existing run evidence; otherwise leave protected. Keep native expiry as a fallback and present explicit operator guidance if capacity remains blocked. Never automatically change the account budget.

The cross-job reservation/transfer design must avoid an extra encrypted artifact upload solely for handing off data. One option is a read-only estimate/reservation ahead of export plus a guarded private maintenance job, followed by generation and a fresh strict upload check. The implementation must account for size drift without weakening the final guard.

## Priority 2 — metadata and intelligence

Extend the existing capacity function additively. Reuse its authentication, live session checks, server-only read token and external attestation. Do not expose credentials or introduce arbitrary URL proxying. Use a single bounded inventory and matching run evidence for availability, readiness, scheduled activity, history, size, expiry and redundancy. Distinguish incomplete inventory from known absence; include timestamps, scope and sample size. Do not claim archive coverage or integrity for a particular backup without actual evidence. Keep historical analytics explicitly bounded by available API data; no new telemetry table by default.

Use deterministic operational states (protected, attention, degraded, critical, insufficient information), with explainable reason codes, no artificial security percentage. Account for overdue schedule, failed/queued runs, expired artifacts, unavailable evidence, insufficient headroom and overdue external attestation. External attestation is an operator declaration, not a Google Drive verification.

## Priority 3 — Security & Recovery Center

One Super Admin area: summary and primary actions first, then collapsible inventory/analytics, retention, external copies, Recovery Assistant, Recovery Kit, and security evidence. Preserve existing authentication and notifications; no duplicative polling. Handle loading, empty, stale, offline, forbidden and error states independently, with keyboard and touch accessibility.

Recovery Assistant is a stateful operational checklist, not a browser-based restore engine. It presents evidence, verified artifact selection and offline instructions, never asks for credentials. Reuse existing archive verification, extraction and guarded recovery tooling. Manual confirmations are labeled as such. Emergency Access means offline recovery instructions and independently retained account recovery material; no authentication bypass or backdoor.

Recovery Kit: versioned offline guide, checklist, existing scripts, tool versions, SHA-256 manifest and recovery sequence. No secrets or production data. Prefer static versioned assets and local/on-demand packaging instead of recurring artifacts. Include GitHub reconstruction, Supabase database and Storage, Auth/Edge configuration, external dependencies and post-recovery checks. Do not imply that a fresh project or restore is free or guaranteed.

Review restore guards: production reference prohibition, matching destination URL/DB identity, empty destination validation and safe handling of partial Storage failure. Never write to production to test restoration. Keep any cutover manual and separately authorized.

## Validation and publication

- Synthetic fixtures for legacy retention, blocked upload, protected newest and scheduled copies, unknown purpose, stale/invalid attestation, expiry, partial inventory, racing changes and API failure.
- Negative authorization, stale sessions, missing private token, invalid metadata, hostile archive paths, production/non-empty restore destination and partial failure. Preserve existing tests.
- Validate YAML, expressions, shell and heredocs; run existing Quality Gate and browser suites; verify native platform evidence separately from emulation.
- Update existing docs and changelog with real references once implementation exists. Keep private operational evidence out of the public branch.
- One main portal development branch and PR, grouped private changes when necessary; no intermediate product releases.
- Validate private policy with synthetic tests before enabling any new deletion path. Apply backend changes only with appropriate evidence; merge and publish only after approval and exact-commit CI. Rollback disables the new policy and restores previous reviewed code without deleting archives or weakening access.
