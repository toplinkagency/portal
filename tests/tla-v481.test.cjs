"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const base=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(base,p),"utf8");

test("V4.8.1 browser and admin extensions compile",()=>{
  for(const file of [
    "events/tla-v471-participant-actions.js",
    "events/tla-v47-admin.js",
    "events/tla-v42-admin.js",
    "events/tla-v4-admin.js"
  ])assert.doesNotThrow(()=>new vm.Script(read(file),{filename:file}));
  for(const file of ["events/admin.html","events/index.html"]){
    const inline=[...read(file).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
      .map(x=>x[1]).filter(x=>x.trim());
    assert.ok(inline.length>0);
    for(const src of inline){
      const body=src.replace(/^\s*import\s+\{\s*createClient\s*\}\s+from\s*[\s\S]*?;\s*/,"");
      assert.doesNotThrow(()=>new vm.Script(body,{filename:file}));
    }
  }
});

test("cancelled and rejected participants are removed from roster and counts",()=>{
  const admin=read("events/admin.html");
  const sql=read("supabase/migrations/20261205154000_tla_events_v481_admin_ux_and_event_date.sql");
  assert.match(admin,/data\.filter\(r => \["pending","confirmed"\]\.includes\(r\.status\)\)/);
  assert.match(sql,/reg\.status IN \('pending','confirmed'\)/);
  assert.match(admin,/Participantes \(\$\{registrations\.length\}\)/);
  assert.match(admin,/visibleRows\.length\+" de "\+registrations\.length/);
  assert.match(sql,/registration_replaced_by_admin/);
  assert.match(sql,/status='cancelled'/);
});

test("remove / replace controls are compact and require no administrative reason",()=>{
  const script=read("events/tla-v471-participant-actions.js");
  const admin=read("events/admin.html");
  assert.match(script,/for\(const button of \[transfer,replace,remove\]\)/);
  assert.match(script,/v497-more-trigger/);
  assert.match(script,/dialog\.showModal\(\)/);
  assert.match(script,/tla_v481_admin_remove_registration/);
  assert.match(script,/tla_v481_admin_replace_registration/);
  assert.doesNotMatch(script,/prompt\(/);
  assert.doesNotMatch(script,/Motivo administrativo|Motivo para remover/);
  assert.match(script,/p_category:selectedCategory/);
  assert.match(script,/category\.value==="public"/);
  assert.match(admin,/\.v471-participant-actions\{display:flex!important/);
});

test("replacement is category-safe and never transfers payment",()=>{
  const sql=read("supabase/migrations/20261205154000_tla_events_v481_admin_ux_and_event_date.sql");
  assert.match(sql,/p_category=v_reg\.category/);
  assert.match(sql,/s\.category=p_category/);
  assert.match(sql,/SKIP LOCKED/);
  assert.match(sql,/Não existem vagas livres da categoria selecionada neste grupo/);
  assert.match(sql,/v_is_fee:=\(p_category='public' AND v_fee IS NOT NULL\)/);
  assert.match(sql,/'payment_transferred',false/);
  assert.match(sql,/account_status='active'/);
  assert.match(sql,/must_change_password=false/);
});

test("public registration hides redundant pre-confirmation security copy",()=>{
  const page=read("events/index.html");
  assert.doesNotMatch(page,/Indique o seu Nome e ID Poppo, escolha a categoria/);
  assert.doesNotMatch(page,/A verificação aparece na confirmação final/);
  assert.match(page,/id="tla-security-confirmation"/);
  assert.match(page,/Rever dados da inscrição/);
});

test("event date edit is restricted to Super Admin and preserves local group time",()=>{
  const ui=read("events/tla-v4-admin.js");
  const sql=read("supabase/migrations/20261205154000_tla_events_v481_admin_ux_and_event_date.sql");
  assert.match(ui,/date\.input\.type="date"/);
  assert.match(ui,/tla_v481_update_event_details/);
  assert.match(ui,/tla_v45_update_event/);
  assert.match(sql,/a\.role='super_admin'/);
  assert.match(sql,/start_time=\(\(r\.start_time AT TIME ZONE/);
  assert.match(sql,/event_date_rescheduled/);
  assert.match(sql,/affected_active_registrations/);
});

test("bulk release uses an atomic backend operation",()=>{
  const admin=read("events/admin.html");
  const sql=read("supabase/migrations/20261205154000_tla_events_v481_admin_ux_and_event_date.sql");
  assert.match(admin,/Liberar todas \(/);
  assert.match(admin,/tla_v481_release_all_groups/);
  assert.match(sql,/tla_v45_release_group\(p_event_id,v_round\.id\)/);
  assert.match(sql,/all_groups_free_slots_released/);
});

test("event toolbar and counters satisfy collapsed/expanded states",()=>{
  const admin=read("events/admin.html");
  const waiting=read("events/tla-v47-admin.js");
  const advanced=read("events/tla-v42-admin.js");
  assert.match(admin,/Recolher evento/);
  assert.match(admin,/Gerir evento/);
  assert.match(admin,/v481-event-toolbar/);
  assert.match(admin,/card\.append\(title, details, identifier\)/);
  assert.match(admin,/card\.append\(toolbar,ui\.areaHeading\("operations"/);
  assert.match(admin,/\.v481-manage-groups/);
  assert.match(admin,/shortcuts\.append\(participantsButton\)/);
  assert.match(admin,/shortcuts\.append\(groupsButton\)/);
  assert.match(admin,/people\.append\(groupsPanel\)/);
  assert.match(admin,/button\.dataset\.pending=String\(count\)/);
  assert.match(waiting,/v481-waitlist-button/);
  assert.match(waiting,/setCount\(data\.length\)/);
  assert.match(advanced,/Pausar evento/);
  assert.match(advanced,/Fechar evento/);
});

test("legacy SECURITY DEFINER RPCs require completed password setup",()=>{
  const sql=read("supabase/migrations/20261205162000_tla_events_v48_legacy_auth_hardening.sql");
  for(const name of ["tla_admin_get_rounds","tla_create_event",
    "tla_admin_operate","tla_admin_list_accounts","tla_v4_set_organizer_access"])
    assert.match(sql,new RegExp("FUNCTION public\\."+name));
  assert.match(sql,/account_status='active'/);
  assert.match(sql,/must_change_password=false/);
});
