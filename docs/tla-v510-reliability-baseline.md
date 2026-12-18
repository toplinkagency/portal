# V5.10.0 — Platform Reliability & Performance (working baseline)

Status: draft; not approved for publication. Baseline is the V5.9.1 merge commit `4c8f7188aa3fc6ed0e3be99ae12afbf7d309ecd3`, PR #101. Do not equate this initial change set with a completed release.

## Evidence at the baseline
- Source inventory: 63 first-level Events JavaScript files, 40 CSS files, 12 public workflows. Raw source HTML: Admin 158,724 bytes; public Events 75,775 bytes. These counts are not a measured browser payload.
- Source manifest: Portal/Admin 5.9.1, Events 5.7.14, reset 5.7.13. Financeiro release builder: 1.1.14.
- Main Pages run 50127543305 passed deploy, exact-SHA asset smoke and Financeiro smoke. The prior 5.9.0 Pages run 50119406975 deployed but failed Financeiro smoke. Historical results must not substitute for candidate checks.
- Main baseline wall-clock run durations (seconds): Browser Layout QA 387, Pages 54, Quality Gate 24, Disaster Recovery QA 23, Security & Regression 9. Browser Layout jobs: Linux 383 s, Windows 142 s. Linux browser install step 39 s. Durations include runner overhead and are not a billed-minutes comparison.
- Existing PR cancellation policy is scoped to pull requests, not production deployments. No test removal or cancellation of production jobs is proposed.

## Initial candidate changes
- Verify global, Admin, Events and password-reset versions, exact deployment commit and module-specific HTML identities in the existing local/deployed asset smoke gate. Add negative tests for mixed deployment and stale/duplicate metadata.
- Make Node 24 setup precede release validation in both existing workflows; trigger builds when fingerprinting/recovery build tooling changes.
- Reconcile historical changelog entries only with observed deployment steps and successful smoke evidence.

- Shared update watcher: source audit confirmed unbounded manifest/HTML fetches, duplicate concurrent HTML probes, and the possibility that a verified target is replaced while awaiting a response. Added request deadlines, in-flight probe deduplication, and exact target revalidation before navigation. No change to business writes or update cadence. Added isolated timeout/retry and overlapping-probe regression tests; results pending CI.

- Extend the existing public browser lab, retaining the historical baseline and adding the exact V5.9.1 snapshot. Same synthetic catalog, three fresh mobile Chromium contexts, local source HTTP servers. Capture resource/API counts, timings, errors and long tasks; compare medians. Source lab measurements are not compiled-site payloads or real field INP. No results claimed until the corresponding CI execution finishes.

## First comparable public lab evidence (PR run 50196575239)
All six PR workflows succeeded for head 027cd3ee2aca5b2e8421c810692e7055fd465774 (GitHub tested merge SHA 045ada11bf8107d6057332b5049b855c5dd30d9c). Three fresh mobile Chromium contexts, synthetic catalog and local source HTTP servers. Medians: LCP 272 → 264 ms; DOMContentLoaded 237.6 → 221.4 ms; catalog ready 269.2 → 251.5 ms; resource transfer 688991 → 689786 bytes; requests 54 → 54; CLS 0.0000167 → 0.0000167; page/HTTP errors 0 → 0. Long tasks 0 → 1 (66 ms); sample too small to establish causation; reassess final candidate. No field INP or statistically established speedup.

## Operational reliability candidate
- Maintenance status now distinguishes fresh server evidence from stale/failed observations. Five-minute local freshness window, no extra polling; a 10-second read deadline, one pending read per session, stale results cannot re-enable controls after sign-out. Explicit refresh asks before replacing edited forms; failed refresh preserves them and blocks submit until confirmed. Existing password proof and optimistic revision remain required. No automatic mutation retry.
- Vault reserve estimate uses the largest unexpired backup in the returned run sample (not just the latest); the UI labels the sample limitation. The private workflow still uses its full inventory and remains authoritative. No deletion, retention, quota or backend change.
- New synthetic cross-engine tests cover status freshness, duplicate refresh, network failure, draft retention and role isolation, plus a larger older backup case.

