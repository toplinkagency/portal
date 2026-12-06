"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const { chromium,firefox,webkit }=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const EVENT_ID="11111111-2222-4333-8444-555555555555";
const ROUND_ID="99999999-2222-4333-8444-555555555555";
const EVENT={
 id:EVENT_ID,slug:"v413-test",name:"TLA · Consulta pública",
 description:"Evento de validação",status:"open",registration_enabled:true,
 waitlist_enabled:false,waitlist_count:0,event_date:"2026-12-09",
 timezone:"America/Sao_Paulo",host_name:"TLA",host_poppo_id:"70007",
 registration_fee_coins:0,rules:"Regulamento de teste.",
 rounds:[{id:ROUND_ID,number:1,start_time:"2026-12-10T02:00:00Z",status:"open",
  categories:[
   {category:"tla",available:1,total:2,registration_open:true},
   {category:"sponsor",available:1,total:2,registration_open:true},
   {category:"public",available:2,total:4,registration_open:true}
  ]}]
};
const active={
 state:"confirmed",group_number:1,start_time:"2026-12-10T02:00:00Z",
 category:"public",round_status:"open",event_date:"2026-12-09",
 timezone:"America/Sao_Paulo",event_status:"open"
};
const clone=value=>JSON.parse(JSON.stringify(value));
async function startBrowser(browserType,name) {
 const browser=await browserType.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
 try {
 const context=await browser.newContext({timezoneId:"Europe/Lisbon",viewport:{width:1440,height:920}});
 await context.addInitScript(()=>{
   let config=null;
   window.turnstile={
     render(container,options){
       config=options;
       container.textContent="✓ Verificação de segurança";
       setTimeout(()=>options.callback("test-token-safe"),50);
       return 13;
     },
     reset(){setTimeout(()=>config?.callback("test-token-refreshed"),50);},
     remove(){config=null;},
     getResponse(){return "test-token-safe";}
   };
 });
 const page=await context.newPage();
 page.setDefaultTimeout(10000);
 page.setDefaultNavigationTimeout(12000);
 console.log("V4.13 "+name+" browser started");
 const pageErrors=[];
 page.on("pageerror",error=>pageErrors.push(error.message));
 const state={data:clone(active),status:200,requests:[],delayed:false};
 await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==="127.0.0.1")return route.continue();
   const headers={"access-control-allow-origin":"*","content-type":"application/json"};
   if(url.pathname.endsWith("/functions/v1/tla-public-event"))
     return route.fulfill({status:200,headers,body:JSON.stringify(EVENT)});
   if(url.pathname.endsWith("/functions/v1/t-la-public-catalog"))
     return route.fulfill({status:200,headers,body:"[]"});
   if(url.pathname.endsWith("/functions/v1/tla-lookup-registration")){
     const body=route.request().postDataJSON();
     state.requests.push(body);
     if(state.delayed){
       await new Promise(resolve=>setTimeout(resolve,300));
     }
     try{return await route.fulfill({status:state.status,headers,body:JSON.stringify(state.data)})}
     catch{return;}
   }
   if(url.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses"))
     return route.fulfill({status:200,headers,body:"[]"});
   return route.abort("blockedbyclient");
 });
 await page.goto(BASE+"/?slug=v413-test",{waitUntil:"domcontentloaded"});
 await page.locator("#v413-lookup-section").waitFor({state:"visible"});
 assert.equal(await page.locator("#v413-lookup-details").getAttribute("open"),null);
 assert.equal(await page.locator("#v413-lookup-poppo").isVisible(),false);
 await page.locator("#v413-lookup-trigger").click();
 await page.locator("#v413-lookup-poppo").waitFor({state:"visible"});
 const ready=async()=>{
   await page.waitForFunction(()=>!document.querySelector("#v413-lookup-submit").disabled,null,{timeout:8000});
 };
 const query=async id=>{
   await page.locator("#v413-lookup-poppo").fill(id);
   await ready();
   await page.locator("#v413-lookup-poppo").press("Enter");
   await page.waitForFunction(()=>!document.querySelector("#v413-lookup-submit").disabled,null,{timeout:8000});
 };
 const title=page.locator(".v413-result-title");
 console.log("V4.13 "+name+" first confirmed lookup");
 await query("00012345678");
 await title.waitFor({state:"visible"});
 assert.match(await title.textContent(),/Inscrição confirmada/);
 assert.equal(state.requests.at(-1).event_id,EVENT_ID);
 assert.equal(state.requests.at(-1).poppo_id,"00012345678");
 assert.deepEqual(Object.keys(state.requests.at(-1)).sort(),["event_id","poppo_id","turnstile_token"]);
 assert.match(await page.locator(".v413-group").textContent(),/Grupo 1/);
 assert.equal(await page.locator(".v413-time-label").allTextContents().then(x=>x.join("|")),"Brasília (BRT)|Na sua região");
 assert.deepEqual(await page.locator(".v413-time-value").allTextContents(),["23:00","02:00"]);
 assert.deepEqual(await page.locator(".v413-time-date").allTextContents(),["9 Dez. 26","10 Dez. 26"]);

 if(name==="chromium"){
   for(const width of [1440,390]){
     await page.setViewportSize({width,height:920});
     await page.locator("#v413-lookup-section").screenshot({
       path:path.join(OUT,"v413-confirmed-"+width+".png"),animations:"disabled"
     });
     await page.screenshot({path:path.join(OUT,"v413-full-page-"+width+".png"),fullPage:true,animations:"disabled"});
   }
 }
 console.log("V4.13 "+name+" validating all result states");
 state.data={...clone(active),state:"pending",category:"tla"};
 await query("00012345678");
 assert.match(await title.textContent(),/Aguardando aprovação/);
 assert.match(await page.locator(".v413-result-description").textContent(),/provisoriamente/);
 state.data={state:"waitlist",event_status:"open",event_date:"2026-12-09",
   timezone:"America/Sao_Paulo",preferred_group_number:1,
   preferred_start_time:"2026-12-10T02:00:00Z"};
 await query("00012345678");
 assert.match(await title.textContent(),/lista de espera/);
 assert.match(await page.locator(".v413-group").textContent(),/Preferência/);
 assert.match(await page.locator(".v413-preference").textContent(),/não é uma vaga atribuída/);
 state.data={state:"not_found",event_status:"open"};
 await query("00012345678");
 assert.match(await title.textContent(),/Inscrição não encontrada/);
 assert.equal(await page.locator(".v413-time-grid").count(),0);
 state.data={...clone(active),event_status:"paused",round_status:"closed"};
 await query("00012345678");
 assert.match(await page.locator(".v413-event-note").first().textContent(),/grupo.*fechado/);
 assert.match((await page.locator(".v413-event-note").allTextContents()).join(" "),/Evento temporariamente pausado/);
 state.status=429;state.data={code:"RATE_LIMITED"};
 await query("00012345678");
 assert.equal(await page.locator(".v413-result-title").count(),0);
 assert.match(await page.locator("#v413-lookup-message").textContent(),/Limite de consultas/);
 state.status=503;state.data={code:"TEMPORARY_FAILURE"};
 await query("00012345678");
 assert.equal(await page.locator(".v413-result-title").count(),0);
 assert.match(await page.locator("#v413-lookup-message").textContent(),/Não foi possível consultar/);
 state.status=404;state.data={code:"EVENT_UNAVAILABLE"};
 await query("00012345678");
 assert.match(await page.locator("#v413-lookup-message").textContent(),/já não está disponível/);
 state.status=200;state.data=clone(active);
 await query("00012345678");
 await title.waitFor({state:"visible"});
 // ID edits invalidate the previous confirmation before any new response arrives.
 await page.locator("#v413-lookup-poppo").fill("00012345679");
 assert.equal(await page.locator(".v413-result-title").count(),0);
 state.delayed=true;
 await ready();
 await page.locator("#v413-lookup-submit").click();
 await page.waitForTimeout(70);
 await page.locator("#v413-lookup-poppo").fill("00012345680");
 await page.waitForTimeout(400);
 assert.equal(await page.locator(".v413-result-title").count(),0);
 state.delayed=false;
 await ready();
 await page.locator("#v413-lookup-submit").click();
 await page.locator(".v413-result-title").waitFor({state:"visible"});
 // The form must be available when registration is closed, paused or full.
 for(const status of ["paused","closed","completed"]){
   await page.evaluate(e=>window.renderEvent(e),{...clone(EVENT),status,registration_enabled:false});
   assert.equal(await page.locator("#v413-lookup-section").isVisible(),true);
 }
 for(const width of [320,375,390,768,1440,1920]){
   await page.setViewportSize({width,height:920});
   const size=await page.evaluate(()=>({
     viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
   }));
   assert.ok(size.scroll<=size.viewport+3,name+" overflow at "+width+" "+JSON.stringify(size));
 }
 await page.locator("#v413-lookup-close").click();
 assert.equal(await page.locator("#v413-lookup-poppo").isVisible(),false);
 assert.equal(await page.locator("#v413-lookup-poppo").inputValue(),"");
 assert.deepEqual(pageErrors,[]);
 console.log("V4.13 "+name+" browser functional & responsive QA PASS");
 } finally {
   await browser.close();
 }
}
(async()=>{
 for(const [browser,name] of [[chromium,"chromium"],[firefox,"firefox"],[webkit,"webkit"]]){
  await startBrowser(browser,name);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
