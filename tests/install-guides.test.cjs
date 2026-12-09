"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),test=require("node:test"),vm=require("node:vm");
const root=path.join(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const ctx={window:{}};vm.runInNewContext(read("events/tla-install-guides.js"),ctx);
const guides=ctx.window.TLAInstallGuides;
test("All configured install guides have localized directions, named controls and a source",()=>{
 let combinations=0;
 for(const [os,pairs] of Object.entries(guides.variants))for(const browser of Object.keys(pairs)){
  for(const lang of ["pt-BR","pt-PT"]){const g=guides.guide(os,browser,lang,lang==="pt-PT"?"TLA Admin":"TLA Events");assert.ok(g.steps.length>=3&&g.steps.length<=5);assert.match(g.source,/^https:\/\//);for(const s of g.steps){assert.ok(s.title&&s.description&&s.cue&&!s.description.includes("{app}"));assert.ok(read("events/tla-public-icons.svg").includes('id="'+s.glyph+'"'));for(const photo of [s.photo,s.extraPhoto].filter(Boolean)){assert.ok(photo.alt[lang]);assert.ok(fs.existsSync(path.join(root,"events",photo.src)));}}}combinations++;
 }
 assert.equal(combinations,32);assert.equal(guides.guide("other","unidentified","pt-BR","TLA Events").kind,"alternative");
});
test("Assistant does not retain credentials or identify an install from local flags",()=>{
 const js=read("events/tla-install-assistant.js");assert.doesNotMatch(js,/localStorage|sessionStorage|supabase|\.signOut\(|new Audio/);assert.match(js,/beforeinstallprompt/);assert.match(js,/appinstalled/);assert.match(read("events/tla-install-assistant.css"),/prefers-reduced-motion/); 
});

test("Physical mobile photos identify the public app and keep each home screen distinct",()=>{
 for(const [lang,app] of [["pt-BR","TLA Events"],["pt-PT","TLA Admin"]]){
  const steps=(os,br)=>Object.fromEntries(guides.guide(os,br,lang,app).steps.map(s=>[s.id,s]));
  const ios=steps("iphone","safari"),android=steps("android","chrome");
  assert.match(ios.iosAdd.extraPhoto.src,/iphone-more\.webp$/);
  assert.match(ios.iosAdd.photo.src,app==="TLA Events"?/iphone-add-br/:/safari-add-to-home/);
  assert.equal(ios.iosConfirm.photo.exampleApp,"TLA Events");
  assert.equal(android.home.photo.exampleApp,"TLA Events");
  assert.match(ios.home.photo.src,/iphone-home\.webp$/);
  assert.match(android.home.photo.src,/android-home\.webp$/);
 }
});
