// Review manifest for the incremental release. The original V1.0 manifest is immutable.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const files=['financeiro/integration/v110-draft.sql','financeiro/integration/v110.test.sql','financeiro/integration/v110-release-privileges.sql','financeiro/integration/v110-production-rehearsal.sh','financeiro/integration/production-build.cjs','financeiro/integration/production-smoke.cjs','tools/disaster-recovery/check-finance-coverage.cjs','.github/workflows/tla-finance-v110-preflight.yml'];
const digest=name=>{const bytes=fs.readFileSync(path.join(root,name));return {path:name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}};
const manifest=()=>({version:'1.1.0',requiresVersion:'1.0.1',publication:'requires_verified_deployment',migration:digest(files[0]),reviewedFiles:files.slice(1).map(digest)});
module.exports={manifest};if(require.main===module)process.stdout.write(JSON.stringify(manifest(),null,2)+'\n');
