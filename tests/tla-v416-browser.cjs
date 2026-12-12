"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
// Extract exactly the GitHub disclosure, including its nested disclosures.
 // Comment-to-comment extraction also captured adjacent Notes panels.
function extractGitHubPanel(source){
 const first=source.indexOf('<details id="v416-github-panel"');
 if(first<0)throw Error("V4.16 GitHub panel missing");
 const tags=/<\/?details\b[^>]*>/gi;tags.lastIndex=first;
 let depth=0,tag;
 while((tag=tags.exec(source))){
   if(tag[0].startsWith("</"))depth--;else depth++;
   if(depth===0)return source.slice(first,tags.lastIndex);
 }
 throw Error("V4.16 GitHub panel not closed");
}
const panel=extractGitHubPanel(source).replace('id="v416-github-panel" class="v416-github-panel" hidden',
 'id="v416-github-panel" class="v416-github-panel"');
assert.ok(!panel.includes('id="tla-notes-capacity-panel"'),"GitHub fixture must not capture neighboring Notes panels");
assert.ok(panel.includes('id="v416-github-metrics"'),"GitHub metrics must remain in the fixture");
const mock={
 repository:"toplinkagency/portal",checkedAt:"2026-12-06T23:59:53Z",
 repoVisibility:"public",repoPlan:null,pagesStatus:"built",
 partial:true,summary:{level:"normal",monitoring:"partial",unavailableCount:1},
 metrics:{
  repository:{status:"available",used:25358336,limit:1e9,percent:2.5358,level:"normal",referenceType:"recommendation",note:"Referência recomendada."},
  pagesSite:{status:"available",used:8213140,limit:1e9,percent:.821314,level:"normal",referenceType:"technical",note:"Build publicado."},
  pagesTraffic:{status:"unavailable",used:null,limit:100e9,percent:null,level:"unavailable",note:"Métrica indisponível."},
  artifacts:{status:"available",used:1287063725,count:106,retentionDays:90,limit:null,percent:null,level:"unavailable",note:"Não é faturação agregada."},
  cache:{status:"available",used:0,count:0,limit:10e9,percent:0,level:"normal",referenceType:"included",note:"Referência."},
  billing:{status:"unavailable",used:null,limit:null,percent:null,level:"unavailable",note:"Métrica indisponível."}
 },
 workflowRuns:[
  {name:"TLA Events — Build and Deploy Pages",status:"completed",conclusion:"success",runAt:"2026-12-06T22:00:00Z"},
  {name:"TLA Events — Disaster Backup (encrypted)",status:"completed",conclusion:"failure",runAt:"2026-12-06T23:00:00Z"}
 ]
};
const markup='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v410-admin-layout.css">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v415-admin-design.css">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v416-github.css">'+
 '<style>body{margin:0;background:#110d22;color:#e8dcf4;font:14px system-ui}'+
 '#admin-panel{padding:16px;max-width:1260px;margin:auto}details{box-sizing:border-box}'+
 'button{background:#d0ae67;border:0;border-radius:8px} [hidden]{display:none!important}</style>'+
 '</head><body class="admin-page"><main id="admin-panel">'+
 '<strong id="admin-role">Super Administrador</strong>'+
 '<details id="v410-capacity-panel"><summary><span>Capacidade Supabase</span><span id="v410-capacity-summary-state">Normal</span></summary><div>Informações Supabase</div></details>'+
 panel+
 '<details id="v411-recovery-panel"><summary><span>Backup e recuperação</span><span id="v411-recovery-state">Backup disponível</span></summary><div>Cópia pronta</div></details>'+
 '</main></body></html>';