## Browser QA failure and corrective candidate
Run 50199502479 (head f28f8f39) passed public Windows, public browser/PWA, dashboard, automation and private vault cross-engine tests. The new maintenance fixture timed out awaiting the failed-refresh state immediately after a native confirmation (line 49). The log did not record dialog outcome, request count or page errors, so the exact cause is not proven. The corrective fixture drives explicit accept/decline decisions at the confirmation boundary, asserts the prompt, exact request counts, failure state, retained draft, disabled write controls, successful refresh and late response isolation, and emits state diagnostics per engine. No test assertion or production confirmation is removed. Forms are inert while a read or write is in flight, avoiding unintentional edits during a pending refresh.
Second public lab (same source assets as first candidate, except admin-only changes): LCP 304 → 312 ms; DOMContentLoaded 127.7 → 264.4 ms; catalog ready 202.8 → 305.1 ms; CLS, counts and HTTP/page errors unchanged. Large variation across the three samples and between runs; no consistent improvement proven, and candidate catalog timing requires reassessment. 

## Browser Layout QA #454 — fixture encoding
Run 50201122141 (head ea761196) passed eight of nine workflows, including Windows and all preceding Linux browser steps. The maintenance test reached the explicit dirty-draft confirmation, made exactly three reads and correctly entered the failed-refresh state. It then failed the Portuguese prompt assertion: the fixture document was served as bare `text/html` without a charset declaration, so the browser decoded UTF-8 bytes as Windows-1252 (e.g. `alterações não guardadas` became `alteraÃ§Ãµes nÃ£o guardadas`). The earlier exact-text wait is consistent with the same encoding issue. Production Admin HTML already declares UTF-8.
The fixture now explicitly declares UTF-8 both in its Content-Type and document head, asserts the actual document character set, and requires the verified timestamp on a successful read. All existing Portuguese prompt/state, read count, draft, control and role assertions remain active. No production code is changed by this correction. Cross-engine acceptance remains pending CI; the local executor does not have the compatible Playwright browser binaries.
Third public lab: median LCP 324 → 328 ms; DOMContentLoaded 129.6 → 281.9 ms; catalog ready 168.1 → 320.1 ms; CLS, HTTP/page errors and request counts unchanged. The repeated slower candidate catalog median is an unresolved performance concern; no speedup claimed. The full suite's steps following the failed fixture did not run.

## Validated maintenance fix and next reliability candidate
Head 47bc6939, PR run 50204509221: all nine PR workflows passed. Browser maintenance fixture passed Chromium, Firefox and WebKit; Windows Chrome/Edge and every remaining Linux browser step passed. No production publication.
Fourth public lab: LCP 236 → 236 ms, catalog ready 118.3 → 226.2 ms, CLS 0.0000167 → 0.1668664; 54 requests each, zero HTTP/page errors. Shift diagnostics show the footer moving during initial rendering. The source public status/layout code is unchanged from the baseline; the comparison previously always ran the exact baseline before the candidate. Timing and visual instability are real observations, not proof of their causal change. The lab now alternates six matched pairs, records initial CLS separately from the later refresh, reports paired median deltas, and distinguishes the PR head from the tested merge SHA. Historical comparison and existing assertions remain.
Admin source audit also found that the background sync invokes window.loadAdminEvents, which the actual ES module does not export. The prior fixture supplied that global, concealing the integration gap. The next candidate explicitly connects the authorized session to the module callback, reuses the already authorized list response instead of performing a second list RPC, invalidates late responses on session changes and newer reads, and preserves the busy/dirty checks and explicit manual confirmation. The browser fixture verifies one list request, a fresh manual read, late-session isolation and stale read rejection. These changes are pending CI; no backend changes or performance speedup claimed.

## Remaining acceptance gates
- Measure comparable before/after browser metrics and request counts, including authenticated modules with synthetic data; document field vs lab limitations. No performance gain has been measured yet.
- Complete CSS/JS and request audit; retain independent module lifecycle. Avoid speculative changes.
- Review database contracts and maintenance isolation in disposable fixtures; no production mutation or full restore test.
- Check operational availability/backup continuity through the authorized private controls; do not disclose private operational details here.
- Complete regression, responsive QA, exact candidate commit checks and post-deploy smoke. Record V5.10.0 version metadata only when the release candidate is prepared, and publication timestamp only after verified deployment. Keep draft until acceptance gates pass.

## Rollback
The initial changes affect tests, workflow triggers, shared update detection and documentation. Revert the candidate commit if necessary; no schema, user data, backup policy, authentication or business-rule changes.
