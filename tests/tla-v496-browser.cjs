"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=source.indexOf("function confirmReleaseV496(");
const last=source.indexOf("// ========================================\n// CRIAR EVENTO",first);
assert.ok(first>0&&last>first);
// Import the real session revision/reset state together with the production loader.
const stateStart=source.indexOf("let adminListRequest=0;");
const stateEnd=source.indexOf("function showLogin(",stateStart);
assert.ok(stateStart>=0&&stateEnd>stateStart&&stateEnd<first,"Production session state must be found");
const production=source.slice(stateStart,stateEnd)+"\n"+source.slice(first,last);
const fixture=[
'<!doctype html><html lang="pt-PT"><head>',
'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
'<link rel="stylesheet" href="'+BASE+'/tla-theme.css">',
'<link rel="stylesheet" href="'+BASE+'/tla-v47.css">',
'<link rel="stylesheet" href="'+BASE+'/tla-v471.css">',
'<link rel="stylesheet" href="'+BASE+'/tla-v49.css">',
'<link rel="stylesheet" href="'+BASE+'/tla-v496-admin.css">',
'<link rel="stylesheet" href="'+BASE+'/tla-v417-notifications.css">',
'<style>body{background:#121027;color:#f6f3ff;font:15px system-ui;margin:0;padding:16px}',
'#admin-panel{max-width:950px;margin:0 auto}',
'.event-card{padding:16px;margin:12px 0;border:1px solid #6c5287;border-radius:12px}</style>',
'</head><body class="admin-page"><main id="admin-panel">',
'<strong id="admin-role">Super Administrador</strong>',
'<details id="v496-notifications-panel" class="panel v47-top-section v496-notifications-panel" hidden>',
'<summary>Notificações <span id="v496-notifications-badge" class="v496-alert-count" hidden></span><span id="v496-notifications-zero" hidden>Sem novidades</span></summary>',
'<div class="v47-section-inner"><div class="v496-notification-tools"><div class="actions">',
'<button id="v496-refresh-notifications" class="secondary">Atualizar</button>',
'<button id="v496-mark-all-read" class="secondary">Marcar todas como lidas</button>',
'<button id="v419-notifications-history" hidden>Histórico</button>',
'<button id="v419-notifications-clear" hidden>Limpar lidas</button></div></div>',
'<p id="v496-notification-status" role="status"></p><div id="v496-notification-list"></div>',
'<button id="v417-notifications-more" class="secondary" hidden>Ver mais</button>',
'</div></details>',
'<details id="accounts-panel" class="panel v47-top-section"><summary>Gestão de Administradores</summary></details>',
'<details id="events-section" class="panel v47-top-section" open>',
'<summary>Gestão de eventos</summary><div class="v47-section-inner">',
'<div id="v497-admin-data-notice" hidden><span id="v497-admin-data-label"></span><button id="v497-admin-data-refresh" type="button">Atualizar gestão</button></div>',
'<p id="events-status"></p><div id="admin-events"></div></div></details>',
'<details id="archive-section" class="panel v47-top-section" open>',
'<summary>Arquivo <span id="archive-count"></span></summary><div class="v47-section-inner">',
'<p id="archive-status"></p><div id="archive-events"></div></div></details>',
'</main></body></html>'
].join("");
function setup(){
 window.$=id=>document.getElementById(id);
 window.shortDateBR=value=>String(value);
 window.refreshPendingSummary=async()=>{};
 window.openRoundEditor=()=>{};
 window.__events=[
  {event_id:"00000000-0000-4000-8000-000000000001",event_name:"Chair Challenge",
   event_slug:"chair-test",event_status:"completed",event_date:"2026-12-09",
   rounds_count:0,registrations_count:0,archived:false},
  {event_id:"00000000-0000-4000-8000-000000000002",event_name:"Evento arquivado",
   event_slug:"old-archive",event_status:"completed",event_date:"2026-12-02",
   rounds_count:0,registrations_count:3,archived:true}
 ];
 window.__notes=[
  {id:"11111111-1111-4111-8111-111111111111",
   event_id:"00000000-0000-4000-8000-000000000001",
   event_name:"Chair Challenge",actor_name:"Maria Admin",
   kind:"event_completed",created_at:"2026-12-06T09:00:00Z",read_at:null},
  {id:"22222222-2222-4222-8222-222222222222",
   event_id:"00000000-0000-4000-8000-000000000002",
   event_name:"Evento arquivado",actor_name:"João Admin",
   kind:"event_archived",created_at:"2026-12-06T10:00:00Z",read_at:null}
 ];
 window.__operations=[];
 window.supabase={
  rpc:async(name,args)=>{
   window.__operations.push(name);
   if(name==="tla_admin_list_events"){
    const rows=window.__events.map(e=>({...e}));
    if(window.__holdList)return new Promise(resolve=>{window.__finishList=()=>resolve({data:rows,error:null});});
    return {data:rows,error:null};
   }
   if(name==="tla_admin_operate"){
    const e=window.__events.find(e=>e.event_id===args.p_event_id);
    if(!e)return {data:null,error:{message:"Evento não encontrado"}};
    e.archived=args.p_operation==="archive";
    return {data:{success:true},error:null};
   }
   if(name==="tla_v44_pending_summary")return {data:window.__pending||[],error:null};
   if(name==="tla_v576_pending_withdrawals")return {data:{items:[],pending_count:0,summaries:[]},error:null};
   if(name==="tla_v496_notifications")return {data:{
    items:window.__notes.map(e=>({...e})),
    unread_count:window.__notes.filter(e=>!e.read_at).length},error:null};
   if(name==="tla_v419_clear_read_notifications"){
    const old=window.__notes.length;
    window.__notes=window.__notes.filter(n=>!n.read_at);
    return {data:{success:true,cleared_events:old-window.__notes.length,cleared_github:0},error:null};
   }
   if(name==="tla_v496_mark_notifications_read"){
    let changed=0;
    for(const n of window.__notes){
     if(n.read_at||(args.p_notification_id&&n.id!==args.p_notification_id))continue;
     n.read_at="2026-12-06T11:00:00Z";changed++;
    }
    return {data:{success:true,marked:changed},error:null};
   }
   return {data:null,error:{message:"Unexpected "+name}};
  }
 };
 window.supabase.functions={invoke:async()=>({data:{
   success:true,items:[],unread_count:0},error:null})};
 window.tlaV4Supabase=window.supabase;
 // V4.20 lifecycle delegates to existing archive operation in this fixture;
 // real production cleanup is separately covered by tla-v420-browser.cjs.
 window.TLA_V420_LIFECYCLE={
  archive:async event=>{
   await window.supabase.rpc("tla_admin_operate",
     {p_event_id:event.event_id,p_operation:"archive"});
   await window.loadAdminEvents();
  },
  recover:async event=>{
   await window.supabase.rpc("tla_admin_operate",
     {p_event_id:event.event_id,p_operation:"unarchive"});
   await window.loadAdminEvents();
  },
  erase:async()=>{},
  renderPending:async()=>{}
 };
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.setContent(fixture,{waitUntil:"domcontentloaded"});
  await page.addScriptTag({url:BASE+"/tla-v415-admin-design.js"});
  await page.addScriptTag({content:"("+setup.toString()+")();\n"+production});
  await page.addScriptTag({url:BASE+"/tla-v497-admin-sync.js"});
  await page.evaluate(async()=>{
    window.TLA_V497_ADMIN_SYNC.start(window.supabase,rows=>loadAdminEvents(rows));
    await loadAdminEvents();
  });
  assert.equal(await page.locator("#admin-events .event-card").count(),0);
  assert.equal(await page.locator("#archive-events .event-card").count(),2);
  assert.equal(await page.locator("#archive-count").textContent(),"(2)");
  assert.match(await page.locator("#archive-events").textContent(),/A validar/);
  await page.screenshot({path:path.join(OUT,"v496-archive-desktop.png"),fullPage:true});
  // Verify the actual production callback, not a separately mocked loader.
  const reads=await page.evaluate(()=>window.__operations.filter(n=>n==="tla_admin_list_events").length);
  await page.evaluate(async()=>{
    window.__events[0].registrations_count=4;
    await window.TLA_V497_ADMIN_SYNC.check();
  });
  assert.equal(await page.evaluate(()=>window.__operations.filter(n=>n==="tla_admin_list_events").length),reads+1,
    "The production synchronization path must use one authorized list RPC");
  assert.match(await page.locator("#archive-events .event-card").first().textContent(),/4 inscrições ativas/);
  // Organizers retain read access to their completed events until Super Admin
  // actually archives them, but cannot access the review/archive section.
  await page.evaluate(async()=>{
    document.getElementById("admin-role").textContent="Administrador";
    document.getElementById("archive-section").hidden=true;
    await loadAdminEvents();
  });
  assert.equal(await page.locator("#admin-events .event-card").count(),1);
  assert.equal(await page.locator("#archive-events .event-card").count(),0);
  await page.evaluate(async()=>{
    document.getElementById("admin-role").textContent="Super Administrador";
    document.getElementById("archive-section").hidden=false;
    await loadAdminEvents();
  });
  page.on("dialog",dialog=>dialog.accept());
  await page.locator("#archive-events .v481-event-toggle").first().click();
  await page.locator("#archive-events").getByRole("button",{name:"Validar e arquivar"}).click();
  await page.waitForFunction(()=>document.querySelectorAll("#admin-events .event-card").length===0
    &&document.querySelectorAll("#archive-events .event-card").length===2);
  await page.evaluate(async()=>{
    document.getElementById("admin-role").textContent="Administrador";
    document.getElementById("archive-section").hidden=true;
    await loadAdminEvents();
  });
  // This event was *already archived* by Super Admin above, so organizers
  // must not regain access. Completed-but-not-archived remains consultable.
  assert.equal(await page.locator("#admin-events .event-card").count(),0);
  assert.equal(await page.locator("#archive-events .event-card").count(),0);
  await page.evaluate(async()=>{
    document.getElementById("admin-role").textContent="Super Administrador";
    document.getElementById("archive-section").hidden=false;
    await loadAdminEvents();
  });
  assert.equal(await page.locator("#archive-events .event-card").count(),2);
  const p1=page.evaluate(()=>confirmReleaseV496("Evento de teste","Grupo 1",3));
  const modal=page.locator(".v496-release-dialog");
  await modal.waitFor({state:"visible"});
  assert.equal(await modal.locator("#v496-release-warning").textContent(),
    "⚠️ Tem certeza de que deseja liberar todas as vagas? Esta ação é permanente e não poderá ser desfeita.");
  assert.match(await modal.locator(".v496-release-context").textContent(),/Grupo 1 · 3 vagas/);
  await page.setViewportSize({width:390,height:844});
  await modal.screenshot({path:path.join(OUT,"v496-release-confirm-mobile.png")});
  await modal.getByRole("button",{name:"Cancelar"}).click();
  assert.equal(await p1,false);
  const p2=page.evaluate(()=>confirmReleaseV496("Evento de teste","Todos os grupos",8));
  await modal.waitFor({state:"visible"});
  assert.equal(await modal.getByRole("button",{name:"Cancelar"})
    .evaluate(n=>document.activeElement===n),true);
  await page.setViewportSize({width:1440,height:900});
  await modal.screenshot({path:path.join(OUT,"v496-release-confirm-desktop.png")});
  await modal.getByRole("button",{name:"Sim, liberar vagas"}).click();
  assert.equal(await p2,true);
  await page.addScriptTag({url:BASE+"/tla-v496-notifications.js"});
  await page.evaluate(()=>window.TLA_V496_NOTIFICATIONS.show(true));
  await page.waitForFunction(()=>document.getElementById("v496-notifications-badge").textContent==="2 novas");
  assert.equal(await page.locator(".v496-notification-item.v496-unread").count(),2);
  await page.locator("#v496-notifications-panel summary").click();
  // Completion notices must open the concluded event in Super Admin's review/archive.
  await page.locator(".v496-notification-item").filter({hasText:"Evento concluído"})
    .getByRole("button",{name:"Ver evento"}).click();
  assert.equal(await page.locator("#archive-section").evaluate(n=>n.open),true);
  assert.equal(await page.locator("#archive-events .event-card").first()
    .getAttribute("data-v481-collapsed"),"false");
  await page.screenshot({path:path.join(OUT,"v496-notifications-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.locator("#v496-notifications-panel").screenshot({
    path:path.join(OUT,"v496-notifications-mobile.png")
  });
  await page.locator("#v496-mark-all-read").click();
  await page.waitForFunction(()=>document.getElementById("v496-notifications-badge").hidden);
  assert.equal(await page.locator(".v496-notification-item.v496-unread").count(),0);
  // Read notices leave the active inbox; history is explicit and clearable.
  assert.equal(await page.locator(".v496-notification-item").count(),0);
  await page.locator("#v419-notifications-history").click();
  assert.equal(await page.locator(".v496-notification-item").count(),2);
  await page.locator("#v419-notifications-clear").click();
  await page.waitForFunction(()=>document.querySelector("#v419-notifications-history").hidden);
  assert.equal(await page.locator(".v496-notification-item").count(),0);
  // Organizer only sees authorized pending work. The pane opens on initial load.
  await page.evaluate(()=>{
    document.getElementById("admin-role").textContent="Administrador";
    window.__pending=[{event_id:"00000000-0000-4000-8000-000000000001",
      event_name:"Chair Challenge",pending_count:2,flagged_count:0}];
    window.TLA_V496_NOTIFICATIONS.show(false);
  });
  await page.waitForFunction(()=>document.getElementById("v496-notifications-badge").textContent==="1 nova");
  assert.equal(await page.locator("#v496-notifications-panel").evaluate(n=>n.open),true);
  assert.equal(await page.locator(".v496-notification-item").count(),1);
  await page.locator("#v496-notifications-panel").screenshot({
    path:path.join(OUT,"v417-organizer-notifications-mobile.png")
  });
  await page.evaluate(()=>{
    window.__pending=[];
    window.TLA_V496_NOTIFICATIONS.show(false);
  });
  await page.waitForFunction(()=>document.getElementById("v496-notifications-badge").hidden);
  assert.equal(await page.locator("#v496-notifications-panel").evaluate(n=>n.open),false);
  // Start a real production load, change the authenticated session while it is
  // pending, and ensure the old response cannot reintroduce previous cards.
  await page.evaluate(()=>{
    document.getElementById("admin-role").textContent="Super Administrador";
    document.getElementById("archive-section").hidden=false;
    resetAdminListSync();
    window.TLA_V497_ADMIN_SYNC.start(window.supabase,rows=>loadAdminEvents(rows));
    window.__holdList=true;window.__pendingList=loadAdminEvents();
  });
  await page.waitForFunction(()=>typeof window.__finishList==="function");
  await page.evaluate(async()=>{
    resetAdminListSync();
    document.getElementById("admin-role").textContent="Administrador";
    document.getElementById("archive-section").hidden=true;
    window.TLA_V497_ADMIN_SYNC.start(window.supabase,rows=>loadAdminEvents(rows));
    window.__holdList=false;window.__events=[];
    await loadAdminEvents();
    window.__finishList();window.__staleResult=await window.__pendingList;
  });
  assert.equal(await page.evaluate(()=>window.__staleResult),false);
  assert.equal(await page.locator("#admin-events .event-card").count(),0);
  assert.equal(await page.locator("#archive-events .event-card").count(),0);
  await page.close();
  console.log("TLA V4.9.6 archive, notifications and modal visual QA PASS; V5.10 real loader single-read and stale-session isolation PASS");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
