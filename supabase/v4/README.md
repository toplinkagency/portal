# TLA Events — V4 Gestão de Eventos

This deployment is staged in branch `tla-events-v4` and **must be activated in order**.

## Existing functionality preserved

- V3.2 Super Admin and organizer username/password authentication
- Creating events as drafts; configuring rounds, event status, categories and availability
- Approving/rejecting pending TLA/Sponsor registrations
- Slot uniqueness and Poppo ID uniqueness per event
- Audit logs, anti-bot Turnstile, and HMAC-based registration rate limits

## V4 changes

1. Event-level enrollment control `events.registration_enabled` (defaults to FALSE)
2. Controlled TLA, Sponsor and Public online registration (confirmation immediately for Public, pending organizer review for TLA/Sponsor)
3. Organizers' assignment/revocation per event, only by Super Admin
4. Event details editing and audit history in the admin panel
5. Capacity 8, 10, 12 or 14 per round, maximum 8 positions per category
6. Suspicious display-name re-use by a different Poppo ID flagged for review, not blocked solely for that reason

## Required rollout order

1. Apply `supabase/v4/001_events_v4.sql` as a migration to the existing Supabase project.
2. Deploy `supabase/functions/super-task/index.ts` to existing function slug **super-task**, with `verify_jwt=false` as previously configured.
3. Merge branch to `main` (GitHub Pages). No other branch should be deployed.
4. Log in as Super Admin, open the V4 event panel; check event settings, organizers, audit and page layout.
5. For a chosen event, open event and rounds, open TLA/Sponsor categories, then explicitly enable registrations for that event. Open public category only when organizers decide. Test using non-real IDs under a dedicated test event.

**Important:** V4's public endpoint no longer relies on `TLA_PILOT_EVENT_ID` or `TLA_REGISTRATION_ENABLED`; real security controls are enforced by the event, round and category in PostgreSQL. All existing events start with registration_enabled=false after the migration, even if they were previously open.

## Rollback

If the frontend malfunctions, revert the GitHub merge commit. If registration requests cause problems, immediately turn off the event-level registration gate in the administrative panel (or SQL for authorized project administrator); the original Edge Function version is available in Supabase deployment history. Never revert the database schema without reviewing existing event data.