async function run(browserType,name){
 const browser=await browserType.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  const errors=[];page.on("pageerror",err=>errors.push(err.message));
  await page.route(BASE+"/v416-fixture",route=>route.fulfill({
    status:200,contentType:"text/html; charset=utf-8",body:markup
  }));
  await page.goto(BASE+"/v416-fixture",{waitUntil:"domcontentloaded"});
  await page.evaluate(snapshot=>{
    window.__called=0;window.__fail=false;
    window.__snapshot=snapshot;
    window.tlaV4Supabase={functions:{invoke:async(slug,{body})=>{
      window.__called++;
      if(slug!=="tla-github-capacity")throw Error("Unknown backend");
      if(window.__fail)return {data:null,error:{message:"Falha de ligação"}};
      return {data:{success:true,snapshot:window.__snapshot,stale:false,
        updated:body.action==="refresh",lastError:null},error:null};
    }}};
  },mock);
  await page.addScriptTag({url:BASE+"/tla-v415-admin-design.js"});
  await page.addScriptTag({url:BASE+"/tla-v416-github.js"});
  await page.waitForFunction(()=>document.querySelectorAll(".tla-ds-accordion").length===3);
  assert.deepEqual(await page.locator('[data-area="infrastructure"] > details').evaluateAll(nodes=>nodes.map(n=>n.id)),
    ["v410-capacity-panel","v416-github-panel","v411-recovery-panel"]);
  assert.equal(await page.locator("#v416-github-panel > summary svg.tla-ds-icon").count(),1);
  assert.equal(await page.locator("#v416-github-panel > summary svg.tla-ds-chevron").count(),1);
  assert.equal(await page.locator("#v416-github-panel").evaluate(el=>el.open),false);
  await page.locator("#v416-github-panel > summary").click();
  await page.waitForFunction(()=>document.querySelectorAll(".v416-github-card").length===6);
  assert.match(await page.locator("#v416-github-summary").textContent(),/Normal/);
  assert.match(await page.locator("#v416-github-message").textContent(),/Monitorização parcial/);
  assert.match(await page.locator("#v416-github-metrics").textContent(),/Métrica indisponível/);
  assert.match(await page.locator("#v416-github-metrics").textContent(),/106 artifacts/);
  assert.equal(await page.locator(".v416-github-card progress").count(),3);
  assert.equal(await page.locator("#v416-github-workflow-list .v416-github-workflow").count(),2);
  // A higher load changes level without route navigation or full reload.
  await page.evaluate(()=>{
    window.__snapshot={
      ...window.__snapshot,
      summary:{level:"critical",monitoring:"partial"},
      metrics:{...window.__snapshot.metrics,
       repository:{...window.__snapshot.metrics.repository,
         used:950e6,percent:95,level:"critical"}}
    };
  });
  await page.locator("#v416-github-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#v416-github-summary")?.dataset.level==="critical");
  // A failed refresh must keep last measured values but mark stale.
  await page.evaluate(()=>{window.__fail=true});
  await page.locator("#v416-github-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#v416-github-summary")?.dataset.level==="stale");
  assert.match(await page.locator("#v416-github-message").textContent(),/últimos dados válidos/);
  await page.evaluate(()=>{window.__fail=false});
  await page.locator("#v416-github-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#v416-github-summary")?.dataset.level==="critical");
  // Frontend guard never calls the server when a normal organizer is logged in.
  const calls=await page.evaluate(()=>window.__called);
  await page.evaluate(()=>{
    document.querySelector("#admin-role").textContent="Administrador";
    document.querySelector("#v416-github-panel").hidden=true;
  });
  await page.evaluate(()=>window.TLA_V416_GITHUB.refresh(true));
  assert.equal(await page.evaluate(()=>window.__called),calls);
  await page.evaluate(()=>{
    document.querySelector("#admin-role").textContent="Super Administrador";
    document.querySelector("#v416-github-panel").hidden=false;
  });
  for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
    await page.setViewportSize({width,height:940});
    const dim=await page.evaluate(()=>({
      vw:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
    }));
    assert.ok(dim.scroll<=dim.vw+3,name+" overflow at "+width+" "+JSON.stringify(dim));
    if(name==="chromium"&&[320,390,1440].includes(width)){
      await page.screenshot({path:path.join(OUT,"v416-github-"+width+".png"),
       fullPage:true,animations:"disabled"});
    }
  }
  assert.deepEqual(errors,[]);
  console.log("V4.16 "+name+" authorized UI, 6 real/unknown metric states, roles and responsive PASS");
 }finally{await browser.close();}
}
(async()=>{
 for(const [browser,name] of [[chromium,"chromium"],[firefox,"firefox"],[webkit,"webkit"]])
  await run(browser,name);
})().catch(err=>{console.error(err);process.exitCode=1;});
