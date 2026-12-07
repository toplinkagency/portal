"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const base="http://127.0.0.1:8765";
const id="00000000-0000-4000-8000-000000000075";
async function exercise(browser,width,engine) {
  const page=await browser.newPage({viewport:{width,height:900},locale:"pt-PT"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(id=>{
    const event={event_id:id,event_name:"Ensaio de inscrições",event_status:"open",event_slug:"ensaio",event_date:"2026-12-15",archived:false,rounds_count:2,registrations_count:0};
    window.writes=[];window.apiError=false;
    const mock={auth:{getUser:async()=>({data:{user:{id:"qa"}}}),onAuthStateChange:()=>({data:{subscription:{}}}),
      getSession:async()=>({data:{session:null}}),signOut:async()=>({})},
      from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})}),functions:{invoke:async()=>({data:null,error:{message:"Sem dados"}})},
      rpc:async(name,args)=>{
        if(name==="tla_admin_login_state_v2")return {data:[{role:"super_admin",is_active:true,account_status:"active",must_change_password:false}]};
        if(name==="tla_v5_dashboard")return {data:{as_of:new Date().toISOString(),totals:{events:0,capacity:0,confirmed:0,reserved:0,pending:0,waiting:0,public:0,sponsor:0,tla:0},events:[],agenda:[],operations:[],trend:{current:0,previous:0}}};
        if(name==="tla_v5_automation_view")return window.apiError?{error:{message:"Falha de ligação"}}:{data:{events:[event],top:[],total:0,items:[],failed:0,scheduled:0,done7:0,paused:false,release_counts:{tla:4,sponsor:2},history:[],engine:{enabled:false}}};
        if(name==="tla_v5_library")return {data:[]};
        if(name==="tla_v5_automation_command"){window.writes.push(args);return {data:{state:"scheduled"}};}
        if(name==="tla_admin_list_events")return {data:[event]};
        return {data:[]};}};
    window.qaAutomation=mock;
  },id);
  await page.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin===base)return route.continue();
    if(url.href.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js"))return route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},body:"export const createClient=()=>window.qaAutomation;"});
    return route.abort();});
  try{
    await page.goto(base+"/admin.html");await page.locator("#v5a-overview").getByText("Sem automatizações.").waitFor();
    await page.locator("#v5a-all").click();let dlg=page.getByRole("dialog");await dlg.getByLabel("Evento",{exact:true}).selectOption(id);
    await dlg.getByRole("button",{name:"Agendar operação"}).click();
    dlg=page.getByRole("dialog");await dlg.getByLabel("Operação",{exact:true}).selectOption("release");
    await dlg.getByLabel("Categoria",{exact:true}).selectOption("sponsor");
    await dlg.getByText(/2 vagas livres elegíveis agora/).waitFor();
    await dlg.getByLabel("Data e hora de Brasília").fill("2026-12-15T19:00");
    await dlg.getByRole("button",{name:"Rever cronograma"}).click();
    assert.equal(await page.evaluate(()=>window.writes.length),0);
    assert.ok(await dlg.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    if(engine==="chromium"&&[360,1440].includes(width)){
      fs.mkdirSync("test-results",{recursive:true});
      await page.screenshot({path:path.join("test-results","pilar02-"+width+".png")});
    }
    await dlg.getByRole("button",{name:"Confirmar programação"}).click();
    await page.waitForFunction(()=>window.writes.length===1);
    const cmd=await page.evaluate(()=>window.writes[0]);assert.equal(cmd.p_data.local_at,"2026-12-15T19:00");
    assert.equal(cmd.p_data.category,"sponsor");assert.equal(cmd.p_event,id);
    await page.keyboard.press("Escape");assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
  }catch(error){console.error(engine,width,await page.locator("dialog").allTextContents(),await page.locator("#v5a-feedback").textContent(),errors);throw error;}finally{await page.close();}
}
(async()=>{for(const [name,engine] of [["chromium",chromium],["firefox",firefox],["webkit",webkit]]){
  const browser=await engine.launch();try{for(const width of [320,360,393,430,768,1024,1280,1440,1920])await exercise(browser,width,name);}
  finally{await browser.close();}
}console.log("Pilar 02: 27 desktop/mobile browser configurations passed.");})().catch(err=>{console.error(err);process.exitCode=1;});
