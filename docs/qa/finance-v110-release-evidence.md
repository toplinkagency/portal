# TLA Financeiro V1.1.0 — release evidence

- Tested source: `8d0bcb2d0e7ce207cca4aef97d20e0dc0aa9a518` (PR #72).
- Isolated QA: run 48867488841 (success); Events build: 48867500405 (success); recovery: 48867500387 (success).
- Production preflight: run 48867488904 (success); encrypted backup artifact 16566526652; size 89,697,490 bytes; schema rehearsal and grant gate succeeded.
- Production migration recorded by Supabase: `20261211204352_tla_finance_v110_beneficiary_relations_and_payment_workflow`.
- The versioned migration is an exact copy of the tested draft. Production privilege gate succeeded; unchanged Events schema fingerprint; 20 beneficiaries, 3 expenses, 2 payments and zero profiles had identical aggregate digests before and after. 20 category links and 20 method links; zero missing primary links.
- Frontend publication and Pages smoke must still be verified independently. No production financial writes were used as tests.
