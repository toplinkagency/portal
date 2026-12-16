"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("V4.21.0: source and deployment manifests versioned consistently",()=>{
 const version=JSON.parse(read("events/app-version.json")).appVersion;
 const source=JSON.parse(read("events/version.json"));
 assert.equal(version,expectedRelease);
 assert.equal(source.buildId,"source-"+version);
 assert.equal(source.appVersion,version);
 for(const p of ["index.html","admin.html","reset-password.html"]){
  const html=read("events/"+p);
  const pageVersion=p==="admin.html"?version:p==="index.html"?source.eventsVersion:source.resetVersion;
  assert.ok(html.includes('name="tla-build-id" content="source-'+version+'"'));
  assert.ok(html.includes('name="tla-app-version" content="'+pageVersion+'"'));
  const scripts=[...html.matchAll(/(?:src|href)="\.\/[^"]+\.(?:js|css)\?v=([^"]+)"/g)];
  assert.ok(scripts.length>0);
  assert.ok(scripts.every(match=>match[1]===pageVersion));
 }
});
test("V4.21.0: banner keeps existing storage constraints and two separate previews",()=>{
 const code=read("events/tla-v49-admin.js");
 assert.doesNotThrow(()=>new vm.Script(code));
 assert.ok(code.includes('"Banner do evento"'));
 assert.ok(!code.includes('"Upload banner evento"'));
 assert.ok(code.includes("Nenhuma imagem selecionada"));
 assert.ok(code.includes("Selecionar imagem"));
 assert.ok(code.includes("v410-banner-previews"));
 assert.ok(code.includes("v410-banner-thumb"));
 assert.ok(code.includes('selectedBlock.hidden=true'));
 assert.ok(code.includes("Pré-visualização local; ainda não publicada."));
 assert.ok(code.includes('file.size>15728640'));
 assert.ok(code.includes("bitmap.width<600||bitmap.width>4096"));
 assert.ok(code.includes('tla_v49_set_event_banner'));
 assert.ok(code.includes('tla_v49_get_event_media'));
 assert.ok(code.includes('cacheControl:"31536000",upsert:false'));
 assert.ok(code.includes("if(validationId!==currentValidation"));
 assert.ok(code.includes("if(!remotePath||busy||archived||"));
 assert.ok(code.includes("A imagem anterior foi mantida"));
 assert.ok(code.includes("Imagem removida do catálogo; evento preservado."));
});
test("V4.21.0: mobile admin repair does not replace existing management RPC logic",()=>{
 const css=read("events/tla-v410-admin-layout.css");
 const code=read("events/tla-v410-admin-layout.js");
 const html=read("events/admin.html");
 assert.doesNotThrow(()=>new vm.Script(code));
 assert.ok(css.includes(".tla-v42-button-grid:has(> .v498-bulk-layout)"));
 assert.ok(css.includes('grid-template-columns:none!important'));
 assert.ok(css.includes("grid-template-columns:minmax(0,1fr)"));
 assert.ok(css.includes("word-break:normal!important"));
 assert.ok(read("events/tla-admin-header.css").includes("overscroll-behavior:contain"));
 assert.ok(read("events/tla-admin-header.js").includes("function position(menu)"));
 assert.ok(code.includes('v410-filter-picker'));
 assert.ok(code.includes('role","menuitemradio'));
 assert.ok(code.includes('select.dispatchEvent(new Event("change"'));
 assert.ok(html.includes("tla-v410-admin-layout.css"));
 assert.ok(html.includes("tla-v410-admin-layout.js"));
 assert.ok(read("events/tla-v498-layout.js").includes("originalActions=new WeakMap"));
});
test("V4.21.0: collapsible sections are unified and overview has no redundant details button",()=>{
 const admin=read("events/tla-v49-admin.js");
 const css=read("events/tla-v410-admin-layout.css");
 assert.ok(admin.includes('Resumo de ocupação'));
 assert.ok(!admin.includes('Mostrar detalhes ▾'));
 assert.ok(css.includes('summary::before'));
 assert.ok(css.includes('summary::after'));
 assert.ok(css.includes('[open] > summary::after'));
 assert.ok(css.includes(':focus-visible'));
});
test("V4.21.0: capacity panel is Super Admin only and SQL checks server-side role",()=>{
 const html=read("events/admin.html");
 const ui=read("events/tla-v410-capacity.js");
 const migration=read("supabase/migrations/20261206121603_tla_v410_super_admin_capacity.sql");
 assert.doesNotThrow(()=>new vm.Script(ui));
 assert.ok(html.includes('id="v410-capacity-panel" class="v410-capacity-panel" hidden'));
 assert.ok(html.includes('$("v410-capacity-panel").hidden = !isSuperAdmin;'));
 assert.ok(ui.includes('window.tlaV4Supabase'));
 assert.ok(ui.includes('"tla_super_admin_capacity"'));
 assert.ok(ui.includes("24*60*60*1000"));
 for(const limit of ["500_000_000","1_000_000_000"])assert.ok(ui.includes(limit));
 for(const threshold of [70,85,95])assert.ok(ui.includes(">="+threshold));
 for(const p of [
  "SECURITY DEFINER","SET search_path = ''","auth.uid()",
  "a.role = 'super_admin'","a.is_active = true",
  "a.account_status = 'active'","a.must_change_password = false",
  "FROM storage.objects","REVOKE ALL ON FUNCTION","FROM PUBLIC",
  "FROM anon","TO authenticated"
 ])assert.ok(migration.includes(p),"Missing security clause: "+p);
 assert.ok(!html.includes("service_role"));
});
