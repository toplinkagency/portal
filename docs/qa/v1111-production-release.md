# V1.1.11 production release evidence

Approved source a331f2492ac87fa4643f0be5e47983e97730f5d1; SQL blob 58e31e83c2a0ef92e336b371069898cd3b07edbf.
- Isolated checks 49405373706: four jobs successful, including browser, Auth and homologation.
- Preflight 49405374060: exact schema rehearsal and encrypted backup verified, artifact 16815452315 (88,818,064 bytes), expires 2027-03-14.
- PR build 49405387034 successful.
- Migration 20261214221549 applied successfully; exact candidate SQL, transaction wrappers removed for migration API only.
- Six unchanged production fingerprints: 41fdb2536e573315f483e64ce1c381c9, 34f8d1b9c200aedf839fa8c8203c437a, 11ac8db0d22b7648435b418775d058e8, 107439a8d13d73518dd9e802de498b03, a4de90425626e0a031b3f8249a46e88a, 85ba2c5e54aab380603798b9493a340f.
- Existing counts unchanged: 64 expenses, 29 payments, 7 income entries, 7 receipts, 0 sales and 0 imports. Automatic FX default verified. Release privileges gate passed including denial of missing authorized session.
- No real sales created for testing. Physical-device and authenticated production acceptance remain pending. A reference quote is an estimate, not the actual Revolut rate; if unavailable, EUR commercial sale and receipt are available but the converted ledger awaits reconciliation.
