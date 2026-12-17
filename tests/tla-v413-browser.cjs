"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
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
const clone=x=>JSON.parse(JSON.stringify(x));
async function run(engine,name){
 const browser=await engine.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
 try{
  const context=await browser.newContext({timezoneId:"Europe/Lisbon",viewport:{width:1440,height:900}});
  await context.addInitScript(()=>{
    let config=null;
    window.turnstile={
      render(container,options){
        config=options;container.textContent="✓ Verificação de segurança";
        setTimeout(()=>options.callback("test-token-safe"),30);
        return 13;
      },
      reset(){setTimeout(()=>config?.callback("test-token-refreshed"),30);},
      remove(){config=null;},
      getResponse(){return "test-token-safe";}
    };
  });
  const page=await context.newPage();
  // Freeze only Date for the historical cross-midnight BRT/Lisbon fixture.
  await page.clock.setFixedTime(new Date("2026-12-09T22:00:00Z"));
  page.setDefaultTimeout(9000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  const state={data:clone(active),status:200,requests:[],delayed:false};
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==="127.0.0.1")return route.continue();
    if(url.pathname==="/rest/v1/rpc/tla_operational_public_status")return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"apikey, content-type","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
    const headers={"access-control-allow-origin":"*","content-type":"application/json"};
    if(url.pathname.endsWith("/functions/v1/tla-public-event"))
      return route.fulfill({status:200,headers,body:JSON.stringify(EVENT)});
    if(url.pathname.endsWith("/functions/v1/t-la-public-catalog"))
      return route.fulfill({status:200,headers,body:'{"events":[]}'});
    if(url.pathname.endsWith("/functions/v1/tla-lookup-registration")){
      const body=route.request().postDataJSON();
      state.requests.push(body);
      if(state.delayed)await new Promise(resolve=>setTimeout(resolve,300));
      try{return await route.fulfill({status:state.status,headers,body:JSON.stringify(state.data)});}
      catch{return;}
    }
    if(url.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses"))
      return route.fulfill({status:200,headers,body:"[]"});
    return route.abort("blockedbyclient");
  });
  await page.goto(BASE+"/?slug=v413-test",{waitUntil:"domcontentloaded"});
  const section=page.locator("#v413-lookup-section");
  await section.waitFor({state:"visible"});
  assert.equal(await page.locator("#v413-lookup-details").getAttribute("open"),null);
  assert.equal(await page.locator("#v413-lookup-poppo").isVisible(),false);
  await page.locator("#v413-lookup-trigger").click();
  await page.locator("#v413-lookup-poppo").waitFor({state:"visible"});
  assert.equal(await page.locator("#v413-lookup-close").count(),0);
  const ready=async()=>page.waitForFunction(()=>!document.querySelector("#v413-lookup-submit").disabled,null,{timeout:8000});
  async function lookup(id){
    if(!(await page.locator("#v413-lookup-form").isVisible())){
      await page.locator("#v414-lookup-new").click();
      await page.locator("#v413-lookup-form").waitFor({state:"visible"});
    }
    await page.locator("#v413-lookup-poppo").fill(id);
    await ready();
    await page.locator("#v413-lookup-poppo").press("Enter");
    await page.waitForFunction(()=> {
      const result=document.querySelector("#v413-lookup-result");
      const message=document.querySelector("#v413-lookup-message")?.textContent||"";
      return (result&&!result.hidden)||/Limite de consultas|não está mais disponível/.test(message);
    },null,{timeout:8000});
  }
  const title=page.locator(".v413-result-title");
  await lookup("00012345678");
  assert.match(await title.textContent(),/Inscrição confirmada/);
  assert.equal(await page.locator("#v413-lookup-form").isVisible(),false);
  assert.equal(await page.locator("#v414-lookup-new").isVisible(),true);
  assert.equal(await page.locator(".v413-lookup-description").isVisible(),false);
  assert.equal(state.requests.at(-1).event_id,EVENT_ID);
  assert.equal(state.requests.at(-1).poppo_id,"00012345678");
  assert.deepEqual(Object.keys(state.requests.at(-1)).sort(),["event_id","poppo_id","turnstile_token"]);
  assert.match(await page.locator(".v413-group").textContent(),/Grupo 1/);
  assert.deepEqual(await page.locator(".v413-time-label").allTextContents(),["Brasília (BRT)","Na sua região"]);
  assert.deepEqual(await page.locator(".v413-time-value").allTextContents(),["23:00","02:00"]);
  assert.deepEqual(await page.locator(".v413-time-date").allTextContents(),["10 Dez. 26"]);
  assert.match(await page.locator(".v414-meta").textContent(),/9 Dez. 26 · Público/);
  assert.equal(await page.locator(".v413-result-description").count(),1);
  assert.doesNotMatch(await section.textContent(),/Consulta atualizada/);
  if(name==="chromium"){
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:900});
      await section.screenshot({path:path.join(OUT,"v414-confirmed-"+width+".png"),animations:"disabled"});
    }
  }
  state.data={...clone(active),state:"pending",category:"tla"};
  await lookup("00012345678");
  assert.match(await title.textContent(),/Aguardando aprovação/);
  assert.match(await page.locator(".v413-result-description").textContent(),/Aguarde a aprovação/);
  if(name==="chromium")await section.screenshot({path:path.join(OUT,"v414-pending-390.png"),animations:"disabled"});
  state.data={state:"waitlist",event_status:"open",event_date:"2026-12-09",
    timezone:"America/Sao_Paulo",preferred_group_number:1,
    preferred_start_time:"2026-12-10T02:00:00Z"};
  await lookup("00012345678");
  assert.match(await title.textContent(),/lista de espera/);
  assert.match(await page.locator(".v413-group").textContent(),/Preferência.*não atribuído/);
  if(name==="chromium")await section.screenshot({path:path.join(OUT,"v414-waitlist-390.png"),animations:"disabled"});
  state.data={state:"not_found",event_status:"open"};
  await lookup("00012345678");
  assert.match(await title.textContent(),/Inscrição não encontrada/);
  assert.equal(await page.locator("#v413-lookup-form").isVisible(),true);
  assert.equal(await page.locator("#v414-lookup-new").isVisible(),false);
  assert.equal(await page.locator(".v413-time-grid").count(),0);
  if(name==="chromium")await section.screenshot({path:path.join(OUT,"v414-not-found-390.png"),animations:"disabled"});
  state.status=429;state.data={code:"RATE_LIMITED"};
  await lookup("00012345678");
  assert.equal(await title.count(),0);
  assert.match(await page.locator("#v413-lookup-message").textContent(),/Limite de consultas/);
  state.status=503;state.data={code:"TEMPORARY_FAILURE"};
  await lookup("00012345678");
  assert.match(await title.textContent(),/Não foi possível consultar/);
  assert.equal(await page.locator("#v413-lookup-poppo").inputValue(),"00012345678");
  state.status=404;state.data={code:"EVENT_UNAVAILABLE"};
  await lookup("00012345678");
  assert.match(await page.locator("#v413-lookup-message").textContent(),/não está mais disponível/);
  state.status=200;state.data=clone(active);
  await lookup("00012345678");
  await page.locator("#v414-lookup-new").click();
  assert.equal(await title.count(),0);
  assert.equal(await page.locator("#v413-lookup-poppo").inputValue(),"");
  state.delayed=true;
  await page.locator("#v413-lookup-poppo").fill("00012345679");
  await ready();
  await page.locator("#v413-lookup-submit").click();
  await page.waitForTimeout(70);
  await page.locator("#v413-lookup-poppo").fill("00012345680");
  await page.waitForTimeout(400);
  assert.equal(await title.count(),0,"Old response must not replace a newer Poppo ID");
  state.delayed=false;
  await ready();await page.locator("#v413-lookup-submit").click();
  await title.waitFor({state:"visible"});
  for(const status of ["paused","closed","completed"]){
    await page.evaluate(e=>window.renderEvent(e),{...clone(EVENT),status,registration_enabled:false});
    assert.equal(await section.isVisible(),true);
  }
  for(const width of [320,375,390,430,768,1440,1920]){
    await page.setViewportSize({width,height:900});
    const size=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
    }));
    assert.ok(size.scroll<=size.viewport+3,name+" overflow "+width+" "+JSON.stringify(size));
  }
  if(await page.locator("#v413-lookup-details").getAttribute("open")!==null)
    await page.locator("#v413-lookup-trigger").click();
  assert.equal(await page.locator("#v413-lookup-poppo").isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log("V4.14 "+name+" compact lookup QA PASS");
 }finally{await browser.close();}
}
(async()=>{
  for(const [browser,name] of [[chromium,"chromium"],[firefox,"firefox"],[webkit,"webkit"]])
    await run(browser,name);
})().catch(err=>{console.error(err);process.exitCode=1;});
