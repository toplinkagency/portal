"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit,devices}=require("playwright");
const root=path.resolve(__dirname,"../test-results/event-management");
fs.mkdirSync(root,{recursive:true});
const current="http://127.0.0.1:8765",baseline="http://127.0.0.1:8767";
const widths=[320,360,375,390,412,430,768,1024,1280,1440,1920,2560];
const names=["Gestão rápida de inscrições e vagas","Resumo de ocupação","Gerir participantes e grupos","Libertar vagas TLA/Sponsor para Público","Automatizações do evento","Banner do evento","Requisito mínimo para participar","Configuração de patrocinadores","Configuração · Auditoria avançada"];
async function open(page,origin,superAdmin,management=true,notesEnabled=false){
 await page.addInitScript(({superAdmin,notesEnabled})=>{
   const id="00000000-0000-4000-8000-000000000001";
   const day=offset=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(Date.now()+offset*86400000));
   const eventDay=day(1);
   const event={event_id:id,event_name:"Chair Challenge · Edição especial com convidados internacionais",event_slug:"chair-qa",event_status:"open",event_date:eventDay,archived:false,rounds_count:8,registrations_count:14};
   const options=[{key:"tla",label:"TLA"},{key:"public",label:"Público"},{key:"sponsor",label:"Sponsor"}];
   window.qaRequirement={enabled:true,body:"Leia as condições antes de participar.",audience:["tla","public"],options};
   window.qaSponsors={mode:"multiple",members:[{id:"one",name:"Norte"},{id:"two",name:"Sul"}],slots:[],registrations:[],waiting:[]};
   window.qaScheduled=1;
   window.qaClient={
     auth:{getUser:async()=>({data:{user:{id:"local-user"}}}),onAuthStateChange:()=>({data:{subscription:{}}}),getSession:async()=>({data:{session:null}}),signOut:async()=>({})},
     from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})}),functions:{invoke:async()=>({error:{message:"Indisponível"}})},
     rpc:async(name,args)=>{
       let data=[];
       if(name==="tla_notes_status")data=notesEnabled===true;
       if(name==="tla_notes_capacity")data={settings:{enabled:notesEnabled,release_ready:true,attachment_max_bytes:15728640,owner_max_bytes:104857600,trash_days:30,history_days:90,revision:2,retention_enabled:false,backup_verified_at:null},documents:0,notebooks:0,versions:0,attachments:0,owners_with_notes:0,database_bytes:393216,charged_bytes:0,removed_bytes:0,reserved_bytes:0,owners_at_80:0,owners_at_90:0,owners_at_100:0,retention:{expired_versions:0,expired_trashed_notes:0,expired_removed_attachments:0,stale_uploads:0,unreferenced_objects:0,missing_ready_objects:0,pending_physical_cleanup:0},collected_at:new Date().toISOString()};
       if(name==="tla_notes_unread_count")data=notesEnabled?2:0;
       if(name==="tla_notes_reminders")data={items:[],unread:2};
       if(name==="tla_notes_preferences")data={view_mode:"list",sort_mode:"updated",timezone:null};
       if(name==="tla_notes_organization")data={notebooks:[],tags:[]};
       if(name==="tla_notes_search")data=[];
       if(name==="tla_admin_login_state_v2")data=[{display_name:"Conta de demonstração",role:superAdmin?"super_admin":"organizer",is_active:true,account_status:"active",must_change_password:false}];
       if(name==="tla_v5_dashboard"){
         const sample={id,name:"Chair Challenge",day:event.event_date,first_time:eventDay+"T22:00:00Z",capacity:32,confirmed:12,pending:2,waiting:0,archived:false,status:"open"};
         data={as_of:new Date().toISOString(),from:event.event_date,to:day(8),totals:{events:1,capacity:32,confirmed:12,reserved:14,pending:2,waiting:0,tla:6,sponsor:2,public:4},events:[sample],operations:[{...sample,kind:"pending"}],agenda:[sample],trend:{current:12,previous:8}};
       }
       if(name==="tla_security_sessions")data={devices:[],history:[]};
       if(name==="tla_v44_update_own_name")data={success:true,display_name:args.p_display_name};
       if(name==="tla_admin_list_events")data=[event];
       if(name==="tla_requirement_settings")data=window.qaRequirement;
       if(name==="tla_sponsor_config")data=window.qaSponsors;
       if(name==="tla_v49_get_event_media")data={banner_path:null,archived:false};
       if(name==="tla_save_requirement"){window.qaRequirement={...window.qaRequirement,enabled:args.p_enabled,audience:args.p_audience,body:args.p_body};data={success:true};}
       if(name==="tla_set_sponsor_config"){window.qaSponsors={...window.qaSponsors,mode:args.p_mode,members:args.p_members};data={success:true};}
       if(name==="tla_v5_automation_view")data=args?.p_event?{items:[],scheduled:window.qaScheduled}:{top:[],events:[event],scheduled:window.qaScheduled,done7:0,failed:0,event_counts:{[id]:{scheduled:window.qaScheduled}}};
       return {data};
     }
   };
 },{superAdmin,notesEnabled});
 await page.route("**/*",route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin){
     if(!process.env.TLA_QA_LOCAL_ASSETS)return route.continue();
     const dir=path.resolve(__dirname,"../events"),asset=path.resolve(dir,"."+decodeURIComponent(url.pathname));
     if(!asset.startsWith(dir+path.sep)||!fs.existsSync(asset))return route.abort();
     return route.fulfill({path:asset,contentType:({".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml"})[path.extname(asset)]});
   }
   if(url.href.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js"))return route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},body:"export const createClient=()=>window.qaClient;"});
   return route.abort();
 });
 await page.goto(origin+"/admin.html");
 if(!management){await page.locator("#admin-profile-menu:not([hidden])").waitFor();return;}
 await page.locator('#v5-nav [data-view="management"]').click();
 const events=page.locator("#events-section");
 if(!await events.evaluate(n=>n.open))await events.locator(":scope > summary").click();
 const card=page.locator("#admin-events article.event-card").first();
 await card.locator(".v481-event-toggle").click();
 await card.locator(".v49-admin-media").waitFor();
 return card;
}
function geometry(card){return card.evaluate(c=>{
 const outside=el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>innerWidth+1);};
 const rows=[...c.querySelectorAll("details.event-section>summary")];
 return {overflow:document.documentElement.scrollWidth>innerWidth+1||rows.some(outside),
   rows:rows.map(r=>{const title=r.querySelector(".event-section-title").getBoundingClientRect(),badge=r.querySelector(".event-section-state")?.getBoundingClientRect(),arrow=r.querySelector(".tla-ds-chevron").getBoundingClientRect();
     return {height:r.getBoundingClientRect().height,overlap:badge&&Math.min(title.right,badge.right)-Math.max(title.left,badge.left)>1&&Math.min(title.bottom,badge.bottom)-Math.max(title.top,badge.top)>1,
       arrow:arrow.width>0&&arrow.right<=r.getBoundingClientRect().right+1};})};
 });}
