"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("V4.9.9: source-branch HTML and manifest identify the same release",()=>{
 const app=JSON.parse(read("events/app-version.json")).appVersion;
 const source=JSON.parse(read("events/version.json"));
 assert.equal(app,expectedRelease);
 assert.equal(source.appVersion,app);
 assert.equal(source.buildId,"source-"+app);
 for(const name of ["index.html","admin.html","reset-password.html"]){
  const html=read("events/"+name);
  const pageVersion=name==="admin.html"?app:name==="index.html"?source.eventsVersion:source.resetVersion;
  assert.ok(html.includes('<meta name="tla-build-id" content="'+source.buildId+'">'));
  assert.ok(html.includes('<meta name="tla-app-version" content="'+pageVersion+'">'));
  assert.doesNotMatch(html,/__TLA_(?:BUILD_ID|APP_VERSION)__/);
 }
});
test("V4.9.9: compiled build replaces prefilled source metadata",()=>{
 const build=read("tools/build-events.cjs");
 assert.ok(build.includes('["tla-build-id",buildId]'));
 assert.ok(build.includes('["tla-app-version",pageVersion]'));
 assert.ok(build.includes('html=html.replace(pattern'));
});
test("V4.9.9: version control sits outside the account dropdown",()=>{
 const html=read("events/admin.html");
 const start=html.indexOf('id="tla-update-header"');
 const profile=html.indexOf('id="admin-profile-menu"');
 const tools=html.indexOf('id="v47-account-tools"');
 assert.ok(start>0&&start<profile&&profile<tools);
 assert.ok(html.includes('id="admin-tools-popover"'));
 assert.equal((html.match(/id="tla-update-check"/g)||[]).length,1);
 assert.ok(html.includes('$("tla-update-header").hidden = false;'));
 const update=read("events/tla-v494-update.js");
 assert.doesNotThrow(()=>new vm.Script(update));
 assert.ok(update.includes('getElementById("tla-update-header")'));
 assert.ok(update.includes('function snapshot(form)'));
 assert.ok(update.includes('event.isTrusted'));
 assert.doesNotMatch(update,/document\.activeElement\?\.matches\("input/);
 assert.ok(update.includes("const INTERVAL_MS=60000"));
});
test("V4.9.9: the event title and metadata do not carry a hidden button overlay",()=>{
 const css=read("events/tla-v498-layout.css");
 assert.ok(css.includes("content:none!important;display:none!important"));
 assert.doesNotMatch(css,/content:"";position:absolute;inset:0;cursor:pointer/);
 assert.ok(css.includes("cursor:default"));
});

test("V4.9.9: raw Pages asset URLs bust browser cache on each source release",()=>{
 const config=JSON.parse(read("events/app-version.json"));
 for(const page of ["admin.html","index.html","reset-password.html"]){
  const html=read("events/"+page);
  const pageVersion=page==="admin.html"?config.appVersion:page==="index.html"?config.eventsVersion:config.resetVersion;
  const links=[...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(\.\/[A-Za-z0-9._-]+\.(?:js|css)(?:\?[^"]*)?)"/gi)]
    .map(match=>match[1]);
  assert.ok(links.length>0,"No script/style links in "+page);
  for(const url of links){
   assert.ok(url.endsWith("?v="+pageVersion),"Unversioned source asset: "+page+" "+url);
  }
 }
});
