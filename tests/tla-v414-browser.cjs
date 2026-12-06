"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,webkit,firefox}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const isoDays=delta=>new Date(Date.now()+delta*86400000).toISOString().slice(0,10);
const stamp=delta=>new Date(Date.now()+delta*86400000).toISOString();
const ID=index=>("00000000-0000-4000-8000-"+String(index).padStart(12,"0"));
const events=[
 {event_id:ID(1),event_name:"Zeta (primeiro)",event_status:"open",event_date:isoDays(6),rounds_count:1,archived:false},
 {event_id:ID(2),event_name:"Alfa (segundo)",event_status:"paused",event_date:isoDays(14),rounds_count:1,archived:false},
 {event_id:ID(3),event_name:"Beta (concluído)",event_status:"completed",event_date:isoDays(-4),rounds_count:1,archived:false},
 {event_id:ID(4),event_name:"Água (mesma data)",event_status:"open",event_date:isoDays(6),rounds_count:1,archived:false},
 {event_id:ID(5),event_name:"Arq (arquivo)",event_status:"closed",event_date:isoDays(20),rounds_count:1,archived:true},
];
const metadata=events.map((e,i)=>({
 event_id:e.event_id,created_at:stamp(i-10),event_date:e.event_date,
 effective_start:stamp([6,14,-4,6,20][i]),
 upcoming_start:e.event_status==="completed"?null:stamp([6,14,-4,6,20][i]),
 timezone:"America/Sao_Paulo"
}));
const styles=["tla-v498-layout.css","tla-v410-admin-layout.css","tla-v414-ux.css"]
 .map(p=>'<link rel="stylesheet" href="'+BASE+'/'+p+'">').join("");
const fixture='<!doctype html><html lang="pt-PT"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+
 styles+'<style>body{background:#121027;color:#f5eefe;font:14px system-ui;margin:0}'+
 '#admin-panel{max-width:1180px;padding:12px;margin:0 auto}'+
 '.event-card{padding:10px;border:1px solid #55436c;border-radius:12px;margin-bottom:7px}'+
 'button{cursor:pointer}[hidden]{display:none!important}</style></head>'+
 '<body class="admin-page"><main id="admin-panel">'+
 '<span id="admin-role">Super Administrador</span>'+
 '<details id="events-section" open><summary>Gestão de eventos</summary>'+
 '<button id="reload-events">Atualizar</button><p id="events-status"></p>'+
 '<div id="admin-events"></div></details></main></body></html>';
