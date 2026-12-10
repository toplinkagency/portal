# TLA Events V5.7.6 — Withdrawal Request & Vacancy Recovery

**Release candidate / Draft PR #68. Not deployed.**

## Architecture

Four ordered additive migrations (20261210204000, 20261210204600, 20261210205200, 20261210205800) create a private withdrawal schema with RLS and revoked direct access, decision RPCs, rate limits, notification receipts and historical metrics. The public gateway uses existing Turnstile verification with a separate action. An accepted HTTP request never confirms that a Poppo ID exists. Only the authenticated, authorized administrator decides. Approval reuses the established removal functions inside the same transaction. Payment status is retained; no refund is automatic. Waitlist withdrawal never recovers an inscription seat.

Public requests require numeric text ID, reason (5–300 characters), explicit confirmation and CAPTCHA. The database enforces a single event-wide deadline equal to the earliest scheduled group minus exactly 48 elapsed hours, regardless of category or group. At the exact cutoff a request is eligible; after it, every ID receives the same public DEADLINE_EXPIRED response and no request/audit/notification is created. The snapshot exposes only public deadline metadata. A timely pending request may be decided after the cutoff, subject to existing eligibility rules. Requests are limited by event, visitor and ID (120/event/minute, 20/visitor/event/10 minutes, 3/ID/event/10 minutes, 60/visitor/10 minutes). Retry cooldown is 15 minutes. HMAC digests, not raw visitor addresses, are retained in rate-limit buckets; bounded cleanup removes expired buckets.

Pending requests remain pending after marking a notification as read. New participation takes precedence over historical withdrawals in the public lookup; only status and participation kind are added. Event deletion redacts reason and ID while preserving non-content audit metadata. Dashboard pending is an authorized-event total, approvals and recovered seats are decision-date counts, and the rate uses the confirmed registration cohort by event date. Unknown legacy confirmation history yields an unavailable rate rather than a fabricated percentage.

## Release gate

- Run Quality Gate, isolated registration/withdrawal concurrency, device-session QA, Browser Layout QA and security/regression checks for the exact release SHA.
- Confirm a current encrypted disaster backup, checksum and recoverability; do not treat a synthetic backup QA pass as proof.
- Apply all four migrations only after isolated validation. Deploy tla-withdrawal and the updated tla-lookup-registration with their shared helper. Public functions use existing server-side validation and do not require a participant login.
- Verify anonymous RPC denial, administrator event scope, neutral public submission, payment preservation, one recovered seat maximum, waitlist removal without vacancy, stale-context rejection and no leakage of the reason.
- Keep the global flag false until production smoke tests and deployment checks are complete. Then enable explicitly: UPDATE tla_withdrawal.control SET enabled=true WHERE singleton;
- Record the actual published SHA, verification and date in the release log.

## Rollback

Immediately stop new submissions with UPDATE tla_withdrawal.control SET enabled=false WHERE singleton; existing decisions and records are retained. Roll back the public UI and Edge Function code to the last verified release if required; the additive schema can remain in place. Do not automatically reverse completed withdrawals or restore a database snapshot over subsequent legitimate transactions. Recover affected data only through the verified disaster-recovery procedure and a reviewed reconciliation.

## Outstanding validation

The branch is not production-ready until all applicable gates, real backup recoverability and the full browser/device flow are confirmed. No production migration or deployment is recorded by this document.
