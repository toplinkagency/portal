"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const RID="99999999-2222-4333-8444-555555555555";
const OPEN={
 id:"11111111-2222-4333-8444-555555555555",slug:"v411-test",
 name:"TLA · Inscrição recolhível",description:"Validação visual",status:"open",
 registration_enabled:true,waitlist_enabled:true,waitlist_count:1,
 event_date:"2026-12-09",timezone:"America/Sao_Paulo",
 host_name:"TLA",host_poppo_id:"70007",registration_fee_coins:20000,
 rules:"Regulamento de teste; inscrições definitivas.",
 rounds:[{id:RID,number:1,start_time:"2026-12-09T22:00:00Z",status:"open",
  categories:[
   {category:"tla",available:0,total:0,registration_open:false},
   {category:"sponsor",available:0,total:0,registration_open:false},
   {category:"public",available:5,total:8,registration_open:true}
  ]}]
};
const clone=x=>JSON.parse(JSON.stringify(x));
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on("pageerror",error=>console.error("PAGE ERROR:",error.message));
  await page.route("**/*",route=>{
   const url=new URL(route.request().url());
   if(url.hostname==="127.0.0.1")return route.continue();
   if(url.pathname==="/rest/v1/rpc/tla_operational_public_status")return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"apikey, content-type","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
   if(url.pathname.endsWith("/functions/v1/tla-public-event"))
     return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:JSON.stringify(OPEN)});
   if(url.pathname.endsWith("/functions/v1/t-la-public-catalog"))
     return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:JSON.stringify({events:[]})});
   if(url.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses"))
     return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:"[]"});
   return route.abort("blockedbyclient");
  });
  await page.goto(BASE+"/?slug=v411-test",{waitUntil:"domcontentloaded"});
  const card=page.locator("#registration-panel");
  await card.waitFor({state:"visible"});
  await page.waitForFunction(()=>document.querySelector("#v411-registration-status")?.textContent==="Inscrições abertas");
  assert.equal(await page.locator("#v411-registration-body").isHidden(),true);
  assert.equal(await page.locator("#v411-registration-open").textContent(),"Quero me inscrever");
  assert.equal(await page.locator("#v411-registration-open").isEnabled(),true);
  assert.equal(await page.locator("#registration-name").isVisible(),false);
  assert.equal(await page.locator("#v47-waitlist-section").isVisible(),true);
  assert.match(await page.locator("#v47-waitlist-overview").textContent(),/1 pessoa na fila/);
  const height=await card.evaluate(n=>n.getBoundingClientRect().height);
  assert.ok(height<220,"Collapsed card is too tall: "+height);
  for(const width of [320,390,1440,1920]){
   await page.setViewportSize({width,height:900});
   const size=await page.evaluate(()=>({vw:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(size.scroll<=size.vw+3,"Collapsed overflow "+width+" "+JSON.stringify(size));
   if([390,1440].includes(width))await card.screenshot({path:path.join(OUT,"v411-collapsed-"+width+".png"),animations:"disabled"});
  }
  await page.locator("#v411-registration-open").click();
  assert.equal(await page.locator("#v411-registration-body").isVisible(),true);
  await page.locator("#registration-name").fill("Participante TLA de teste");
  await page.locator("#registration-poppo").fill("12345678");
  await page.locator("#registration-category").selectOption("public",{force:true});
  await page.locator("#registration-round").selectOption(RID,{force:true});
  assert.ok(await card.evaluate(n=>n.getBoundingClientRect().height)>height+150);
  for(const width of [320,390,1440,1920]){
   await page.setViewportSize({width,height:900});
   const size=await page.evaluate(()=>({vw:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(size.scroll<=size.vw+3,"Expanded overflow "+width+" "+JSON.stringify(size));
   if([390,1440].includes(width))await card.screenshot({path:path.join(OUT,"v411-expanded-"+width+".png"),animations:"disabled"});
  }
  await page.locator("#v411-registration-close").click();
  assert.equal(await page.locator("#v411-registration-body").isHidden(),true);
  await page.locator("#v411-registration-open").click();
  assert.equal(await page.locator("#registration-name").inputValue(),"Participante TLA de teste");
  assert.equal(await page.locator("#registration-poppo").inputValue(),"12345678");
  assert.equal(await page.locator("#registration-round").inputValue(),RID);
  await page.evaluate(e=>window.renderEvent(e),clone(OPEN));
  assert.equal(await page.locator("#v411-registration-body").isVisible(),true);
  assert.equal(await page.locator("#registration-round").inputValue(),RID);
  const full=clone(OPEN);full.rounds[0].categories[2].available=0;full.waitlist_count=3;
  await page.evaluate(e=>window.renderEvent(e),full);
  assert.equal(await page.locator("#v411-registration-body").isVisible(),true);
  assert.equal(await page.locator("#registration-name").inputValue(),"Participante TLA de teste");
  assert.equal(await page.locator("#registration-submit").isDisabled(),true);
  assert.equal(await page.locator("#v411-registration-status").textContent(),"Evento lotado");
  assert.equal(await page.locator("#v411-registration-change").isVisible(),true);
  assert.match(await page.locator("#v47-waitlist-overview").textContent(),/3 pessoas na fila/);
  await page.locator("#v411-registration-close").click();
  assert.equal(await page.locator("#v411-registration-open").isDisabled(),true);
  for(const [changes,title] of [
   [{status:"draft"},"Inscrições em breve"],
   [{status:"paused"},"Inscrições suspensas"],
   [{status:"closed"},"Inscrições encerradas"],
   [{registration_enabled:false},"Inscrições em breve"]
  ]){
   await page.evaluate(e=>window.renderEvent(e),{...clone(OPEN),...changes});
   assert.equal(await page.locator("#v411-registration-status").textContent(),title);
   assert.equal(await page.locator("#v411-registration-open").isDisabled(),true);
   assert.equal(await page.locator("#v411-registration-body").isHidden(),true);
  }
  await page.evaluate(e=>window.renderEvent(e),clone(OPEN));
  await page.locator("#v411-registration-open").click();
  await page.locator("#registration-round").selectOption(RID,{force:true});
  await page.locator("#registration-rules-consent").check();
  await page.locator("#registration-submit").click();
  assert.equal(await page.locator("#registration-confirmation").isVisible(),true);
  assert.equal(await page.locator("#v411-registration-body").isVisible(),true);
  assert.equal(await page.locator("#v411-registration-close").isHidden(),true);
  await page.locator("#confirmation-back").click();
  assert.equal(await page.locator("#registration-name").inputValue(),"Participante TLA de teste");
  console.log("V4.10.1 registration disclosure QA PASS");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
