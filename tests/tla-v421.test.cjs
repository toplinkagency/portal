"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const migration=()=>read("supabase/migrations/20261207143000_tla_v421_archived_permanent_delete_guard.sql");

test("V4.21: archive guard allows exact-event deletion only for active Super Admin",()=>{
 const sql=migration();
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.tla_protect_archived_event\(\)/);
 assert.match(sql,/TG_TABLE_NAME='events'/);
 assert.match(sql,/TG_OP='DELETE'/);
 assert.match(sql,/public\.tla_v49_is_super_admin\(\)/);
 assert.match(sql,/current_setting\('tla\.permanent_delete_event_id',true\)=OLD\.id::text/);
 assert.match(sql,/current_setting\('tla\.permanent_delete_event_id',true\)=v_old_event::text/);
 assert.match(sql,/set_config\('tla\.permanent_delete_event_id',p_event_id::text,true\)/);
 assert.match(sql,/current_setting\('tla\.unarchive_event_id',true\)=OLD\.id::text/);
 assert.match(sql,/Evento arquivado: alteracao bloqueada/);
 assert.doesNotMatch(sql,/DISABLE TRIGGER|DROP TRIGGER/);
});
test("V4.21: one literal SIM confirmation both client and RPC",()=>{
 const sql=migration();
 const js=read("events/tla-v420-lifecycle.js");
 assert.match(sql,/p_confirm_slug IS DISTINCT FROM 'SIM'/);
 assert.match(js,/typed\.trim\(\)!=="SIM"/);
 assert.match(js,/p_confirm_slug:"SIM"/);
 assert.match(js,/window\.prompt/);
 assert.doesNotMatch(js,/window\.confirm\("Última confirmação/);
 assert.doesNotMatch(js,/Identificador:.*slug/);
 assert.doesNotThrow(()=>new vm.Script(js));
});
test("V4.21: archived banner metadata is cleared before final archive",()=>{
 const sql=migration();
 const section=sql.slice(sql.indexOf("FUNCTION public.tla_v420_archive_event"),sql.indexOf("FUNCTION public.tla_v420_delete_event"));
 const clear=section.indexOf("SET event_banner_path=NULL");
 const archive=section.indexOf("PERFORM public.tla_archive_event(p_event_id)");
 assert.ok(clear>0&&archive>clear,"banner must be cleared in same transaction before archived guard applies");
});
test("V4.21: post-delete card disappears even if Storage cleanup fails",()=>{
 const js=read("events/tla-v420-lifecycle.js");
 const erase=js.slice(js.indexOf("async function erase(event)"),js.indexOf("let pendingBusy=false;"));
 assert.match(erase,/await rpc\("tla_v420_delete_event"/);
 assert.match(js,/document\.querySelectorAll\("\.event-card\[data-event-id\]"\)/);
 assert.ok(erase.indexOf('document.querySelectorAll(".event-card[data-event-id]")')<
  erase.indexOf('try{await cleanup(event.event_id);}'));
 assert.match(js,/await window\.loadAdminEvents\?\.\(\)/);
 assert.match(js,/A limpeza dos banners está pendente/);
});
