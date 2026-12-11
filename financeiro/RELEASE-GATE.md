# Financeiro V1.0.0-beta.2 — Release gate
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
