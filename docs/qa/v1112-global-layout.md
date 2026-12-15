# V1.1.12 — Global responsive layout, payment visibility and contextual help

## Scope
- All 12 tabs share a stretch/full-width layout contract. The previous intrinsic-width disclosure alignment caused the Windows gaps. Expanded sections remain full-width; compact eligible closed sections use responsive spans; settings use an adaptive grid. Main width capped at 1920 CSS px to avoid ultra-wide reading lines. No forced dense packing or DOM reorder.
- Receivable actions grouped, creation/sponsorship icons corrected. Shared row wrapping and summary spacing. Calendar retains its seven-column semantic layout and tables retain intentional internal scrolling.
- Eight settings help controls are separate from disclosure summaries, with 44 px hit targets, visible question glyph, mouse hover, click/tap, focus and Escape. No expansion when using help.
- Payment list defaults to all due dates for the chosen method and requests existing authorized RPC with include-unassessed=true. Status filters retain explicit selection for future/unassessed rows and revalidation on copy. Unknown/zero planned amounts and already paid/cancelled rows remain ineligible. Existing event prize policy (verified responsibility and event already occurred) unchanged; this does not authorize pre-event prize payout. No change to payment export format or financial records.

## Release acceptance
- Node/payment domain tests; existing PostgreSQL regression verifies pending opt-in, excluded paid/cancelled and authorization. Browser tests check all tabs across chromium, firefox, webkit, plus Android emulation; Chromium live resizing across 18 CSS widths (320–2560). Geometry assertions verify expanded panel width and readable price titles, plus action grouping, not only document overflow. Test help disclosure independence, future/unassessed visibility and explicit selection. Native device testing and actual browser zoom still required before claiming physical verification. No DB migration is necessary.
