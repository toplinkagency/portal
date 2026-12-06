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
  assert.ok(content.includes('<meta name="tla-app-version" content="'+manifest.appVersion+'">'));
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
test("hotfix with same functional version has different deployment identity",()=>{
 const other=fs.mkdtempSync(path.join(os.tmpdir(),"tla-hash-hotfix-"));
 try{
  const result=cp.spawnSync(process.execPath,["tools/build-events.cjs"],{
   cwd:root,env:{...process.env,TLA_DIST_DIR:other,
     GITHUB_SHA:"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
     GITHUB_RUN_ID:"987654321",GITHUB_RUN_ATTEMPT:"2"},
   encoding:"utf8"
  });
  assert.equal(result.status,0,result.stderr);
  const old=JSON.parse(read("version.json"));
  const next=JSON.parse(fs.readFileSync(path.join(other,"events/version.json"),"utf8"));
  assert.equal(old.appVersion,next.appVersion);
  assert.notEqual(old.buildId,next.buildId);
  assert.ok(fs.existsSync(path.join(other,"events/index.html")));
 }finally{fs.rmSync(other,{recursive:true,force:true});}
});
