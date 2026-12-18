"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const { chromium,firefox,webkit,devices }=require("playwright");
const out=path.resolve(__dirname,"../test-results");
fs.mkdirSync(out,{recursive:true});
const origin="http://127.0.0.1:8765",baseline="http://127.0.0.1:8766";
const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const tomorrow=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
const id="a1234567-0000-4000-8000-000000000001";
const banner=id+"/a1234567-0000-4000-8000-000000000002.png";
const round=(number,start,values)=>({id:id.slice(0,-1)+number,number,status:"open",start_time:start,
 categories:["tla","sponsor","public"].map((category,i)=>({category,total:values[i][0],available:values[i][1],registration_open:true}))});
const events=[
 {slug:"musica",name:"Desafio de Música",open_free:5,free_total:5,registration_enabled:true,banner_path:banner,waitlist_enabled:false,rounds_count:3},
 {slug:"chair",name:"Chair Challenge · Edição internacional",open_free:0,free_total:4,registration_enabled:false,banner_path:null,waitlist_enabled:true,rounds_count:1},
 {slug:"party",name:"Party Elimination",open_free:0,free_total:0,registration_enabled:true,banner_path:null,waitlist_enabled:true,rounds_count:1}
].map(e=>({...e,event_date:day,status:"open",description:"Encontro da comunidade TOP LINK. Confira os grupos e horários do evento."}));
const detail={...events[0],id,timezone:"America/Sao_Paulo",host_name:"TOP LINK",prizes:"🏆 Prêmio especial\nBônus da final",rules:"Respeitar o regulamento.",
 rounds:[round(1,day+"T22:00:00Z",[[8,5],[0,0],[0,0]]),round(2,tomorrow+"T13:00:00Z",[[1,0],[1,1],[0,0]]),round(3,tomorrow+"T14:00:00Z",[[1,0],[2,1],[3,2]])]};
