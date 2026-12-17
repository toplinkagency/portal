"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const { chromium,firefox,webkit }=require("playwright");
const root=process.env.TLA_BEFORE_ROOT || path.join(__dirname,"../events");
const before=!!process.env.TLA_BEFORE_ROOT;
const out=path.resolve(__dirname,"../test-results");
const eventId="50000000-0000-4000-8000-000000000057";
const rounds=[{id:eventId,number:4,status:"open",capacity:3,start_time:"2026-12-09T22:00:00Z",categories:[
 {category:"sponsor",total:2,available:2,registration_open:true,is_open:true},{category:"public",total:1,available:1,registration_open:true,is_open:true}],
 sponsor_breakdown:["STARK","777"].map((name,i)=>({category:"sponsor",sponsor_name:name,sponsor_id:"60000000-0000-4000-8000-00000000000"+i,total:1,available:1,registration_open:true}))}];
const event={id:eventId,slug:"chair",name:"Chair Challenge",host_name:"Host QA",status:"open",sponsor_mode:"multiple",rules:"Respeitar o regulamento.",registration_enabled:true,waitlist_enabled:true,waitlist_count:4,event_date:"2026-12-09",timezone:"America/Sao_Paulo",rounds,whatsapp_url:"https://chat.whatsapp.com/EventGroupQA"};
async function assets(route){
 const pathname=new URL(route.request().url()).pathname;
 try {return await route.fulfill({path:path.join(root,path.basename(pathname)||"index.html")});}
 catch {return route.abort();}
}
async function sizeCheck(page){
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Overflow at "+page.viewportSize().width);
}
async function screenshot(page,name){
 await page.screenshot({path:path.join(out,"v54-"+(before?"before":"after")+"-"+name+".png"),animations:"disabled"});
}
async function publicFlow(browser,name,width,kind,{mute=false,failure=0,blocked=false,tla=false,contact=false,requirement=false,stale=false,exempt=false}={}){
 const page=await browser.newPage({viewport:{width,height:width<600?840:900},reducedMotion:"reduce",locale:"pt-BR",timezoneId:"Europe/Lisbon"});
 try{
 let posts=0,reply; const responseGate=new Promise(resolve=>{reply=resolve;});
 const errors=[];page.on("pageerror",err=>errors.push(err.message));
 await page.route("https://portal.test/**",assets);
 await page.route("https://**.supabase.co/**",async route=>{
   const u=route.request().url(),headers={"access-control-allow-origin":"*","access-control-allow-headers":"content-type, apikey","access-control-allow-methods":"GET, POST, OPTIONS"};
   if(route.request().method()==="OPTIONS")return route.fulfill({headers,status:204});
   if(new URL(u).pathname==="/rest/v1/rpc/tla_operational_public_status")return route.fulfill({headers,json:{mode:"online"}});
   if(u.includes("/tla-public-event")){
     const snapshot={...event,host_name:posts?"Host QA atualizado":event.host_name};
     if(requirement||exempt)snapshot.participation_requirement={id:"80000000-0000-4000-8000-000000000057",audience:["sponsor"],body:"**Requisito do evento**\n\n• Nível de riqueza 10 ou superior.\n• Ou nível de transmissão 6 ou superior."};
     if(tla)snapshot.rounds=rounds.map(r=>({...r,capacity:4,categories:[...r.categories,{category:"tla",available:1,total:1,registration_open:true}]}));
     return route.fulfill({headers,json:snapshot});
   }
   if(u.includes("/super-task")){
     posts++;
     if(requirement){
       const body=route.request().postDataJSON();
       assert.equal(body.requirement_version,stale&&posts>1?"80000000-0000-4000-8000-000000000058":"80000000-0000-4000-8000-000000000057");
       assert.equal(body.requirement_confirmed,true);
     }
     if(stale && posts===1)return route.fulfill({headers,status:409,json:{code:"REQUIREMENT_CHANGED",error:"Requisito atualizado",requirement:{id:"80000000-0000-4000-8000-000000000058",audience:["sponsor"],body:"Nova condição de participação."}}});
     await responseGate;
     const result={success:true,status:kind,position:failure===201?null:5,waiting_count:5};
     return route.fulfill({headers,status:failure||201,json:failure>=400?{success:false,error:"Poppo ID"}:result});
   }
   return route.fulfill({headers,json:[]});
 });
 await page.addInitScript(({blocked})=>{
   window.turnstile={render:(_,cfg)=>{setTimeout(()=>cfg.callback("qa-proof"),0);return "widget";},remove(){},reset(){},getResponse:()=>"qa-proof"};
   window.qaNotes=0;
   if(blocked)window.AudioContext=class{constructor(){throw Error("Unavailable");}};
   else {
     const Audio=window.AudioContext||window.webkitAudioContext;
     if(Audio)window.AudioContext=class extends Audio{
       createOscillator(){window.qaNotes++;return super.createOscillator();}
     };
   }
 },{blocked});
 await page.goto("https://portal.test/index.html?slug=chair");
 const waiting=kind==="waiting";
 if(waiting){
   await page.locator("#v47-waitlist-details summary").click();
   await page.locator("#v47-waitlist-name").fill("Participante QA");
   await page.locator("#v47-waitlist-poppo").fill("9876001");
   await page.locator("#v47-waitlist-category").selectOption(rounds[0].sponsor_breakdown[0].sponsor_id);
   if(contact){
     await page.locator("#waitlist-whatsapp").fill("11999999999");
     await page.getByRole("checkbox",{name:/Autorizo/}).check();
   }
   await page.locator("#v47-waitlist-consent").check();
 }else{
   await page.locator("#v411-registration-open").click();
   await page.locator("#registration-name").fill("Participante QA");
   await page.locator("#registration-poppo").fill("9876001");
   await page.locator("#registration-category").selectOption(tla?"tla":kind==="pending"?rounds[0].sponsor_breakdown[0].sponsor_id:"public");
   await page.locator("#registration-round + .tla-picker-trigger").click();
   await page.getByRole("option",{name:/Grupo 4/i}).click();
   await page.locator("#registration-rules-consent").check();
   await page.locator("#registration-submit").click();
 }
 const scope=page.locator(waiting?"#v47-waitlist-form":"#registration-confirmation");
 await sizeCheck(page);
 if(mute)await scope.getByRole("button",{name:"Desativar efeitos sonoros"}).click();
 let submit=page.locator(waiting?"#v47-waitlist-submit":"#confirmation-submit");
 if(requirement){
   if(waiting)await submit.click();
   const dialog=page.getByRole("dialog",{name:"Requisito mínimo para participar"});
   await dialog.waitFor();
   const yes=dialog.getByRole("button",{name:"Entendi e confirmo"}),check=dialog.getByRole("checkbox");
   assert.equal(await yes.isDisabled(),true);
   assert.equal(await check.isChecked(),false);
   await check.check();await check.uncheck();assert.equal(await yes.isDisabled(),true);
   await page.keyboard.press("Escape");assert.equal(posts,0);
   assert.equal(await page.locator(waiting?"#v47-waitlist-name":"#registration-name").inputValue(),"Participante QA");
   await page.locator(waiting?"#v47-waitlist-submit":"#registration-submit").click();
   await dialog.waitFor();
   assert.equal(await check.isChecked(),false);await check.check();
   await sizeCheck(page);assert.equal(await page.evaluate(()=>window.qaNotes),0);
   await page.screenshot({path:path.join(out,"v55-"+name+"-"+width+"-"+kind+".png"),animations:"disabled"});
   submit=yes;
 }
 if(exempt)assert.equal(await page.locator(".req-dialog[open]").count(),0);
 if(stale){
   await Promise.all([page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/super-task")),submit.click()]);
   const dialog=page.getByRole("dialog",{name:"Requisito mínimo para participar"});
   await dialog.getByText("Nova condição de participação.").waitFor();
   assert.equal(await dialog.getByRole("checkbox").isChecked(),false);
   assert.equal(await dialog.getByRole("button",{name:"Entendi e confirmo"}).isDisabled(),true);
   assert.equal(posts,1);
   await dialog.getByRole("checkbox").check();
 }
 await Promise.all([page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/super-task")),submit.click()]);
 if(!before && !(requirement&&waiting)){
   assert.equal(await submit.isDisabled(),true);
   await submit.evaluate(n=>n.click());
 }
 if(!stale)assert.equal(await page.evaluate(()=>window.qaNotes),0);
 reply();
 if(failure){
   const feedback=page.locator("#registration-feedback:not([hidden])");await feedback.waitFor();
   assert.match(await feedback.textContent(),failure===409?/Poppo/:/Consulte sua inscrição/);
   assert.equal(await page.locator(".tla-result").count(),0);
 }else{
   const card=page.locator(before?(waiting?"dialog[open]":"#registration-success"):'[data-result="'+kind+'"]');
   await card.waitFor(); await card.scrollIntoViewIfNeeded();
   if(!before){
     if(!waiting)await page.waitForFunction(()=>document.querySelector("#event-host").textContent.includes("atualizado"));
     assert.ok(await card.locator("h3").evaluate(n=>document.activeElement===n),"The result keeps focus after availability refresh");
     assert.equal(await card.evaluate(n=>getComputedStyle(n).animationName),"none");
     assert.match(await card.innerText(),/Participante QA/);
     assert.match(await card.innerText(),tla?/TLA/:waiting||kind==="pending"?/STARK/:/Público/);
     if(waiting){
       assert.equal((await card.innerText()).includes("WhatsApp informado"),contact);
       assert.doesNotMatch(await card.innerText(),/99999|5511999999999/);
     }
     assert.match(await card.innerText(),waiting?/05/:/19:00 BRT/);
     if(waiting){assert.equal(await card.getByRole("link").getAttribute("href"),event.whatsapp_url);assert.doesNotMatch(await card.innerText(),/Grupo 4/);}
     assert.equal(await card.evaluate(node=>getComputedStyle(node).borderTopColor),"rgb(139, 231, 189)");
     if(kind==="pending"){
       assert.equal(await card.locator("h3").textContent(),"Inscrição registrada com sucesso!");
       assert.match(await card.innerText(),/reservamos sua vaga para análise do organizador/);
       assert.doesNotMatch(await card.innerText(),/Aguardando aprovação|Pendente de aprovação|participação no evento está confirmada/);
     }
   }
   await sizeCheck(page);await screenshot(page,[name,width,kind].join("-"));
   if(!before){
     const n=await page.evaluate(()=>window.qaNotes);
     if(mute||blocked)assert.equal(n,0);else if(!stale && (name==="chromium"||name==="edge"))assert.equal(n,kind==="confirmed"?3:2,"One motif per submission");
     if(waiting&&mute)await page.keyboard.press("Escape");
     else await card.getByRole("button",{name:"Entendi"}).click();
     const reopen=page.getByRole("button",{name:/Ver comprovante/});await reopen.click();
     assert.equal(await page.evaluate(()=>window.qaNotes),n);
     assert.equal(posts,stale?2:1);
     if(mute){await page.reload();assert.equal(await page.evaluate(()=>localStorage.getItem("tla.events.sfx")),"off");}
   }
 }
 assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
async function adminFlow(browser,name){
 const html=await fs.readFile(path.join(root,"admin.html"),"utf8");
 const links=(html.match(/<style[^>]*>[\s\S]*?<\/style>|<link[^>]*rel="stylesheet"[^>]*>/g)||[]).join("");
 const page=await browser.newPage({viewport:{width:390,height:844},locale:"pt-PT"});
 try{
 await page.route("https://portal.test/**",assets);
 await page.route("https://portal.test/qa",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links+'<body class="admin-page tla-backdrop"><main><section id="admin-panel"><div id="admin-events"><article class="event-card" data-event-id="qa"><h3>Chair Challenge</h3><div class="v481-event-toolbar"></div></article></div></section></main></body>'}));
 await page.goto("https://portal.test/qa");
 await page.evaluate(({rounds})=>{
  const members=[{id:"s1",name:"STARK",is_open:true},{id:"s2",name:"777",is_open:false}];
  window.qaCalls=[];
  window.tlaV4Supabase={rpc:async(name,args)=>{
    const data={tla_v4_get_event_settings:{status:"open",registration_enabled:true,archived:false},tla_v47_waitlist_settings:{enabled:false},tla_v45_management_summary:{groups_total:1,groups_open:1,registration_enabled:true,categories:{sponsor:{total:1,open:1},public:{total:1,open:1}}},tla_admin_get_rounds:rounds,tla_sponsor_config:{mode:"multiple",members,slots:members.map(m=>({sponsor_id:m.id,round_id:rounds[0].id}))},tla_sponsor_operations:{affected:1}};
    if(name==="tla_sponsor_operations"){window.qaCalls.push(args);members.find(m=>m.id===args.p_sponsor_id).is_open=args.p_action==="open";}
    return {data:data[name],error:null};
  }};
  window.tlaConfirmWaitlist=async()=>true;
 },{rounds});
 for(const script of ["tla-sponsor-admin.js","tla-v42-admin.js","tla-v498-layout.js",...(before?[]:["tla-admin-controls.js"])])await page.addScriptTag({url:"https://portal.test/"+script});
 await page.locator(".v49-advanced-groups>summary").click();
 await page.locator('[data-group="sponsor"]').waitFor();
 if(!before){
   assert.equal(await page.locator('[data-group="tla"]').count(),0);
   await page.locator(".quick-sponsors>summary").click();
   const next=page.getByRole("button",{name:"Abrir inscrições de 777"});
   await next.click({timeout:3000});
   assert.equal(await page.evaluate(()=>window.qaCalls[0].p_sponsor_id),"s2");
   await page.locator(".quick-sponsors>summary").waitFor();
   await page.evaluate(()=>{
     const root=document.createElement("section");root.className="sponsor-admin-section";root.id="qa-sponsors";
     document.querySelector("#admin-panel").append(root);
     window.qaEditor=window.TLASponsorAdmin.createEditor(root);
   });
   assert.equal(await page.getByRole("radio",{name:"Patrocinador único"}).isChecked(),true);
   await page.getByRole("radio",{name:"Sem patrocinadores"}).check();
   assert.equal(await page.evaluate(()=>window.qaEditor.read().p_mode),"none");
   await page.getByRole("radio",{name:"Múltiplos patrocinadores"}).check();
   const names=page.locator("#qa-sponsors input:not([type=radio])");
   await names.nth(0).fill("STARK");await names.nth(1).fill("777");
   assert.deepEqual(await page.evaluate(()=>window.qaEditor.read().p_members.map(m=>m.name)),["STARK","777"]);
   await page.locator("#qa-sponsors").evaluate(n=>n.remove());
 }
 for(const width of (before?[390,1440]:[320,360,375,390,412,430,768,1024,1280,1440,1920,2560,3840])){
   await page.setViewportSize({width,height:width<600?840:920});await sizeCheck(page);
   if(!before){
     const info=await page.locator('[data-group="sponsor"] button').first().evaluate(n=>({height:n.getBoundingClientRect().height,icon:getComputedStyle(n,"::before").maskImage}));
     assert.ok(info.height >= (width<=760?44:36));assert.notEqual(info.icon,"none");
     const url=await page.evaluate(()=>getComputedStyle(document.body,"::before").backgroundImage);
     assert.ok(url.includes(width<600?"mobile.webp":width<=768?"tablet.webp":"desktop.webp"),url);
   }
   if([390,1440].includes(width))await screenshot(page,[name,width,"admin"].join("-"));
 }
 }finally{await page.close();}
}
async function adminRequirement(browser,engine){
 const page=await browser.newPage({viewport:{width:390,height:844},locale:"pt-PT"});
 try{
   const html=await fs.readFile(path.join(root,"admin.html"),"utf8");
   const styles=(html.match(/<style[^>]*>[\s\S]*?<\/style>|<link[^>]*rel="stylesheet"[^>]*>/g)||[]).join("");
   await page.route("https://portal.test/**",assets);
   await page.route("https://portal.test/editor",r=>r.fulfill({contentType:"text/html; charset=utf-8",body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'<body class="admin-page"><main id="qa"></main></body>'}));
   await page.goto("https://portal.test/editor");
   for(const s of ["tla-requirement.js","tla-requirement-admin.js"])await page.addScriptTag({url:"https://portal.test/"+s});
   await page.evaluate(()=>{window.editor=window.TLARequirementAdmin.create(document.getElementById("qa"),()=>({mode:"multiple",members:[{id:"stark",name:"STARK"},{id:"777",name:"777"}]}));});
   const box=page.locator(".req-editor");
   assert.equal(await box.evaluate(n=>n.open),false);
   await box.locator("summary").click();
   await page.getByLabel("Ativar requisito mínimo de participação").check();
   assert.equal(await page.getByLabel("TLA",{exact:true}).isChecked(),true);
   assert.match(await page.getByLabel("Texto do requisito").inputValue(),/Opção A/);
   await page.getByLabel("TLA",{exact:true}).uncheck();
   assert.match(await page.evaluate(()=>{try{window.editor.read();return "";}catch(e){return e.message;}}),/categoria/);
   await page.getByLabel("STARK").check();await page.getByLabel("Público",{exact:true}).check();
   assert.deepEqual(await page.evaluate(()=>window.editor.read().audience),["stark","public"]);
   await page.getByLabel("Sponsor · Todos os patrocinadores").check();
   assert.equal(await page.getByLabel("STARK").isDisabled(),true);
   await page.getByLabel("Texto do requisito").fill("**Condição do evento**\n\n1. Leia as regras.\n2. Confirme sua participação.");
   await page.getByLabel("Ativar requisito mínimo de participação").uncheck();await page.getByLabel("Ativar requisito mínimo de participação").check();
   assert.match(await page.getByLabel("Texto do requisito").inputValue(),/Condição/);
   for(const width of [320,390,768,1440,1920]){
     await page.setViewportSize({width,height:width===768?380:900});await sizeCheck(page);
     if([390,1440].includes(width))await page.screenshot({path:path.join(out,"v55-"+engine+"-"+width+"-admin.png")});
     await page.getByRole("button",{name:"Pré-visualizar requisito"}).click();
     const dialog=page.getByRole("dialog",{name:"Requisito mínimo para participar"});
     await dialog.waitFor();assert.equal(await dialog.locator("li").count(),2);
     await sizeCheck(page);await page.keyboard.press("Escape");
     assert.equal(await page.getByRole("button",{name:"Pré-visualizar requisito"}).evaluate(n=>n===document.activeElement),true);
   }
 }finally{await page.close();}
}
(async()=>{
 await fs.mkdir(out,{recursive:true});
 const engines=process.env.TLA_TEST_CHROME?[[process.env.TLA_CHROME_CHANNEL==="msedge"?"edge":"chromium",chromium]]:[["chromium",chromium],["firefox",firefox],["webkit",webkit]];
 for(const [name,engine] of engines){
   const browser=await engine.launch(process.env.TLA_TEST_CHROME?{channel:process.env.TLA_CHROME_CHANNEL||"chrome"}:{});
   try{
     await adminFlow(browser,name);
     if(!before){
       await publicFlow(browser,name,390,"waiting",{requirement:true,contact:true});
       await publicFlow(browser,name,1440,"pending",{requirement:true});
       await publicFlow(browser,name,390,"pending",{requirement:true,stale:true});
       await publicFlow(browser,name,390,"confirmed",{exempt:true});
       await adminRequirement(browser,name);
     }
     for(const width of [390,1440])for(const kind of ["confirmed","pending","waiting"])await publicFlow(browser,name,width,kind);
     if(!before){
       await publicFlow(browser,name,320,"waiting",{mute:true});
       await publicFlow(browser,name,320,"confirmed",{blocked:true});
       await publicFlow(browser,name,390,"pending",{failure:409});
       await publicFlow(browser,name,390,"confirmed",{failure:503});
       await publicFlow(browser,name,375,"confirmed",{failure:201});
       await publicFlow(browser,name,412,"pending",{tla:true});
       await publicFlow(browser,name,412,"waiting",{contact:true});
     }
   }finally{await browser.close();}
 }
 console.log("Admin controls, responsive backgrounds, registration and waiting-list feedback passed.");
})().catch(err=>{console.error(err);process.exitCode=1;});
