"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const { chromium,firefox,webkit }=require("playwright");
const out=path.resolve(__dirname,"../test-results");
fs.mkdirSync(out,{recursive:true});
const origin="http://127.0.0.1:8765",baseline="http://127.0.0.1:8766";
const day=new Date().toISOString().slice(0,10);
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
async function measure(browser,site,label){
 const samples=[];
 for(let run=0;run<3;run++){
   const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
   await fixture(context);const page=await context.newPage();
   await page.addInitScript(()=>{
     window.lab={lcp:null,cls:0,interaction:null};
     for(const [type,apply] of [["largest-contentful-paint",e=>window.lab.lcp=e.startTime],
       ["layout-shift",e=>{if(!e.hadRecentInput)window.lab.cls+=e.value;}],
       ["event",e=>{if(e.interactionId)window.lab.interaction=Math.max(window.lab.interaction||0,e.duration);}]])
       if(PerformanceObserver.supportedEntryTypes.includes(type))new PerformanceObserver(list=>list.getEntries().forEach(apply)).observe({type,buffered:true,durationThreshold:16});
   });
   await page.goto(site+"/",{waitUntil:"networkidle"});await page.locator(".catalog-card").first().waitFor();
   await page.locator("#catalog-refresh").click();await page.waitForLoadState("networkidle");
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   samples.push(await page.evaluate(()=>({...window.lab,domMs:performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd,
     bytes:performance.getEntriesByType("resource").reduce((n,r)=>n+(r.transferSize||0),0)})));
   if(!run&&label==="before"){await shot(page,"before-mobile");await page.setViewportSize({width:1440,height:900});await shot(page,"before-desktop");}
   await context.close();
 }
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
   await page.goto(origin+"/");await page.locator(".catalog-card").first().waitFor();
   assert.equal(await page.locator(".catalog-card").count(),3);
   const initial=counters.catalog;
   await page.locator("#event-search").fill("MUSICA");
   assert.equal(await page.locator(".catalog-card").count(),1);assert.equal(counters.catalog,initial);
   await page.locator("#event-search").fill("inexistente");await page.getByText("Nenhum evento corresponde",{exact:false}).waitFor();
   await page.locator("#clear-search").click();
   await page.locator('[data-filter="open"]').click();assert.equal(await page.locator(".catalog-card").count(),1);
   await page.locator('[data-filter="wait"]').click();assert.equal(await page.locator(".catalog-card").count(),2);
   await page.locator('[data-filter="all"]').click();
   for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
     await page.setViewportSize({width,height:900});
     await fits(page,name+" catalog "+width);
   }
   for(const width of [390,1440]){
     await page.setViewportSize({width,height:width===390?844:900});
     for(const view of ["grid","list","calendar"]){
       await page.locator('#view-switch [data-view="'+view+'"]').click();
       if(view==="calendar"){
         await page.locator('[data-day="'+day+'"]').click();
         await page.locator(".agenda-event").first().waitFor();
         await page.getByRole("button",{name:"Mês seguinte"}).click();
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
   await page.goto(origin+"/?slug=musica");await page.locator(".v45-group").first().waitFor();
   assert.deepEqual(await page.locator(".v45-group").evaluateAll(nodes=>nodes.map(n=>n.querySelectorAll(".v49-ring").length)),[1,2,3]);
   assert.equal(await page.locator(".v49-catalog-banner").count(),0);
   await page.locator("#event-prizes summary").click();assert.match(await page.locator("#event-prizes .detail-content").innerText(),/🏆 Prêmio especial\nBônus da final/);
   for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
     await page.setViewportSize({width,height:900});
     await fits(page,name+" detail "+width);
     if(name==="chromium"&&[390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await shot(page,"event-"+width);}
   }
   await page.locator("#event-ics").click();
   const downloadPromise=page.waitForEvent("download");
   await page.locator("#public-dialog-body").getByRole("button",{name:/Grupo 2/}).click();
   const download=await downloadPromise;const cal=fs.readFileSync(await download.path(),"utf8");
   assert.ok(cal.includes("DTSTART:"+tomorrow.replaceAll("-","")+"T130000Z"));
   assert.ok(!cal.includes("DTEND")&&!cal.includes("Poppo")&&!cal.includes("TOKEN"));assert.match(cal,/SUMMARY:Desafio de Música · Grupo 2/);
   await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));
   await page.locator("#fixed-registration").click();await page.locator("#registration-name").fill("Nome fictício");
   await page.locator("#v411-registration-close").click();await page.locator("#v411-registration-open").click();
   assert.equal(await page.locator("#registration-name").inputValue(),"Nome fictício");
   await ctx.setOffline(true);await page.locator("#public-network").waitFor();assert.equal(await page.locator("#fixed-registration").isVisible(),false);
   assert.equal(await page.locator("#registration-name").inputValue(),"Nome fictício");
   assert.equal(counters.writes,0);assert.deepEqual(errors,[]);
   if(name==="chromium"){report.before=await measure(browser,baseline,"before");report.after=await measure(browser,origin,"after");}
   await ctx.close();console.log(name+" — 10 catalog/detail widths and public workflows passed");
 }finally{await browser.close();}
}
async function installedApp(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"tla-pwa-"));
 const ctx=await chromium.launchPersistentContext(profile,{channel:"chromium",headless:false,args:["--no-sandbox","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]});
 try{
   await fixture(ctx);
   const tab=ctx.pages()[0],session=await ctx.newCDPSession(tab);
   await tab.goto(origin+"/");const manifest=await session.send("Page.getAppManifest");
   assert.equal(manifest.errors.length,0);assert.equal(JSON.parse(manifest.data).display,"standalone");
   for(const icon of JSON.parse(manifest.data).icons){const res=await ctx.request.get(new URL(icon.src,manifest.url).href);assert.ok(res.ok());}
   const root=ctx.browser()?await ctx.browser().newBrowserCDPSession():session;
   const manifestId=origin+"/";await root.send("PWA.install",{manifestId,installUrlOrBundleUrl:manifestId});
   await root.send("PWA.getOsAppState",{manifestId});await root.send("PWA.launch",{manifestId});
   const app=await (async()=>{for(let i=0;i<80;i++){for(const p of ctx.pages())if(await p.evaluate(()=>matchMedia("(display-mode: standalone)").matches).catch(()=>false))return p;await new Promise(r=>setTimeout(r,100));}throw Error("Standalone window missing");})();
   await app.locator(".catalog-card").first().waitFor();await shot(app,"installed");
   const installedHTML=fs.readFileSync(path.resolve(__dirname,"../events/index.html"),"utf8");
   const sourceManifest=JSON.parse(fs.readFileSync(path.resolve(__dirname,"../events/version.json"),"utf8"));
   let build=sourceManifest.buildId;
   await ctx.route(origin+"/version.json*",r=>r.fulfill({json:{...sourceManifest,buildId:build}}));
   await ctx.route(url=>url.origin===origin&&["/","/index.html"].includes(url.pathname),r=>r.fulfill({contentType:"text/html; charset=utf-8",body:installedHTML.replace('content="'+sourceManifest.buildId+'"','content="'+build+'"')}));
   for(const next of ["qa-next-build",sourceManifest.buildId]){
     build=next;const changed=app.waitForURL(u=>u.searchParams.get("tla_build")===next);
     await app.evaluate(()=>window.TLA_APP_UPDATES.check()).catch(()=>{});await changed;
     await app.waitForFunction(id=>window.TLA_APP_UPDATES?.currentBuild===id,next);
     assert.equal(await app.evaluate(()=>matchMedia("(display-mode: standalone)").matches),true);
   }
   report.pwa="Installed, launched standalone, upgraded and rolled back in Chromium";
   await root.send("PWA.uninstall",{manifestId});await root.detach();
 }finally{await ctx.close();}
}
(async()=>{
 if(process.env.TLA_WINDOWS_CHANNELS){await testEngine(chromium,"windows-chrome");await testEngine(chromium,"windows-edge");return;}
 for(const [name,engine] of Object.entries({chromium,firefox,webkit}))await testEngine(engine,name);
 await installedApp();console.log(JSON.stringify(report));
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{
 fs.writeFileSync(path.join(out,"v51-lab.json"),JSON.stringify(report,null,2));
});
