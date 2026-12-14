# V1.1.10 — scope and release gates
One draft PR. No production migration or merge until all five workstreams are complete and tested.
- Approved outgoing WhatsApp payment format: no due period, no advance notes in text; preserve explicit UI warnings, fresh eligibility signature, payment details, exact currency grouping and actual row count.
- Responsive settings grid: identical disclosure components, 1–3 columns based on usable width; complex forms/tables stay full-width. Verify desktop, 320px and mobile browsers.
- Reusable task/reference catalog: persistent, editable, duplicate prevention, no retroactive changes to historical expenses.
- Coin sales: completed-sale-only flow, Poppo ID required for new sales, name optional, price catalog with Lisbon effective periods, fixed historical snapshot, cost schedule 9,900,000 coins / USD 1,000, explicit actual USD/EUR rate, no stock. Editable receipt template. Historical XLSX and note import must reconcile rows and avoid double-counting, no invented IDs/dates. Integrate with income ledger only once, preserve transaction history and reversal semantics. Real device acceptance required.
- Source workbook verified: sheet 11.26, A quantity, B coins in thousands, C unit declared profit, E unit price; D/F derived totals; historical totals 28 packages, 20,543,000 coins, EUR 2,092, profit EUR 223.16. No personal source data committed.
