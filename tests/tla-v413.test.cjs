"use strict";
const expectedAdminRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("V4.13 lookup is mounted below registration, not dependent on registration gates",()=>{
 const html=read("events/index.html");
 const config=JSON.parse(read("events/app-version.json"));
 const manifest=JSON.parse(read("events/version.json"));
 const expectedEventsRelease=config.eventsVersion||expectedAdminRelease;
 assert.equal(config.appVersion,expectedAdminRelease);
 assert.equal(manifest.eventsVersion||manifest.appVersion,expectedEventsRelease);
 assert.ok(html.includes('name="tla-app-version" content="'+expectedEventsRelease+'"'));
 assert.ok(html.indexOf('id="v413-lookup-section"')>html.indexOf('id="registration-panel"'));
 assert.ok(html.includes('id="v413-lookup-section" aria-labelledby="v413-lookup-title" hidden'));
 assert.ok(html.includes('Já se inscreveu?'));
 assert.ok(html.includes('Consultar minha inscrição'));
 assert.ok(html.includes('aria-controls="v413-lookup-view"'));
 assert.ok(html.includes('id="v413-lookup-poppo" name="poppo_id" type="text"'));
 assert.ok(html.includes('inputmode="numeric" pattern="[0-9]{1,30}"'));
 assert.ok(html.includes('data-poppo-help'));
 assert.ok(html.includes('window.TLA_V413_LOOKUP?.update(event);'));
 assert.ok(html.includes('window.TLA_V413_TIME = Object.freeze({formatDateOnlyInZone,formatTimeInZone})'));
 assert.ok(html.includes('tla-v413-lookup.css?v='+expectedEventsRelease+'"'));
 assert.ok(html.includes('tla-v413-lookup.js?v='+expectedEventsRelease+'"'));
});
test("V4.13 client request is current event only, text ID, read-only and no PII storage",()=>{
 const js=read("events/tla-v413-lookup.js");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.ok(js.includes("event_id:currentEventId,poppo_id:poppoId"));
 assert.ok(js.includes('method:"POST"'));
 assert.ok(js.includes('cache:"no-store"'));
 assert.ok(js.includes('credentials:"omit"'));
 assert.ok(js.includes('referrerPolicy:"no-referrer"'));
 assert.ok(js.includes('new AbortController()'));
 assert.ok(js.includes('requestId!==sequence'));
 assert.ok(js.includes('abort?.abort()'));
 assert.ok(js.includes('input.value.trim()!==poppoId'));
 assert.ok(js.includes('action:"tla_lookup"'));
 assert.doesNotMatch(js,/localStorage|sessionStorage|Number\(poppoId\)|parseInt\(poppoId/);
 for(const label of ["Inscrição confirmada!","Aguardando aprovação","Você está na lista de espera",
  "Inscrição não encontrada","Brasília (BRT)","Na sua região"])assert.ok(js.includes(label),label);
});
test("V4.13 backend disallows public table access, validates one-time captcha and returns minimal data",()=>{
 const sql=read("supabase/migrations/20261206194500_tla_v413_self_lookup.sql");
 const edge=read("supabase/functions/tla-lookup-registration/index.ts");
 const shared=read("supabase/functions/_shared/public-request.ts");
 assert.ok(sql.includes('SET search_path = \'\''));
 assert.ok(sql.includes("AND reg.poppo_id=p_poppo_id"));
 assert.ok(sql.includes("AND reg.status IN ('confirmed','pending')"));
 assert.ok(sql.includes("AND w.status='waiting'"));
 assert.ok(sql.includes("AND e.archived_at IS NULL"));
 assert.ok(sql.includes("AND e.status IN ('open','paused','closed','completed')"));
 assert.ok(sql.includes("REVOKE ALL ON FUNCTION public.tla_lookup_registration_internal(uuid,text) FROM PUBLIC,anon,authenticated"));
 assert.ok(sql.includes("TO service_role"));
 assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
 assert.ok(sql.includes('AND r.event_id=w.event_id'));
 assert.ok(edge.includes('verifyCaptcha(token, "tla_lookup")'));
 assert.ok(shared.includes('payload.action === action'));
 assert.ok(shared.includes('payload.hostname === HOSTNAME'));
 assert.ok(shared.includes('Cache-Control": "private, no-store'));
 assert.ok(edge.includes('client.rpc("tla_lookup_check_rate_limit"'));
 assert.ok(edge.includes('client.rpc("tla_lookup_registration_internal"'));
 assert.ok(edge.includes('getSecret()'));
 assert.ok(shared.includes('HMAC'));
 assert.ok(edge.includes('hmac("lookup-visitor:"+visitor)'));
 assert.ok(edge.includes('const result: Record<string,unknown> = {state,event_status:item.event_status}'));
 assert.doesNotMatch(sql,/SELECT\s+reg\.\*/i);
 for(const privateField of ["participant_name","payment_status","review_reason","flagged_for_review",
   "reviewed_at","actor_user_id"]){
   assert.ok(!sql.includes("'"+privateField+"'"),privateField+" must not be in response");
 }
});
test("V4.13 responsive style maintains equal-contrast dual time columns",()=>{
 const css=read("events/tla-v413-lookup.css");
 assert.ok(css.includes("grid-template-columns:repeat(2,minmax(0,1fr))"));
 assert.ok(css.includes(".v413-time-label"));
 assert.ok(css.includes(".v413-time-value"));
 assert.ok(css.includes("max-width:600px"));
 assert.ok(css.includes("max-width:350px"));
 assert.ok(css.includes(":focus-visible"));
});
