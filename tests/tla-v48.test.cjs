"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {webcrypto} = require("node:crypto");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("V4.8: all touched browser scripts parse", () => {
  for (const file of [
    "events/tla-v47-admin.js",
    "events/tla-v47-waitlist.js",
    "events/tla-v42-public.js",
    "events/tla-v471-participant-actions.js",
    "events/tla-v471-export.js",
  ]) {
    assert.doesNotThrow(() => new vm.Script(read(file), {filename:file}), file);
  }
  for(const file of ["events/admin.html","events/index.html"]){
    const html=read(file);
    const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
      .map(m=>m[1]).filter(x=>x.trim());
    assert.ok(scripts.length>0, file);
    for(const script of scripts) {
      // The admin inline ES module imports the published Supabase ESM client.
      const body=script.replace(/^\s*import\s+\{\s*createClient\s*\}\s+from\s*[\s\S]*?;\s*/, "");
      assert.doesNotThrow(()=>new vm.Script(body, {filename:file}), file);
    }
  }
});

test("V4.8: reset credentials have exactly eight CSPRNG characters", () => {
  const edge=read("supabase/functions/tla-admin-manage-accounts/index.ts");
  const first=edge.indexOf("function randomIndex(max)");
  const last=edge.indexOf("async function audit(",first);
  assert.ok(first>=0 && last>first);
  const generator=vm.runInNewContext(
    edge.slice(first,last)+"\ntemporaryPassword;",
    {crypto:webcrypto, Uint32Array}
  );
  const observed=new Set();
  for(let i=0;i<500;i++){
    const password=generator();
    assert.equal(password.length,8);
    assert.match(password,/[A-Z]/);
    assert.match(password,/[a-z]/);
    assert.match(password,/[2-9]/);
    assert.match(password,/[!@#%_-]/);
    observed.add(password);
  }
  assert.ok(observed.size>495, "generator produced unexpectedly frequent duplicates");
  assert.doesNotMatch(edge,/console\.(?:log|warn|error)\([^)]*password\s*\)/i);
});

test("V4.8: public waiting list does not claim verification of membership", () => {
  const form=read("events/tla-v47-waitlist.js");
  const api=read("supabase/functions/super-task/index.ts");
  assert.doesNotMatch(form,/Confirmo que NÃO faço parte/);
  assert.doesNotMatch(form,/external_confirmed/);
  assert.match(form,/v47-waitlist-category/);
  assert.match(form,/A lista de espera respeita a ordem de inscrição/);
  assert.match(form,/category:category\.selectedOptions\[0\]\.dataset\.category/);
  assert.match(api,/tla_waitlist_join_contact/);
  assert.match(api,/p_declared_category: category/);
  assert.doesNotMatch(api,/category === "public" && external_confirmed/);
});

test("V4.8: waitlist exports use priority rank, declared category and preserve original position", () => {
  const exporter=require("../events/tla-v471-export.js");
  const rows=[
    {position:1,queue_rank:2,name:"Público X",poppo_id:"123",declared_category:"public"},
    {position:2,queue_rank:1,name:"TLA Y",poppo_id:"124",declared_category:"tla"}
  ];
  const whatsapp=exporter.formatWaitlist(rows,"Evento teste");
  assert.ok(whatsapp.indexOf("TLA Y")<whatsapp.indexOf("Público X"));
  assert.match(whatsapp,/entrada #2/);
  assert.match(whatsapp,/\(TLA\)/);
  const csv=exporter.waitlistCsv(rows);
  assert.ok(csv.includes("Posição original"));
  assert.ok(csv.includes("Categoria declarada"));
  assert.ok(csv.indexOf("TLA Y")<csv.indexOf("Público X"));
});

test("V4.8: participant roster and CSV formula cells remain safe", () => {
  const exporter=require("../events/tla-v471-export.js");
  const rows=[{
    status:"confirmed",participant_name:"=HYPERLINK()",poppo_id:"456",
    category:"public",round_number:1,position:1,round_start_time:"2026-12-05T22:00:00Z",
    payment_status:"pending",public_fee_coins_at_registration:20000
  }];
  const csv=exporter.participantsCsv(rows);
  assert.match(csv,/🔴 =HYPERLINK\(\)/);
  // No-fee names have no payment prefix; CSV must neutralize a leading formula.
  const unmarkedCsv=exporter.participantsCsv([
    {...rows[0], category:"tla", public_fee_coins_at_registration:null}
  ]);
  assert.match(unmarkedCsv,/\x27=HYPERLINK\(\)/);
  const whatsapp=exporter.formatParticipants(rows,"Evento");
  assert.match(whatsapp,/🔴/);
  assert.match(whatsapp,/GRUPO 1 · \d{2}:\d{2} BRT/);
  assert.ok(!whatsapp.includes("Pagamento · 20k"));
});

test("V4.8: administrative mutations are auditable and race-safe in SQL", () => {
  const sql=read("supabase/migrations/20261205023000_tla_events_v471_admin_participants_waitlist.sql");
  for(const fn of [
    "tla_v471_admin_remove_registration",
    "tla_v471_admin_replace_registration",
    "tla_v471_admin_promote_waitlist",
  ])assert.ok(sql.includes("FUNCTION public."+fn),fn);
  assert.match(sql,/FOR UPDATE OF s SKIP LOCKED/);
  assert.match(sql,/registration_replaced_by_admin/);
  assert.match(sql,/registration_removed_by_admin/);
  assert.match(sql,/waitlist_promoted_to_registration/);
  assert.match(sql,/payment_transferred',false/);
  assert.match(sql,/account_status='active'/);
  assert.match(sql,/must_change_password=false/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.tla_v471_waitlist_join/);
});

test("V4.8: security hardening removes public trigger privileges", () => {
  const sql=read("supabase/migrations/20261205024500_tla_events_v48_security_hardening.sql");
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.rls_auto_enable\(\) FROM PUBLIC, anon, authenticated/);
  assert.match(sql,/tla_can_manage_event\(p_event_id\)/);
});

test("V4.8: rules links expand content and move focus", () => {
  for(const file of ["events/tla-v47-waitlist.js","events/tla-v42-public.js"]){
    const js=read(file);
    assert.match(js,/\.open=true/);
    assert.match(js,/scrollIntoView/);
    assert.match(js,/querySelector\("summary"\)\?\.focus/);
  }
});

test("V4.8: account notice self-clears without page refresh", () => {
  const admin=read("events/admin.html");
  assert.match(admin,/message\.textContent\.startsWith\("Administrador criado\."\)/);
  assert.match(admin,/create-admin-form"\)\.addEventListener\("input"/);
  assert.match(admin,/TLA_V471_PARTICIPANTS\?\.mount/);
  assert.match(admin,/tla-v471-participant-actions\.js/);
});
