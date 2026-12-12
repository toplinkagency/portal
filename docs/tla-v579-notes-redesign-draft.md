# V5.7.9 — Personal Notes redesign (development draft)

Base: 0913710085fbc2c023fa4d7144dd86b61e764b2b (V5.7.8 + Financeiro 1.1.2).
This is an incremental, unpublished change. No database or production mutation.

Implemented in this commit: scoped premium shell, responsive single visible create action, collapsible library, compact sorting/view, secondary navigation/settings, note actions and attachment disclosure, compact editor toolbar, borderless writing surface, top-level paragraph Enter/Backspace, keyboard formatting/save shortcuts. Existing structured JSON, RPCs, autosave and revision checks remain unchanged. The browser test is adapted to exercise new control locations.

Second commit: desktop floating selection tools, contextual slash commands for supported document types, attachment drag/drop through the existing private upload path, localized file selector, retry affordance and browser test exercising Enter and slash commands. Native text selection remains in control on mobile. Pending: full continuous editor architecture across complex nodes, inline private images (backend grammar rejects image nodes), safe durable draft recovery, comprehensive browser/security/regression tests, native device evidence, migration/backup review if needed, release changelog and deployment. Do not merge this draft as complete.

Security: no browser persistence of private note contents is added. Existing backend access and policies are unchanged. RLS presence was inspected in production schema tla_notes, not a proof of complete authorization correctness.

Third commit: grouped pinned notes, independent collapsible desktop panes, focus on deliberate note creation, natural Enter in simple lists, improved placement of contextual commands, retry on leaving an unsaved online note. These remain subject to browser validation.

Fourth commit: optional owner-scoped recovery journal, AES-GCM with a fresh IV, PBKDF2-SHA-256 (600,000 iterations), seven-day expiry, no persisted passphrase or key, explicit recovery as a new note, and browser cryptographic round-trip tests. The recovery feature is intentionally opt-in and requires a separate phrase after reopening. Browser termination before encryption completes, unavailable storage, or forgetting the phrase cannot be guaranteed recoverable. Existing authenticated backend remains authoritative; no production migration. Full editor and true positional inline images remain pending.

Fifth commit: guard recovery unlock with live Auth identity and existing session-gated preferences RPC, coalesce local writes (150 ms), clear explicitly discarded drafts and exercise actual workspace recovery after a failed network write. All pending recovery remains opt-in and copy-only. No production changes.
