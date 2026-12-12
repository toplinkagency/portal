# V5.7.10 — Personal Notes UX Simplification & Mobile Layout Recovery

Root cause: production ADMIN applies global details padding, border and margin to compact Notes menu triggers; prior test mounted only the theme. Relative dropdowns also escaped narrow viewport and could remain simultaneously open. Scope is Notes frontend, no SQL migration or permissions changes.

- Compact title label and border; remove concentration and yellow caret stripe; clean writing surface.
- Direct archive, trash and recover/unarchive actions; soft deletion with confirmation, existing state RPC and expected revision; permanent purge remains gated.
- Exclusive bounded menus, visual viewport sizing, color swatches, shorter dates, attachment count, compact responsive controls. Existing private editor, attachments, images, export, draft and recovery retained.
- Reuse authenticated browser matrix with full ADMIN stylesheet cascade and geometry assertions at six mobile/tablet sizes, quick-state roundtrip and screenshots. Native-device keyboard/PWA evidence requires separate physical/emulator verification; do not treat desktop browser emulation as native proof.
- Rollback: revert frontend commit, no database changes; preserve notes and existing image schema.
