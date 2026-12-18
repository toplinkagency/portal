"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const cp=require("node:child_process");
const root=path.resolve(__dirname,"..");
const compiled=path.join(root,".site","events");
const exists=p=>fs.existsSync(path.join(compiled,p));
const read=p=>fs.readFileSync(path.join(compiled,p),"utf8");

test("compiled version manifest contains unique build ID, SHA and app version",()=>{
 assert.ok(exists("version.json"));
 const v=JSON.parse(read("version.json"));
 assert.equal(v.appVersion,JSON.parse(fs.readFileSync(path.join(root,"events/app-version.json"))).appVersion);
 assert.ok(v.buildId&&v.gitSha&&v.builtAt);
 assert.ok(!Number.isNaN(Date.parse(v.builtAt)));
});
test("compiled pages reference only content-addressed CSS/JS and preserve deep link",()=>{
 const assets=JSON.parse(fs.readFileSync(path.join(root,".site/build-report.json"),"utf8")).hashedAssets;
 for(const page of ["index.html","admin.html","reset-password.html"]){
  const content=read(page);
  assert.match(content,/<meta name="tla-build-id" content="[^"]+">/);
  const manifest=JSON.parse(read("version.json"));
  assert.ok(content.includes('<meta name="tla-build-id" content="'+manifest.buildId+'">'),
    "Compiled page must identify the deployment rather than the source branch");
  const versionKey=page==='admin.html'?'adminVersion':page==='reset-password.html'?'resetVersion':'eventsVersion';
  assert.ok(content.includes('<meta name="tla-app-version" content="'+manifest[versionKey]+'">'));
  const moduleKey=page==="admin.html"?"adminBuildId":page==="reset-password.html"?"resetBuildId":"eventsBuildId";
  assert.ok(content.includes('<meta name="tla-module-build-id" content="'+manifest[moduleKey]+'">'));
  assert.equal((content.match(/name="tla-module-build-id"/g)||[]).length,1);
  if(page==='admin.html')assert.equal(manifest[versionKey],manifest.appVersion);
  assert.doesNotMatch(content,/__TLA_BUILD_ID__/);
  assert.match(content,/tla-v494-update\.[a-f0-9]{14}\.js/);
  for(const name of ["tla-v494-update.js","tla-v494-update.css"]){
   assert.ok(assets[name]);assert.ok(exists(assets[name]));
  }
  for(const m of content.matchAll(/\.\/([a-z0-9._-]+\.(?:js|css))/gi)){
   assert.ok(exists(m[1]),"Missing hashed asset "+m[1]);
   assert.match(m[1],/\.[a-f0-9]{14}\.(js|css)$/);
  }
 }
 assert.ok(read("index.html").includes('new URLSearchParams(window.location.search)'));
 assert.ok(!exists("tla-v49.css"),"Unhashed CSS should not ship");
});
test("identical published content keeps module identities across distinct deployment metadata",()=>{
 const other=fs.mkdtempSync(path.join(os.tmpdir(),"tla-hash-hotfix-"));
 try{
  const result=cp.spawnSync(process.execPath,["tools/build-events.cjs"],{
   cwd:root,env:{...process.env,TLA_FINANCE_RELEASE:fs.existsSync(path.join(root,".site","financeiro","version.json"))?"1":"0",TLA_FINANCE_DEV:"0",TLA_DIST_DIR:other,
     GITHUB_SHA:"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
     GITHUB_RUN_ID:"987654321",GITHUB_RUN_ATTEMPT:"2"},
   encoding:"utf8"
  });
  assert.equal(result.status,0,result.stderr);
  const old=JSON.parse(read("version.json"));
  const next=JSON.parse(fs.readFileSync(path.join(other,"events/version.json"),"utf8"));
  assert.equal(old.appVersion,next.appVersion);
  assert.notEqual(old.buildId,next.buildId);
  for(const key of ["eventsBuildId","adminBuildId","resetBuildId"]){assert.match(next[key],/^[a-z]+-[a-f0-9]{24}$/);assert.equal(old[key],next[key],key+" changed on identical content")};
  assert.ok(fs.existsSync(path.join(other,"events/index.html")));
 }finally{fs.rmSync(other,{recursive:true,force:true});}
});

test("per-module identities respond to owned and shared content, not global CI metadata",()=>{
 const {moduleFingerprint}=require("../tools/module-fingerprint.cjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tla-module-"));
 try{const events=path.join(dir,"events");fs.mkdirSync(events);const write=(f,s)=>fs.writeFileSync(path.join(events,f),s);const html=(own,global)=>'<meta name="tla-build-id" content="'+global+'"><script src="./shared.js"></script><script src="./'+own+'.js"></script>';
 write("index.html",html("public","first"));write("admin.html",html("admin","first"));write("shared.js","shared");write("public.js","public");write("admin.js","admin");
 const ids=()=>[moduleFingerprint(events,"index.html","events"),moduleFingerprint(events,"admin.html","admin")];
 const initial=ids();write("admin.html",html("admin","second"));assert.deepEqual(ids(),initial);
 write("admin.js","updated admin");const a=ids();assert.equal(a[0],initial[0]);assert.notEqual(a[1],initial[1]);
 write("public.js","updated public");const b=ids();assert.notEqual(b[0],a[0]);assert.equal(b[1],a[1]);
 write("shared.js","updated shared");const c=ids();assert.notEqual(c[0],b[0]);assert.notEqual(c[1],b[1]);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test("Admin release preserves independent public and reset versions",()=>{
 const config=JSON.parse(fs.readFileSync(path.join(root,"events/app-version.json")));
 const source=JSON.parse(fs.readFileSync(path.join(root,"events/version.json")));
 const manifest=JSON.parse(read("version.json"));
 assert.equal(config.appVersion,require("./release-version.cjs"));
 assert.equal(config.eventsVersion,"5.7.15");
 assert.equal(config.resetVersion,"5.7.14");
 for(const key of ["eventsVersion","resetVersion"]){assert.equal(source[key],config[key]);assert.equal(manifest[key],config[key]);}
 assert.equal(source.adminVersion,config.appVersion);
 assert.equal(manifest.adminVersion,config.appVersion);
});