const profiles=process.env.TLA_EVENT_CHANNEL?[[process.env.TLA_EVENT_CHANNEL,chromium,{},process.env.TLA_EVENT_CHANNEL]]:
 [["desktop",chromium,{}],["android-chrome",chromium,devices["Pixel 7"]],["ios-safari",webkit,devices["iPhone 13"]],["ios-chrome-webkit",webkit,{...devices["iPhone 13"],userAgent:devices["iPhone 13"].userAgent.replace("Version/","CriOS/")}],["firefox",firefox,{}],["desktop-webkit",webkit,{}]];
module.exports={open};
if(require.main===module)(async()=>{
 const results=[];
 for(const [profile,engine,device,channel] of profiles){
   const browser=await engine.launch(channel?{channel}:{});
   try{
     const mobile=Boolean(device?.isMobile);
     const captureWidth=mobile?390:1440;
     const comparison=!channel&&["desktop","android-chrome","ios-safari"].includes(profile);
     const opts={...device,viewport:{width:captureWidth,height:mobile?844:1000},locale:"pt-PT",reducedMotion:"reduce"};
     if(comparison){const page=await browser.newPage(opts);const card=await open(page,baseline,true);await card.screenshot({path:path.join(root,profile+"-antes.png")});await page.close();}
     const page=await browser.newPage(opts),superAdmin=comparison||profile==="msedge";
     const card=await open(page,current,superAdmin);
     const rows=card.locator("details.event-section>summary");
     await page.waitForFunction(()=>document.querySelectorAll("#admin-events .event-section").length===9);
     assert.deepEqual(await rows.locator(".event-section-title").allTextContents(),names);
     assert.deepEqual(await card.locator("[data-event-area]").allTextContents(),superAdmin?["Gestão operacional","Configuração do evento","Ações críticas"]:["Gestão operacional","Configuração do evento"]);
     assert.equal(await card.locator(".v420-danger").count(),superAdmin?1:0);
     assert.equal(await card.locator("details.event-section[open]").count(),0);
     assert.equal(await card.locator(".v481-event-toggle").count(),1);
     assert.ok(await card.locator(".event-header-summary").evaluate(e=>e.previousElementSibling.tagName==="H3"&&e.nextElementSibling.hidden&&e.nextElementSibling.nextElementSibling.classList.contains("v481-event-toolbar")));
     assert.match(await card.locator(".event-header-summary").innerText(),/14 inscrições ativas/);
     await card.getByText("2 patrocinadores",{exact:true}).first().waitFor();
     await card.getByText("Ativado · 2 categorias",{exact:true}).waitFor();
     await card.getByText("1 agendada",{exact:true}).waitFor();
     for(const width of widths){
       await page.setViewportSize({width,height:width===768?390:900});
       const buttons=await card.locator(".v481-event-toolbar>:is(a,button)").evaluateAll(els=>els.map(e=>({height:Math.round(e.getBoundingClientRect().height*100)/100})));
       assert.ok(buttons.length===2&&buttons.every(b=>b.height>=44)&&Math.abs(buttons[0].height-buttons[1].height)<=1,profile+" navigation "+width+" "+JSON.stringify(buttons));
       const g=await geometry(card);
       assert.equal(g.overflow,false,profile+" horizontal overflow "+width);
       assert.ok(g.rows.every(row=>row.height>=48&&!row.overlap&&row.arrow),profile+" headings "+width+" "+JSON.stringify(g.rows));
       results.push({profile,width,mode:"recolhido",passed:true});
     }
     await page.setViewportSize(opts.viewport);
     if(comparison||channel)await card.screenshot({path:path.join(root,profile+"-depois.png")});
     for(let i=0;i<names.length;i++){
       const summary=rows.nth(i);await summary.focus();await page.keyboard.press("Enter");
       await page.waitForFunction(i=>document.querySelectorAll("#admin-events details.event-section>summary")[i].getAttribute("aria-expanded")==="true",i);
       assert.equal(await page.evaluate(()=>document.activeElement.tagName),"SUMMARY");
       if(i===4){
         await page.evaluate(()=>{window.qaScheduled=3;});
       }
       await page.keyboard.press("Space");
       await page.waitForFunction(i=>document.querySelectorAll("#admin-events details.event-section>summary")[i].getAttribute("aria-expanded")==="false",i);
     }
     const automation=card.locator(".v5a-event");await automation.locator("summary").click();await automation.getByText("3 agendadas",{exact:true}).waitFor();await automation.locator("summary").click();
     const req=card.locator(".req-editor");
     await req.locator("summary").click();await req.getByLabel("Ativar requisito mínimo de participação").uncheck();await req.getByRole("button",{name:"Guardar requisito"}).click();
     await req.locator("summary").getByText("Desativado",{exact:true}).waitFor();await req.locator("summary").click();
     const sponsors=card.locator(".sponsor-admin-section:not(.req-editor)");await sponsors.locator(":scope > summary").click();
     await sponsors.getByLabel("Sem patrocinadores",{exact:true}).check();await sponsors.getByRole("button",{name:"Guardar configuração"}).click();
     await sponsors.locator(":scope > summary").getByText("Sem patrocinadores",{exact:true}).waitFor();
     await page.setViewportSize({width:320,height:640});assert.equal((await geometry(card)).overflow,false,profile+" expanded sponsor settings");
     await page.evaluate(()=>{document.documentElement.style.zoom="1.25";});await page.setViewportSize({width:1024,height:650});assert.equal((await geometry(card)).overflow,false,profile+" 125% zoom");
     await page.reload();await page.locator('#v5-nav [data-view="management"]').click();
     const eventList=page.locator("#events-section");if(!await eventList.evaluate(el=>el.open))await eventList.locator(":scope > summary").click();
     await card.waitFor({state:"attached"});assert.equal(await card.getAttribute("data-v481-collapsed"),"true");
     assert.equal(await card.locator("details.event-section[open]").count(),0);
     await page.close();
   }finally{await browser.close();}
 }
 fs.writeFileSync(path.join(root,(process.env.TLA_EVENT_CHANNEL||"browser")+"-resultados.json"),JSON.stringify(results,null,2));
 console.log("Event management: "+results.length+" combinations passed, plus keyboard, roles, saved states, reload and zoom.");
})().catch(err=>{console.error(err);process.exitCode=1;});
