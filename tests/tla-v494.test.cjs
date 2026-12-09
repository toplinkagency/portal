"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("V4.9.4: capacity 1–8 and fixed total across all new rounds",()=>{
 const generator=read("events/tla-rounds-generator.js");
 const admin=read("events/admin.html");
 const sql=read("supabase/migrations/20261205234300_tla_v494_uniform_capacity_banner_15mb.sql");
 assert.match(generator,/const MIN_CAPACITY = 1/);
 assert.match(generator,/const MAX_CAPACITY = 8/);
 assert.match(admin,/rounds\.some\(round=>round\.tla\+round\.sponsor\+round\.public!==fixedTotal\)/);
 assert.match(sql,/v_capacity NOT BETWEEN 1 AND 8/);
 assert.match(sql,/v_fixed_capacity <> v_capacity/);
 assert.match(sql,/jsonb_array_length\(p_rounds\) NOT BETWEEN 1 AND 20/);
 assert.doesNotMatch(generator,/8, 10, 12, 14/);
});
test("V4.9.4: 15 MiB event banners are allowed by the UI and bucket",()=>{
 const admin=read("events/tla-v49-admin.js");
 const sql=read("supabase/migrations/20261205234300_tla_v494_uniform_capacity_banner_15mb.sql");
 assert.match(admin,/file\.size>15728640/);
 assert.match(admin,/até 15 MB/);
 assert.match(sql,/file_size_limit=15728640/);
 assert.doesNotMatch(admin,/O ficheiro deve ter até 5 MB/);
});
test("V4.9.4: atomic participant transfer keeps ID/category/status/payment",()=>{
 const js=read("events/tla-v471-participant-actions.js");
 const sql=read("supabase/migrations/20261205234800_tla_v494_transfer_waitlist_category.sql");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/Transferir participante/);
 assert.match(js,/tla_admin_get_rounds/);
 assert.match(js,/tla_v494_admin_transfer_registration/);
 assert.match(js,/p_destination_round_id:destination\.selectedOptions\[0\]\.dataset\.groupId/);
 assert.match(sql,/public\.tla_can_manage_event/);
 assert.match(sql,/FOR UPDATE OF s SKIP LOCKED/);
 assert.match(sql,/UPDATE public\.registrations\s+SET round_id=p_destination_round_id,slot_id=v_new_slot,updated_at=now\(\)/);
 assert.match(sql,/payment_status_preserved/);
 assert.match(sql,/registration_transferred_by_admin/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.tla_v494_admin_transfer_registration\(uuid,uuid\) FROM PUBLIC/);
});
test("V4.9.4: waiting list offers only categories with configured seats",()=>{
 const js=read("events/tla-v47-waitlist.js");
 const sql=read("supabase/migrations/20261205234800_tla_v494_transfer_waitlist_category.sql");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/TLASponsors\.options\(event\)\.filter/);
 assert.match(js,/Number\(c\.total\)>0/);
 assert.match(js,/category\.replaceChildren\(\)/);
 assert.match(js,/category\.disabled=!choices\.length/);
 assert.match(sql,/s\.category=p_declared_category/);
 assert.match(sql,/A categoria selecionada não tem vagas configuradas/);
});
test("V4.9.4: mobile groups show three circles and one shared availability legend",()=>{
 const js=read("events/index.html");
 const css=read("events/tla-v494-responsive.css");
 assert.match(js,/v494-category-panel/);
 assert.match(js,/v494-availability-legend/);
 assert.match(js,/Vagas livres \/ total/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:359px\)/);
 assert.match(js,/return \["Disponível", "open"\]/);
 assert.match(js,/formatDateOnlyInZone\(round\.start_time,regionZone\)/);
 assert.match(js,/regionDate!==officialDate/);
});
test("V4.9.4: event detail is compact and outside promotional hero",()=>{
 const page=read("events/index.html");
 const css=read("events/tla-v494-responsive.css");
 assert.match(page,/id="v494-event-nav"/);
 assert.match(page,/id="v494-event-registration-status"/);
 assert.match(page,/class="stats v494-stats"/);
 assert.match(page,/Vagas totais livres/);
 assert.match(css,/body\.v494-event-view \.hero\{display:none!important\}/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/#event-prizes \.detail-content/);
 assert.match(css,/max-width:100%/);
 assert.match(page,/document\.body\.classList\.add\("v494-event-view"\)/);
});
test("V4.9.4: no visible slideshow controls, every 5s loop even on mobile",()=>{
 const page=read("events/index.html");
 const js=read("events/tla-v493-showcase.js");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.doesNotMatch(page,/class="v493-showcase-controls"/);
 assert.doesNotMatch(page,/class="v493-showcase-counter"/);
 assert.doesNotMatch(page,/class="v493-showcase-play"/);
 assert.match(js,/const INTERVAL_MS=5000/);
 assert.match(js,/window\.setInterval\(\(\)=>/);
 assert.match(js,/show\(index\+1\)/);
 assert.match(js,/new Image\(\)/);
 assert.match(js,/document\.addEventListener\("tla:v493-catalog"/);
 assert.match(js,/hoverCapable\.matches&&gallery\.matches\(":hover"\)/);
 assert.doesNotMatch(js,/!wide\.matches/);
});
test("V4.9.4: central manifest and update watcher integrated across all pages",()=>{
 const update=read("events/tla-v494-update.js");
 const build=read("tools/build-events.cjs");
 assert.doesNotThrow(()=>new vm.Script(update));
 // More responsive deploy detection without relying on Ctrl+F5.
  assert.match(update,/INTERVAL_MS=60000/);
 assert.match(update,/fetch\("\.\/version\.json\?b="\+nonce/);
 assert.match(update,/document\.addEventListener\("submit"/);
 assert.match(update,/dirtyForms/);
 assert.match(update,/sessionStorage\.setItem\(lastGuardKey/);
 assert.match(update,/location\.replace\(cacheBustedUrl\(next\)\)/);
 assert.match(read("events/admin.html"),/id="tla-update-check"[^>]*>Verificar atualizações</);
 assert.match(update,/getElementById\("tla-update-check"\)/);
 assert.match(build,/crypto\.createHash\("sha256"\)/);
 assert.match(build,/buildId/);
 for(const p of ["events/index.html","events/admin.html","events/reset-password.html"]){
  const html=read(p);
  assert.match(html,/name="tla-build-id"/);
  assert.match(html,/tla-v494-update\.js/);
  assert.match(html,/tla-v494-update\.css/);
 }
});
