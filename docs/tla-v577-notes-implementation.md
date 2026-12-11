# TLA 5.7.7 — Personal Notes & Workspace
## Implementation status: foundation and initial document API — do not deploy
This branch is not the V5.7.7 release. Feature flag defaults to false. Guarded document RPCs are present in source but disabled by the feature flag; no UI, storage bucket or background processing is enabled. Do not merge until the approved full acceptance suite passes.

## Baseline (11 Dec 2026)
- Events source version: 5.7.6; main baseline commit: 621520f549587d24873c96cc784b8b4d73078790 (Financeiro 1.0.1 maintenance).
- Main push checks reported success for Pages build/deploy, Quality Gate, V4.8 Security & Regression, and Browser Layout QA.
- Frontend uses existing HTML/CSS/JavaScript modules; root package.json does not exist.
- Live database already contains the withdrawal and finance migrations. No notes migration has been applied.
- Authentication is Supabase Auth with admin_users.user_id = auth.uid(), role organizer or super_admin, and public.tla_session_allowed(false) checking the session, account status, inactivity, lifetime and revocation.
- Existing draft recovery PR #36 must not be merged as a side effect. Current backup artifacts, recovery verification, capacity, browser native evidence and performance measurements still need independent validation.

## Architecture decisions
Private schema tla_notes, RLS on every table, no client schema/table grants. Composite owner-scoped foreign keys prevent cross-owner notebook/document/tag/version associations. Future narrow RPCs must derive identity server-side and require the existing session guard; super_admin has no cross-owner content permission. Settings are separate from personal data. Editor documents are structured JSON; the database shape and size checks are preliminary and do not replace a strict editor schema validator.

The foundation and document API intentionally keep the feature disabled. Public RPCs are narrowly granted to authenticated callers and validate the session and owner. Account ownership uses RESTRICT to avoid silent destruction; account deletion policy and integration must be resolved and tested before enabling the module. Hierarchy depth/cycle checks, ownership immutability in mutations, atomic revisions, full search, attachment lifecycle and quotas require subsequent implementation.

## Required continuation
1. Establish isolated PostgreSQL/Supabase test environment, run baseline and foundation tests.
2. Implement guarded API, validate editor schema, hierarchy, optimistic revision, idempotency, ownership and account lifecycle. Add integration tests for independent sessions, including super_admin.
3. Build workspace, rich editor, responsive UI, preferences, search, archive, trash, templates, history and reminders.
4. Implement private storage, attachment references, quotas, exports, retention, scheduled reminders, backup and isolated restore.
5. Integrate with administrative header, existing PWA and notification system without disrupting Financeiro or Events.
6. Run browser, native-device, security, concurrency, performance and full regression checks. Update changelog and version only once release gates are satisfied. Apply migration to production only after successful preflight, backup and approval criteria. Feature flag remains disabled until verified.
7. Report verified release status, limitations and evidence. Do not begin V5.8.0.

## Validation
The SQL assertion file supabase/tests/v577_notes_foundation.sql is wired into the existing registration concurrency workflow. The new tests/notes-auth.cjs exercises the RPCs using separate real local Supabase Auth sessions, including two concurrent saves and super_admin denial. Results for the new commit must be verified before progressing. It checks initial flag state, RLS, client privileges and owner-scoped foreign key presence. It is not a substitute for authorization tests through actual sessions or complete functional regression. 

## Document API increment
Migration 20261211180500_tla_v577_notes_document_api.sql adds status, list, read, idempotent create by document UUID, save with expected revision, and pin/favorite/archive/trash/restore transitions. Snapshots are recorded at a bounded interval. Initial strict validator allows paragraphs, H1–H3, hard breaks and basic text marks only; other editor nodes, search, hierarchy mutations, version browsing/restoration, attachment support, reminders, quotas and full UI are not yet implemented. No production migration, deployment or release version change. The existing CI job applies both migrations and runs structural and authenticated RPC assertions only in its disposable stack. The flag is enabled there for testing only.

## Organization API increment
Baseline commit 1329b3c passed the four PR workflows, including the actual disposable Auth/PostgREST notes test step (run 48844156550). Migration 20261211181000 adds owner-scoped notebook and tag CRUD, optimistic revisions for notebooks/tags, note moves, association queries, a per-owner advisory transaction lock for structural changes, three-level depth/cycle checks and Portuguese/Latin accent-insensitive tag uniqueness. Tag removal invalidates affected note revisions. The integration suite now tests cross-owner references (including super_admin), depth, cycles, concurrent folder updates, tag duplication and note movement. These new assertions require fresh CI validation. Nonempty folder archive/trash is intentionally rejected until subtree state and recovery semantics are implemented; no destructive account operations. Search, UI, full rich editor, storage, reminders, export, backup/restore and feature activation remain outstanding. No production changes.

## Productivity and first workspace increment
Commit 6e9ed43 passed all four PR workflows, including hierarchy, tags and concurrent folder mutation tests (run 48846356059). Migration 20261211181500 adds private accent-insensitive title/body/folder/tag search, bounded listing, generated plain text, a full-text index, version browsing/recovery with a preserved pre-restore snapshot, duplication, template CRUD and synchronized preferences. Attachment-name search and historical attachment references remain pending. The workspace is now lazy-loaded from the existing Admin menu after the authenticated status RPC returns true. The responsive three-pane workspace supports actual notes CRUD, text autosave, list/cards, folder/tag navigation and management, tag association, pin/favorite, move, archive/trash/recovery, duplication, version preview/restore and focus mode. It intentionally keeps existing rich content read-only rather than flattening and losing formatting; the advanced editor, collapsible blocks, checklists, rich tables, attachment handling and template UI still need implementation. The module clears private content on logout, account change and authorization failures, avoids local persistent note storage and guards stale edit revisions. Nonempty folder archive/trash remains safely blocked. New tests are wired into the existing disposable Auth/PostgREST workflow, including real desktop/mobile Playwright workspace smoke tests and screenshots (emulated viewport, not native device evidence). New CI results have not yet been verified. No production migration or merge; release remains disabled.
