"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const styles=["tla-theme.css","tla-v45-premium.css","tla-v47.css",
 "tla-v471.css","tla-v49.css","tla-v495-select.css",
 "tla-v496-admin.css","tla-v497-admin.css","tla-event-management.css"]
 .map(name=>'<link rel="stylesheet" href="'+BASE+'/'+name+'">').join("");
const standard='<meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
 '<style>body{background:#121027;color:#f6f3ff;font:14px system-ui;margin:0;padding:12px}'+
 '#admin-panel{max-width:1180px;margin:0 auto}.event-card{padding:10px;border:1px solid #55436c;border-radius:12px}</style>';
const ID="00000000-0000-4000-8000-000000000001";
const waitHtml='<!doctype html><html lang="pt-PT"><head>'+standard+
 '</head><body class="admin-page"><main id="admin-panel"><div id="admin-events">'+
 '<article class="event-card" data-event-id="'+ID+'">'+
 '<h3>09.12 CHAIR CHALLENGE TLA</h3>'+
 '<button class="secondary v481-participants-button">Ver participantes</button>'+
 '</article></div></main></body></html>';
const partHtml='<!doctype html><html lang="pt-PT"><head>'+standard+
 '</head><body class="admin-page"><main id="admin-panel">'+
 '<h1>Participantes (12)</h1><section id="participants-area"></section></main></body></html>';
