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

## Remaining acceptance gates
- Measure comparable before/after browser metrics and request counts, including authenticated modules with synthetic data; document field vs lab limitations. No performance gain has been measured yet.
- Complete CSS/JS and request audit; retain independent module lifecycle. Avoid speculative changes.
- Review database contracts and maintenance isolation in disposable fixtures; no production mutation or full restore test.
- Check operational availability/backup continuity through the authorized private controls; do not disclose private operational details here.
- Complete regression, responsive QA, exact candidate commit checks and post-deploy smoke. Record V5.10.0 version metadata only when the release candidate is prepared, and publication timestamp only after verified deployment. Keep draft until acceptance gates pass.

## Rollback
The initial changes affect tests, workflow triggers, shared update detection and documentation. Revert the candidate commit if necessary; no schema, user data, backup policy, authentication or business-rule changes.
