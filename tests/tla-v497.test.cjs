"use strict";
const expectedRelease=require("./release-version.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("V4.9.7: app update checks deployment proof, supports unknown old build, avoids unsafe reloads",()=>{
 const js=read("events/tla-v494-update.js");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.doesNotMatch(js,/if\(!build\|\|build\.startsWith\("__TLA_"\)\)return/);
 assert.match(js,/currentBuild=moduleBuild\|\|\(build\.startsWith\("__TLA_"\)\?"":build\)/);
 assert.match(js,/const moduleKey=IS_ADMIN\?'adminBuildId'/);
 assert.match(js,/async function verifyHtml\(next\)/);
 assert.match(js,/await verifyHtml\(target\)/);
 assert.match(js,/stillAvailable\(target\)/);
 assert.match(js,/tla_html_probe/);
 assert.match(js,/cache:"no-store"/);
 assert.match(js,/function unsafe\(\)/);
 assert.match(js,/sessionStorage\.setItem\(lastGuardKey/);
 assert.match(js,/location\.replace\(cacheBustedUrl\(next\)\)/);
 assert.match(js,/const INTERVAL_MS=60000/);
 assert.match(js,/window\.addEventListener\("online"/);
 assert.match(js,/visibilitychange/);
 assert.match(read("events/admin.html"),/id="tla-update-check"[^>]*>Verificar atualizações</);
 assert.match(js,/getElementById\("tla-update-check"\)/);
});
test("V4.9.7: public catalog silently refreshes and live availability respects unsaved edits",()=>{
 const html=read("events/index.html");
 assert.match(html,/async function loadCatalog\(\{silent=false\}=\{\}\)/);
 assert.match(html,/const signature=JSON\.stringify\(events\)/);
 assert.match(html,/silent&&signature===lastCatalogSignature/);
 assert.match(html,/else void loadCatalog\(\{silent:true\}\)/);
 assert.match(html,/window\.TLA_APP_UPDATES\?\.isDirty\(\)/);
 assert.match(html,/cache: "no-store"/);
});
test("V4.9.7: waiter cards are compact, keep original queue priority, explicit slot choice, audited RPCs",()=>{
 const js=read("events/tla-v47-admin.js");
 const css=read("events/tla-v497-admin.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/Lista de espera \(/);
 assert.match(js,/Prioridade: TLA e Sponsor, depois Público/);
 assert.match(js,/v497-wait-identity/);
 assert.match(js,/Ordem original #/);
 assert.match(js,/Categoria declarada:/);
 assert.match(js,/destination\.add\(new Option\("Selecionar vaga",""\)\)/);
 assert.match(js,/assign\.disabled=true/);
 assert.match(js,/destination\.addEventListener\("change"/);
 assert.match(js,/v497-wait-remove/);
 assert.match(js,/remove\.setAttribute\("aria-label"/);
 assert.match(js,/tla_v471_admin_promote_waitlist/);
 assert.match(js,/tla_v47_remove_waitlist/);
 assert.match(js,/formatWaitlist\(filteredRows\(\),titleText\)/);
 assert.match(js,/waitlistCsv\(filteredRows\(\)\)/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\) auto 42px/);
 assert.match(css,/\.v497-wait-actions/);
});
test("V4.9.7: participant table/mobile cards, menus, approval and payments are separate",()=>{
 const html=read("events/admin.html");
 const ui=read("events/tla-v497-admin-ui.js");
 const actions=read("events/tla-v471-participant-actions.js");
 const css=read("events/tla-v497-admin.css");
 for(const script of [ui,actions])assert.doesNotThrow(()=>new vm.Script(script));
 assert.match(html,/tla-v497-admin-ui\.js/);
 assert.match(html,/tla-v497-admin\.css/);
 assert.match(html,/status\.after\(payment\)/);
 assert.match(html,/TLA_V497_PARTICIPANTS\?\.decorateItem/);
 assert.match(html,/TLA_V497_PARTICIPANTS\?\.decorateTable/);
 assert.match(html,/participantFilterState/);
 assert.match(html,/v497-filter-toggle/);
 assert.match(html,/v497-toolbar-actions/);
 assert.match(ui,/role","table"/);
 assert.match(ui,/role","columnheader"/);
 assert.match(ui,/v497-person-cell/);
 assert.match(ui,/v497-payment-cell/);
 assert.match(actions,/v497-more-trigger/);
 assert.match(actions,/aria-haspopup","menu"/);
 assert.match(actions,/v497-action-popup/);
 assert.match(actions,/keydown"/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/v497-participant-table-head/);
});
test("V4.9.7: admin updates event summaries safely without discarding in-progress work",()=>{
 const js=read("events/tla-v497-admin-sync.js");
 const html=read("events/admin.html");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/tla_admin_list_events/);
 assert.match(js,/data-v481-collapsed="false"/);
 assert.match(js,/TLA_APP_UPDATES\?\.isDirty/);
 assert.match(js,/await scope\.load\(rows\)/);
 assert.match(js,/await refreshNow\(false,data\)/);
 assert.match(html,/TLA_V497_ADMIN_SYNC\?\.start\(supabase,rows=>loadAdminEvents\(rows\)\)/);
 assert.match(html,/Array\.isArray\(preloaded\)\?/);
 assert.match(html,/function resetAdminListSync\(\)/);
 assert.match(js,/visibilitychange/);
 assert.match(js,/60000/);
 assert.match(html,/id="v497-admin-data-notice"/);
 assert.match(html,/id="v497-admin-data-refresh"/);
 assert.match(html,/TLA_V497_ADMIN_SYNC\?\.snapshot\(events\)/);
});
test("V4.9.7: archived admin page has central version",()=>{
 const meta=JSON.parse(read("events/app-version.json"));
 assert.equal(meta.appVersion,expectedRelease);
 for(const page of ["admin.html","index.html","reset-password.html"]){
  const html=read("events/"+page);
  assert.match(html,/tla-v494-update\.js/);
  assert.match(html,/name="tla-build-id"/);
 }
});

test("V1.1.13: actual watcher ignores unrelated builds, verifies own HTML before navigating",async()=>{
 const source=read("events/tla-v494-update.js");
 const make=async({page,meta,manifest,html})=>{
  const navigations=[],requests=[],window={},document={
   readyState:'complete',hidden:false,forms:[],
   body:{classList:{contains:()=>page==='admin.html'}},
   querySelector:q=>q.includes('tla-module-build-id')?(meta?{content:meta}:null):q.includes('tla-build-id')?{content:'legacy'}:q.includes('tla-app-version')?{content:'5.7.13'}:null,
   getElementById:()=>null,addEventListener:()=>{}
  };
  window.setInterval=()=>0;window.addEventListener=()=>{};
  const location={pathname:'/portal/events/'+page,href:'https://fixture.invalid/portal/events/'+page,replace:url=>navigations.push(url)};
  const fetch=async url=>{requests.push(url);return {ok:true,json:async()=>manifest,text:async()=>html}};
  vm.runInNewContext(source,{window,document,location,fetch,URL,sessionStorage:{getItem:()=>null,setItem:()=>{}},setTimeout,clearTimeout,queueMicrotask,AbortSignal});
  await window.TLA_APP_UPDATES.check();
  return {navigations,requests};
 };
 const manifest={appVersion:'5.7.13',buildId:'new-global',eventsBuildId:'events-a',adminBuildId:'admin-b',resetBuildId:'reset-a'};
 const own=id=>'<meta name="tla-module-build-id" content="'+id+'">';
 for(const [page,meta] of [['index.html','events-a'],['admin.html','admin-b'],['reset-password.html','reset-a']]){
  const r=await make({page,meta,manifest,html:own(meta)});assert.equal(r.navigations.length,0);assert.equal(r.requests.length,1);
 }
 const changed=await make({page:'admin.html',meta:'admin-old',manifest,html:own('admin-b')});assert.equal(changed.navigations.length,1);assert.match(changed.navigations[0],/tla_build=admin-b/);
 const stale=await make({page:'admin.html',meta:'admin-old',manifest,html:own('admin-old')});assert.equal(stale.navigations.length,0);assert.equal(stale.requests.length,2);
 const legacy=await make({page:'index.html',meta:null,manifest,html:own('events-a')});assert.equal(legacy.navigations.length,1);assert.match(legacy.navigations[0],/tla_build=events-a/);
});


test("V5.10.0: timed out release checks are retryable and overlapping probes are deduplicated",async()=>{
 const source=read("events/tla-v494-update.js");
 const navigations=[],requests=[],listeners=new Map(),window={},document={
  readyState:"complete",hidden:false,forms:[],
  body:{classList:{contains:()=>true}},
  querySelector:q=>q.includes("tla-module-build-id")?{content:"admin-old"}:q.includes("tla-build-id")?{content:"legacy"}:q.includes("tla-app-version")?{content:"5.9.1"}:null,
  getElementById:()=>null,addEventListener:()=>{}
 };
 window.setInterval=()=>0;window.addEventListener=(name,cb)=>listeners.set(name,cb);
 const location={pathname:"/portal/events/admin.html",href:"https://fixture.invalid/portal/events/admin.html",replace:url=>navigations.push(url)};
 let manifestFails=true,probeFails=true,resolveProbe,probeStarted;
 const started=new Promise(resolve=>{probeStarted=resolve});
 const fetch=async(url,options)=>{
  assert.ok(options.signal,"Every release request must be bounded");
  requests.push(url);
  if(String(url).includes("version.json")){
   if(manifestFails)throw Error("simulated network timeout");
   return {ok:true,json:async()=>({appVersion:"5.10.0",buildId:"global-new",adminBuildId:"admin-new"})};
  }
  if(probeFails)throw Error("simulated HTML timeout");
  probeStarted();
  await new Promise(resolve=>{resolveProbe=resolve});
  return {ok:true,text:async()=>'<meta name="tla-module-build-id" content="admin-new">'};
 };
 vm.runInNewContext(source,{window,document,location,fetch,URL,sessionStorage:{getItem:()=>null,setItem:()=>{}},setTimeout,clearTimeout,queueMicrotask,AbortSignal});
 await window.TLA_APP_UPDATES.check();
 assert.equal(navigations.length,0);
 manifestFails=false;
 await window.TLA_APP_UPDATES.check();
 assert.equal(navigations.length,0,"Failed HTML proof must never navigate");
 probeFails=false;
 const retry=window.TLA_APP_UPDATES.check();
 await started;
 // Recent successful manifest check causes focus to request the same HTML proof.
 listeners.get("focus")();
 assert.equal(requests.filter(url=>String(url).includes("tla_html_probe")).length,2,"Only one new probe may be in flight");
 resolveProbe();
 await retry;
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(navigations.length,1);
 assert.match(navigations[0],/tla_build=admin-new/);
});
