"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.resolve(__dirname,"..",p),"utf8");
test("V5.7.15: backup credentials are scoped to individual steps and dependencies are pinned",()=>{
 for(const file of [".github/workflows/tla-disaster-backup.yml","docs/backup-vault/tla-private-backup.yml"]){
  const s=read(file);
  assert.doesNotMatch(s,/^      TLA_BACKUP_(?:DB_URL|SUPABASE_URL|SERVICE_ROLE_KEY|PASSPHRASE):/m);
  const uses=[...s.matchAll(/uses: [^@\s]+@([^\s]+)/g)];
  assert.equal(uses.length,4);for(const [,sha] of uses)assert.match(sha,/^[a-f0-9]{40}$/);
  assert.match(s,/retention-days: 14/);
  assert.match(s,/steps\.upload\.outputs\.artifact-id/);
  assert.match(s,/steps\.upload\.outputs\.artifact-digest/);
  assert.match(s,/TLA_BACKUP_PASSPHRASE/);
 }
});
test("V5.7.15: private workflow must run in a private main repository and cannot execute moving source",()=>{
 const s=read("docs/backup-vault/tla-private-backup.yml");
 assert.match(s,/github\.repository == 'toplinkagency\/portal-backups'/);
 assert.match(s,/github\.ref == 'refs\/heads\/main'/);
 assert.match(s,/github\.event\.repository\.private == true/);
 assert.match(s,/gh api repos\/toplinkagency\/portal-backups --jq '\.private'/);
 assert.match(s,/github\.event_name == 'workflow_dispatch' \|\| vars\.TLA_VAULT_ENABLED == 'true'/);
 assert.doesNotMatch(s,/^  (?:push|pull_request|pull_request_target):/m);
 assert.match(s,/ref: [a-f0-9]{40}/);
 assert.match(s,/git clone --mirror https:\/\/github\.com\/toplinkagency\/portal\.git/);
 assert.match(s,/GITHUB_SHA="\$TLA_PORTAL_SNAPSHOT_SHA" node tools\/disaster-recovery\/run\.cjs create/);
});

test("V5.7.15: private endpoint is guarded by live account role/session and keeps tokens off Pages",()=>{
 const edge=read("supabase/functions/tla-github-capacity/index.ts");
 const ui=read("events/tla-v411-recovery.js");
 const sql=read("docs/backup-vault/external-confirmation.sql");
 assert.ok(edge.indexOf("const identity=await authenticate(req)")<edge.indexOf('if(action==="backup_vault")'));
 assert.match(edge,/identity\.cron&&action!=="refresh"/);
 assert.match(edge,/actor\.role!=="super_admin"/);
 assert.match(edge,/sessionStatus\(req\)/);
 assert.match(edge,/payload\.artifact_id!==a\.id\|\|payload\.run_id!==a\.run_id/);
 assert.match(edge,/ignoreDuplicates:true/);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/revoke all on table public\.tla_backup_external_copies from public,anon,authenticated,service_role/i);
 assert.match(sql,/grant select,insert on table public\.tla_backup_external_copies to service_role/i);
 assert.doesNotMatch(ui,/TLA_BACKUP_VAULT_READ_TOKEN|github_pat_|ghp_/);
 assert.match(ui,/functions\.invoke\("tla-github-capacity"/);
});
