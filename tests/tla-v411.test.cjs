"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");
test("V4.21.0: version and asset urls are synchronized",()=>{
 const app=JSON.parse(read("events/app-version.json")).appVersion;
 const source=JSON.parse(read("events/version.json"));
 assert.equal(app,expectedRelease);
 assert.equal(source.buildId,"source-"+app);
 assert.equal(source.appVersion,app);
 for(const page of ["admin.html","index.html","reset-password.html"]){
  const html=read("events/"+page);
  const pageVersion=page==="admin.html"?app:page==="index.html"?source.eventsVersion:source.resetVersion;
  assert.ok(html.includes('name="tla-build-id" content="source-'+app+'"'));
  assert.ok(html.includes('name="tla-app-version" content="'+pageVersion+'"'));
  const scripts=[...html.matchAll(/(?:src|href)="\.\/[^"]+\.(?:js|css)\?v=([^"]+)"/g)];
  assert.ok(scripts.length>0&&scripts.every(m=>m[1]===pageVersion));
 }
});
test("V4.21.0: original form and final confirmation remain inside disclosure",()=>{
 const html=read("events/index.html");
 const start=html.indexOf('id="v411-registration-body" hidden');
 const form=html.indexOf('id="registration-form"');
 const confirm=html.indexOf('id="registration-confirmation"');
 const success=html.indexOf('id="registration-success"');
 const end=html.indexOf("<!-- /v411-registration-body -->");
 assert.ok(start>0&&start<form&&form<confirm&&confirm<success&&success<end);
 assert.ok(html.includes('id="v411-registration-open"'));
 assert.ok(html.includes("Quero me inscrever"));
 assert.ok(html.includes("Recolher formulário"));
 assert.ok(html.includes('available===1 ? " vaga livre" : " vagas livres"'));
 assert.ok(!html.includes("vaga(s) livres"));
 assert.ok(html.includes('aria-controls="v411-registration-body"'));
 assert.ok(html.includes('TLA_V411_REGISTRATION.capture(event)'));
 assert.ok(html.includes('TLA_V411_REGISTRATION.update(event,previousRegistration)'));
 assert.ok(html.includes('tla-v411-registration.js'));
 assert.ok(html.includes('tla-v411-registration.css'));
});
test("V4.21.0: form state restored without modifying the server-owned validations",()=>{
 const js=read("events/tla-v411-registration.js");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.ok(js.includes("function capture(event)"));
 assert.ok(js.includes("function restore(event,snapshot)"));
 assert.ok(js.includes('category.dispatchEvent(new Event("change"'));
 assert.ok(js.includes("form.hidden=false"));
 assert.ok(js.includes('$("registration-submit").disabled=true'));
 assert.ok(js.includes("justClosed"));
 assert.ok(js.includes("window.TLA_V411_REGISTRATION=Object.freeze"));
 assert.ok(js.includes("new MutationObserver(syncWorkflow)"));
 assert.ok(js.includes('attributeFilter:["hidden","style"]'));
 assert.ok(read("events/index.html").includes('window.TLA_TURNSTILE.prepare()'));
 assert.ok(read("events/index.html").includes('TLA_V42_PUBLIC.consentValid()'));
});
test("V4.21.0: waitlist singular/plural and open state survive refresh",()=>{
 const js=read("events/tla-v47-waitlist.js");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.ok(js.includes('count===1?"pessoa na fila":"pessoas na fila"'));
 assert.ok(!js.includes("pessoa(s)"));
 assert.ok(js.includes("if(changedEvent)details.open=false"));
 assert.ok(js.includes("if(area.nextElementSibling!==registration)"));
 const publicModule=read("events/tla-v42-public.js");
 assert.ok(publicModule.includes("if(anchor&&node&&anchor.nextElementSibling!==node)"));
});
test("V4.21.0: premium compact responsive design respects keyboard and reduced motion",()=>{
 const css=read("events/tla-v411-registration.css");
 assert.ok(css.includes("#registration-panel.v411-registration-card"));
 assert.ok(css.includes("border:2px solid #e6b961"));
 assert.ok(css.includes("min-height:46px"));
 assert.ok(css.includes(":focus-visible"));
 assert.ok(css.includes("@media(prefers-reduced-motion:reduce)"));
 assert.ok(css.includes("@media(max-width:680px)"));
});
