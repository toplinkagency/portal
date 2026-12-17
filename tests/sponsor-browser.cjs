"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const { chromium,firefox,webkit }=require("playwright");
const root=path.resolve(__dirname,"../events");
const eventId="50000000-0000-4000-8000-000000000001";
const ids=[1,2].map(n=>"60000000-0000-4000-8000-00000000000"+n);
const names=["STARK","777 · Patrocinador com um nome comercial extenso para o teste de acessibilidade"];
const named=ids.map((id,i)=>({category:"sponsor",sponsor_id:id,sponsor_name:names[i],total:1,available:1,registration_open:true}));
const event={id:eventId,name:"Evento de teste",slug:"evento-qa",sponsor_mode:"multiple",host_name:"Host QA",host_poppo_id:"10001",
  status:"open",registration_enabled:true,waitlist_enabled:true,waitlist_count:0,prizes:"💰 PREMIAÇÕES 1.5M ($150 R$833)\nDetalhes do prêmio",
  timezone:"America/Sao_Paulo",event_date:"2026-12-09",rules:"Respeitar o regulamento.",
  rounds:[{id:eventId,number:1,capacity:2,status:"open",start_time:"2026-12-09T22:00:00Z",categories:[{category:"sponsor",total:2,available:2,registration_open:true}],sponsor_breakdown:named}]};
async function scenario(engine) {
  const options=process.env.TLA_TEST_CHROME?{channel:"chrome"}:{};
  const browser=await engine.launch(options);
  try{
    const page=await browser.newPage({viewport:{width:320,height:780},reducedMotion:"reduce"});
    const errors=[];const submissions=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.hostname==="portal.test"){
        const name=path.posix.basename(u.pathname)||"index.html";
        if(!/^[a-zA-Z0-9._-]+$/.test(name))return route.abort();
        const file=path.join(root,name);
        try{return await route.fulfill({path:file});}catch{return route.abort();}
      }
      if(u.pathname==="/rest/v1/rpc/tla_operational_public_status")return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"apikey, content-type","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"content-type"};
      if(route.request().method()==="OPTIONS")return route.fulfill({headers,status:204});
      if(u.pathname.endsWith("/tla-public-event"))return route.fulfill({headers,json:event});
      if(u.pathname.endsWith("/super-task")){
        submissions.push(route.request().postDataJSON());
        return route.fulfill({headers,status:201,json:{success:true,position:1,waiting_count:1}});
      }
      if(u.pathname.includes("tla_v493_list_poses"))return route.fulfill({headers,json:[]});
      return route.abort();
    });
    await page.addInitScript(()=>{window.turnstile={render:(_,cfg)=>{setTimeout(()=>cfg.callback("qa-confirmation"),0);return "qa-widget";},remove(){},reset(){},getResponse:()=>"qa-confirmation"};});
    await page.goto("https://portal.test/index.html?slug=evento-qa");
    await page.locator("#event-prizes summary").waitFor();
    assert.match(await page.locator("#event-prizes summary").innerText(),/1.5M/);
    assert.equal(await page.locator("#event-prizes .detail-content").isVisible(),false);
    assert.equal(await page.locator("#motion-toggle").count(),0);
    assert.equal(await page.locator("#event-host").evaluate(n=>n.parentElement.contains(document.getElementById("event-host-poppo"))),true);
    for(const width of [320,390,768,1280,1920]){
      await page.setViewportSize({width,height:800});
      assert.equal(await page.locator("#rounds .category-name").count(),2);
      assert.match(await page.locator("#rounds").innerText(),/STARK/);
      const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll("body *")].filter(n=>n.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(n=>n.tagName+"."+n.className)}));
      assert.ok(overflow.scroll<=width+1,JSON.stringify(overflow));
    }
    await page.locator("#v47-waitlist-details summary").click();
    const country=page.getByRole("combobox",{name:"País e código de telefone"});
    await country.waitFor();
    assert.deepEqual(await country.locator("option").evaluateAll(nodes=>nodes.slice(0,4).map(n=>n.value)),["BR","PT","CO","US"]);
    const number=page.locator("#waitlist-whatsapp");
    await number.fill("11999999999");
    assert.equal(await number.inputValue(),"(11) 99999-9999");
    const consent=page.getByRole("checkbox",{name:/Autorizo/});
    assert.equal(await consent.evaluate(n=>n.required),true);
    await country.selectOption("PT");await number.fill("910000000");await consent.check();
    await page.locator("#v47-waitlist-name").fill("Pessoa QA");
    await page.locator("#v47-waitlist-poppo").fill("998811");
    await page.locator("#v47-waitlist-category").selectOption(ids[1]);
    await page.locator("#v47-waitlist-consent").check();
    await page.locator("#v47-waitlist-submit").click();
    const receipt=page.getByRole("dialog",{name:"Você está na lista de espera!"});await receipt.waitFor();
    assert.equal(submissions.length,1);const body=submissions[0];
    assert.deepEqual([body.sponsor_id,body.category,body.whatsapp,body.whatsapp_consent],[ids[1],"sponsor","+351910000000",true]);
    await receipt.getByRole("button",{name:"Entendi"}).click();
    assert.equal(await page.locator("#v47-waitlist-receipt").isVisible(),true);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
(async()=>{for(const engine of process.env.TLA_TEST_CHROME?[chromium]:[chromium,firefox,webkit])await scenario(engine);console.log("Named sponsors, international contact, confirmation and responsive layout passed.");})().catch(err=>{console.error(err);process.exitCode=1;});