async function run(browserType,name){
 const browser=await browserType.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(9000);
  await page.route(BASE+"/v414-admin-fixture",route=>route.fulfill({
    status:200,contentType:"text/html; charset=utf-8",body:fixture
  }));
  await page.goto(BASE+"/v414-admin-fixture",{waitUntil:"domcontentloaded"});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.evaluate(({events,metadata})=>{
    const saved=new Map();
    window.__storedViews=saved;
    window.tlaV4Supabase={
      async rpc(fn){
        if(fn==="tla_admin_event_sort_metadata")return {data:metadata,error:null};
        return {data:[],error:null};
      },
      from(name){
        if(name!=="tla_admin_event_view_prefs")throw new Error("Unexpected table access");
        return {
          select(){return {eq(_,id){return {
            async maybeSingle(){return {data:saved.get(id)||null,error:null}}
          }}}},
          upsert(row){return {select(){return {
            async single(){saved.set(row.user_id,{sort_key:row.sort_key,status_filter:row.status_filter});
              return {data:saved.get(row.user_id),error:null};}
          }}}},
          delete(){return {async eq(_,id){saved.delete(id);return {error:null}}}}
        };
      },
      auth:{getUser:async()=>({data:{user:null},error:null})}
    };
    const container=document.getElementById("admin-events");
    function make(event){
      const card=document.createElement("article");
      card.className="event-card";card.dataset.eventId=event.event_id;card.dataset.v481Collapsed="true";
      const head=document.createElement("h3");head.textContent=event.event_name;
      const meta=document.createElement("p");meta.textContent="Estado: "+({
        open:"Aberto",paused:"Pausado",completed:"Concluído",closed:"Fechado"
      }[event.event_status]);
      const stats=document.createElement("p");stats.textContent="Grupos: 1";
      card.append(head,meta,stats);return card;
    }
    for(const event of events.filter(e=>!e.archived))container.append(make(event));
  },{events,metadata});
  for(const nameFile of ["tla-v498-layout.js","tla-v410-admin-layout.js","tla-v414-admin-views.js"]){
    await page.addScriptTag({url:BASE+"/"+nameFile});
  }
  await page.evaluate(data=>window.TLA_V414_ADMIN_VIEWS.snapshot(data),events);
  await page.evaluate(()=>window.TLA_V414_ADMIN_VIEWS.initialize("admin-A"));
  await page.waitForFunction(()=>document.querySelector("#v414-view-save")?.disabled===false);
  assert.equal(await page.locator("#v414-event-sort").inputValue(),"upcoming");
  assert.match(await page.locator("#v414-event-result-count").textContent(),/3 de 4 eventos/);
  const titles=()=>page.locator("#admin-events .event-card:visible h3").allTextContents();
  assert.deepEqual(await titles(),["Água (mesma data)","Zeta (primeiro)","Alfa (segundo)"]);
  await page.locator("#v414-event-sort").selectOption("name_desc",{force:true});
  assert.deepEqual(await titles(),["Zeta (primeiro)","Beta (concluído)","Alfa (segundo)","Água (mesma data)"]);
  await page.locator("#v498-event-status").selectOption("Aberto",{force:true});
  assert.deepEqual(await titles(),["Zeta (primeiro)","Água (mesma data)"]);
  await page.locator("#v498-event-search").fill("Água");
  assert.deepEqual(await titles(),["Água (mesma data)"]);
  assert.match(await page.locator("#v414-event-result-count").textContent(),/1 de 4 eventos/);
  assert.match(await page.locator("#v414-view-dirty").textContent(),/não guardadas/);
  await page.locator("#v414-view-save").click();
  await page.waitForFunction(()=>document.querySelector("#v414-view-feedback")?.textContent==="Preferências guardadas.");
  assert.equal(await page.evaluate(()=>window.__storedViews.get("admin-A").sort_key),"name_desc");
  assert.equal(await page.evaluate(()=>window.__storedViews.get("admin-A").status_filter),"open");
  await page.evaluate(()=>window.TLA_V414_ADMIN_VIEWS.clearSession());
  await page.evaluate(()=>window.TLA_V414_ADMIN_VIEWS.initialize("admin-B"));
  await page.waitForFunction(()=>document.querySelector("#v414-view-save")?.disabled===false);
  assert.equal(await page.locator("#v414-event-sort").inputValue(),"upcoming");
  await page.evaluate(()=>window.TLA_V414_ADMIN_VIEWS.initialize("admin-A"));
  await page.waitForFunction(()=>document.querySelector("#v414-event-sort")?.value==="name_desc");
  assert.equal(await page.locator("#v498-event-status").inputValue(),"Aberto");
  assert.equal(await page.locator("#v498-event-search").inputValue(),"");
  // Simulate the real showAdmin -> loadAdminEvents flow after signing back in.
  await page.evaluate(data=>window.TLA_V414_ADMIN_VIEWS.snapshot(data),events);
  await page.waitForFunction(()=>document.querySelector("#v414-event-result-count")?.textContent==="2 de 4 eventos");
  assert.deepEqual(await titles(),["Zeta (primeiro)","Água (mesma data)"]);
  if(name==="chromium"){
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:900});
      await page.locator("#events-section").screenshot({
        path:path.join(OUT,"v414-admin-views-"+width+".png"),animations:"disabled"
      });
    }
  }
  await page.locator("#v414-view-reset").click();
  await page.waitForFunction(()=>document.querySelector("#v414-view-feedback")?.textContent==="Vista padrão restaurada.");
  assert.equal(await page.locator("#v414-event-sort").inputValue(),"upcoming");
  assert.equal(await page.evaluate(()=>window.__storedViews.has("admin-A")),false);
  for(const width of [320,375,390,430,768,1440,1920]){
    await page.setViewportSize({width,height:900});
    const dim=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
    }));
    assert.ok(dim.scroll<=dim.viewport+3,name+" overflow "+width+" "+JSON.stringify(dim));
  }
  assert.deepEqual(errors,[]);
  console.log("V4.14 admin preferences "+name+" functional/mobile QA PASS");
 }finally{await browser.close();}
}
(async()=>{
 for(const [browser,name] of [[chromium,"chromium"],[firefox,"firefox"],[webkit,"webkit"]])
   await run(browser,name);
})().catch(err=>{console.error(err);process.exitCode=1;});
