# Financeiro V1.1.6 — Release evidence

- Approved source: ff9f35e89774993a731f1503ec2d5c14a19f56ad, PR #85. Isolated development workflow 49101349157 and Pages PR build 49101355725 passed.
- Production preflight 49101349242 passed: exact production schema rehearsal and encrypted disaster backup artifact 16670996880 (91,031,169 bytes; integrity verified, not full restore tested).
- Production migration applied successfully: `20261213113733_tla_v116_finance_currency_provenance_and_cancellation`. Versioned SQL is the exact rehearsed draft.
- Before and after: 13 expenses, 4 payments, 7 methods, 0 reversals; all 21 private finance tables retain RLS. Three additive columns, two validated constraints; new helper has no EXECUTE for anon/authenticated/service_role. Existing Finance RPC privilege gate passed.
- All five before/after structural digests identical (non-target function definitions and existing function ACLs, relations, RLS policies, existing constraints and columns).
- No synthetic production financial writes. Actual PTAX network/browser access and physical Android Chrome QA remain unverified. Automatic lookup has explicit manual fallback; old cached frontend may reject PIX settlement until refreshed.
- Frontend publication and Pages smoke must be checked separately.
