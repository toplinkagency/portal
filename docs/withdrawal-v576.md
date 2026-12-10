# TLA Events V5.7.6 — Withdrawal Request & Vacancy Recovery

**Published V5.7.6 — 2026-12-10. PR #68 merged.**

## Architecture

Four ordered additive migrations (20261210204000, 20261210204600, 20261210205200, 20261210205800) create a private withdrawal schema with RLS and revoked direct access, decision RPCs, rate limits, notification receipts and historical metrics. The public gateway uses existing Turnstile verification with a separate action. An accepted HTTP request never confirms that a Poppo ID exists. Only the authenticated, authorized administrator decides. Approval reuses the established removal functions inside the same transaction. Payment status is retained; no refund is automatic. Waitlist withdrawal never recovers an inscription seat.

Public requests require numeric text ID, reason (5–300 characters), explicit confirmation and CAPTCHA. The database enforces a single event-wide deadline equal to the earliest scheduled group minus exactly 48 elapsed hours, regardless of category or group. At the exact cutoff a request is eligible; after it, every ID receives the same public DEADLINE_EXPIRED response and no request/audit/notification is created. The snapshot exposes only public deadline metadata. A timely pending request may be decided after the cutoff, subject to existing eligibility rules. Requests are limited by event, visitor and ID (120/event/minute, 20/visitor/event/10 minutes, 3/ID/event/10 minutes, 60/visitor/10 minutes). Retry cooldown is 15 minutes. HMAC digests, not raw visitor addresses, are retained in rate-limit buckets; bounded cleanup removes expired buckets.

Pending requests remain pending after marking a notification as read. New participation takes precedence over historical withdrawals in the public lookup; only status and participation kind are added. Event deletion redacts reason and ID while preserving non-content audit metadata. Dashboard pending is an authorized-event total, approvals and recovered seats are decision-date counts, and the rate uses the confirmed registration cohort by event date. Unknown legacy confirmation history yields an unavailable rate rather than a fabricated percentage.

## Release gate

- Run Quality Gate, isolated registration/withdrawal concurrency, device-session QA, Browser Layout QA and security/regression checks for the exact release SHA.
- Confirm a current encrypted disaster backup and checksum; do not treat a synthetic backup QA pass as proof. The owner explicitly approved option B on 2026-12-10: defer the complete isolated recovery drill to V5.8.0, with residual recovery risk acknowledged.
- Apply all four migrations only after isolated validation. Deploy tla-withdrawal and the updated tla-lookup-registration with their shared helper. Public functions use existing server-side validation and do not require a participant login.
- Verify anonymous RPC denial, administrator event scope, neutral public submission, payment preservation, one recovered seat maximum, waitlist removal without vacancy, stale-context rejection and no leakage of the reason.
- Keep the global flag false until production smoke tests and deployment checks are complete. Then enable explicitly: UPDATE tla_withdrawal.control SET enabled=true WHERE singleton;
- Record the actual published SHA, verification and date in the release log.

## Rollback

Immediately stop new submissions with UPDATE tla_withdrawal.control SET enabled=false WHERE singleton; existing decisions and records are retained. Roll back the public UI and Edge Function code to the last verified release if required; the additive schema can remain in place. Do not automatically reverse completed withdrawals or restore a database snapshot over subsequent legitimate transactions. Recover affected data only through the verified disaster-recovery procedure and a reviewed reconciliation.

## Production deployment record — 2026-12-10

- PR candidate: 92eaab3e9cf10c88300418f99c92c139ff232218; all eight PR workflows approved, including native Android and iOS; 21 PostgreSQL withdrawal tests approved.
- Published release: 7d8a1b3df7b231ca3c0bac33b743d5d12204bf1f; [Pages run 48660596579](https://github.com/toplinkagency/portal/actions/runs/48660596579) completed successfully at 22:17:16 UTC; catalog and public/admin files plus 20 hashed assets verified by production deployment smoke test.
- Encrypted backup [run 48542433660](https://github.com/toplinkagency/portal/actions/runs/48542433660) verified and retained. Full isolated restore drill deferred to V5.8.0 by explicit owner decision.
- All four migration SQL files applied through Supabase migration management, in order. Server-assigned history versions: 20261210221449 foundation, 20261210221455 decisions, 20261210221501 gateway, 20261210221508 integrations. These correspond to the repository migration filenames listed above; reconcile timestamp metadata during V5.8.0 before attempting a CLI migration push.
- Edge Functions: tla-withdrawal v1 and tla-lookup-registration v3 deployed; shared helper included; public JWT disabled as designed.
- Production checks: 12 events, 81 registrations, 8 waitlist entries, 41 rounds and 12 sessions preserved across migration; four private tables with RLS and no direct anonymous/authenticated select grants; no anonymous withdrawal RPC execution; session check false without credentials.
- Global feature flag enabled after successful Pages smoke checks. Nine eligible public snapshots returned without error: four before cutoff and five after cutoff at validation time. Synthetic expired submission returned DEADLINE_EXPIRED without creating a withdrawal request.
- No live administrator account was impersonated, no live participant cancelled and no real payment modified. Authenticated flows were exercised in isolated CI; live authenticated user acceptance remains a manual verification. The post-merge browser regression was still running when activation was verified.

## Outstanding validation for V5.8.0

Complete the isolated disaster recovery drill, reconcile repository and server migration timestamps, and review pre-existing Supabase advisor warnings. Do not restore to production.