const adminSource=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=adminSource.indexOf("function addParticipantTools(");
const last=adminSource.indexOf("// V4.4",first);
assert.ok(first>0&&last>first);
const toolsSource=adminSource.slice(first,last);
async function loadCommon(page){
 await page.addScriptTag({url:BASE+'/tla-admin-confirm.js'});
 await page.addScriptTag({url:BASE+'/tla-sponsor-options.js'});
 await page.evaluate(()=>{
  window.__csv="";
  window.__copied="";
  window.TLA_V471_EXPORT={
   formatTime:()=> "19:00 BRT",
   waitlistCsv:()=> "CSV ESPERA",
   participantsCsv:()=> "CSV PARTICIPANTES",
   formatWaitlist:()=> "LISTA ESPERA",
   formatParticipants:()=> "LISTA PARTICIPANTES",
   downloadCsv:content=>{window.__csv=content;},
   copyText:async content=>{window.__copied=content;}
  };
  window.__wait=Array.from({length:16},(_,i)=>({
   id:"row-"+i,queue_rank:i+1,
   name:i===0?"Participante com nome particularmente extenso e emojis 🎉🔗": "Participante "+(i+1),
   declared_category:i%3===0?"tla":i%3===1?"sponsor":"public",
   position:i+2,poppo_id:"7000"+i,preferred_group:(i%20)+1,
   preferred_time:"2026-12-09T22:00:00Z",
   created_at:"2026-12-05T18:00:00Z",flagged:i===0
  }));
  window.__wait[1]={...window.__wait[1],sponsor_id:"partner-one",sponsor_name:"STARK",whatsapp:"+351910000000"};
  window.__slots=Array.from({length:20},(_,i)=>({
   round_id:"round-"+(i+1),round_number:i+1,
   start_time:"2026-12-09T22:00:00Z",
   category:i%3===0?"tla":i%3===1?"sponsor":"public",available:i+1
  }));
  window.__waitEnabled=true;
  window.__rpcCalls=[];
  window.tlaV4Supabase={rpc:async(name,params)=>{
   window.__rpcCalls.push({name,params});
   if(name==="tla_v47_waitlist_settings")return {data:{enabled:window.__waitEnabled,
     waiting_count:window.__wait.length},error:null};
   if(name==="tla_v471_list_waitlist")return {data:[...window.__wait],error:null};
   if(name==="tla_v471_admin_available_slots")return {data:[...window.__slots],error:null};
   if(name==="tla_admin_get_rounds")return {data:[],error:null};
   if(name==="tla_v471_admin_promote_waitlist")return {data:{success:true},error:null};
   if(name==="tla_v47_remove_waitlist")return {data:{success:true},error:null};
   return {data:null,error:{message:"Unexpected "+name}};
  }};
 });
 await page.addScriptTag({url:BASE+"/tla-v495-select.js"});
}
async function checkOverflow(page,label,width){
 await page.setViewportSize({width,height:844});
 const result=await page.evaluate(()=>({
  viewport:document.documentElement.clientWidth,
  scroll:document.documentElement.scrollWidth
 }));
 assert.ok(result.scroll<=result.viewport+3,label+" overflow "+width+" "+JSON.stringify(result));
}
async function waitlistTest(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.setContent(waitHtml,{waitUntil:"domcontentloaded"});
 await loadCommon(page);
 await page.addScriptTag({url:BASE+"/tla-v47-admin.js"});
 const summary=page.locator(".v497-waitlist-admin summary");
 await summary.waitFor({state:"visible"});
 await summary.click();
 await page.locator(".v497-wait-entry").first().waitFor({state:"visible"});
 assert.equal(await page.locator(".v497-wait-entry").count(),16);
 assert.match(await summary.textContent(),/Lista de espera \(16\)/);
 assert.match(await summary.textContent(),/Ativa/);
 assert.equal(await page.locator(".v497-wait-actions select").first().inputValue(),"");
 assert.equal(await page.locator(".v497-wait-entry").first().getByRole("button",
  {name:"Atribuir vaga"}).isDisabled(),true);
 assert.match(await page.locator(".v497-wait-entry").first().textContent(),/Ordem original #2/);
 for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
  await checkOverflow(page,"waitlist",width);
  if([320,390,1440].includes(width))await page.screenshot({
   path:path.join(OUT,"v497-waitlist-"+width+".png"),fullPage:true
  });
 }
 await page.setViewportSize({width:1440,height:900});
 const layout=await page.locator(".v497-waitlist-admin").evaluate(n=>{
   const outer=n.getBoundingClientRect();
   const entries=n.querySelector(".v47-waitlist-entries").getBoundingClientRect();
   const header=n.querySelector(".v497-wait-header").getBoundingClientRect();
   return {outerLeft:outer.left,entriesLeft:entries.left,
     headerLeft:header.left,entriesWidth:entries.width,outerWidth:outer.width};
 });
 assert.ok(Math.abs(layout.entriesLeft-layout.outerLeft)<16,
   "Desktop waitlist wasted a left-hand grid column: "+JSON.stringify(layout));
 assert.ok(Math.abs(layout.entriesWidth-
   (layout.outerWidth-2*(layout.entriesLeft-layout.outerLeft)))<3,
   "Desktop waitlist did not use the available inner width: "+JSON.stringify(layout));
 const filter=page.getByRole("combobox",{name:"Filtrar a lista de espera por patrocinador"});
 await filter.selectOption("partner-one");assert.equal(await page.locator(".v497-wait-entry:visible").count(),1);
 assert.equal(await page.locator(".v497-wait-contact").getAttribute("href"),"https://wa.me/351910000000");
 const contact=page.getByRole("link",{name:"Contactar Participante 2 pelo WhatsApp"});
 assert.equal(await contact.innerText(),"");
 assert.equal(await contact.locator("svg").isVisible(),true);
 const buttonBox=await contact.boundingBox();
 assert.ok(buttonBox.width>=44 && buttonBox.height>=44);
 await filter.selectOption("");assert.equal(await page.locator(".v497-wait-contact").count(),1);
 const waitHeight=await page.locator(".v497-wait-entry").first()
   .evaluate(n=>n.getBoundingClientRect().height);
 assert.ok(waitHeight<138,"Desktop waitlist card still too tall: "+waitHeight);
 await page.setViewportSize({width:390,height:844});
 const picker=page.locator(".v497-wait-entry").first().locator(".tla-picker-trigger");
 await picker.waitFor({state:"visible"});
 await picker.click();
 const dialog=page.locator(".tla-choice-dialog");
 await dialog.waitFor({state:"visible"});
 await dialog.locator('[role="option"]').filter({hasText:"Grupo 1"}).first().click();
 await page.waitForFunction(()=>!document.querySelector(".v497-wait-entry .v471-assign-button").disabled);
 await page.locator(".v471-export-csv").click();
 assert.equal(await page.evaluate(()=>window.__csv),"CSV ESPERA");
 await page.locator(".v471-whatsapp").click();
 assert.equal(await page.evaluate(()=>window.__copied),"LISTA ESPERA");
 await page.locator(".v497-wait-remove").first().click();
 await page.getByRole("dialog").getByRole("button",{name:"Não",exact:true}).click();
 assert.equal(await page.evaluate(()=>window.__rpcCalls.filter(x=>x.name==="tla_v47_remove_waitlist").length),0);
 await page.evaluate(()=>{window.__slots=[];window.__waitEnabled=false;});
 await summary.click();
 await summary.click();
 await page.waitForFunction(()=>document.querySelector(".v497-wait-activity")?.textContent==="Inativa");
 await page.waitForFunction(()=>document.querySelector(".v497-wait-actions select")?.disabled===true);
 await page.evaluate(()=>{window.__wait=[];});
 await summary.click();await summary.click();
 await page.waitForFunction(()=>document.querySelector(".v497-waitlist-admin summary")?.textContent.includes("(0)"));
 assert.equal(await page.locator(".v497-wait-entry").count(),0);
 await page.close();
 console.log("V4.9.7 waitlist widths 320–1920, selector, empty/inactive, copy, CSV, confirmation PASS");
}
async function participantTest(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.setContent(partHtml,{waitUntil:"domcontentloaded"});
 await loadCommon(page);
 await page.addScriptTag({url:BASE+"/tla-v471-participant-actions.js"});
 await page.addScriptTag({url:BASE+"/tla-v497-admin-ui.js"});
 await page.addScriptTag({content:toolsSource});
 await page.evaluate(()=>{
  window.__rows=Array.from({length:12},(_,i)=>({
   registration_id:"reg-"+i,event_id:"00000000-0000-4000-8000-000000000001",
   participant_name:i===0?"Nome longo completo com acentos João da Silva 🔗TLA":
      "Participante "+(i+1),
   poppo_id:"7000000"+i,category:i%3===0?"public":i%3===1?"tla":"sponsor",
   status:i%4===0?"pending":"confirmed",round_number:i+1,
   round_start_time:"2026-12-09T22:00:00Z",
   position:i+1,
   current_public_fee_coins:i%3===0?20000:null,
   payment_status:i%2===0?"paid":"pending"
  }));
  const area=document.getElementById("participants-area");
  const saved={search:"",category:"all",status:"all",group:"all"};
  window.__saved=saved;
  for(const entry of window.__rows){
   const item=document.createElement("article");
   item.className="round-row v45-participant";
   const h4=document.createElement("h4");h4.textContent=entry.participant_name;
   const category=document.createElement("span");category.className="v45-participant-category";
   category.textContent=entry.category;
   const details=document.createElement("p");details.textContent="Poppo ID "+entry.poppo_id;
   const status=document.createElement("p");status.className="v45-status";
   status.textContent=entry.status;
   item.append(h4,category,details,status);
   if(entry.category==="public"){
    const payment=document.createElement("div");payment.className="v472-payment-control";
    const select=document.createElement("select");
    select.setAttribute("aria-label","Pagamento "+entry.participant_name);
    select.add(new Option("🔴 PENDENTE","pending"));
    select.add(new Option("🟢 PAGO","paid"));
    select.value=entry.payment_status;
    payment.append(select);item.append(payment);
   }
   if(entry.status==="pending"&&entry.category!=="public"){
    const approvals=document.createElement("div");approvals.className="actions";
    for(const text of ["Aprovar","Rejeitar"]){
     const button=document.createElement("button");button.textContent=text;
     approvals.append(button);
    }
    item.append(approvals);
   }
   window.TLA_V471_PARTICIPANTS.mount(item,entry,window.tlaV4Supabase,
     async()=>{},()=>{},entry.event_id);
   window.TLA_V497_PARTICIPANTS.decorateItem(item,entry);
   area.append(item);
  }
  window.addParticipantTools(area,window.__rows,"v497-test",async()=>{},"Teste QA",saved);
  window.TLA_V497_PARTICIPANTS.decorateTable(area);
 });
 assert.equal(await page.locator(".v497-participant-row").count(),12);
 assert.equal(await page.locator('[role="columnheader"]').count(),7);
 assert.equal(await page.locator(".v497-payment-cell select").count(),4);
 assert.ok(await page.locator(".v497-approval button").count()>0);
 const menu=page.locator(".v497-more-trigger").first();
 await menu.click();
 assert.equal(await page.locator(".v497-action-popup [role=menuitem]").count(),3);
 await page.keyboard.press("Escape");
 assert.equal(await page.locator(".v497-action-popup").count(),0);
 const search=page.locator(".v497-participant-toolbar input[type=search]");
 await search.fill("Participante 2");
 assert.match(await page.locator(".participant-count").textContent(),/1 de 12 participantes/);
 assert.equal(await page.evaluate(()=>window.__saved.search),"Participante 2");
 await search.fill("");
 for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
  await checkOverflow(page,"participants",width);
  if([320,390,1440].includes(width))await page.screenshot({
   path:path.join(OUT,"v497-participants-"+width+".png"),fullPage:true
  });
 }
 await page.setViewportSize({width:1440,height:900});
 const participantHeight=await page.locator(".v497-participant-row").first()
   .evaluate(n=>n.getBoundingClientRect().height);
 assert.ok(participantHeight<140,
   "Desktop participant row still too tall: "+participantHeight);
 await page.setViewportSize({width:390,height:844});
 const filter=page.locator(".v497-filter-toggle");
 assert.equal(await filter.isVisible(),true);
 await filter.click();
 assert.equal(await filter.getAttribute("aria-expanded"),"true");
 const category=page.locator(".v497-filter-grid select").first();
 await category.selectOption("tla");
 assert.match(await page.locator(".participant-count").textContent(),/4 de 12 participantes/);
 assert.equal(await page.evaluate(()=>window.__saved.category),"tla");
 await page.locator(".v497-clear-filters").click();
 assert.equal(await page.evaluate(()=>window.__saved.category),"all");
 await page.locator(".v497-toolbar-actions button").nth(1).click();
 assert.equal(await page.evaluate(()=>window.__csv),"CSV PARTICIPANTES");
 await page.locator(".v497-toolbar-actions button").nth(2).click();
 assert.equal(await page.evaluate(()=>window.__copied),"LISTA PARTICIPANTES");
 await page.close();
 console.log("V4.9.7 participant table/cards 320–1920, menus, filters, payment and exports PASS");
}
async function adminSyncTest(browser){
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const html='<!doctype html><html lang="pt-PT"><head>'+standard+
 '</head><body class="admin-page"><main id="admin-panel">'+
 '<strong id="admin-role">Super Administrador</strong>'+
 '<div id="v497-admin-data-notice" class="v497-admin-data-notice" role="status" hidden>'+
 '<span id="v497-admin-data-label">Existem alterações nos eventos.</span>'+
 '<button id="v497-admin-data-refresh" class="secondary">Atualizar gestão</button></div>'+
 '<div id="admin-events"><article class="event-card" data-v481-collapsed="true"></article></div>'+
 '<div id="archive-events"></div></main></body></html>';
 await page.setContent(html,{waitUntil:"domcontentloaded"});
 await page.evaluate(()=>{
  window.__events=[{event_id:"event-1",event_status:"open",registrations_count:0,
   rounds_count:2,archived:false,event_name:"Demo",event_date:"2026-12-09"}];
  window.__refreshCount=0;window.__dirty=false;window.__reads=0;window.__applied=[];
  window.TLA_APP_UPDATES={isDirty:()=>window.__dirty};
  window.tlaV4Supabase={rpc:async name=>{
   if(name!=="tla_admin_list_events")return {data:null,error:{message:"Wrong RPC"}};
   window.__reads++;
   if(window.__hold){const rows=structuredClone(window.__events);return new Promise(resolve=>{window.__finish=()=>resolve({data:rows,error:null});});}
   return {data:window.__events,error:null};
  }};
  window.__load=async rows=>{
   const token=window.TLA_V497_ADMIN_SYNC.begin();
   try{
    const data=Array.isArray(rows)?rows:(await window.tlaV4Supabase.rpc("tla_admin_list_events")).data;
    window.__refreshCount++;window.__applied.push(data[0].registrations_count);
    window.TLA_V497_ADMIN_SYNC.snapshot(data);return true;
   }finally{window.TLA_V497_ADMIN_SYNC.end(token);}
  };
 });
 await page.addScriptTag({url:BASE+"/tla-v497-admin-sync.js"});
 await page.evaluate(()=>{window.TLA_V497_ADMIN_SYNC.start(window.tlaV4Supabase,window.__load);window.TLA_V497_ADMIN_SYNC.snapshot(window.__events);});
 await page.evaluate(async()=>{
  window.__events=[{...window.__events[0],registrations_count:3}];
  await window.TLA_V497_ADMIN_SYNC.check();
 });
 assert.equal(await page.evaluate(()=>window.__refreshCount),1);
 assert.equal(await page.evaluate(()=>window.__reads),1,"Background sync must reuse the authorized list response");
 assert.deepEqual(await page.evaluate(()=>window.__applied),[3]);
 await page.evaluate(async()=>{
  window.__events=[{...window.__events[0],registrations_count:4}];
  document.querySelector(".event-card").dataset.v481Collapsed="false";
  await window.TLA_V497_ADMIN_SYNC.check();
 });
 assert.equal(await page.evaluate(()=>window.__refreshCount),1);
 assert.equal(await page.locator("#v497-admin-data-notice").isVisible(),true);
 await page.screenshot({path:path.join(OUT,"v497-admin-sync-mobile.png")});
 page.once("dialog",dialog=>dialog.dismiss());
 await page.locator("#v497-admin-data-refresh").click();
 assert.equal(await page.evaluate(()=>window.__refreshCount),1);
 page.once("dialog",dialog=>dialog.accept());
 await page.locator("#v497-admin-data-refresh").click();
 await page.waitForFunction(()=>window.__refreshCount===2);
 assert.equal(await page.evaluate(()=>window.__reads),3,"Manual confirmation obtains a new authorized read");
 assert.deepEqual(await page.evaluate(()=>window.__applied),[3,4]);
 await page.evaluate(async()=>{
  document.querySelector(".event-card").dataset.v481Collapsed="true";
  window.__dirty=true;
  window.__events=[{...window.__events[0],registrations_count:6}];
  await window.TLA_V497_ADMIN_SYNC.check();
 });
 assert.equal(await page.evaluate(()=>window.__refreshCount),2);
 assert.equal(await page.locator("#v497-admin-data-notice").isVisible(),true);
 await page.evaluate(()=>{
  window.__dirty=false;window.__hold=true;
  window.__pending=window.TLA_V497_ADMIN_SYNC.check();
 });
 await page.waitForFunction(()=>typeof window.__finish==="function");
 await page.evaluate(async()=>{
  window.TLA_V497_ADMIN_SYNC.stop();
  window.__events=[{...window.__events[0],registrations_count:10}];
  window.TLA_V497_ADMIN_SYNC.start(window.tlaV4Supabase,window.__load);
  window.TLA_V497_ADMIN_SYNC.snapshot(window.__events);
  window.__finish();await window.__pending;
 });
 assert.equal(await page.evaluate(()=>window.__refreshCount),2,"Late response from a previous session must not render");
 assert.equal(await page.locator("#v497-admin-data-notice").isVisible(),false);
 await page.evaluate(()=>{
  window.__events=[{...window.__events[0],registrations_count:7}];
  delete window.__finish;window.__pending=window.TLA_V497_ADMIN_SYNC.check();
 });
 await page.waitForFunction(()=>typeof window.__finish==="function");
 await page.evaluate(async()=>{
  const token=window.TLA_V497_ADMIN_SYNC.begin();
  window.__events=[{...window.__events[0],registrations_count:11}];
  window.TLA_V497_ADMIN_SYNC.snapshot(window.__events);
  window.TLA_V497_ADMIN_SYNC.end(token);
  window.__finish();await window.__pending;
 });
 assert.equal(await page.evaluate(()=>window.__refreshCount),2,"Late background response cannot replace a newer list");
 await page.close();
 console.log("V5.10 admin safe single-read auto refresh, open cards, dirty forms, manual confirm and session isolation PASS");
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{await waitlistTest(browser);await participantTest(browser);await adminSyncTest(browser);}
 finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
