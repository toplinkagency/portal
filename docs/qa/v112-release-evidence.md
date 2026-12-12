# V1.1.2 — Release evidence

- Source validated: `6c7184d9c81529d1ed29846e13b71480513f9d36`, PR #76; all nine workflows succeeded.
- Preflight 48967349215: encrypted backup artifact 16613244492 (89,587,121 bytes), live privilege gate and local clone rehearsal passed.
- Production migration `20261212112523_tla_v112_security_productivity_session_authorization` applied transactionally. Versioned SQL is the exact concatenation of the rehearsed functions in one transaction.
- Four before/after structural digests identical (non-target function definitions and all function ACLs, relations and RLS flags, policies, constraints). Both target gates confirmed migrated; Financeiro privilege gate passed; anon and service_role have no EXECUTE on either gate. No production data writes used as tests.
- Account deletion proof remains mandatory; approved operations accept authorized sessions. Frontend deployment and Pages smoke must be verified separately.
