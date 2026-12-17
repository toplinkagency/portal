"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const base = "http://127.0.0.1:8765";
const output = path.join(__dirname,"../test-results");
fs.mkdirSync(output,{recursive:true});

async function scenario(browser, width, superAdmin) {
  const page = await browser.newPage({viewport:{width,height:900},locale:"pt-PT"});
  const ev = {id:"00000000-0000-4000-8000-000000000001",name:"Chair Challenge",day:"2026-12-09",
    first_time:"2026-12-09T22:00:00Z",capacity:64,confirmed:37,pending:4,waiting:3,archived:false,status:"open"};
  const result = {as_of:"2026-12-07T14:00:00Z",from:"2026-12-07",to:"2026-12-13",
    totals:{events:1,capacity:64,confirmed:37,reserved:41,pending:4,waiting:3,tla:20,sponsor:4,public:13},
    events:[ev],operations:[{...ev,kind:"pending"}],agenda:[ev],trend:{current:37,previous:27}};
  await page.addInitScript(({superAdmin,result}) => {
    const uid = superAdmin ? "super-qa" : "organizer-qa";
    window.qaCalls = []; window.qaMode = "ok";window.qaManual=[];window.qaOperationalCalls=[];
    window.qaClient = {
      auth:{getUser:async()=>({data:{user:{id:uid}}}),onAuthStateChange:()=>({data:{subscription:{}}}),
        getSession:async()=>({data:{session:null}}),signOut:async()=>({})},
      from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})}),
      functions:{invoke:async()=>({data:null,error:{message:"Indisponível"}})},
      rpc:async(name,args)=>{
        if (name==="tla_admin_login_state_v2") return {data:[{role:superAdmin?"super_admin":"organizer",is_active:true,account_status:"active",must_change_password:false}]};
        if(name==="tla_operational_admin_status"){window.qaOperationalCalls.push(name);return {data:{states:["global","events_public","events_admin","financeiro","notes","automation","admin_access"].map(module=>({module,mode:"online",effective:"online",revision:1,title:"Manutenção temporária",message:"Tente novamente mais tarde.",starts_at:null,ends_at:null,auto_resume:false})),history:[]}};}
        if(name==="tla_v576_dashboard_metrics")return {data:{pending:1,approved:2,recovered_seats:1,withdrawal_rate:10},error:null};
        if (name==="tla_v5_dashboard") {
          window.qaCalls.push(args);
          if(window.qaMode==="expired")return {error:{code:"42501"}};
          if(window.qaMode==="error")return {error:{code:"503"}};
          if(window.qaMode==="empty")return {data:{...result,agenda:[],operations:[],events:[],totals:{...result.totals,events:0}}};
          return {data:result};
        }
        if(name==="tla_v471_admin_available_slots")return {data:[{round_id:"00000000-0000-4000-8000-000000000002",round_number:1,category:"tla",available:1,start_time:"2026-12-09T22:00:00Z"}]};
        if(name==="tla_admin_add_participant"){window.qaManual.push(args);return {data:args.p_request_id};}
        if(name==="tla_admin_list_events")return {data:[{event_id:result.events[0].id,event_name:"Chair Challenge",
          event_status:"open",event_slug:"chair-qa",event_date:"2026-12-09",archived:false,rounds_count:8,registrations_count:41}]};
        return {data:[]};
      }
    };
  },{superAdmin,result});
  await page.route("**/*",route => {
    const url = new URL(route.request().url());
    if(url.origin===base)return route.continue();
    if(url.href.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js"))
      return route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},
        body:"export const createClient = () => window.qaClient;"});
    return route.abort();
  });
  await page.goto(base+"/admin.html");
  await page.locator("#v5-data").waitFor();
  assert.equal(await page.locator("#v5-kpis strong").allTextContents().then(x=>x.join("|")),"1|37|64,1%|4");
  assert.equal(await page.locator("#v5-infra").isVisible(),superAdmin);
  assert.equal(await page.locator("#v5-overview #v590-quick").count(),0);
  assert.equal(await page.locator("#v590-maintenance").isVisible(),false);
  if(superAdmin){
   await page.waitForFunction(()=>window.qaOperationalCalls.length>0&&document.getElementById("v590-maintenance").hidden===false);
  }else{
   assert.equal(await page.locator("#v590-maintenance").getAttribute("hidden"),"");
   assert.equal(await page.evaluate(()=>window.qaOperationalCalls.length),0);
  }
  assert.equal(await page.locator("#events-section").isVisible(),false);
  assert.equal(await page.locator("#v5-kpis").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),width<=760?2:4);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  if (width===1440 || width===390) await page.screenshot({path:path.join(output,"v5-dashboard-"+width+".png"),fullPage:true});
  await page.locator('[data-metric="occupancy"]').click();
  assert.match(await page.locator("#v5-detail-list").innerText(),/41\/64 vagas/);
  await page.locator("#v5-close-detail").click();
  await page.locator("#v5-agenda button").first().click();
  await page.waitForFunction(()=>document.querySelector("#events-section")?.open);
  assert.equal(await page.locator("#v5-data").isVisible(),false);
  if(superAdmin){
   const operational=page.locator('[data-area="infrastructure"] > #v590-maintenance');
   await operational.waitFor({state:"visible"});
   assert.equal(await operational.locator(":scope > summary svg.tla-ds-icon").count(),1);
   assert.equal(await operational.locator(":scope > summary svg.tla-ds-chevron").count(),1);
   assert.equal(await operational.evaluate(n=>n.open),false);
   await operational.locator(":scope > summary").click();
   await operational.locator("#v590-quick-emergency").waitFor({state:"visible"});
   await page.waitForFunction(()=>document.getElementById("v590-quick-state").textContent==="Operacional");
   await operational.locator("#v590-quick-emergency").click();
   assert.equal(await operational.locator('form[data-module="global"] select[name="mode"]').inputValue(),"emergency");
   assert.equal(await operational.locator('form[data-module="global"] textarea[name="reason"]').inputValue(),"");
   await operational.locator(":scope > summary").click();
   assert.equal(await operational.locator("#v590-quick-emergency").isVisible(),false);
  }else assert.equal(await page.locator("#v590-maintenance").isVisible(),false);
  const card=page.locator("#admin-events .event-card").first();
  const toggle=card.locator(".v481-event-toggle");
  if(await toggle.getAttribute("aria-expanded")==="false")await toggle.click();
  const people=card.locator(".v52-event-people");
  await people.locator(":scope > summary").click();
  assert.equal(await people.locator(".v481-participants-button,.v481-manage-groups,.v47-waitlist-admin").count(),3);
  const audit=card.locator(".v52-event-audit");
  await audit.waitFor({state:"attached"});
  assert.equal(await card.locator(".v420-lifecycle-actions").count(),superAdmin?1:0);
  if(superAdmin)assert.ok(await audit.evaluate(el=>el.nextElementSibling?.classList.contains("v420-lifecycle-actions")));
  await people.locator(".v481-participants-button").click();
  await people.getByRole("button",{name:"Adicionar participante",exact:true}).click();
  const form=page.locator(".v52-manual-dialog");
  await form.getByLabel("Nome na Poppo Live").fill("Participante de teste");
  await form.getByLabel("ID Poppo").fill("800011");
  await form.getByRole("button",{name:"Adicionar participante",exact:true}).click();
  await form.waitFor({state:"detached"});
  assert.equal(await page.evaluate(()=>window.qaManual[0].p_category),"tla");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('#v5-nav [data-view="overview"]').click();
  await page.locator("#v5-period").selectOption("last30");
  await page.waitForFunction(()=>window.qaCalls.at(-1)?.p_period==="last30");
  await page.reload();
  await page.locator("#v5-data").waitFor();
  assert.equal(await page.locator("#v5-period").inputValue(),"last30");
  for (const [mode,expected] of [["error","stale"],["empty","ok"],["expired","error"]]) {
    await page.evaluate(m=>{window.qaMode=m;},mode);
    await page.locator("#v5-refresh").click();
    await page.waitForFunction(s=>document.querySelector("#v5-status").dataset.state===s,expected);
    if(mode==="empty") assert.match(await page.locator("#v5-agenda").innerText(),/Sem próximos/);
    if(mode==="expired") assert.equal(await page.locator("#v5-data").isVisible(),false);
  }
  await page.close();
}
(async()=>{
  for(const [engine,cases] of [[chromium,[[1440,true],[320,false]]],[webkit,[[390,true]]]]) {
    const browser = await engine.launch();
    try { for(const [width,role] of cases) await scenario(browser,width,role); }
    finally { await browser.close(); }
  }
  console.log("Executive dashboard: admin entry, drill-down, permissions, filters, states and responsive layout passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
