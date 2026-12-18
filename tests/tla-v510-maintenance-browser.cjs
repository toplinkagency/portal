"use strict";
const assert=require("node:assert/strict");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=source.indexOf('<details id="v590-maintenance"'),last=source.indexOf("</details>",first);
assert.ok(first>=0&&last>first);
const markup=source.slice(first,last+10)+"</details>";
const modules=["global","events_public","events_admin","financeiro","notes","automation","admin_access"];
async function run(engine){
 const browser=await engine.launch({headless:true});
 try{
  const page=await browser.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(BASE+"/v510-maintenance-fixture",route=>route.fulfill({contentType:"text/html",body:'<!doctype html><main id="admin-panel"><span id="admin-role">Super Administrador</span>'+markup+'</main>'}));
  await page.goto(BASE+"/v510-maintenance-fixture");
  await page.evaluate(modules=>{
   const realNow=Date.now;window.offset=0;Date.now=()=>realNow()+window.offset;
   window.calls=0;window.writes=0;window.mode="ok";
   window.fixture={states:modules.map(module=>({module,mode:"online",effective:"online",revision:1,title:"Aviso",message:"Mensagem",auto_resume:false})),history:[]};
   window.api={rpc:async name=>{
    if(name!=="tla_operational_admin_status"){window.writes++;throw Error("Unexpected write");}
    window.calls++;
    if(window.mode==="failure")return {error:{code:"503"}};
    if(window.mode==="pending")return new Promise(resolve=>{window.finish=()=>resolve({data:window.fixture});});
    return {data:window.fixture};
   }};
  },modules);
  await page.addScriptTag({url:BASE+"/tla-v590-maintenance.js"});
  await page.evaluate(()=>window.TLA_MAINTENANCE.start(window.api,"synthetic",true));
  const panel=page.locator("#v590-maintenance");
  await panel.locator(":scope > summary").click();
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").dataset.level==="normal");
  assert.notEqual(await page.locator("#v590-last-check").textContent(),"Não confirmado");
  const refresh=page.locator("#v590-refresh");
  await page.evaluate(()=>{window.mode="pending";});
  await refresh.click();
  await page.waitForFunction(()=>typeof window.finish==="function");
  await page.evaluate(()=>{document.getElementById("v590-refresh").onclick();});
  assert.equal(await page.evaluate(()=>window.calls),2,"One outstanding read per session");
  assert.equal(await page.locator("#v590-quick-emergency").isDisabled(),true);
  await page.evaluate(()=>window.finish());
  await page.waitForFunction(()=>!document.getElementById("v590-refresh").disabled);
  const reason=panel.locator('form[data-module="global"] textarea[name="reason"]');
  await reason.fill("Rascunho preservado");
  await page.evaluate(()=>{window.mode="failure";});
  page.once("dialog",d=>d.accept());await refresh.click();
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").textContent==="Não confirmado"&&!document.getElementById("v590-refresh").disabled);
  assert.equal(await reason.inputValue(),"Rascunho preservado");
  assert.equal(await panel.locator('form[data-module="global"] button[type="submit"]').isDisabled(),true);
  await page.evaluate(()=>{window.mode="ok";});
  page.once("dialog",d=>d.dismiss());await refresh.click();
  assert.equal(await reason.inputValue(),"Rascunho preservado");
  page.once("dialog",d=>d.accept());await refresh.click();
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").dataset.level==="normal");
  await page.evaluate(()=>{window.offset=301000;document.dispatchEvent(new Event("visibilitychange"));});
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").textContent==="Informação desatualizada");
  assert.equal(await page.locator("#v590-quick-emergency").isDisabled(),true);
  await page.evaluate(()=>{window.mode="pending";});
  await refresh.click();
  await page.waitForFunction(()=>typeof window.finish==="function");
  await page.evaluate(()=>{window.TLA_MAINTENANCE.start(window.api,"other",false);window.finish();});
  assert.equal(await panel.isVisible(),false);
  assert.equal(await page.locator("#v590-cards form").count(),0);
  assert.equal(await page.evaluate(()=>window.writes),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{for(const engine of [chromium,firefox,webkit])await run(engine);console.log("Maintenance status freshness, read deduplication, draft preservation and role isolation PASS");})().catch(error=>{console.error(error);process.exitCode=1;});
