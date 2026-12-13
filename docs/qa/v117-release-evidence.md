# Financeiro V1.1.7 — Production release evidence

- Reviewed commit c969155ced6901c4b768b1e3c5011a30a2b6230f, PR #86. Regression run 49161395509, disaster recovery 49161400846, Pages PR build 49161400843 and concurrency 49161400907 passed.
- Preflight 49161395567: exact-schema rehearsal of both drafts passed; encrypted artifact 16695832993 (91,120,461 bytes ZIP, 91,119,443 encrypted bytes), SHA-256 integrity verified, not full restore tested.
- Applied migration 20261213205529_tla_v117_finance_advance_reminders_and_income. Both reviewed SQL bodies executed in one transaction; the only transformation was removal of their individual outer transaction wrappers.
- Before/after: 47 expenses, 26 payments, zero event sponsors and prize movements. Private tables 21 -> 25, all RLS enabled, four initial income categories, zero partners, incomes and receipts. All five existing-schema fingerprints identical. Existing RPC boundary and new private helper grants verified.
- No synthetic production financial writes. Physical Android and post-deployment functional acceptance remain pending.
