# V1.1.9 — WhatsApp export
Production finding: the legacy RPC excluded assessed obligations when payable_date > today even if due_date was inside the selected window. V1.1.7 permits advance payments. The new RPC returns the remaining assessed obligation inside the selected range and labels early items; pending assessments are opt-in. The old RPC remains unchanged for cached clients. Copy is method-scoped and does not settle any obligation; fresh server revalidation and explicit authorization confirmation remain mandatory.
## Release gates
1. Isolated SQL, browser, Auth and homologation checks must pass. Test actual Android Chrome and iOS Safari.
2. Require green `TLA Financeiro V1.1.9 — production preflight (read-only)` for the verified encrypted production backup and exact production-schema rehearsal. Check the old RPC and its ACL remain unchanged; test new RPC, including permission denial, partial and reversed payments, and early/unassessed selection.
3. Generate the production migration from the tested draft with Supabase CLI; apply only after gate evidence. Verify definition and grants and test with authorized session. Publish the frontend only after backend readiness, then confirm production build/version and smoke.
4. Production records must not be modified by tests. Rollback: revert frontend first; legacy RPC remains available.

## Production release evidence — 2026-12-14
- Reviewed HEAD 0718096d9333c5d9f9739fa755db72288773efeb; isolated run 49293517937, preflight 49293518035, Pages PR build 49293553567 all successful.
- Encrypted backup artifact 16754051878 (88,695,896 bytes ZIP), integrity verified by preflight; full disaster restore not tested against production data.
- Applied migration 20261214131851_tla_v119_finance_whatsapp_payment_export, exact reviewed draft with outer transaction wrappers removed for migration runner.
- Before/after: 51 expenses, 28 payments, zero prize movements. All five existing-schema fingerprints and legacy RPC hash identical. V119 authenticated EXECUTE only; anon and service_role denied; internal Super Admin/session gate passed without session. Security advisor flags intentional authenticated SECURITY DEFINER RPC; authorization checked in function and regression tests. No real financial records modified.
- Production authenticated UI and physical Android/iOS acceptance pending; no impersonation of real users.
