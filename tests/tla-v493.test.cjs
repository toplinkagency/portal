"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");

test("V4.9.3: source files parse and dynamic NEO accepts an arbitrary additional PNG",()=>{
 const neo=read("events/tla-v49-neo.js");
 const admin=read("events/tla-v49-admin.js");
 const showcase=read("events/tla-v493-showcase.js");
 for(const [name,src] of [["NEO",neo],["Admin",admin],["Slideshow",showcase]]){
  assert.doesNotThrow(()=>new vm.Script(src,{filename:name}));
 }
 assert.match(neo,/tla_v493_list_poses/);
 assert.match(neo,/sessionStorage\.getItem/);
 assert.match(neo,/data\.filter/);
 assert.match(admin,/function normalizePoseName\(original\)/);
 assert.match(admin,/const filename="neo-"\+slug\+"\.png"/);
 assert.match(admin,/if\(entries\.size===0\)/);
 assert.doesNotMatch(admin,/entries\.size!==expectedPoses\.size/);
 assert.match(admin,/deleteAll\.addEventListener\("click",async\(\)=>/);
 assert.match(admin,/await client\.storage\.from\("tla-neo-poses"\)/);
});

test("V4.9.3: Storage allows named new PNGs only to Super Admin",()=>{
 const sql=read("supabase/migrations/20261205173500_tla_v493_dynamic_neo_assets.sql");
 assert.match(sql,/DROP POLICY IF EXISTS tla_v49_neo_upload/);
 assert.match(sql,/CREATE POLICY tla_v493_neo_upload/);
 assert.match(sql,/tla_v49_is_super_admin/);
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.tla_v493_list_poses/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.tla_v493_list_poses\(\) TO anon,authenticated/);
 assert.match(sql,/metadata->>'mimetype'='image\/png'/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.tla_v493_list_poses\(\) FROM PUBLIC/);
});

test("V4.9.3: Admin styling matches existing major management panels",()=>{
 const src=read("events/tla-v49-admin.js");
 const css=read("events/tla-v49.css");
 assert.match(src,/panel v47-top-section v49-neo-upload-panel v492-design-panel/);
 assert.match(src,/const inner=el\("div",undefined,"v47-section-inner"\)/);
 assert.match(src,/state\.textContent=count\+" pose"/);
 assert.match(src,/listNeoFiles/);
 assert.match(src,/Apagar todas as poses/);
 assert.match(css,/#admin-panel \.v492-design-panel\.v47-top-section > summary/);
});

test("V4.9.3: banner badges initialize without expanding the panel",()=>{
 const admin=read("events/tla-v49-admin.js");
 assert.match(admin,/details\.addEventListener\("toggle",\(\)=>\{if\(details\.open\)current\(\);\}\)/);
 assert.match(admin,/void current\(\)/);
 assert.match(admin,/setBadge\(Boolean\(remotePath\)\)/);
 assert.match(admin,/Por publicar · Opcional/);
 assert.match(admin,/Publicado/);
});

test("V4.9.3: catalog distinguishes registration status from event lifecycle",()=>{
 const sql=read("supabase/migrations/20261205173600_tla_v493_registration_status_catalog.sql");
 const page=read("events/index.html");
 assert.match(sql,/'registration_enabled', x\.registration_enabled/);
 assert.match(page,/event\.registration_enabled===true/);
 assert.match(page,/Inscrições abertas/);
 assert.match(page,/Inscrições por abrir/);
 assert.match(page,/Lista de espera aberta/);
 assert.doesNotMatch(page,/state\.textContent\s*=\s*event\.status === "open"\s*\?\s*"Evento aberto"/);
});

test("V4.9.3: hero hierarchy, names and catalog card ordering",()=>{
 const page=read("events/index.html");
 const css=read("events/tla-v49.css");
 assert.match(page,/O PALCO É SEU! ALÉM DAS LIVES/);
 assert.match(page,/Escolha o seu evento, confira os horários e garanta sua vaga!/);
 assert.doesNotMatch(page,/Top Link Agency apresenta/);
 assert.doesNotMatch(page,/Descubra os próximos eventos e consulte/);
 assert.match(page,/v493-catalog-heading/);
 assert.match(page,/v493-catalog-media/);
 assert.match(page,/v493-calendar-icon/);
 assert.match(page,/date\.append\(calendar,document\.createTextNode\(formatDateOnly/);
 assert.match(css,/body \.hero\.v493-hero\{/);
 assert.match(css,/min-height:0!important/);
 assert.match(css,/\.topbar \.header-label\{/);
 assert.match(css,/font-weight:900/);
});

test("V4.9.3: banner slideshow is accessible, clickable and periodically refreshed",()=>{
 const page=read("events/index.html");
 const showcase=read("events/tla-v493-showcase.js");
 assert.match(page,/id="v493-showcase"/);
 assert.match(page,/class="v493-showcase-link"/);
 assert.doesNotMatch(page,/class="v493-showcase-prev"/);
 assert.doesNotMatch(page,/class="v493-showcase-next"/);
 assert.doesNotMatch(page,/class="v493-showcase-play"/);
 assert.match(showcase,/const INTERVAL_MS=5000/);
 assert.match(showcase,/encodeURIComponent\(item\.slug\)/);
 assert.match(showcase,/return loadCatalog\(\{silent:true\}\)/);
 assert.doesNotMatch(showcase,/fetch\(/);
 assert.match(page,/document\.addEventListener\("visibilitychange"/);
 assert.match(showcase,/document\.hidden\|\|reduced\.matches/);
 assert.match(showcase,/prefers-reduced-motion: reduce/);
 assert.match(showcase,/const INTERVAL_MS=5000/);
 assert.match(showcase,/JSON\.stringify\(entries\)/);
 assert.match(page,/tla:v493-catalog/);
 assert.match(page,/tla-v493-showcase\.js/);
});
