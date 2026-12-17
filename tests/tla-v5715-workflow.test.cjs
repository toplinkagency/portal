"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.resolve(__dirname,"..",p),"utf8");
test("V5.7.15: backup credentials are scoped to individual steps and dependencies are pinned",()=>{
 for(const file of ["docs/backup-vault/legacy-workflows/tla-disaster-backup.yml","docs/backup-vault/tla-private-backup.yml"]){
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

test("private migration backup mode binds the exact Git blob without executing candidate SQL",()=>{
 const os=require("node:os"),crypto=require("node:crypto"),cp=require("node:child_process");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"tla-preflight-test-"));
 try{
  const repo=path.join(tmp,"portal"),mirror=path.join(tmp,"tla-portal-mirror"),stage=path.join(tmp,"stage");
  fs.mkdirSync(repo);fs.mkdirSync(path.join(stage,"repository"),{recursive:true});
  const git=(...args)=>cp.execFileSync("git",args,{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git("init","-b","main");git("config","user.name","TLA fixture");git("config","user.email","fixture@example.invalid");
  const migration="supabase/migrations/20261217000000_fixture.sql";
  fs.mkdirSync(path.dirname(path.join(repo,migration)),{recursive:true});
  fs.writeFileSync(path.join(repo,migration),"select 1;\n");
  git("add",".");git("commit","-m","fixture base");
  const base=git("rev-parse","HEAD");
  git("checkout","-b","reviewed-candidate");
  const content="select 'reviewed SQL fixture';\n";
  fs.writeFileSync(path.join(repo,migration),content);git("add",".");git("commit","-m","candidate");
  const candidate=git("rev-parse","HEAD"),blob=git("rev-parse","HEAD:"+migration);
  git("clone","--mirror",repo,mirror);
  const wf=read("docs/backup-vault/tla-private-backup.yml");
  const begin=wf.indexOf('          case "$TLA_PURPOSE" in'),end=wf.indexOf("          esac",begin);
  assert.ok(begin>=0&&end>begin);
  const shell=wf.slice(begin,end+"          esac".length).split("\n").map(l=>l.slice(10)).join("\n");
  const env={...process.env,RUNNER_TEMP:tmp,TLA_BACKUP_STAGE_DIR:stage,TLA_PURPOSE:"pilot",TLA_OPERATION_ID:"pilot-fixture-001",
   TLA_CANDIDATE_SHA:candidate,TLA_MIGRATION_PATH:migration,TLA_MIGRATION_BLOB:blob,GITHUB_EVENT_NAME:"workflow_dispatch",
   GITHUB_REPOSITORY:"toplinkagency/portal-backups",GITHUB_RUN_ID:"100",GITHUB_RUN_ATTEMPT:"1"};
  const run=overrides=>cp.spawnSync("bash",["-c","set -euo pipefail\nsource_sha="+base+"\n"+shell],{cwd:repo,env:{...env,...overrides},encoding:"utf8"});
  const ok=run({});assert.equal(ok.status,0,ok.stderr);
  const q=JSON.parse(fs.readFileSync(path.join(stage,"repository/preflight-request.json"),"utf8"));
  assert.equal(q.base_sha,base);assert.equal(q.candidate_sha,candidate);assert.equal(q.migration_blob_sha,blob);
  assert.equal(q.migration_sha256,crypto.createHash("sha256").update(content).digest("hex"));
  assert.equal(fs.readFileSync(path.join(stage,"repository/reviewed-migration.sql"),"utf8"),content);
  assert.notEqual(run({TLA_MIGRATION_BLOB:"a".repeat(40)}).status,0);
  assert.notEqual(run({TLA_MIGRATION_PATH:"../fixture.sql"}).status,0);
  assert.notEqual(run({TLA_CANDIDATE_SHA:blob}).status,0);
  assert.notEqual(run({GITHUB_EVENT_NAME:"schedule"}).status,0);
  assert.equal(run({TLA_PURPOSE:"standard",TLA_OPERATION_ID:"",TLA_CANDIDATE_SHA:"",TLA_MIGRATION_PATH:"",TLA_MIGRATION_BLOB:"",GITHUB_EVENT_NAME:"schedule"}).status,0);
  assert.notEqual(run({TLA_PURPOSE:"standard"}).status,0);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test("private preflight receipt fails closed on wrong base, attempt, coverage, checksum and stale report",()=>{
 const os=require("node:os"),cp=require("node:child_process"),crypto=require("node:crypto");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"tla-preflight-receipt-"));
 try{
  const stage=path.join(tmp,"stage"),out=path.join(tmp,"out");
  fs.mkdirSync(path.join(stage,"repository"),{recursive:true});fs.mkdirSync(out);
  const wf=read("docs/backup-vault/tla-private-backup.yml");
  const scripts=[...wf.matchAll(/node <<'NODE'\n([\s\S]*?)\n          NODE/g)].map(m=>m[1]);
  assert.equal(scripts.length,2);
  const requested=new Date(Date.now()-10000).toISOString(),created=new Date().toISOString();
  const base="a".repeat(40),payload=Buffer.from("synthetic encrypted fixture"),digest=crypto.createHash("sha256").update(payload).digest("hex");
  const q={purpose:"pilot",operation_id:"pilot-fixture-001",base_sha:base,vault_repository:"toplinkagency/portal-backups",run_id:"100",run_attempt:"1",requested_utc:requested};
  const r={git_sha:base,validation:"INTEGRITY_OK_NOT_RESTORE_TESTED",restore_status:"NOT_RESTORE_TESTED",created_utc:created,sha256:digest,
   module_coverage:{status:"VERIFIED_TABLE_COVERAGE",expected:88,verified:88},storage_objects:20};
  fs.writeFileSync(path.join(out,"fixture.tla.enc"),payload);
  fs.writeFileSync(path.join(out,"fixture.tla.enc.sha256"),digest+"  fixture.tla.enc\n");
  const run=(request,report)=>{
   fs.rmSync(path.join(out,"preflight-receipt.json"),{force:true});
   fs.writeFileSync(path.join(stage,"repository/preflight-request.json"),JSON.stringify(request));
   fs.writeFileSync(path.join(out,"backup-report.json"),JSON.stringify(report));
   return cp.spawnSync(process.execPath,["-e",scripts[1]],{cwd:out,env:{...process.env,TLA_BACKUP_STAGE_DIR:stage,GITHUB_RUN_ID:"100",GITHUB_RUN_ATTEMPT:"1"},encoding:"utf8"});
  };
  assert.equal(run(q,r).status,0);
  const receipt=JSON.parse(fs.readFileSync(path.join(out,"preflight-receipt.json"),"utf8"));
  assert.equal(receipt.release_authorized,false);assert.equal(receipt.migration_applied,false);
  assert.equal(receipt.schema_rehearsal,"NOT_PERFORMED");assert.equal(receipt.encrypted_sha256,digest);
  for(const [request,report] of [[{...q,run_attempt:"2"},r],[q,{...r,git_sha:"b".repeat(40)}],
   [q,{...r,module_coverage:{...r.module_coverage,verified:87}}],[q,{...r,sha256:"c".repeat(64)}],
   [q,{...r,created_utc:new Date(Date.now()-3600000).toISOString()}]]){
    assert.notEqual(run(request,report).status,0);
    assert.equal(fs.existsSync(path.join(out,"preflight-receipt.json")),false);
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test("V5.7.17: active public workflows cannot generate privileged backups; ten originals are archived",()=>{
 const workflows=path.resolve(__dirname,"../.github/workflows");
 const files=fs.readdirSync(workflows).filter(f=>/\.ya?ml$/.test(f));
 assert.ok(files.length>=11);
 for(const file of files){
  const s=fs.readFileSync(path.join(workflows,file),"utf8");
  assert.doesNotMatch(s,/secrets\s*\.\s*TLA_BACKUP_|secrets\s*\[\s*['"]TLA_BACKUP_/);
  assert.doesNotMatch(s,/node tools\/disaster-recovery\/run\.cjs create/);
 }
 const archived=["tla-disaster-backup","tla-finance-production-backup-check","tla-finance-production-preflight","tla-finance-v110-preflight","tla-v1110-preflight","tla-v1111-preflight","tla-v112-preflight","tla-v116-preflight","tla-v117-preflight","tla-v119-preflight"];
 for(const name of archived){
  assert.ok(!fs.existsSync(path.join(workflows,name+".yml")));
  assert.match(read("docs/backup-vault/legacy-workflows/"+name+".yml"),/TLA_BACKUP_DB_URL/);
 }
 const ui=read("events/tla-v411-recovery.js"),notices=read("events/tla-v496-notifications.js");
 assert.doesNotMatch(ui,/api\.github\.com|v5714-external-confirm|setLatestDownload/);
 assert.doesNotMatch(notices,/id:"backup:(?:status|external)"/);
 assert.match(notices,/id:"backup:private-status"/);
 assert.match(notices,/id:"backup:private-external"/);
});
