# V1.1.9 — WhatsApp export
Production finding: the legacy RPC excluded assessed obligations when payable_date > today even if due_date was inside the selected window. V1.1.7 permits advance payments. The new RPC returns the remaining assessed obligation inside the selected range and labels early items; pending assessments are opt-in. The old RPC remains unchanged for cached clients. Copy is method-scoped and does not settle any obligation; fresh server revalidation and explicit authorization confirmation remain mandatory.
## Release gates
1. Isolated SQL, browser, Auth and homologation checks must pass. Test actual Android Chrome and iOS Safari.
2. Require green `TLA Financeiro V1.1.9 — production preflight (read-only)` for the verified encrypted production backup and exact production-schema rehearsal. Check the old RPC and its ACL remain unchanged; test new RPC, including permission denial, partial and reversed payments, and early/unassessed selection.
3. Generate the production migration from the tested draft with Supabase CLI; apply only after gate evidence. Verify definition and grants and test with authorized session. Publish the frontend only after backend readiness, then confirm production build/version and smoke.
4. Production records must not be modified by tests. Rollback: revert frontend first; legacy RPC remains available.
