"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("V4.20: permanent deletion is super-only, exact and transactional",()=>{
 const sql=read("supabase/migrations/20261207123000_tla_v420_event_lifecycle.sql");
 const js=read("events/tla-v420-lifecycle.js");
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.tla_v420_delete_event/);
 const hotfix=read("supabase/migrations/20261207143000_tla_v421_archived_permanent_delete_guard.sql");
 assert.match(hotfix,/p_confirm_slug IS DISTINCT FROM 'SIM'/);
 assert.match(sql,/NOT public\.tla_v49_is_super_admin\(\)/);
 for(const table of ["tla_event_notifications","event_waitlist","registrations","audit_logs","events"])
  assert.ok(sql.includes("DELETE FROM public."+table+" WHERE event_id=p_event_id")||
   (table==="events"&&sql.includes("DELETE FROM public.events WHERE id=p_event_id")));
 assert.match(sql,/event_permanently_deleted/);
 assert.match(js,/typed\.trim\(\)!=="SIM"/);
 assert.match(js,/p_confirm_slug:"SIM"/);
 assert.doesNotMatch(js,/window\.confirm\("Última confirmação/);
 assert.match(js,/tla_v420_delete_event/);
 assert.doesNotThrow(()=>new vm.Script(js));
});
test("V4.20: PII-free aggregate snapshot precedes archive and banner removal",()=>{
 const sql=read("supabase/migrations/20261207123000_tla_v420_event_lifecycle.sql");
 const archive=sql.slice(sql.indexOf("FUNCTION public.tla_v420_archive_event"),sql.indexOf("-- Physically delete"));
 for(const term of ["registrations_total","confirmed","public_paid","waitlist_total",
  "jsonb_object_agg(category,n)","event_banner_path=NULL"])
  assert.ok(archive.includes(term),"missing "+term);
 assert.doesNotMatch(archive,/participant_name|poppo_id/);
 assert.ok(archive.indexOf("INSERT INTO public.tla_event_metric_snapshots")<
  archive.indexOf("PERFORM public.tla_archive_event"));
 assert.match(archive,/INSERT INTO public\.tla_event_asset_cleanup/);
 assert.match(sql,/REFERENCES public\.events\(id\) ON DELETE CASCADE/);
});
test("V4.20: Storage cleanup uses supported API, bounded batches and retry",()=>{
 const sql=read("supabase/migrations/20261207123000_tla_v420_event_lifecycle.sql");
 const js=read("events/tla-v420-lifecycle.js");
 for(const term of ["CREATE TABLE IF NOT EXISTS public.tla_event_asset_cleanup",
  "LIMIT 100","FUNCTION public.tla_v420_pending_cleanup",
  "FUNCTION public.tla_v420_finish_cleanup"])
  assert.ok(sql.includes(term),"missing "+term);
 assert.doesNotMatch(sql,/DELETE FROM storage\.objects/);
 assert.match(js,/storage\.from\("tla-event-banners"\)\.remove\(paths\)/);
 assert.match(js,/for\(let attempt=0;attempt<100;attempt\+\+\)/);
 assert.match(js,/tla_v420_list_cleanup/);
 assert.match(js,/Retomar limpeza/);
});
test("V4.20: privileged RPC and tables are not public",()=>{
 const sql=read("supabase/migrations/20261207123000_tla_v420_event_lifecycle.sql");
 for(const name of ["archive_event(uuid)","delete_event(uuid,text)",
  "pending_cleanup(uuid)","finish_cleanup(uuid)","list_cleanup()","unarchive_event(uuid)"]){
  const qualified="public.tla_v420_"+name;
  assert.ok(sql.includes("REVOKE ALL ON FUNCTION "+qualified+" FROM PUBLIC,anon,authenticated"));
  assert.ok(sql.includes("GRANT EXECUTE ON FUNCTION "+qualified+" TO authenticated"));
 }
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/g);
 assert.match(sql,/REVOKE ALL ON public\.tla_event_metric_snapshots FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/REVOKE ALL ON public\.tla_event_asset_cleanup FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/SECURITY DEFINER SET search_path=''/);
});
test("V4.20: legacy delete retired and unified event controls are available",()=>{
 const admin=read("events/admin.html");
 const old=read("events/tla-v42-admin.js");
 assert.match(admin,/TLA_V420_LIFECYCLE\.erase\(event\)/);
 assert.match(admin,/lifecycle\.archive\(event\)/);
 assert.match(admin,/lifecycle\.recover\(event\)/);
 assert.match(admin,/v420-asset-cleanup/);
 assert.match(admin,/tla-v420-lifecycle\.js/);
 assert.match(admin,/tla-v420-lifecycle\.css/);
 assert.doesNotMatch(old,/tla_v42_delete_draft_event/);
});
test("V4.20: superseded PR runs cancelled; main deployment retained",()=>{
 for(const file of ["tla-events-pages.yml","tla-quality.yml","tla-v48-tests.yml",
  "tla-v49-browser.yml","tla-v411-recovery-tests.yml"]){
  const s=read(".github/workflows/"+file);
  assert.match(s,/concurrency:/);
  assert.ok(s.includes("cancel-in-progress: "+"$"+"{{ github.event_name == 'pull_request' }}"));
  assert.ok(s.includes("github.event.pull_request.number || github.ref"));
 }
 const deploy=read(".github/workflows/tla-events-pages.yml");
 assert.match(deploy,/if: github\.event_name != 'pull_request'/);
 assert.match(deploy,/actions\/deploy-pages@v4/);
});
test("V4.20: static asset and manifest versions match",()=>{
 const admin=read("events/admin.html");
 const version=JSON.parse(read("events/app-version.json")).appVersion;
 const manifest=JSON.parse(read("events/version.json"));
 assert.equal(version,expectedRelease);
 assert.equal(manifest.appVersion,version);
 assert.ok(admin.includes('tla-v420-lifecycle.css?v='+expectedRelease+'"'));
 assert.ok(admin.includes('tla-v420-lifecycle.js?v='+expectedRelease+'"'));
});
