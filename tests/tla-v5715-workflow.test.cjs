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
  assert.equal(uses.length,file.includes("legacy-workflows")?4:11);for(const [,sha] of uses)assert.match(sha,/^[a-f0-9]{40}$/);
  if(!file.includes("legacy-workflows")){
   const reservation=s.slice(s.indexOf("  reservation-check:"),s.indexOf("  reservation-maintenance:"));
   const maintenance=s.slice(s.indexOf("  reservation-maintenance:"),s.indexOf("  encrypted-backup:"));
   assert.match(reservation,/actions: read/);
   assert.doesNotMatch(reservation,/actions: write/);
   assert.match(reservation,/default_transaction_read_only=on/);
   assert.match(maintenance,/actions: write/);
   assert.doesNotMatch(maintenance,/secrets\.|TLA_BACKUP_DB_URL|TLA_BACKUP_SERVICE_ROLE_KEY|TLA_BACKUP_PASSPHRASE/);
   assert.equal([...reservation.matchAll(/uses: [^@\s]+@([a-f0-9]{40})/g)].length,2);
   assert.equal([...maintenance.matchAll(/uses: [^@\s]+@([a-f0-9]{40})/g)].length,2);
  }
  assert.match(s,file.includes("legacy-workflows")?/retention-days: 14/:/retention-days: 4/);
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

