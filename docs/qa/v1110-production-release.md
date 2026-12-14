# V1.1.10 production release evidence

Approved source: 07531954eaf25a3b0779efed1066318834257400; draft SQL blob 790a7aa0765c2647c0700e461f916aac84032647.

- Isolated checks 49317130531: all four jobs successful.
- Preflight 49317130309: exact schema clone and encrypted backup successful; artifact 16766553506, 88,775,349 bytes, expires 2027-03-14.
- PR checks 49317146738, 49317146737, 49317146784 successful.
- Supabase migration 20261214154320 applied successfully. Exact draft preserved in repository with transaction wrappers; only wrappers removed for migration API.
- Six production fingerprints before and after identical: 6b6587392be97792b2e6a8d88d03cfd8, 2e1417344e690feb0b6c7095c01f4d0a, 11ac8db0d22b7648435b418775d058e8, a4f06e22a9de6ae648ba632afe80612a, 3ef10e80917d3a86f9e4fe431d3fe941, d276a9c61aee7ff043692e17b12a817d.
- Production release privileges SQL passed, including denial without active authorized session.
- Expenses 64, payments 29, income entries 7, receipts 7 unchanged. Only intended seed catalogs/partner/category added. No customer sales, imports or saved fields seeded. Normal catalog 11 packages; Christmas 10 packages from 2026-12-09 18:00 to 2026-12-27 23:59:59.999999 Lisbon. Cost USD 1,000 / 9,900,000 coins. One receipt template.
- Actual authenticated production UI and native physical devices are not yet verified. No personal production transactions created for testing. Binance/USDT not configured; promotional images and historical files not imported.
