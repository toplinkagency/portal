# Legacy public workflows — archived, not executable

These ten files are the exact historical workflow definitions from portal main at e1b14882802d5f8c40fab47824a2ede63137048b. They remain for audit only; do not copy them back to .github/workflows or reintroduce production secrets into public CI.

The daily/manual/pre-migration backup workflow and the private schema-only rehearsal replace their privileged operations. Historical Finance version-specific SQL gates remain in financeiro/integration, and each future release must carry a reviewed pre/post/fingerprint manifest for the private rehearsal. Existing non-privileged Finance CI and backend smoke checks remain independent. Production migrations require a successful private rehearsal of the exact candidate and a fresh matching preflight backup; no receipt by itself authorizes production writes.

Archiving the files on main does not revoke secrets, disable old branch definitions, or delete historical artifacts. The owner must remove the four TLA_BACKUP_* repository secrets and disable the ten old workflows after the approved cutover. Check organization/environment secrets for equivalent access. Preserve the private keys and previously downloaded encrypted archives. No restore rehearsal is required.
