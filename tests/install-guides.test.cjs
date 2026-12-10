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

test("Every primary and supplementary photo belongs to the requested portal",()=>{
 for(const [lang,app] of [["pt-BR","TLA Events"],["pt-PT","TLA Admin"]])for(const [os,pairs] of Object.entries(guides.variants))for(const browser of Object.keys(pairs))for(const step of guides.guide(os,browser,lang,app).steps)for(const photo of [step.photo,step.extraPhoto].filter(Boolean))assert.equal(photo.app,app);
 const publicAndroid=guides.guide("android","chrome","pt-BR","TLA Events").steps;
 assert.equal(publicAndroid[0].photo.app,"TLA Events");assert.equal(publicAndroid[1].extraPhoto.app,"TLA Events");assert.equal(publicAndroid[3].photo.app,"TLA Events");
 const adminIOS=guides.guide("iphone","safari","pt-PT","TLA Admin").steps;
 const adminAndroid=guides.guide("android","chrome","pt-PT","TLA Admin").steps;
 for(const step of [adminAndroid.find(s=>s.id==="home"),adminIOS.find(s=>s.id==="iosConfirm"),adminIOS.find(s=>s.id==="home")]){
  assert.equal(step.photo.app,"TLA Admin");assert.equal(step.photo.exampleApp,"TLA Events");assert.match(step.photo.label,/Exemplo visual.*TLA Events.*TLA Admin/);assert.match(step.description,/TLA Admin/);
 }
});

test("Windows Chrome capture language is independent of the portal language",()=>{
 assert.equal(guides.browserLanguage("en-GB","pt-BR"),"en-US");assert.equal(guides.browserLanguage("pt-PT","pt-BR"),"pt-PT");assert.equal(guides.browserLanguage("fr-FR","pt-PT"),"other");
 for(const [locale,app] of [["pt-BR","TLA Events"],["pt-PT","TLA Admin"]]){
  const english=guides.guide("windows","chrome",locale,app,"en-US");assert.ok(english.steps.every(s=>s.photo?.captureLocale==="en-US"));assert.match(english.steps[1].description,/Cast, save, and share/);
  for(const lang of ["pt-BR","pt-PT","other"])for(const s of guides.guide("windows","chrome",locale,app,lang).steps){if(lang!=="other")assert.ok(s.photo);else assert.equal(s.photo,null);for(const photo of [s.photo,s.extraPhoto].filter(Boolean)){assert.equal(photo.captureLocale,lang);assert.equal(photo.app,app);assert.ok(fs.existsSync(path.join(root,"events",photo.src)));}}
 }
});
test("Public Safari uses the supplied compact menu and Ver Mais in the right order",()=>{
 const steps=guides.guide("iphone","safari","pt-BR","TLA Events").steps;
 assert.match(steps[0].photo.src,/compact-menu/);assert.match(steps[0].extraPhoto.src,/classic-share/);assert.match(steps[1].photo.src,/more-pt-br/);assert.match(steps[1].extraPhoto.src,/add-br/);
 const admin=guides.guide("iphone","safari","pt-PT","TLA Admin").steps;assert.equal(admin[0].compactMenu,true);assert.equal(admin[1].photo.sharedBrowserUI,true);assert.match(admin[1].extraPhoto.src,/safari-add-to-home/);for(const step of admin)for(const photo of [step.photo,step.extraPhoto].filter(Boolean))assert.equal(photo.app,"TLA Admin");
});
