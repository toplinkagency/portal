"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const event={event_id:"11111111-1111-4111-8111-111111111111",
 event_slug:"chair-test",event_name:"Chair Challenge"};
const admin=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const dialog=admin.match(/<dialog id="security-dialog"[\s\S]*?<\/dialog>/)[0];
const fixture='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-theme.css">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v419-admin.css">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v420-lifecycle.css">'+
 '<style>body{background:#140f26;color:#f5e9ff;font:14px system-ui;margin:0;padding:16px}'+
 '#admin-panel{max-width:900px;margin:auto}.panel{padding:10px;border:1px solid #55466d}'+
 '</style></head><body class="admin-page"><main id="admin-panel">'+
 '<strong id="admin-role">Super Administrador</strong>'+
 '<section id="archive-section" class="panel">'+
 '<h2>Arquivo</h2><p id="v420-lifecycle-message" role="status" hidden></p>'+
 '<div id="v420-asset-cleanup" role="region" hidden></div>'+
 '</section><details id="security-sessions"><summary>Sessões</summary><div class="security-content"></div></details>'+
 dialog+'</main></body></html>';

function setup(){
 window.__calls=[];
 window.__files={"11111111-1111-4111-8111-111111111111":
  ["11111111-1111-4111-8111-111111111111/banner.webp"]};
 window.__jobs={};
 window.__updates=0;
 window.__promptCalls=0;
 window.__confirmCalls=0;
 window.__typed="SIM";
 window.prompt=()=>{window.__promptCalls++;return window.__typed;};
 window.confirm=()=>{window.__confirmCalls++;return true;};
 window.loadAdminEvents=async()=>{window.__updates++};
 const record=(name,args)=>window.__calls.push({name,args});
 window.TLAChangelog={start(){},stop(){}};
 window.tlaV4Supabase={
  functions:{invoke:async(name,{body})=>{
   record(name,{operation:body.operation,target:body.target});
   return body.password==="fixture-password" && body.operation==="delete_account"
    ? {data:{proof:"verified-test-operation"}}
    : {error:{context:{json:async()=>({error:"Confirmação recusada."})}}};
  }},
  rpc:async(name,args)=>{
   record(name,args);
   if(name==="tla_session_touch")return {data:true};
   const id=args?.p_event_id;
   if(name==="tla_v420_archive_event"||name==="tla_v420_delete_event"){
    window.__jobs[id]=name.includes("delete")?"delete":"archive";
    return {data:{success:true,registrations_deleted:7},error:null};
   }
   if(name==="tla_v420_pending_cleanup")
    return {data:{success:true,complete:false,
     files:window.__files[id]||[],remaining:(window.__files[id]||[]).length},error:null};
   if(name==="tla_v420_finish_cleanup"){
    delete window.__jobs[id];
    return {data:{success:true,complete:true},error:null};
   }
   if(name==="tla_v420_list_cleanup")
    return {data:{success:true,items:Object.entries(window.__jobs).map(([event_id,operation])=>
     ({event_id,event_name:"Chair Challenge",operation,requested_at:"2026-12-07T10:00:00Z"}))},error:null};
   if(name==="tla_v420_unarchive_event")return {data:{success:true},error:null};
   return {data:null,error:{message:"Unexpected "+name}};
  },
  storage:{from:bucket=>({
   remove:async(paths)=>{
    record("storage.remove",{bucket,paths});
    if(window.__failStorage)return {error:{message:"Network failure"}};
    const id=paths[0].split("/")[0];
    window.__files[id]=(window.__files[id]||[]).filter(f=>!paths.includes(f));
    return {data:paths,error:null};
   }
  })}
 };
}
(async()=>{
 for(const [name,type] of Object.entries({chromium,webkit})){
  const browser=await type.launch({headless:true});
  try{
   for(const width of (name==="chromium"?[390,1440]:[390])){
    const page=await browser.newPage({viewport:{width,height:860}});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.setContent(fixture,{waitUntil:"load"});
    await page.evaluate(setup);
    await page.addScriptTag({url:BASE+"/tla-security.js"});
    await page.evaluate(()=>window.TLASecurity.start(window.tlaV4Supabase,"test-admin",true));
    await page.addScriptTag({url:BASE+"/tla-v420-lifecycle.js"});
    await page.evaluate(async e=>{
     window.__failStorage=true;
     await window.TLA_V420_LIFECYCLE.archive(e);
    },event);
    assert.equal(await page.locator("#v420-lifecycle-message").getAttribute("hidden"),null);
    assert.match(await page.locator("#v420-lifecycle-message").textContent(),/pendente/);
    assert.equal(await page.locator("#v420-asset-cleanup").isHidden(),true);
    await page.evaluate(async()=>{
     await window.TLA_V420_LIFECYCLE.renderPending();
    });
    await page.locator("#v420-asset-cleanup").getByRole("button",{name:"Retomar limpeza"}).waitFor();
    assert.equal(await page.locator("#v420-asset-cleanup").isHidden(),false);
    if(name==="chromium"){
     await page.screenshot({path:path.join(OUT,"v420-pending-"+width+".png"),fullPage:true});
    }
    await page.evaluate(()=>window.__failStorage=false);
    await page.locator("#v420-asset-cleanup").getByRole("button",{name:"Retomar limpeza"}).click();
    await page.waitForFunction(()=>document.querySelector("#v420-asset-cleanup").hidden);
    // An archived event's card disappears immediately even when Storage is down.
    await page.evaluate(async e=>{
     const card=document.createElement("article");
     card.className="event-card";
     card.dataset.eventId=e.event_id;
     card.textContent=e.event_name;
     document.getElementById("archive-section").append(card);
     window.__files[e.event_id]=[e.event_id+"/another.webp"];
     window.__failStorage=true;
     window.__deletion=window.TLA_V420_LIFECYCLE.erase({...e,archived:true});
    },event);
    await page.evaluate(()=>window.__deletion);
    assert.equal(await page.locator("#security-dialog").isVisible(),false,"No password for approved event deletion");
    assert.equal(await page.evaluate(()=>window.__calls.some(x=>x.name==="tla-security")),false,"No identity proof requested for event deletion");
    assert.equal(await page.locator('.event-card[data-event-id]').count(),0);
    assert.match(await page.locator("#v420-lifecycle-message").textContent(),/Evento eliminado definitivamente e removido do painel/);
    assert.match(await page.locator("#v420-lifecycle-message").textContent(),/pendente/);
    const confirms=await page.evaluate(()=>({prompts:window.__promptCalls,confirm:window.__confirmCalls}));
    assert.equal(confirms.prompts,1,"only one SIM prompt");
    assert.equal(confirms.confirm,0,"no second confirmation");
    assert.deepEqual(await page.evaluate(()=>window.__calls.findLast(x=>x.name==="tla_v420_delete_event").args),
      {p_event_id:event.event_id,p_confirm_slug:"SIM",p_proof:null});
    // Retry an archived event's orphan files without repeating the DB deletion.
    await page.evaluate(async()=>{
      window.__failStorage=false;
      await window.TLA_V420_LIFECYCLE.renderPending();
    });
    await page.locator("#v420-asset-cleanup").getByRole("button",{name:"Retomar limpeza"}).click();
    await page.waitForFunction(()=>document.querySelector("#v420-asset-cleanup").hidden);
    const calls=await page.evaluate(()=>window.__calls.map(x=>x.name));
    assert.ok(calls.includes("tla_v420_archive_event"));
    assert.ok(calls.includes("tla_v420_delete_event"));
    assert.ok(calls.includes("storage.remove"));
    assert.ok(calls.includes("tla_v420_finish_cleanup"));
    assert.ok(calls.indexOf("tla_v420_delete_event")<calls.lastIndexOf("storage.remove"));
    // Permanent account deletion still prompts for identity and rejects the wrong password.
    await page.evaluate(()=>{window.__accountProof=window.TLASecurity.proof("delete_account","22222222-2222-4222-8222-222222222222","Eliminar conta")});
    const modal=page.getByRole("dialog",{name:"Confirmar identidade"});
    await modal.getByLabel("Palavra-passe atual").fill("incorrect");
    await modal.getByRole("button",{name:"Confirmar e continuar"}).click();
    await modal.getByText("Confirmação recusada.").waitFor();
    await modal.getByLabel("Palavra-passe atual").fill("fixture-password");
    await modal.getByRole("button",{name:"Confirmar e continuar"}).click();
    assert.equal(await page.evaluate(()=>window.__accountProof),"verified-test-operation");
    // Invalid text never invokes the irreversible RPC.
    await page.evaluate(()=>window.__typed="NAO");
    const callsBefore=await page.evaluate(()=>window.__calls.length);
    await page.evaluate(async e=>window.TLA_V420_LIFECYCLE.erase(e),event);
    assert.equal(await page.evaluate(()=>window.__calls.length),callsBefore);
    await page.evaluate(()=>document.getElementById("admin-role").textContent="Administrador");
    const countBefore=await page.evaluate(()=>window.__calls.length);
    await page.evaluate(async e=>window.TLA_V420_LIFECYCLE.erase(e),event);
    assert.equal(await page.evaluate(()=>window.__calls.length),countBefore);
    assert.ok(await page.evaluate(()=>window.__updates)>=2);
    assert.deepEqual(errors,[]);
    await page.close();
   }
  }finally{await browser.close();}
 }
 console.log("TLA V4.21 archived deletion, single SIM confirmation and Storage retry Chromium+WebKit QA PASS");
})().catch(err=>{console.error(err);process.exitCode=1;});