const report={};
async function fixture(context){
 const counts={catalog:0,details:0,writes:0};
 await context.route("**/*",route=>{
   const url=new URL(route.request().url()),resource=url.pathname;
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
   if(["127.0.0.1","localhost"].includes(url.hostname))return route.continue();
   const headers={"access-control-allow-origin":"*"};
   if(resource.endsWith("/t-la-public-catalog")){counts.catalog++;return route.fulfill({headers,json:{events}});}
   if(resource.endsWith("/tla-public-event")){counts.details++;return route.fulfill({headers,json:{...detail,slug:url.searchParams.get("slug")}});}
   if(resource.endsWith("/tla_v493_list_poses"))return route.fulfill({headers,json:[]});
   if(resource.includes("/tla-event-banners/"))return route.fulfill({headers,contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#52165d"/><stop offset="1" stop-color="#121126"/></linearGradient></defs><rect width="360" height="360" fill="url(#a)"/><circle cx="292" cy="58" r="115" fill="none" stroke="#925bb0" stroke-width="12"/><path d="M56 219v-39m18 61v-92m18 79v-65m18 102v-128m18 109v-85m18 60v-35" stroke="#e8c477" stroke-width="8"/><text x="30" y="306" fill="white" font-size="26" font-family="sans-serif">Desafio de Música</text></svg>'});
   if(route.request().method()==="POST"&&!resource.includes("/rpc/"))counts.writes++;
   return route.abort();
 });return counts;
}
async function shot(page,name){await page.screenshot({path:path.join(out,"v51-"+name+".png"),animations:"disabled"});}
async function measure(browser,site,label,{runs=3,log=true}={}){
 const samples=[];
 for(let run=0;run<runs;run++){
   const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
   const counters=await fixture(context);const page=await context.newPage();
   let requestCount=0,pageErrors=0,httpErrors=0;
   page.on("request",()=>requestCount++);
   page.on("pageerror",()=>pageErrors++);
   page.on("response",response=>{if(response.status()>=400)httpErrors++;});
   await page.addInitScript(()=>{
     window.lab={lcp:null,cls:0,interaction:null,shifts:[],longTasks:0,longTaskMs:0};
     for(const [type,apply] of [["largest-contentful-paint",e=>window.lab.lcp=e.startTime],
       ["layout-shift",e=>{if(!e.hadRecentInput){window.lab.cls+=e.value;window.lab.shifts.push([Math.round(e.value*1000)/1000,(e.sources||[]).map(s=>[s.node?.id||s.node?.className||s.node?.nodeName, Math.round(s.previousRect.y), Math.round(s.currentRect.y)]).slice(0,4)]);}}],
       ["event",e=>{if(e.interactionId)window.lab.interaction=Math.max(window.lab.interaction||0,e.duration);}],
       ["longtask",e=>{window.lab.longTasks++;window.lab.longTaskMs+=e.duration;}]])
       if(PerformanceObserver.supportedEntryTypes.includes(type))new PerformanceObserver(list=>list.getEntries().forEach(apply)).observe({type,buffered:true,durationThreshold:16});
   });
   await page.goto(site+"/",{waitUntil:"domcontentloaded"});await page.locator(".catalog-card").first().waitFor();
   const catalogReadyMs=await page.evaluate(()=>performance.now());
   await page.waitForLoadState("networkidle");
   const initialCls=await page.evaluate(()=>window.lab.cls);
   await page.locator("#catalog-refresh").click();await page.waitForLoadState("networkidle");
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const timings=await page.evaluate(()=>({...window.lab,domMs:performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd,
     navigationBytes:performance.getEntriesByType("navigation")[0].transferSize,
     resourceEntries:performance.getEntriesByType("resource").length,
     bytes:performance.getEntriesByType("resource").reduce((n,r)=>n+(r.transferSize||0),0)}));
   samples.push({...timings,initialCls,catalogReadyMs,requestCount,pageErrors,httpErrors,api:{...counters}});
   if(!run&&label==="before"){await shot(page,"before-mobile");await page.setViewportSize({width:1440,height:900});await shot(page,"before-desktop");}
   await context.close();
 }
 if(log)console.log("PUBLIC_LAB_"+label.toUpperCase()+" "+JSON.stringify(samples));
 return samples;
}
async function fits(page,label){
 const size=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,
   elements:[...document.querySelectorAll("body *")].filter(n=>n.getBoundingClientRect().right>innerWidth+1&&n.getBoundingClientRect().width>0)
     .slice(0,18).map(n=>[n.tagName,n.id,String(n.className),Math.round(n.getBoundingClientRect().right)])}));
 if(size.scroll>size.viewport+1)await shot(page,"overflow-"+label.replace(/\s+/g,"-"));
 assert.ok(size.scroll<=size.viewport+1,label+" "+JSON.stringify(size));
}
async function testEngine(engine,name){
 const browser=await engine.launch(name==="windows-edge"?{channel:"msedge"}:name==="windows-chrome"?{channel:"chrome"}:{});try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},timezoneId:"Europe/Lisbon",reducedMotion:"reduce"});
   const counters=await fixture(ctx),page=await ctx.newPage(),errors=[];
   page.on("pageerror",error=>errors.push(error.message));page.setDefaultTimeout(7500);
   // A delayed initial operational response must not expose the catalog,
   // registration controls or a transient footer before availability is known.
   let releaseInitial;
   const initialGate=new Promise(resolve=>{releaseInitial=resolve;});
   let initialRequested=false,initialFailed=true;
   const statusRoute="**/rpc/tla_operational_public_status";
   await page.route(statusRoute,async route=>{
     const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"};
     if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
     if(!initialRequested){initialRequested=true;await initialGate;}
     return route.fulfill(initialFailed?{status:503,headers,json:{}}:{headers,json:{mode:"online"}});
   });
   try{
     await page.goto(origin+"/",{waitUntil:"domcontentloaded"});
     await page.locator("body[data-tla-operational-checking]").waitFor();
     assert.equal(await page.locator("#v590-public-status").isVisible(),true);
     assert.equal(await page.locator("main").evaluate(n=>n.inert),true);
     assert.equal(await page.locator("main").isVisible(),false);
     assert.equal(await page.locator("footer").isVisible(),false);
     assert.equal(await page.locator("#v590-public-retry").isDisabled(),true);
     assert.equal(counters.writes,0);
   }finally{releaseInitial();}
   await page.locator("#v590-public-title").getByText("Disponibilidade não confirmada",{exact:true}).waitFor();
   await page.locator("#v590-public-retry").waitFor();
   assert.equal(await page.locator("body").getAttribute("data-tla-operational-checking"),null);
   assert.equal(await page.locator("footer").isVisible(),true);
   assert.equal(await page.locator("main").isVisible(),false);
   initialFailed=false;
   await page.locator("#v590-public-retry").click();
   await page.locator(".catalog-card").first().waitFor();
   assert.equal(await page.locator("main").evaluate(n=>n.inert),false);
   assert.equal(await page.locator("footer").isVisible(),true);
   await page.unroute(statusRoute);
   assert.equal(await page.locator(".catalog-card").count(),3);
   let operationalMode="maintenance";
   await page.route("**/rpc/tla_operational_public_status",route=>route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:operationalMode,title:"Manutenção QA",message:"Aviso de teste"}})}));
   await page.evaluate(()=>window.dispatchEvent(new Event("online")));
   await page.locator("#v590-public-status").getByText("Manutenção QA").waitFor();
   assert.equal(await page.locator(".catalog-card").first().isVisible(),false);
   assert.equal(await page.locator("main").evaluate(n=>n.inert),true);
   operationalMode="online";
   await page.locator("#v590-public-retry").click();
   await page.locator(".catalog-card").first().waitFor();
   assert.equal(await page.locator("main").evaluate(n=>n.inert),false);
   await page.unroute("**/rpc/tla_operational_public_status");
   const initial=counters.catalog;
   await page.locator("#event-search").fill("MUSICA");
   assert.equal(await page.locator(".catalog-card").count(),1);assert.equal(counters.catalog,initial);
   await page.locator("#event-search").fill("inexistente");await page.getByText("Nenhum evento corresponde",{exact:false}).waitFor();
   await page.locator("#clear-search").click();
   await page.locator('[data-filter="open"]').click();assert.equal(await page.locator(".catalog-card").count(),1);
   await page.locator('[data-filter="wait"]').click();assert.equal(await page.locator(".catalog-card").count(),2);
   await page.locator('[data-filter="all"]').click();
   for(const width of [320,360,375,390,393,412,414,430,480,600,768,820,1024,1280,1440,1920,2560]){
     await page.setViewportSize({width,height:900});
     await fits(page,name+" catalog "+width);
   }
   for(const width of [390,1440]){
     await page.setViewportSize({width,height:width===390?844:900});
     for(const view of ["grid","list","calendar"]){
       await page.locator('#view-switch [data-view="'+view+'"]').click();
       if(view==="list"){
         const dates=await page.locator(".catalog-date").evaluateAll(nodes=>nodes.every(el=>{
           const box=el.getBoundingClientRect(),media=el.closest(".v493-catalog-media").getBoundingClientRect();
           const range=document.createRange();range.selectNodeContents(el);
           const text=range.getBoundingClientRect();
           return getComputedStyle(el).whiteSpace==="nowrap"&&el.scrollWidth<=el.clientWidth+1&&text.left>=Math.max(box.left,media.left)-1&&text.right<=Math.min(box.right,media.right)+1;
         }));
         assert.ok(dates,"Date must fit on a single line");
       }
       if(view==="calendar"){
         assert.ok(await page.locator('.month-days .has-event .day-events').count()>0);
         // Group schedules can redraw the calendar while the catalog is open.
         await page.waitForFunction(()=>{
           const grid=document.querySelector("#event-calendar .month-days");
           const marked=grid?.querySelector("button.has-event"),ordinary=grid?.querySelector("button:not(.has-event)");
           if(!marked?.getClientRects().length || !ordinary?.getClientRects().length)return false;
           const filled=getComputedStyle(marked).backgroundColor,plain=getComputedStyle(ordinary).backgroundColor;
           return Boolean(filled && plain && filled!=="rgba(0, 0, 0, 0)" && filled!==plain);
         },null,{timeout:7500});
         await page.locator('[data-day="'+day+'"]').click();
         await page.locator(".agenda-event").first().waitFor();
         await page.getByRole("button",{name:"Próximo mês"}).click();
         await page.getByRole("button",{name:"Mês atual"}).click();
       }
       if(name==="chromium")await shot(page,view+"-"+width);
       assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" "+view+" "+width);
     }
   }
   if(name.startsWith("windows-"))await shot(page,name+"-calendar");
   await page.reload();await page.locator("#event-calendar").waitFor();
   assert.equal(await page.evaluate(()=>localStorage.getItem("tla.events.public.view")),"calendar");
   await page.setViewportSize({width:390,height:844});await page.locator("#mobile-lookup").click();
   await page.locator("#public-dialog .dialog-choice").first().click();await page.locator("#v413-lookup-details[open]").waitFor();
   await page.addInitScript(()=>{
     Object.defineProperty(navigator,"share",{configurable:true,value:undefined});
     Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.qaClipboard=text;}}});
   });
   await page.goto(origin+"/?slug=musica&internal=only-for-qa#discard");await page.locator(".v45-group").first().waitFor();
   await page.locator("#share-event").click();
   assert.equal(await page.evaluate(()=>window.qaClipboard),origin+"/?slug=musica");
   await page.evaluate(()=>Object.defineProperty(navigator,"share",{configurable:true,value:async data=>{window.qaShare=data;}}));
   await page.locator("#share-event").click();
   assert.deepEqual(await page.evaluate(()=>window.qaShare),{title:detail.name,url:origin+"/?slug=musica"});
   assert.equal(await page.locator("#registration-form").isVisible(),false);
   assert.deepEqual(await page.locator(".v45-group").evaluateAll(nodes=>nodes.map(n=>n.querySelectorAll(".v49-ring").length)),[1,2,3]);
   assert.equal(await page.locator(".v49-catalog-banner").count(),0);
   assert.match(await page.locator("#event-prizes summary").innerText(),/🏆 Prêmio especial/);
   assert.equal(await page.locator("#event-prizes .detail-content").isVisible(),false);
   await page.locator("#event-prizes summary").click();assert.equal(await page.locator("#event-prizes .detail-content").innerText(),"Bônus da final");
   for(const width of [320,360,375,390,393,412,414,430,480,600,768,820,1024,1280,1440,1920,2560]){
     await page.setViewportSize({width,height:900});
     await fits(page,name+" detail "+width);
     if(name==="chromium"&&[390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await shot(page,"event-"+width);}
   }
   await page.locator("#event-ics").click();
   assert.equal(await page.locator("#fixed-registration").isVisible(),false);
   const downloadPromise=page.waitForEvent("download");
   await page.locator("#public-dialog-body").getByRole("button",{name:/Grupo 2/}).click();
   const download=await downloadPromise;const cal=fs.readFileSync(await download.path(),"utf8");
   assert.ok(cal.includes("DTSTART:"+tomorrow.replaceAll("-","")+"T130000Z"));
   assert.ok(!cal.includes("DTEND")&&!cal.includes("Poppo")&&!cal.includes("TOKEN"));assert.match(cal,/SUMMARY:Desafio de Música · Grupo 2/);
   await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));
   const cta=await page.locator("#fixed-registration").boundingBox();
   assert.ok(cta && Math.abs(cta.x-(390-cta.x-cta.width))<2,"Centered registration action");
   await page.locator("#fixed-registration").click();await page.locator("#registration-name").fill("Nome fictício");
   await page.locator("#v411-registration-close").click();await page.locator("#v411-registration-open").click();
   assert.equal(await page.locator("#registration-name").inputValue(),"Nome fictício");
   await ctx.setOffline(true);await page.locator("#v590-public-status").waitFor();assert.equal(await page.locator("#fixed-registration").isVisible(),false);
   assert.equal(await page.locator("#registration-name").inputValue(),"Nome fictício");
   assert.equal(counters.writes,0);assert.deepEqual(errors,[]);
   await ctx.setOffline(false);await page.locator("#v590-public-status").waitFor({state:"hidden"});
   let catalogAttempts=0,unavailable=false;
   await page.route("**/t-la-public-catalog",route=>{
     catalogAttempts++;
     if(unavailable)return route.abort("failed");
     if(catalogAttempts===1)return route.fulfill({status:503,headers:{"access-control-allow-origin":"*"}});
     return route.fulfill({headers:{"access-control-allow-origin":"*"},json:{events}});
   });
   const openPages=ctx.pages().length;
   await page.locator("#back-catalog").click();
   await page.waitForURL(url=>!url.searchParams.has("slug"));
   await page.waitForFunction(()=>window.TLAPublicCatalog?.events().length===3 && !document.body.classList.contains("public-stale"));
   assert.equal(ctx.pages().length,openPages);
   assert.equal(catalogAttempts,2,"A transient 503 is retried once");
   unavailable=true;
   await page.reload();await page.locator("#public-network").waitFor();
   assert.equal(catalogAttempts,4,"Retries stop after two GETs");
   assert.equal(await page.evaluate(()=>window.TLAPublicCatalog.events().length),3);
   assert.match(await page.locator("#public-network").innerText(),/últimos eventos/);
   assert.doesNotMatch(await page.locator("body").innerText(),/Failed to fetch/);
   assert.equal(await page.locator('[data-filter="open"]').isDisabled(),true);
   unavailable=false;await page.locator("#catalog-refresh").click();
   await page.waitForFunction(()=>!document.body.classList.contains("public-stale"));
   assert.equal(await page.locator('[data-filter="open"]').isDisabled(),false);
   assert.equal(counters.writes,0);
   if(name==="chromium"){
     report.before=await measure(browser,baseline,"before");
     if(process.env.TLA_V510_BASELINE){
       // Retain the immutable historical comparison and add the exact release baseline.
       const exact=new URL(process.env.TLA_V510_BASELINE);
       assert.equal(exact.origin,"http://127.0.0.1:8770");
       // Balance order effects; each pair uses new contexts and the same browser.
       report.v510Baseline=[];report.after=[];report.v510Pairs=[];
       for(let pair=0;pair<6;pair++){
         const order=pair%2===0?["baseline","candidate"]:["candidate","baseline"];
         const sample={order};
         for(const name of order){
           const [value]=await measure(browser,name==="baseline"?exact.origin:origin,name,{runs:1,log:false});
           sample[name]=value;
         }
         report.v510Pairs.push(sample);report.v510Baseline.push(sample.baseline);report.after.push(sample.candidate);
       }
       console.log("PUBLIC_LAB_V510-BASELINE "+JSON.stringify(report.v510Baseline));
       console.log("PUBLIC_LAB_AFTER "+JSON.stringify(report.after));
     }else report.after=await measure(browser,origin,"after");
     if(report.v510Baseline){
       const median=values=>{const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;};
       const metrics=["lcp","initialCls","cls","interaction","domMs","catalogReadyMs","bytes","navigationBytes","resourceEntries","requestCount","pageErrors","httpErrors","longTasks","longTaskMs"];
       report.v510Comparison={method:"Six alternating paired fresh mobile Chromium contexts per version, local source HTTP servers, identical synthetic API fixture. Not production Core Web Vitals or field INP.",baselineSha:"4c8f7188aa3fc6ed0e3be99ae12afbf7d309ecd3",candidateHeadSha:process.env.TLA_V510_HEAD_SHA||null,testedSha:process.env.GITHUB_SHA||null,metrics:{}};
       for(const metric of metrics){
         const before=report.v510Baseline.map(x=>x[metric]),after=report.after.map(x=>x[metric]);
         if(before.every(Number.isFinite)&&after.every(Number.isFinite)){
           const a=median(before),b=median(after);report.v510Comparison.metrics[metric]={before:a,after:b,delta:b-a,pairedMedianDelta:median(after.map((v,i)=>v-before[i]))};
         }
       }
       console.log("TLA_V510_COMPARISON "+JSON.stringify(report.v510Comparison));
     }
   }
   if(name==="webkit"){
     const iphone=await browser.newContext({...devices["iPhone 13"],locale:"pt-BR"});
     try{
       await fixture(iphone);
       const safari=await iphone.newPage();
       await safari.goto(origin+"/");
       await safari.locator("#install-app").click();
       const dialog=safari.locator("#smart-install[open]");
       await dialog.locator("#install-step-title").waitFor();
       assert.match(await dialog.innerText(),/Compartilhar/);
       await dialog.getByRole("button",{name:"Próximo",exact:true}).click();
       assert.match(await dialog.innerText(),/Adicionar à Tela de Início/);
       await dialog.getByRole("button",{name:"Próximo",exact:true}).click();
       assert.match(await dialog.innerText(),/Abrir como app web, deixe a opção ativada/);
       assert.ok(await safari.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     }finally{await iphone.close();}
   }
   await ctx.close();console.log(name+" — 17 catalog/detail widths and public workflows passed");
 }finally{await browser.close();}
}
// Use a real local Pages-style deployment so an installed application window and
// Chromium's install service see the same assets, even outside Playwright's tab list.
async function deployment(){
 const http=require("node:http");
 const {execFileSync}=require("node:child_process");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tla-pages-"));
 execFileSync(process.execPath,[path.resolve(__dirname,"../tools/build-events.cjs")],{env:{...process.env,TLA_DIST_DIR:dir},stdio:"ignore"});
 const files=path.join(dir,"events"),source=JSON.parse(fs.readFileSync(path.join(files,"version.json")));
 let current=source.eventsBuildId||source.buildId,globalBuild=source.buildId;
 const basePath="/portal/events/";
 const mime={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json",".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".css":"text/css",".png":"image/png",".webp":"image/webp",".ico":"image/x-icon"};
 const server=http.createServer((req,res)=>{
   const u=new URL(req.url,"http://127.0.0.1"),p=u.pathname;
   const json=data=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify(data));};
   if(p==="/rest/v1/rpc/tla_operational_public_status"){if(req.method!=="POST"){res.statusCode=405;return res.end();}return json({mode:"online"});}
   if(p==="/functions/v1/t-la-public-catalog")return json({events});
    if(p==="/functions/v1/tla-public-event")return json(detail);
   if(p.endsWith("/tla_v493_list_poses"))return json([]);
   if(!p.startsWith(basePath)){res.statusCode=404;return res.end();}
   const name=p.slice(basePath.length)||"index.html";
   if(!/^[a-zA-Z0-9._-]+$/.test(name)||!fs.existsSync(path.join(files,name))){res.statusCode=404;return res.end();}
   res.setHeader("Cache-Control","no-store");
   if(name==="version.json")return json({...source,buildId:globalBuild,eventsBuildId:current});
   res.setHeader("Content-Type",mime[path.extname(name)]||"application/octet-stream");
   let content=fs.readFileSync(path.join(files,name));
   if(/\.(html|js)$/.test(name)){
     content=content.toString("utf8").replaceAll("https://zuhozwndujsnnxkrcopk.supabase.co","http://127.0.0.1:"+server.address().port);
     if(name==="index.html")content=content.replace('name="tla-build-id" content="'+source.buildId+'"','name="tla-build-id" content="'+globalBuild+'"').replace('name="tla-module-build-id" content="'+source.eventsBuildId+'"','name="tla-module-build-id" content="'+current+'"');
   }
   res.end(content);
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 return {url:"http://127.0.0.1:"+server.address().port+basePath,initial:current,publish:id=>{current=id;globalBuild='deployment-'+id;},publishUnrelated:()=>{globalBuild='finance-only-deployment';},close:()=>server.close()};
}
// An installed PWA creates its own target. Talk to that target by its returned
// CDP session ID, independently of Playwright's browser-tab discovery.
async function desktopChrome(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"tla-pwa-"));
 const client=require("node:child_process").spawn(chromium.executablePath(),[
   "--no-sandbox","--no-first-run","--disable-default-apps","--disable-background-networking",
   "--remote-debugging-pipe","--user-data-dir="+profile,
   "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1","about:blank"
 ],{stdio:["ignore","ignore","ignore","pipe","pipe"],windowsHide:true});
 const input=client.stdio[3],output=client.stdio[4];
 const pending=new Map();let seq=0,buffer="";
 // Chromium's private process pipes carry NUL-delimited JSON. Unlike a TCP
 // debugging endpoint, these are scoped to this isolated test browser.
 output.setEncoding("utf8");
 output.on("data",chunk=>{
   buffer+=chunk;
   for(let end;(end=buffer.indexOf("\0"))!==-1;){
     const packet=buffer.slice(0,end);buffer=buffer.slice(end+1);
     if(!packet)continue;
     const message=JSON.parse(packet),entry=pending.get(message.id);if(!entry)continue;
     pending.delete(message.id);clearTimeout(entry.timeout);
     if(message.error)entry.reject(Error(message.error.message));else entry.resolve(message.result);
   }
 });
 function abort(err){for(const entry of pending.values()){clearTimeout(entry.timeout);entry.reject(err);}pending.clear();}
 client.on("error",abort);client.on("exit",()=>abort(Error("Chromium exited")));
 input.on("error",abort);output.on("error",abort);
 function send(method,params={},sessionId){
   const id=++seq;return new Promise((resolve,reject)=>{
     // Native installation also waits for the desktop shell to register shortcuts.
     const deadline=method==="PWA.install"?60000:15000;
     const timeout=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout: "+method+" "+(params.manifestId||"")+" after "+deadline+" ms"));},deadline);
     pending.set(id,{resolve,reject,timeout});input.write(JSON.stringify({id,method,params,sessionId})+"\0");
   });
 }
 async function page(targetId){
   const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
   const call=(method,params)=>send(method,params,sessionId);
   async function state(){
     const v=await call("Runtime.evaluate",{expression:'JSON.stringify({url:location.href,standalone:matchMedia("(display-mode: standalone)").matches,build:window.TLA_APP_UPDATES?.currentBuild,shortcutHidden:document.querySelector("#install-admin")?.hidden,cards:document.querySelectorAll(".catalog-card").length})',returnByValue:true});
     return JSON.parse(v.result.value);
   }
   async function waitFor(build,standalone){
     let last;
     for(let i=0;i<90;i++){
       try{last=await state();if((!standalone||last.standalone)&&last.build===build&&last.cards)return last;}catch(e){last=e.message;}
       await new Promise(r=>setTimeout(r,150));
     }
     throw Error("PWA state for "+build+" "+JSON.stringify(last));
   }
   return {call,waitFor,state};
 }
 return {send,page,close:async()=>{try{await send("Browser.close");}finally{client.kill();}}};
}
async function installedApp(){
 const site=await deployment(),browser=await desktopChrome();
 try{
   const first=await browser.send("Target.createTarget",{url:site.url}),tab=await browser.page(first.targetId);
   await tab.waitFor(site.initial,false);
   const manifest=await tab.call("Page.getAppManifest");assert.equal(manifest.errors.length,0);
   const parsed=JSON.parse(manifest.data),manifestId=new URL(parsed.id,new URL(site.url).origin).href;
   assert.equal(manifestId,site.url);assert.equal(parsed.display,"standalone");
   for(const icon of parsed.icons){const res=await fetch(new URL(icon.src,manifest.url));assert.ok(res.ok);}
   const installability=await tab.call("Page.getInstallabilityErrors");assert.deepEqual(installability.installabilityErrors,[]);
   console.log("Installing the public portal in the isolated desktop profile");
   // Install the page whose manifest and installability were just verified.
   // The URL variant starts a second navigation in a hidden browser context.
   await tab.call("Page.bringToFront");
   await tab.call("PWA.install",{manifestId});
   await browser.send("PWA.getOsAppState",{manifestId});
   await browser.send("PWA.changeAppUserSettings",{manifestId,displayMode:"standalone"});
   const {targetId}=await browser.send("PWA.launch",{manifestId});
   // Chrome may return a tab container, while Runtime/Page belong to its
   // page target. Select the launched window by its actual display mode.
   const attached=new Map();let app,observed=[];
   for(let poll=0;poll<60&&!app;poll++){
     const {targetInfos}=await browser.send("Target.getTargets",{filter:[{type:"page"}]});
     observed=[];
     for(const info of targetInfos.filter(info=>info.type==="page"&&info.url.startsWith(site.url))){
       try{
         if(!attached.has(info.targetId))attached.set(info.targetId,await browser.page(info.targetId));
         const candidate=attached.get(info.targetId),state=await candidate.state();
         observed.push([info.targetId,state.standalone,state.build]);
         if(state.standalone&&state.build===site.initial){app=candidate;break;}
       }catch(e){observed.push([info.targetId,e.message]);}
     }
     if(!app)await new Promise(r=>setTimeout(r,200));
   }
   assert.ok(app,"Installed page target missing: "+JSON.stringify({targetId,observed}));
   await app.waitFor(site.initial,true);
   for(const [client,standalone] of [[tab,false],[app,true]]){
     await client.call("Page.bringToFront");
     await client.call("Page.navigate",{url:site.url+"?slug=musica"});
     let point;
     for(let i=0;i<60&&!point;i++){
       const result=await client.call("Runtime.evaluate",{expression:`(()=>{
         const field=document.querySelector("#registration-name"),link=document.querySelector("#back-catalog");
         if(!field||!link||document.querySelector("#content").hidden||!link.getClientRects().length||document.querySelector("main")?.inert)return null;
         field.value="Teste";link.scrollIntoView({block:"center"});const r=link.getBoundingClientRect();
         return {x:r.x+r.width/2,y:r.y+r.height/2};
       })()`,returnByValue:true});
       point=result.result.value;
       if(!point)await new Promise(resolve=>setTimeout(resolve,150));
     }
     assert.ok(point,"Internal navigation link available");
     await client.call("Input.dispatchMouseEvent",{type:"mousePressed",...point,button:"left",clickCount:1});
     await client.call("Input.dispatchMouseEvent",{type:"mouseReleased",...point,button:"left",clickCount:1});
     const returned=await client.waitFor(site.initial,standalone);
     assert.equal(returned.standalone,standalone);
     assert.equal(new URL(returned.url).searchParams.has("slug"),false);
   }
   const image=await app.call("Page.captureScreenshot",{format:"png"});
   fs.writeFileSync(path.join(out,"v51-installed.png"),Buffer.from(image.data,"base64"));
   // A global Financeiro-only release must not reload the installed Events application.
   const beforeUnrelated=await app.state();
   site.publishUnrelated();
   const unrelated=await app.call("Runtime.evaluate",{expression:"window.TLA_APP_UPDATES.check().then(m=>m?.buildId)",awaitPromise:true,returnByValue:true});
   assert.equal(unrelated.result.value,site.initial);
   const afterUnrelated=await app.state();
   assert.equal(afterUnrelated.build,beforeUnrelated.build);assert.equal(afterUnrelated.url,beforeUnrelated.url);
   for(const next of ["qa-next-build",site.initial]){
     // Navigation starts its own version check. Let it finish against the
     // current deployment before publishing the next simulated revision.
     const current=await app.state();
     const checked=await app.call("Runtime.evaluate",{
       expression:"window.TLA_APP_UPDATES.check().then(manifest => manifest?.buildId)",
       awaitPromise:true,returnByValue:true
     });
     assert.equal(checked.result.value,current.build);
     site.publish(next);
     await app.call("Runtime.evaluate",{expression:"void window.TLA_APP_UPDATES.check()"});
     const state=await app.waitFor(next,true);assert.equal(new URL(state.url).searchParams.get("tla_build"),next);
   }
   report.pwa="Installed, launched standalone, upgraded and rolled back in Chromium";
   const adminUrl=new URL("admin.html",site.url).href;
   const adminTarget=await browser.send("Target.createTarget",{url:adminUrl});
   const adminTab=await browser.page(adminTarget.targetId);
   let adminManifest;
   for(let poll=0;poll<50&&!adminManifest;poll++){
     const result=await adminTab.call("Page.getAppManifest");
     if(result.data)adminManifest=JSON.parse(result.data);
     else await new Promise(resolve=>setTimeout(resolve,150));
   }
   assert.equal(new URL(adminManifest.id,adminUrl).href,adminUrl);
   console.log("Installing the administrative portal in the isolated desktop profile");
   await adminTab.call("Page.bringToFront");
   const adminEligibility=await adminTab.call("Page.getInstallabilityErrors");
   assert.deepEqual(adminEligibility.installabilityErrors,[]);
   await adminTab.call("PWA.install",{manifestId:adminUrl});
   await browser.send("PWA.changeAppUserSettings",{manifestId:adminUrl,displayMode:"standalone"});
   await browser.send("PWA.launch",{manifestId:adminUrl});
   let adminWindow=false;
   for(let poll=0;poll<60&&!adminWindow;poll++){
     const {targetInfos}=await browser.send("Target.getTargets",{filter:[{type:"page"}]});
     for(const target of targetInfos.filter(t=>t.url===adminUrl)){
       const state=await (await browser.page(target.targetId)).state();
       if(state.standalone&&state.build&&state.shortcutHidden===true){adminWindow=true;break;}
     }
     if(!adminWindow)await new Promise(resolve=>setTimeout(resolve,150));
   }
   assert.ok(adminWindow,"A aplicação instalada deve abrir diretamente na administração");
   await browser.send("PWA.uninstall",{manifestId:adminUrl});
   await browser.send("PWA.uninstall",{manifestId});
 }finally{await browser.close();site.close();}
}
(async()=>{
 if(process.env.TLA_WINDOWS_CHANNELS){await testEngine(chromium,"windows-chrome");await testEngine(chromium,"windows-edge");return;}
 for(const [name,engine] of Object.entries({chromium,firefox,webkit}))await testEngine(engine,name);
 await installedApp();console.log(JSON.stringify(report));
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{
 fs.writeFileSync(path.join(out,"v51-lab.json"),JSON.stringify(report,null,2));
});
