# TLA 5.7.7 — Personal Notes & Workspace
## Implementation status: foundation only — do not deploy
This branch is not the V5.7.7 release. Feature flag defaults to false. No client-facing RPCs, UI, storage bucket or background processing are enabled. Do not merge until the approved full acceptance suite passes.

## Baseline (11 Dec 2026)
- Events source version: 5.7.6; main baseline commit: 621520f549587d24873c96cc784b8b4d73078790 (Financeiro 1.0.1 maintenance).
- Main push checks reported success for Pages build/deploy, Quality Gate, V4.8 Security & Regression, and Browser Layout QA.
- Frontend uses existing HTML/CSS/JavaScript modules; root package.json does not exist.
- Live database already contains the withdrawal and finance migrations. No notes migration has been applied.
- Authentication is Supabase Auth with admin_users.user_id = auth.uid(), role organizer or super_admin, and public.tla_session_allowed(false) checking the session, account status, inactivity, lifetime and revocation.
- Existing draft recovery PR #36 must not be merged as a side effect. Current backup artifacts, recovery verification, capacity, browser native evidence and performance measurements still need independent validation.

## Architecture decisions
Private schema tla_notes, RLS on every table, no client schema/table grants. Composite owner-scoped foreign keys prevent cross-owner notebook/document/tag/version associations. Future narrow RPCs must derive identity server-side and require the existing session guard; super_admin has no cross-owner content permission. Settings are separate from personal data. Editor documents are structured JSON; the database shape and size checks are preliminary and do not replace a strict editor schema validator.

The foundation intentionally has no public RPCs or enabled feature. Account ownership uses RESTRICT to avoid silent destruction; account deletion policy and integration must be resolved and tested before enabling the module. Hierarchy depth/cycle checks, ownership immutability in mutations, atomic revisions, full search, attachment lifecycle and quotas require subsequent implementation.

## Required continuation
1. Establish isolated PostgreSQL/Supabase test environment, run baseline and foundation tests.
2. Implement guarded API, validate editor schema, hierarchy, optimistic revision, idempotency, ownership and account lifecycle. Add integration tests for independent sessions, including super_admin.
3. Build workspace, rich editor, responsive UI, preferences, search, archive, trash, templates, history and reminders.
4. Implement private storage, attachment references, quotas, exports, retention, scheduled reminders, backup and isolated restore.
5. Integrate with administrative header, existing PWA and notification system without disrupting Financeiro or Events.
6. Run browser, native-device, security, concurrency, performance and full regression checks. Update changelog and version only once release gates are satisfied. Apply migration to production only after successful preflight, backup and approval criteria. Feature flag remains disabled until verified.
7. Report verified release status, limitations and evidence. Do not begin V5.8.0.

## Validation
The SQL assertion file supabase/tests/v577_notes_foundation.sql is intended for an isolated database after the migration. It has not been executed. It checks initial flag state, RLS, client privileges and owner-scoped foreign key presence. It is not a substitute for authorization tests through actual sessions or complete functional regression. 
