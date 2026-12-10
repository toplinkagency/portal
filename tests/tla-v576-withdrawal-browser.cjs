"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const read=p=>fs.readFileSync(path.resolve(__dirname,"../events",p),"utf8");
const markup=read("index.html").match(/<section id="v576-public"[\s\S]*?<\/section>/)?.[0];
assert.ok(markup,"Actual public withdrawal markup must exist");
const fixture="<!doctype html><meta name='viewport' content='width=device-width, initial-scale=1'><style>"+read("tla-v576-withdrawal.css")+"</style>"+markup;
(async()=>{
 for(const [name,engine] of [["chromium",chromium],["firefox",firefox],["webkit",webkit]]){
  const browser=await engine.launch();
  try{
   for(const width of [320,1280]){
    const page=await browser.newPage({viewport:{width,height:800}});
    await page.setContent(fixture);
    await page.evaluate(()=>{
      window.qaRequests=0;window.qaCode="DEADLINE_EXPIRED";
      window.turnstile={render(_node,opts){queueMicrotask(()=>opts.callback("test-token"));return 1},reset(){},remove(){}};
      window.fetch=async()=>{window.qaRequests++;return {ok:false,json:async()=>({code:window.qaCode})};};
    });
    await page.addScriptTag({content:read("tla-v576-withdrawal-public.js")});
    const snapshot=(closed)=>({id:"test-event",withdrawal_requests_enabled:true,withdrawal_deadline:new Date(Date.now()+(closed?-3600000:3600000)).toISOString(),withdrawal_server_time:new Date().toISOString(),withdrawal_deadline_expired:closed});
    await page.evaluate(x=>window.TLA_V576_PUBLIC.update(x),snapshot(false));
    assert.equal(await page.locator("#v576-details").evaluate(x=>x.open),false);
    await page.locator("#v576-details summary").click();
    assert.equal(await page.locator("#v576-form").isVisible(),true);
    await page.locator("#v576-poppo").fill("001234");
    await page.locator("#v576-reason").fill("Não poderei participar");
    await page.locator("#v576-confirm").check();
    await page.locator("#v576-submit").click();
    await page.locator("#v576-deadline").waitFor({state:"visible"});
    assert.equal(await page.locator("#v576-form").isVisible(),false);
    assert.equal(await page.evaluate(()=>window.qaRequests),1);
    // A fresh closed snapshot must not load a form or issue a request.
    await page.evaluate(x=>window.TLA_V576_PUBLIC.update({...x,id:"closed-event"}),snapshot(true));
    await page.locator("#v576-details summary").click();
    assert.equal(await page.locator("#v576-deadline").isVisible(),true);
    assert.equal(await page.locator("#v576-form").isVisible(),false);
    assert.equal(await page.evaluate(()=>window.qaRequests),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.close();
   }
   console.log(name+": withdrawal cutoff UI and server rejection PASS");
  }finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
