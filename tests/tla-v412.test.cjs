"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("V4.21.0: version and cache-busted assets are coherent",()=>{
 const version=JSON.parse(read("events/app-version.json")).appVersion;
 assert.equal(version,expectedRelease);
 const v=JSON.parse(read("events/version.json"));
 assert.equal(v.appVersion,version);
 assert.equal(v.buildId,"source-"+version);
 for(const p of ["index.html","admin.html","reset-password.html"]){
  const html=read("events/"+p);
  const pageVersion=p==="admin.html"?version:p==="index.html"?v.eventsVersion:v.resetVersion;
  assert.match(html,new RegExp('name="tla-app-version" content="'+pageVersion.replace(/\./g,"\\.")+'"'));
  const urls=[...html.matchAll(/(?:src|href)="\.\/[^"]+\.(?:js|css)\?v=([^"]+)"/g)];
  assert.ok(urls.length&&urls.every(x=>x[1]===pageVersion),p+" assets should match version");
 }
});
test("V4.21.0: original supplied Poppo guide is not modified",()=>{
 const file=path.join(root,"events/GuiaID.png");
 assert.ok(fs.existsSync(file),"The user-uploaded GuiaID.png must be published under events");
 const bytes=fs.readFileSync(file);
 assert.equal(bytes.length,1668577,"User-uploaded PNG size changed");
 const gitBlob=crypto.createHash("sha1").update("blob "+bytes.length+"\\0".replace("\\0","\0")).update(bytes).digest("hex");
 assert.equal(gitBlob,"f721e75350e199f5179620efba7be054f468bb8d",
  "The user-uploaded PNG bytes were altered");
});
test("V4.21.0: help is available on both public identification forms",()=>{
 const html=read("events/index.html");
 const wait=read("events/tla-v47-waitlist.js");
 const js=read("events/tla-v412-guide-date.js");
 const css=read("events/tla-v412-guide-date.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.ok(html.includes('id="registration-name"')&&html.includes('id="registration-poppo"'));
 assert.ok(html.includes('data-poppo-help'));
 assert.ok(wait.includes('helpButton.setAttribute("data-poppo-help","")'));
 assert.ok(wait.includes('form.append(help,nameLabel,idLabel'));
 assert.ok(js.includes('img class="v412-help-image" src="./GuiaID.png"'));
 assert.ok(js.includes("dialog.showModal()"));
 assert.ok(js.includes('modal.addEventListener("close"'));
 assert.ok(js.includes('DOC.addEventListener("click",onHelpClick)'));
 assert.ok(css.includes(".v412-help-zoomed .v412-help-image"));
 assert.ok(css.includes(":focus-visible"));
});
test("V4.21.0: date input stays native/ISO, display always DD/MM/AA",()=>{
 const js=read("events/tla-v412-guide-date.js");
 const calls={};
 const document={readyState:"loading",addEventListener:(event,fn)=>{calls[event]=fn}};
 const window={};
 vm.runInNewContext(js,{document,window});
 assert.equal(window.TLA_V412_HELP.formatDate("2026-12-09"),"09/12/26");
 assert.equal(window.TLA_V412_HELP.formatDate("2026-09-12"),"12/09/26");
 assert.equal(window.TLA_V412_HELP.formatDate("2026-02-31"),"Selecionar data");
 assert.equal(window.TLA_V412_HELP.formatDate(""),"Selecionar data");
 const admin=read("events/admin.html");
 assert.ok(admin.includes('id="ev-date" type="date"'));
 assert.ok(admin.includes('p_event_date: $("ev-date").value'));
 assert.ok(admin.includes("tla-v412-guide-date.js"));
});
test("V4.21.0: catalog counts physical free slots across all categories",()=>{
 const html=read("events/index.html");
 const migration=read("supabase/migrations/20261206181500_tla_v412_catalog_global_free.sql");
 assert.ok(html.includes('Vagas totais livres'));
 assert.ok(html.includes("available += free"));
 assert.ok(!html.includes('Categorias com vagas: '));
 assert.ok(!html.includes("Vagas públicas esgotadas"));
 assert.ok(html.includes('Number(event.free_total)'));
 assert.ok(!html.includes('event.free_by_category||{}'));
 const catalog=read("events/tla-public-catalog.js");
 assert.ok(catalog.includes('const openCount=event.open_free;'));
 assert.ok(catalog.includes('Number(openCount)>0'));
 assert.ok(migration.includes("'free_total', x.free_total"));
 assert.ok(migration.includes("'free_by_category', jsonb_build_object"));
 assert.ok(migration.includes("'open_free', x.open_free"));
 assert.ok(migration.includes("'public_available', x.public_available"));
 assert.ok(migration.includes("s.status='available'"));
 assert.ok(migration.includes("s.position<=r.capacity"));
 assert.ok(migration.includes("reg.status IN ('pending','confirmed')"));
 assert.ok(!/CREATE TABLE|ALTER TABLE|DROP TABLE/i.test(migration));
});
