# V5.7.12 — Trash readiness and confirmation

Production read-only verification 2026-12-12 23:57 UTC: enabled=true, release_ready=true, retention_enabled=false, backup_verified_at=null, active export grants=0; retention_ready=false. The V5.7.11 isolated tests explicitly enabled retention, but the live configuration was never enabled. Only the reminders cron is installed. No destructive cleanup scheduler is requested or enabled.

Use the existing encrypted backup workflow to obtain a fresh production backup after the V5.7.9 image migration. A narrowly scoped hotfix branch push runs only the existing read-only backup path. Once the actual artifact, Notes coverage and integrity are verified and the independent isolated recovery exercise has passed, record its actual creation time and enable the existing retention gate through a reviewed release operation. Do not mark the gate using a fabricated timestamp. No actual user note is deleted by the release operator. Existing owner checks, revision checks, attachments protection, export exclusion, audit and session authorization are unchanged. The scheduled job is not installed; no automatic deletion is enabled.

Future official main backups renew the timestamp only after verified encrypted artifact upload; they do not enable retention or install a scheduler. The archive integrity verification is not a full live restore; independent disposable SQL and private Storage restore coverage remains separate. If backup fails or expires, the gate fails closed.

UI: explicit 'Tem a certeza?' confirmation, cancel before any password prompt, distinct actionable results, omit zero counters. Test the disabled production-equivalent gate, cancellation, real proof and protected attachment outcome in the existing browser integration.
