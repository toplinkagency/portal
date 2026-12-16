# V1.1.13 production release evidence

- Validated functional source: 6ccc5bf4c3d9c6ad58eda551e79c95ac207d5a9c. Exact SQL candidate blob: 8069d03e8b8b7100a8c1b7339d132b8c9eb834db.
- Financeiro isolated checks 49836385247: all four jobs successful.
- Events PR build 49836404176, quality 49836404191, security 49836404214, Android 49836404193, browser layout 49836404215, native Safari 49836404216: successful.
- Production read-only preflight 49847071274, source 2a04925bf1da3a00e4bac01c004e7265dd1da682: exact schema rehearsal and encrypted backup successful. Artifact 17021838177 (88,500,059 bytes), expires 2027-03-16.
- Migration 20261216165402 applied to production using the verified SQL (transaction wrappers omitted for migration API only). Migration recorded in Supabase history.
- Before/after counts unchanged: 64 expenses, 34 payments, 11 income entries, 11 receipts, 4 sales, 0 imports. All four existing sales remain at revision 1 without voiding. Private helper denied to client roles; commercial gateway ACL and Super Admin guard verified.
- No production sale created, edited or cancelled for testing. Physical Financeiro device acceptance and authenticated production acceptance remain pending. One last update of existing Events/Admin clients is expected to install the new watcher.
- The archival commit adds the exact applied SQL and this evidence only; functional candidate code is unchanged.
