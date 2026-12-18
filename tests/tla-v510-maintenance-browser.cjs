"use strict";
const assert=require("node:assert/strict");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=source.indexOf('<details id="v590-maintenance"'),last=source.indexOf('<details id="v410-capacity-panel"',first);
assert.ok(first>=0&&last>first);
const markup=source.slice(first,last);
const modules=["global","events_public","events_admin","financeiro","notes","automation","admin_access"];
async function run(engine){
 console.log("V5.10 maintenance fixture:",engine.name());
 const browser=await engine.launch({headless:true});
 const page=await browser.newPage();
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.route(BASE+"/v510-maintenance-fixture",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:'<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"></head><body><main id="admin-panel"><span id="admin-role">Super Administrador</span>'+markup+'</main></body></html>'}));
  await page.goto(BASE+"/v510-maintenance-fixture");
  assert.equal(await page.evaluate(()=>document.characterSet),"UTF-8","Fixture and external scripts must be decoded as UTF-8");
  await page.evaluate(modules=>{
   const realNow=Date.now;window.offset=0;Date.now=()=>realNow()+window.offset;
   window.calls=0;window.writes=0;window.fixtureMode="ok";
   // Model the user decision at the browser confirmation boundary. This avoids
   // native modal timing in this isolated fixture; production confirm is unchanged.
   window.confirmations=[];window.confirmDecisions=[];
   window.confirm=prompt=>{window.confirmations.push(prompt);if(!window.confirmDecisions.length)throw Error("Unexpected confirmation");return window.confirmDecisions.shift();};
   window.fixture={states:modules.map(module=>({module,mode:"online",effective:"online",revision:1,title:"Aviso",message:"Mensagem",auto_resume:false})),history:[]};
   window.api={rpc:async name=>{
    if(name!=="tla_operational_admin_status"){window.writes++;throw Error("Unexpected write");}
    window.calls++;
    if(window.fixtureMode==="failure")return {error:{code:"503"}};
    if(window.fixtureMode==="pending")return new Promise(resolve=>{window.finish=()=>{delete window.finish;resolve({data:window.fixture});};});
    return {data:window.fixture};
   }};
  },modules);
  await page.addScriptTag({url:BASE+"/tla-v590-maintenance.js"});
  await page.evaluate(()=>window.TLA_MAINTENANCE.start(window.api,"synthetic",true));
  const panel=page.locator("#v590-maintenance");
  await panel.locator(":scope > summary").click();
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").dataset.level==="normal");
  assert.match(await page.locator("#v590-last-check").textContent(),/ \(Portugal\)$/,"A successful read must display the verified timestamp");
  const refresh=page.locator("#v590-refresh");
  await page.evaluate(()=>{window.fixtureMode="pending";});
  await refresh.click();
  await page.waitForFunction(()=>typeof window.finish==="function");
  await page.evaluate(()=>{document.getElementById("v590-refresh").onclick();});
  assert.equal(await page.evaluate(()=>window.calls),2,"One outstanding read per session");
  assert.equal(await page.locator("#v590-quick-emergency").isDisabled(),true);
  assert.equal(await page.locator("#v590-cards").evaluate(n=>n.inert),true,"Forms cannot be edited during a refresh");
  await page.evaluate(()=>window.finish());
  await page.waitForFunction(()=>!document.getElementById("v590-refresh").disabled);
  const reason=panel.locator('form[data-module="global"] textarea[name="reason"]');
  await reason.fill("Rascunho preservado");
  await page.evaluate(()=>{window.fixtureMode="failure";window.confirmDecisions.push(true);});
  await refresh.click();
  assert.equal(await page.evaluate(()=>window.confirmations.length),1,"Refresh must request confirmation for a dirty form");
  assert.match(await page.evaluate(()=>window.confirmations[0]),/alterações não guardadas/);
  await page.waitForFunction(()=>window.calls===3);
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").textContent==="Não confirmado"&&!document.getElementById("v590-refresh").disabled);
  assert.equal(await reason.inputValue(),"Rascunho preservado");
  assert.equal(await panel.locator('form[data-module="global"] button[type="submit"]').isDisabled(),true);
  assert.equal(await page.locator("#v590-cards").evaluate(n=>n.inert),false,"Failed read preserves editable drafts");
  await page.evaluate(()=>{window.fixtureMode="ok";window.confirmDecisions.push(false);});
  await refresh.click();
  assert.equal(await page.evaluate(()=>window.confirmations.length),2);
  assert.equal(await page.evaluate(()=>window.calls),3,"Cancelling refresh must not send a request");
  assert.equal(await reason.inputValue(),"Rascunho preservado");
  await page.evaluate(()=>window.confirmDecisions.push(true));
  await refresh.click();
  await page.waitForFunction(()=>window.calls===4);
  assert.equal(await page.evaluate(()=>window.confirmations.length),3);
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").dataset.level==="normal"&&!document.getElementById("v590-refresh").disabled);
  assert.equal(await reason.inputValue(),"","Only a successful confirmed refresh may replace the draft");
  await page.evaluate(()=>{window.offset=301000;document.dispatchEvent(new Event("visibilitychange"));});
  await page.waitForFunction(()=>document.getElementById("v590-quick-state").textContent==="Informação desatualizada");
  assert.equal(await page.locator("#v590-quick-emergency").isDisabled(),true);
  await page.evaluate(()=>{window.fixtureMode="pending";});
  await refresh.click();
  await page.waitForFunction(()=>window.calls===5&&typeof window.finish==="function");
  await page.evaluate(()=>{window.TLA_MAINTENANCE.start(window.api,"other",false);window.finish();});
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
  assert.equal(await panel.isVisible(),false);
  assert.equal(await page.locator("#v590-cards form").count(),0);
  assert.equal(await page.evaluate(()=>window.writes),0);
  assert.deepEqual(await page.evaluate(()=>window.confirmDecisions),[]);
  assert.deepEqual(errors,[]);
  console.log("V5.10 maintenance fixture PASS:",engine.name());
 }catch(error){
  console.error("Maintenance fixture failed:",engine.name(),await page.evaluate(()=>({calls:window.calls,confirmations:window.confirmations,remainingDecisions:window.confirmDecisions,state:document.getElementById("v590-quick-state")?.textContent,feedback:document.getElementById("v590-feedback")?.textContent,refreshDisabled:document.getElementById("v590-refresh")?.disabled})),errors);
  throw error;
 }finally{await browser.close();}
}
(async()=>{for(const engine of [chromium,firefox,webkit])await run(engine);console.log("Maintenance status freshness, read deduplication, draft preservation and role isolation PASS");})().catch(error=>{console.error(error);process.exitCode=1;});