test("V5.7.17 private schema rehearsal isolates live secrets and binds an exact candidate manifest",()=>{
 const os=require("node:os"),cp=require("node:child_process");
 const dir=path.resolve(__dirname,"../docs/backup-vault/schema-rehearsal");
 const workflow=fs.readFileSync(path.join(dir,"tla-schema-rehearsal.yml"),"utf8");
 const local=fs.readFileSync(path.join(dir,"run-local.sh"),"utf8");
 assert.match(workflow,/github\.event\.repository\.private == true/);
 assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);
 assert.doesNotMatch(workflow,/^  (?:push|pull_request|pull_request_target|schedule):/m);
 assert.equal([...workflow.matchAll(/secrets\.TLA_BACKUP_DB_URL/g)].length,1);
 assert.match(workflow,/default_transaction_read_only=on/);
 assert.match(workflow,/supabase db dump --db-url "\$TLA_BACKUP_DB_URL" -f "\$stage\/schema.sql"/);
 assert.doesNotMatch(workflow,/--data-only|--role-only/);
 assert.match(workflow,/path: \$\{\{ runner.temp \}\}\/tla-schema-rehearsal\/receipt.json/);
 assert.match(local,/test -z "\$\{TLA_BACKUP_DB_URL:-\}"/);
 assert.match(local,/\["localhost","127\.0\.0\.1","\[::1\]"\]/);
 assert.match(local,/cmp -s "\$stage\/live-effective-acl.json" "\$stage\/clone-effective-acl.json"/);
 assert.match(local,/cmp -s "\$stage\/before.json" "\$stage\/after.json"/);
 assert.match(local,/production_migration_applied:false,release_authorized:false/);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"tla-schema-candidate-"));
 try{
  const repo=path.join(tmp,"repo"),stage=path.join(tmp,"tla-schema-rehearsal");fs.mkdirSync(repo);fs.mkdirSync(stage);
  const git=(...args)=>cp.execFileSync("git",args,{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git("init","-b","main");git("config","user.name","TLA fixture");git("config","user.email","fixture@example.invalid");
  fs.writeFileSync(path.join(repo,"README.md"),"fixture");git("add",".");git("commit","-m","base");
  const base=git("rev-parse","HEAD");git("checkout","-b","candidate");
  const review="docs/backup-vault/reviews/";
  fs.mkdirSync(path.join(repo,review),{recursive:true});
  const m={format:1,base_sha:base,operation_id:"candidate-fixture-001"};
  for(const key of ["migration","pre_gate","post_gate","fingerprint"]){
   const file=review+key+".sql";
   fs.writeFileSync(path.join(repo,file),"select '"+key+"';\n");
   m[key]={path:file,blob_sha:git("hash-object",file)};
  }
  const manifest=review+"request.json";
  fs.writeFileSync(path.join(repo,manifest),JSON.stringify(m));
  git("add",".");git("commit","-m","candidate");
  const candidate=git("rev-parse","HEAD"),blob=git("rev-parse","HEAD:"+manifest);
  git("clone","--mirror",repo,path.join(stage,"portal.git"));
  const env={...process.env,RUNNER_TEMP:tmp,TLA_MODE:"candidate",TLA_OPERATION:m.operation_id,TLA_CANDIDATE:candidate,TLA_MANIFEST_PATH:manifest,TLA_MANIFEST_BLOB:blob,GITHUB_RUN_ID:"100",GITHUB_RUN_ATTEMPT:"1"};
  const run=override=>cp.spawnSync(process.execPath,[path.join(dir,"resolve.cjs")],{env:{...env,...override},encoding:"utf8"});
  const result=run({});assert.equal(result.status,0,result.stderr);
  const q=JSON.parse(fs.readFileSync(path.join(stage,"request.json"),"utf8"));
  assert.equal(q.base_sha,base);assert.equal(q.candidate_sha,candidate);assert.equal(q.migration.blob_sha,m.migration.blob_sha);
  assert.equal(q.manifest.blob_sha,blob);
  assert.notEqual(run({TLA_MANIFEST_BLOB:"a".repeat(40)}).status,0);
  assert.notEqual(run({TLA_OPERATION:"different-operation"}).status,0);
  assert.notEqual(run({TLA_MANIFEST_PATH:"../request.json"}).status,0);
  assert.notEqual(run({TLA_MODE:"pilot"}).status,0);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test("V5.7.17: authoritative relation ACL export is read-only and replay precedes clone security checks",()=>{
 const dir="docs/backup-vault/schema-rehearsal/";
 const workflow=read(dir+"tla-schema-rehearsal.yml"),local=read(dir+"run-local.sh"),sql=read(dir+"export-relation-acls.sql");
 assert.match(workflow,/run_live vault\/rehearsal\/export-relation-acls\.sql "\$stage\/live-relation-acl\.sql"/);
 assert.ok(local.indexOf('run_file "$stage/live-relation-acl.sql"')>=0);
 assert.ok(local.indexOf('run_file "$stage/live-relation-acl.sql"')<local.indexOf('run_file "$vault/rehearsal/security-boundary.sql"'));
 assert.match(sql,/aclexplode/);assert.match(sql,/REHEARSAL_UNEXPECTED_RELATION_ACL/);
 assert.match(sql,/a\.attacl is not null/);
 assert.match(local,/VAULT_ATTESTATION_BOUNDARY/);
 assert.match(local,/cmp -s "\$stage\/live-effective-acl.json" "\$stage\/clone-effective-acl.json"/);
});

test("Free tier: capacity guard and post-success retention protect redundancy and unknown artifacts",()=>{
 const {capacity,plan,inventory}=require("../docs/backup-vault/capacity.cjs");
 const now=Date.parse("2026-12-17T12:40:00Z"),day=86400000,digest="a".repeat(64);
 const item=(id,age,event="schedule",size=86e6)=>({a:{id:id+100,name:"tla-disaster-backup-"+id,size_in_bytes:size,created_at:new Date(now-age*day).toISOString(),expires_at:new Date(now+3*day).toISOString(),expired:false,digest:"sha256:"+digest,workflow_run:{id}},r:{id,head_branch:"main",path:".github/workflows/tla-disaster-backup.yml",event,status:id===5?"in_progress":"completed",conclusion:id===5?null:"success"}});
 const list=[item(1,4,"workflow_dispatch"),item(2,3),item(3,2),item(4,1),item(5,0)];
 const page={total_count:list.length,artifacts:list.map(x=>x.a)},runs=new Map(list.map(x=>[x.r.id,x.r])),opts={now,current:{runId:5,artifactId:105,digest},external:true};
 assert.deepEqual(plan(page,runs,opts).ids,[102]);
 assert.ok(!plan(page,runs,opts).ids.includes(101),"All dispatch backups are protected until native expiry");
 assert.equal(plan(page,runs,opts).remainingCopies,4);
 assert.equal(plan(page,runs,opts).remainingBytes,344e6);
 assert.deepEqual(plan(page,runs,{...opts,external:false}).ids,[]);
 assert.deepEqual(plan(page,runs,{...opts,current:{...opts.current,digest:"b".repeat(64)}}).ids,[]);
 assert.deepEqual(plan(page,runs,{...opts,current:{...opts.current,artifactId:999}}).ids,[]);
 assert.equal(capacity(page,86e6,now).allowed,false);
 assert.equal(capacity({total_count:4,artifacts:page.artifacts.slice(0,4)},86e6,now).allowed,true);
 assert.throws(()=>inventory({...page,total_count:6},now),/Incomplete/);
 assert.throws(()=>inventory({total_count:2,artifacts:[page.artifacts[0],page.artifacts[0]]},now),/Invalid/);
 const protectedManual=item(1,1.5,"workflow_dispatch");
 const p2={...page,artifacts:[protectedManual.a,...page.artifacts.slice(1)]};
 assert.ok(!plan(p2,runs,opts).ids.includes(101));
 const nearExpiry={...page,artifacts:page.artifacts.map(a=>({...a,expires_at:new Date(now+3600000).toISOString()}))};
 assert.deepEqual(plan(nearExpiry,runs,opts).ids,[]);
 const unknown={...item(6,5).a,name:"tla-schema-rehearsal-6",size_in_bytes:1000};
 const withReceipt={total_count:6,artifacts:[...page.artifacts,unknown]};
 assert.ok(!plan(withReceipt,runs,opts).ids.includes(unknown.id));
 const wrongRuns=new Map(runs);wrongRuns.set(1,{...runs.get(1),path:".github/workflows/other.yml"});
 assert.ok(!plan(page,wrongRuns,opts).ids.includes(101));
 const wf=read("docs/backup-vault/tla-private-backup.yml");
 assert.match(wf,/retention-days: 4/);
 assert.match(wf,/actions: read/);
 assert.match(wf,/actions: write/);
 assert.ok(wf.indexOf("node vault-policy/capacity.cjs check")<wf.indexOf("Upload encrypted offline backup"));
 const reservation=wf.slice(wf.indexOf("  reservation-maintenance:"),wf.indexOf("  encrypted-backup:"));
 assert.match(reservation,/actions: write/);
 assert.doesNotMatch(reservation,/secrets\.|TLA_BACKUP_DB_URL|TLA_BACKUP_SERVICE_ROLE_KEY/);
 assert.match(reservation,/node capacity.cjs reserve/);
 const maintenance=wf.slice(wf.indexOf("  capacity-maintenance:"));
 assert.match(maintenance,/needs.encrypted-backup.result == 'success'/);
 assert.match(maintenance,/needs.encrypted-backup.outputs.external_confirmed == 'true'/);
 assert.doesNotMatch(maintenance,/secrets\.|TLA_BACKUP_DB_URL|TLA_BACKUP_SERVICE_ROLE_KEY/);
});

test("Free tier: external attestation SQL and cleanup remain distinct, valid shell steps",()=>{
 const cp=require("node:child_process");
 const wf=read("docs/backup-vault/tla-private-backup.yml");
 const start=wf.indexOf("      - name: Check weekly external-copy attestation (read only)");
 const end=wf.indexOf("      - name: Remove plaintext staging data",start);
 assert.ok(start>=0&&end>start);
 const fragment=wf.slice(start,end);
 const lines=fragment.slice(fragment.indexOf("        run: |")+ "        run: |".length).trimEnd().split("\n").slice(1);
 assert.ok(lines.every(l=>!l.trim()||l.startsWith("          ")));
 const script=lines.map(l=>l.slice(10)).join("\n");
 assert.ok(script.includes("zip_digest ~ '^sha256:[a-f0-9]{64}$'"));
 assert.match(script,/default_transaction_read_only=on/);
 assert.doesNotMatch(script,/rm -rf|^\s*if: always\(\)/m);
 assert.equal(wf.split('rm -rf "$TLA_BACKUP_STAGE_DIR"').length,2);
 const result=cp.spawnSync("bash",["-n"],{input:script,encoding:"utf8"});
 assert.equal(result.status,0,result.stderr);
});
