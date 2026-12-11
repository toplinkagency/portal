// Generate a deterministic review manifest from the exact drafts. Never deploy or connect to a DB.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const order=['schema-draft.sql','gateway-draft.sql','expenses-draft.sql','planning-draft.sql','events-draft.sql','payment-profiles-draft.sql','reminders-draft.sql','event-extensions-draft.sql','critical-confirmation-draft.sql','pagination-draft.sql','revision-draft.sql','scoped-workbench-draft.sql'];
const code=['supabase/functions/tla-finance-security/index.ts','supabase/functions/_shared/admin-session.ts','financeiro/integration/reminder-schedule-review.sql','financeiro/integration/preview-build.cjs','financeiro/integration/production-build.cjs','financeiro/integration/assemble-release-migration.cjs','financeiro/integration/release-privileges.sql','tools/disaster-recovery/check-finance-coverage.cjs','.github/workflows/tla-disaster-backup.yml'];
function digest(p){const data=fs.readFileSync(path.join(root,p));return {path:p,bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')}}
function reviewManifest(){return {version:'1.0.0',publication:'requires_verified_deployment',migrationOrder:order.map(x=>digest('financeiro/integration/'+x)),reviewedSeparately:code.map(digest)}}
module.exports={reviewManifest,order};
if(require.main===module)process.stdout.write(JSON.stringify(reviewManifest(),null,2)+'\n');
