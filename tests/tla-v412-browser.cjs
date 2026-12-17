"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const EVENT={
 id:"11111111-2222-4333-8444-555555555555",slug:"v412-tla-only",
 name:"TLA · Teste de disponibilidade global",description:"64 vagas reservadas a TLA",
 status:"open",registration_enabled:true,waitlist_enabled:true,waitlist_count:1,
 event_date:"2026-12-09",timezone:"America/Sao_Paulo",
 host_name:"Top Link Agency",host_poppo_id:"70007",
 registration_fee_coins:null,rules:"Termos do evento",
 rounds:[{id:"33333333-4444-4555-8666-777777777777",
  number:1,start_time:"2026-12-09T22:00:00Z",status:"open",
  categories:[
   {category:"tla",available:64,total:64,registration_open:true},
   {category:"sponsor",available:0,total:0,registration_open:false},
   {category:"public",available:0,total:0,registration_open:false}
  ]}]
};
const CATALOG={events:[{
 name:EVENT.name,slug:EVENT.slug,description:"Teste 64 TLA",
 event_date:EVENT.event_date,status:"open",
 registration_enabled:true,waitlist_enabled:true,waitlist_count:1,
 rounds_count:1,public_available:0,free_total:64,
 free_by_category:{tla:64,sponsor:0,public:0},open_free:64,banner_path:null
}]};
async function serveApi(page){
 await page.route("**/*",route=>{
  const u=new URL(route.request().url());
  if(u.hostname==="127.0.0.1")return route.continue();
  if(u.pathname==="/rest/v1/rpc/tla_operational_public_status")return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"apikey, content-type","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
  if(u.pathname.endsWith("/functions/v1/tla-public-event"))
    return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:JSON.stringify(EVENT)});
  if(u.pathname.endsWith("/functions/v1/t-la-public-catalog"))
    return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:JSON.stringify(CATALOG)});
  if(u.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses"))
    return route.fulfill({status:200,contentType:"application/json",
      headers:{"access-control-allow-origin":"*"},body:"[]"});
  return route.abort("blockedbyclient");
 });
}
async function overflow(page,width){
 await page.setViewportSize({width,height:850});
 const rect=await page.evaluate(()=>({
  viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
 }));
 assert.ok(rect.scroll<=rect.viewport+3,"Horizontal overflow "+width+" "+JSON.stringify(rect));
}
async function catalogTest(browser){
 const page=await browser.newPage({viewport:{width:390,height:850}});
 await serveApi(page);
 await page.goto(BASE+"/",{waitUntil:"domcontentloaded"});
 await page.locator(".catalog-card").first().waitFor();
 const card=page.locator(".catalog-card").first();
 assert.match(await card.textContent(),/Vagas totais livres: 64/);
 assert.doesNotMatch(await card.textContent(),/Categorias com vagas:|TLA: 64/);
 assert.doesNotMatch(await card.textContent(),/Vagas públicas esgotadas/);
 assert.match(await card.textContent(),/Ver evento/);
 for(const width of [320,390,1440,1920])await overflow(page,width);
 await page.screenshot({path:path.join(OUT,"v412-catalog-tla-390.png"),animations:"disabled"});
 await page.close();
}
async function helpTest(browser){
 const page=await browser.newPage({viewport:{width:390,height:850}});
 await serveApi(page);
 await page.goto(BASE+"/?slug=v412-tla-only",{waitUntil:"domcontentloaded"});
 await page.locator("#v411-registration-open:enabled").waitFor();
 assert.equal(await page.locator("#available-slots").textContent(),"64");
 assert.equal(await page.locator("#available-categories").isVisible(),false);
 assert.equal(await page.locator(".v45-cat-tla .v49-ring").first().isVisible(),true);
 await page.locator("#v411-registration-open").click();
 await page.locator("#registration-name").fill("Nome escolhido 🔗");
 await page.locator("#registration-poppo").fill("12345678");
 const trigger=page.locator("#registration-form [data-poppo-help]");
 await trigger.click();
 const modal=page.locator("#v412-poppo-help-dialog");
 await modal.waitFor({state:"visible"});
 assert.equal(await modal.getAttribute("aria-labelledby"),"v412-poppo-help-title");
 assert.equal(await modal.locator("img").getAttribute("src"),"./GuiaID.png");
 const image=await modal.locator("img").evaluate(img=>({
  loaded:img.complete&&img.naturalWidth>0,
  width:img.naturalWidth,height:img.naturalHeight
 }));
 assert.deepEqual(image,{loaded:true,width:1634,height:962});
 assert.equal(await modal.locator(".v412-help-close").evaluate(e=>e===document.activeElement),true);
 await modal.screenshot({path:path.join(OUT,"v412-guide-modal-390.png"),animations:"disabled"});
 await modal.getByRole("button",{name:"Ampliar imagem"}).click();
 assert.equal(await modal.locator(".v412-help-zoom").getAttribute("aria-pressed"),"true");
 const canPan=await modal.locator(".v412-help-image-scroll").evaluate(el=>el.scrollWidth>el.clientWidth);
 assert.equal(canPan,true,"Wide original guide must allow horizontal pan when zoomed");
 await page.keyboard.press("Escape");
 assert.equal(await modal.isVisible(),false);
 assert.equal(await page.locator("#registration-name").inputValue(),"Nome escolhido 🔗");
 assert.equal(await page.locator("#registration-poppo").inputValue(),"12345678");
 assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
 await page.locator("#v47-waitlist-details summary").click();
 await page.locator("#v47-waitlist-name").fill("Nome na fila");
 await page.locator("#v47-waitlist-poppo").fill("87654321");
 const waitHelp=page.locator("#v47-waitlist-form [data-poppo-help]");
 await waitHelp.click();
 assert.equal(await modal.isVisible(),true);
 await modal.locator(".v412-help-close").click();
 assert.equal(await modal.isVisible(),false);
 assert.equal(await page.locator("#v47-waitlist-name").inputValue(),"Nome na fila");
 assert.equal(await page.locator("#v47-waitlist-poppo").inputValue(),"87654321");
 await waitHelp.click();
 await page.mouse.click(3,3);
 assert.equal(await modal.isVisible(),false,"Backdrop click closes help");
 for(const width of [320,360,390,1440,1920])await overflow(page,width);
 await page.setViewportSize({width:1440,height:900});
 await trigger.click();
 await modal.screenshot({path:path.join(OUT,"v412-guide-modal-1440.png"),animations:"disabled"});
 await page.close();
}
async function dateTest(browser){
 const page=await browser.newPage({viewport:{width:390,height:850}});
 const html='<!doctype html><html lang="pt-PT"><head><meta charset="UTF-8">'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v412-guide-date.css">'+
 '<style>body{background:#140e29;color:#fff;font:15px system-ui;padding:20px}</style>'+
 '</head><body><label for="ev-date">Data do evento *</label>'+
 '<input id="ev-date" type="date" required></body></html>';
 await page.setContent(html,{waitUntil:"domcontentloaded"});
 await page.addScriptTag({url:BASE+"/tla-v412-guide-date.js"});
 const input=page.locator("#ev-date");
 await input.fill("2026-12-09");
 assert.equal(await input.inputValue(),"2026-12-09");
 assert.equal(await page.locator(".v412-date-readout").first().textContent(),"09/12/26");
 await page.locator(".v412-date-control").screenshot({
  path:path.join(OUT,"v412-date-mobile-390.png"),animations:"disabled"});
 await input.fill("2026-09-12");
 assert.equal(await page.locator(".v412-date-readout").first().textContent(),"12/09/26");
 await page.evaluate(()=>{
  const input=document.createElement("input");
  input.type="date";input.id="v481-event-date-test";
  input.value="2026-12-30";document.body.append(input);
 });
 await page.waitForFunction(()=>document.querySelectorAll(".v412-date-readout").length===2);
 assert.equal(await page.locator(".v412-date-readout").nth(1).textContent(),"30/12/26");
 for(const width of [320,390,1440])await overflow(page,width);
 await page.close();
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{await catalogTest(browser);await helpTest(browser);await dateTest(browser);}
 finally{await browser.close();}
 console.log("V4.10.2 global capacity, Poppo guide and date UI: PASS");
})().catch(err=>{console.error(err);process.exitCode=1;});
