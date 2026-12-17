"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const zlib=require("node:zlib");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const EVENT_ID="01234567-89ab-4cde-8fed-0123456789ab";
const BANNER=EVENT_ID+"/12345678-9abc-4def-8abc-1234567890ab.png";
const BANNER2=EVENT_ID+"/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.png";
const BANNER3=EVENT_ID+"/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.png";
const poseNames=["NEO ROCKET.png","NEO HEART.png","NEO DEITADO.png",
"NEO IPHONE.png","NEO POPCORN.png","NEO BYE.png","NEO YHAA.png",
"NEO GRID.png","NEO HI 2.png","NEO FLOATING.png","NEO FLOATING 2.png","NEO HI.png",
"NEO EXTRA.png"];
const round=(number,start,values)=>({
 id:"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",number,start_time:start,status:"open",
 categories:["tla","sponsor","public"].map((category,i)=>({
 category,available:values[i][0],total:values[i][1],registration_open:true
 }))
});
const event={
 id:EVENT_ID,slug:"tla-v49-demo",name:"TLA · Eventos V4.9",
 description:"Evento de validação visual",status:"open",registration_enabled:true,
 waitlist_enabled:false,event_date:"2026-12-09",timezone:"America/Sao_Paulo",
 host_name:"TLA",host_poppo_id:"70007",registration_fee_coins:null,
 rules:"Respeitar as regras do evento",prizes:"1.º lugar: 2 milhões de moedas\nEntrega após a final.",rounds:[
  round(1,"2026-12-09T22:00:00Z",[[0,3],[0,2],[5,5]]),
  round(2,"2026-12-09T22:20:00Z",[[0,0],[0,0],[8,8]]),
  round(3,"2026-12-09T22:40:00Z",[[0,0],[0,1],[7,7]])
 ]
};
function crc32(bytes){
 let c=0xffffffff;
 for(const byte of bytes){
  c^=byte;
  for(let i=0;i<8;i++)c=(c&1)?(c>>>1)^0xedb88320:c>>>1;
 }
 return (c^0xffffffff)>>>0;
}
function makeZip(bytes){
 const local=[],central=[];let offset=0;
 for(const name of poseNames){
  const filename=Buffer.from("POSES PNG/"+name);
  const zipped=zlib.deflateRawSync(bytes);
  const crc=crc32(bytes);
  const h=Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);
  h.writeUInt16LE(8,8);h.writeUInt32LE(crc,14);
  h.writeUInt32LE(zipped.length,18);h.writeUInt32LE(bytes.length,22);
  h.writeUInt16LE(filename.length,26);
  const part=Buffer.concat([h,filename,zipped]);local.push(part);
  const c=Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50,0);
  c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);
  c.writeUInt32LE(crc,16);c.writeUInt32LE(zipped.length,20);
  c.writeUInt32LE(bytes.length,24);c.writeUInt16LE(filename.length,28);
  c.writeUInt32LE(offset,42);central.push(Buffer.concat([c,filename]));
  offset+=part.length;
 }
 const directory=Buffer.concat(central);
 const eof=Buffer.alloc(22);
 eof.writeUInt32LE(0x06054b50,0);
 eof.writeUInt16LE(poseNames.length,8);
 eof.writeUInt16LE(poseNames.length,10);
 eof.writeUInt32LE(directory.length,12);eof.writeUInt32LE(offset,16);
 return Buffer.concat([...local,directory,eof]);
}
async function checkWidths(page,label,selector,widths){
 for(const width of widths){
  await page.setViewportSize({width,height:900});
  await page.locator(selector).first().waitFor({state:"visible"});
  const info=await page.evaluate(()=>({
   viewport:innerWidth,doc:document.documentElement.scrollWidth
  }));
  assert.ok(info.doc<=info.viewport+3,
    label+" horizontal overflow "+width+"px: "+JSON.stringify(info));
  await page.screenshot({
   path:path.join(OUT,"v49-"+label+"-"+width+".png"),
   fullPage:true,animations:"disabled"
  });
  console.log(label+" "+width+"px PASS");
 }
}
async function testPublic(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.clock.setFixedTime(new Date("2026-12-09T12:00:00Z"));
 let thirdBanner=false;
 await page.addInitScript(()=>sessionStorage.setItem("tla-neo-v493-catalog","neo-extra.png"));
 await page.route("**/*",route=>{
  const url=new URL(route.request().url());
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
  if(url.hostname==="127.0.0.1")return route.continue();
  if(url.pathname.endsWith("/functions/v1/t-la-public-catalog")){
   return route.fulfill({status:200,contentType:"application/json",
    headers:{"access-control-allow-origin":"*"},
    body:JSON.stringify({events:[
     {name:"TLA · Com banner",slug:"tla-v49-demo",description:"Square publicado",
       event_date:"2026-12-09",status:"open",public_available:20,free_total:20,open_free:20,
       rounds_count:3,banner_path:BANNER,waitlist_enabled:false,registration_enabled:true},
     {name:"TLA · Inscrições fechadas",slug:"tla-v49-second",description:"Sem inscrição",
       event_date:"2026-12-10",status:"open",public_available:0,free_total:0,open_free:0,
       rounds_count:1,banner_path:BANNER2,waitlist_enabled:false,registration_enabled:false},
     {name:"TLA · Sem banner",slug:"tla-v49-third",description:"Ainda sem cartaz",
       event_date:"2026-12-11",status:"open",public_available:8,free_total:8,open_free:8,
       rounds_count:1,banner_path:thirdBanner?BANNER3:null,waitlist_enabled:false,registration_enabled:true}
    ]})});
  }
  if(url.pathname.endsWith("/functions/v1/tla-public-event")){
   return route.fulfill({status:200,contentType:"application/json",
    headers:{"access-control-allow-origin":"*"},body:JSON.stringify(event)});
  }
  if(url.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses")){
   return route.fulfill({status:200,contentType:"application/json",
    headers:{"access-control-allow-origin":"*"},
    body:JSON.stringify(["neo-hi.png","neo-extra.png"])});
  }
  if(url.pathname.includes("/storage/v1/object/public/tla-neo-poses/")){
   return route.fulfill({status:200,contentType:"image/svg+xml",
    headers:{"access-control-allow-origin":"*"},
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle cx="64" cy="64" r="52" fill="#aa80ef"/></svg>'});
  }
  if(url.pathname.includes("/storage/v1/object/public/tla-event-banners/")){
   return route.fulfill({status:200,contentType:"image/svg+xml",
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#35214d"/></svg>'});
  }
  return route.abort("blockedbyclient");
 });
 await page.goto(BASE+"/",{waitUntil:"domcontentloaded"});
 await page.locator(".catalog-card").first().waitFor({timeout:15000});
 assert.equal(await page.locator(".catalog-card").count(),3);
 assert.equal(await page.locator("a.catalog-card").count(),3,
   "Every event catalog card must be a semantic link");
 assert.equal(await page.locator(".catalog-card a").count(),0,
   "Event cards must not contain nested links");
 assert.match(await page.locator("a.catalog-card").first().getAttribute("href"),
   /slug=tla-v49-demo/);
 assert.equal(await page.locator("a.catalog-card").first().evaluate(card=>
   card.getAttribute("aria-label")==="Abrir evento: "+card.querySelector("h3").textContent),true,
   "Full-card accessible name must describe its own catalog event");
 assert.equal(await page.locator(".v49-catalog-banner").count(),2);
 await page.locator("#v493-showcase:not([hidden])").waitFor();
 assert.equal(await page.locator(".v493-showcase-counter").count(),0);
 assert.equal(await page.locator(".v493-showcase-prev").count(),0);
 assert.equal(await page.locator(".v493-showcase-next").count(),0);
 assert.equal(await page.locator(".v493-showcase-play").count(),0);
 assert.match(await page.locator(".v493-showcase-link").getAttribute("href"),/slug=tla-v49-demo/);
 assert.equal(await page.locator(".catalog-card").first().locator(".badge").textContent(),"Inscrições abertas");
 assert.equal(await page.locator(".catalog-card").nth(1).locator(".badge").textContent(),"Inscrições em breve");
 assert.equal(await page.locator(".catalog-card").nth(2).locator(".v493-catalog-placeholder").count(),1);
 assert.equal(await page.locator(".catalog-card").first().locator(".catalog-date").textContent().then(s=>s.includes("Data:")),false);
 await page.waitForFunction(()=>
   document.querySelector(".v493-showcase-link")?.getAttribute("href")?.includes("slug=tla-v49-second"),
   null,{timeout:8500});
 assert.equal(await page.locator(".v493-showcase-image").count(),1);
 thirdBanner=true;
 await page.evaluate(()=>window.TLA_V493_SHOWCASE.refresh());
 await page.waitForFunction(()=>
   window.TLA_V493_SHOWCASE&&document.querySelectorAll(".catalog-card").length===3);
 assert.equal(await page.locator(".v493-showcase-controls").count(),0);
 const selectedMascot=page.locator('.tla-v49-mascot[data-v49-pose="neo-extra.png"]').first();
 await selectedMascot.waitFor();
 await page.waitForFunction(()=>{
   const image=document.querySelector('.tla-v49-mascot[data-v49-pose="neo-extra.png"] img');
   return image?.complete&&image.naturalWidth>0&&image.naturalHeight>0&&image.src.endsWith("/neo-extra.png");
 });
 assert.equal(await selectedMascot.getAttribute("data-v49-pose"),"neo-extra.png");
 assert.equal(await page.locator(".hero.v493-hero").evaluate(n=>getComputedStyle(n).display),"grid");
 await page.setViewportSize({width:390,height:900});
 const mobileGrid=await page.locator(".catalog-grid")
   .evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(" ").filter(Boolean).length);
 assert.equal(mobileGrid,2,"390px mobile must show two events per row");
 await page.setViewportSize({width:320,height:900});
 const narrowGrid=await page.locator(".catalog-grid")
   .evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(" ").filter(Boolean).length);
 assert.equal(narrowGrid,1,"320px should use a single readable card");
 await checkWidths(page,"catalog",".catalog-card",[1440,390,320]);
 await page.goto(BASE+"/?slug=tla-v49-demo",{waitUntil:"domcontentloaded"});
 await page.locator(".v45-group").first().waitFor({timeout:15000});
 assert.equal(await page.locator(".v45-group").count(),3);
 await page.waitForFunction(()=>document.querySelectorAll(".v498-time-value").length===6);
 assert.equal(await page.locator(".v498-time-label").count(),6);
 assert.equal(await page.locator(".v494-round-date:visible").count(),0,
   "Identical event dates should not repeat in each group");
 for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   await page.locator(".v45-group").first().screenshot({
     path:path.join(OUT,"v498-times-"+width+".png")
   });
   const font=await page.locator(".v498-time-value").first()
     .evaluate(n=>parseFloat(getComputedStyle(n).fontSize));
   assert.ok(font>=22,"Group schedule should be readable at "+width+"px: "+font);
 }
 assert.equal(await page.locator("#event-prizes details").getAttribute("open"),null);
 assert.match(await page.locator("#event-prizes summary").innerText(),/2 milhões de moedas/);
 await page.locator("#event-prizes summary").click();
 await page.locator("#event-prizes .detail-content").waitFor({state:"visible"});
 assert.equal(await page.locator(".event-title").evaluate(n=>getComputedStyle(n).textAlign),"left");
 assert.equal(await page.locator("#event-prizes .detail-content").evaluate(n=>getComputedStyle(n).textAlign),"left");
 assert.equal(await page.locator(".hero").evaluate(n=>getComputedStyle(n).display),"none");
 assert.equal(await page.locator("#v494-event-nav").evaluate(n=>getComputedStyle(n).display),"flex");
 assert.equal(await page.locator(".v494-stats .stat").count(),3);
 assert.equal(await page.locator(".v494-availability-legend").count(),3);
 assert.equal(await page.locator(".v45-group .category-caption").count(),0);
 assert.equal(await page.locator("#v494-event-registration-status").textContent(),"Inscrições abertas");
 assert.equal(await page.locator(".v49-ring").count(),6);
 const group1Rings=page.locator(".v45-group").first().locator(".v49-ring");
 assert.equal(await group1Rings.nth(0).evaluate(n=>n.style.getPropertyValue("--v49-free")),"0%");
 assert.equal(await group1Rings.nth(1).evaluate(n=>n.style.getPropertyValue("--v49-free")),"0%");
 assert.equal(await group1Rings.nth(2).evaluate(n=>n.style.getPropertyValue("--v49-free")),"100%",
   "Fully available public category must have a fully colored ring");
 assert.equal(await page.locator(".v45-group").nth(2)
   .locator(".v45-cat-sponsor .v49-ring").evaluate(n=>n.style.getPropertyValue("--v49-free")),"0%",
   "Sponsor 0/1 must have an empty ring");
 assert.equal(await page.locator(".v49-catalog-banner").count(),0);
 assert.equal(await page.locator(".v49-unconfigured-state").count(),0);
 assert.equal(await page.locator(".v45-group").nth(1).locator(".v49-ring").count(),1);
 assert.match(await page.locator(".v49-ring").first()
   .evaluate(n=>getComputedStyle(n).backgroundImage),/conic-gradient/);
 for(const width of [320,360,375,390,412,430,768,1024,1440,1920]){
   await page.setViewportSize({width,height:900});
   const data=await page.locator(".v45-group").first().evaluate(n=>{
     const panel=n.querySelector(".v494-category-panel");
     const categoryGrid=n.querySelector(".categories");
     const cards=[...categoryGrid.querySelectorAll(".v45-category")];
     const rectangles=cards.map(x=>x.getBoundingClientRect());
     const rings=cards.map(x=>x.querySelector(".v49-ring").getBoundingClientRect());
     const counters=cards.map(x=>x.querySelector(".v49-ring .category-count"));
     const counterRects=counters.map(x=>x.getBoundingClientRect());
     const group=n.getBoundingClientRect();
     const g=categoryGrid.getBoundingClientRect();
     const legend=n.querySelector(".v494-availability-legend").getBoundingClientRect();
     const date=n.querySelector(".v494-round-date").getBoundingClientRect();
     const official=n.querySelector(".v494-round-time-official").getBoundingClientRect();
     const local=n.querySelector(".v494-round-time-local").getBoundingClientRect();
     return {
       columns:getComputedStyle(categoryGrid).gridTemplateColumns.split(" ").filter(Boolean).length,
       groupColumns:getComputedStyle(n).gridTemplateColumns.split(" ").filter(Boolean).length,
       leftGap:g.left-panel.getBoundingClientRect().left,
       panelWidth:panel.getBoundingClientRect().width,gridWidth:g.width,
       widths:rectangles.map(x=>x.width),
       tops:rectangles.map(x=>x.top),
       cardHeight:rectangles.map(x=>x.height),
       right:Math.max(...rectangles.map(r=>r.right)),
       viewport:document.documentElement.clientWidth,
       hasCenteredRings:rings.every((r,i)=>Math.abs((r.left+r.right)/2-(rectangles[i].left+rectangles[i].right)/2)<2),
       hasCenteredNumbers:counters.every((n,i)=>{
         const rect=counterRects[i],ring=rings[i];
         return n.childElementCount===0 &&
           /^\d+\/\d+$/.test(n.textContent.trim()) &&
           getComputedStyle(n).textAlign==="center" &&
           getComputedStyle(n).display==="grid" &&
           Math.abs((rect.left+rect.right)/2-(ring.left+ring.right)/2)<1.5 &&
           Math.abs((rect.top+rect.bottom)/2-(ring.top+ring.bottom)/2)<1.5;
       }),
       counterDebug:counters.map((n,i)=>({
         text:n.textContent,children:n.childElementCount,
         display:getComputedStyle(n).display,
         align:getComputedStyle(n).textAlign,
         xDelta:Math.round(((counterRects[i].left+counterRects[i].right)-
           (rings[i].left+rings[i].right))*100)/200,
         yDelta:Math.round(((counterRects[i].top+counterRects[i].bottom)-
           (rings[i].top+rings[i].bottom))*100)/200
       })),
       hasCircles:rings.every(r=>Math.abs(r.width-r.height)<2),
       legendAbove:legend.bottom<=rectangles[0].top+1,
       timeAfterDate:date.bottom<=official.top+2 && date.bottom<=local.top+2,
       groupWidth:group.width
     };
   });
   assert.equal(data.columns,3,"Group categories should remain side-by-side at "+width+"px");
   assert.ok(data.right<=data.viewport+2,"Clipped group category at "+width+"px");
   assert.ok(data.hasCenteredRings&&data.hasCircles,"Incorrect circular alignment at "+width+"px");
   assert.ok(data.hasCenteredNumbers,"Vacancy values are not centered inside their circles at "+width+"px: "+JSON.stringify(data));
   assert.ok(data.legendAbove,"Shared legend must appear above availability cards at "+width+"px");
   assert.ok(data.widths.every(size=>Math.abs(size-data.widths[0])<2),
     "Three categories must be equal width at "+width+"px: "+JSON.stringify(data));
   if(width<=900){
     assert.equal(data.groupColumns,1,"Mobile/tablet group must have one column at "+width+"px");
     assert.ok(Math.abs(data.gridWidth-data.panelWidth)<3,"Categories not full width "+JSON.stringify(data));
     assert.ok(Math.abs(data.leftGap)<3,"Unused space left of category grid at "+width+"px");
     assert.ok(data.timeAfterDate,"Mobile date must precede BRT and regional time "+width+"px");
     assert.ok(Math.max(...data.tops)-Math.min(...data.tops)<2,"Card rows misaligned "+width+"px");
   }
 }
 await checkWidths(page,"groups",".v45-group",[320,360,375,390,412,430,768,1024,1440,1920]);

 // Real public complex selector: open the new disclosure before testing its original fields.
 await page.locator("#v411-registration-open").click();
 await page.setViewportSize({width:390,height:900});
 const publicRound=page.locator("#registration-round");
 await page.waitForFunction(()=>window.TLA_GROUP_SELECT?.isEnhanced(
   document.getElementById("registration-round")));
 assert.equal(await publicRound.evaluate(n=>getComputedStyle(n).display),"none");
 const publicButton=page.locator("#registration-round + .tla-picker-trigger");
 await publicButton.scrollIntoViewIfNeeded();
 assert.equal(await publicButton.evaluate(n=>getComputedStyle(n).backgroundColor),"rgb(22, 18, 40)");
 await publicButton.screenshot({path:path.join(OUT,"v495-public-picker-closed-mobile.png")});
 await publicButton.click();
 const publicDialog=page.locator(".tla-choice-dialog");
 await publicDialog.waitFor({state:"visible"});
 assert.equal(await publicDialog.locator(".tla-choice-title").textContent(),"Selecione o grupo e horário");
 assert.equal(await publicDialog.locator('[role="listbox"]').count(),1);
 assert.ok(await publicDialog.locator('[role="option"]').count()>=3);
 assert.ok(await publicDialog.locator('[role="option"][aria-disabled]').count()>=3);
 await publicDialog.screenshot({path:path.join(OUT,"v495-public-picker-open-mobile.png")});
 await page.keyboard.press("Escape");
 assert.equal(await publicDialog.isVisible(),false);
 await page.setViewportSize({width:1440,height:900});
 await publicButton.click();
 await publicDialog.screenshot({path:path.join(OUT,"v495-public-picker-open-desktop.png")});
 await page.keyboard.press("Escape");

 // Recheck 20 instances of the actual rendered group component, without
 // refreshing the catalog or altering real event data and API behavior.
 await page.evaluate(()=>{
   const list=document.getElementById("rounds");
   const template=list.querySelector(".v45-group");
   for(let i=4;i<=20;i++){
     const item=template.cloneNode(true);
     item.querySelector(".round-title").textContent="Grupo "+i;
     list.append(item);
   }
 });
 assert.equal(await page.locator(".v45-group").count(),20);
 await page.setViewportSize({width:320,height:900});
 await page.locator(".v45-group").nth(19).waitFor({state:"visible"});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),true);
 await page.locator(".v45-group").nth(19).screenshot({
  path:path.join(OUT,"v495-twenty-groups-320.png")
 });
 await page.close();
}
async function testAdmin(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const html=[
  '<!doctype html><html lang="pt"><head>',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<link rel="stylesheet" href="'+BASE+'/tla-theme.css">',
  '<link rel="stylesheet" href="'+BASE+'/tla-v45-premium.css">',
  '<link rel="stylesheet" href="'+BASE+'/tla-v49.css">',
  '<link rel="stylesheet" href="'+BASE+'/tla-v495-select.css">',
  '<link rel="stylesheet" href="'+BASE+'/tla-v410-admin-layout.css">',
  '<style>body{background:#121027;color:#f6f3ff;font-family:Arial,sans-serif;margin:0;padding:16px}',
  '#admin-panel{max-width:1100px;margin:0 auto}',
  '.event-card{padding:18px;border:1px solid #55436c;border-radius:16px}</style>',
  '</head><body class="admin-page"><main id="admin-panel">',
  '<strong id="admin-role">Super Administrador</strong>',
  '<section id="events-section"></section>',
  '<div id="admin-events"><article class="event-card" data-event-id="'+EVENT_ID+'">',
  '<h3>09.12 CHAIR CHALLENGE</h3>',
  '<div class="v481-event-toolbar">',
  '<button class="secondary v481-event-toggle">Recolher evento</button>',
  '<a class="public-event-link" href="#">Ver página pública</a></div>',
  '<p>Estado: Aberto | Data: 09 Dez. 26</p>',
  '<p>Identificador: tla-v49-demo</p>',
  '</article></div></main></body></html>'
 ].join("");
 await page.setContent(html,{waitUntil:"domcontentloaded"});
 await page.evaluate(()=>{
  window.__neoUploads=[];
  window.__bannerPath=null;
  window.tlaV4Supabase={
   rpc:async(name)=>{
    if(name==="tla_v49_event_occupancy")return {data:{
      total:24,occupied:20,free:4,blocked:0,percentage:83.3,
      rounds:[{round_number:1,total:11,occupied:6,blocked:0,
       categories:[
        {category:"tla",total:3,occupied:3,free:0,blocked:0},
        {category:"sponsor",total:0,occupied:0,free:0,blocked:0},
        {category:"public",total:8,occupied:3,free:5,blocked:0}
       ]}]
    },error:null};
    if(name==="tla_v49_get_event_media")return {
      data:{banner_path:window.__bannerPath,archived:false},error:null};
    if(name==="tla_v4_get_event_settings")return {data:{
      archived:false,status:"open",registration_enabled:true},error:null};
    if(name==="tla_v47_waitlist_settings")return {data:{enabled:false,waiting_count:0},error:null};
    if(name==="tla_v45_management_summary")return {data:{
     groups_total:1,groups_open:1,registration_enabled:true,
     categories:{tla:{open:1,total:1},sponsor:{open:1,total:1},public:{open:1,total:1}}
    },error:null};
    return {data:{success:true},error:null};
   },
   storage:{from:()=>({
    list:async()=>({data:window.__neoUploads.map(f=>({id:f.name,name:f.name})),error:null}),
    upload:async(name,blob,options)=>{
     window.__neoUploads.push({name,size:blob.size,type:options.contentType});
     return {data:{path:name},error:null};
    },
    remove:async(names)=>{
     window.__neoUploads=window.__neoUploads.filter(f=>!names.includes(f.name));
     return {data:[],error:null};
    }
   })}
  };
 });
 await page.addScriptTag({url:BASE+"/tla-v22.js"});
 await page.addScriptTag({url:BASE+"/tla-v42-admin.js"});
 await page.addScriptTag({url:BASE+"/tla-v49-admin.js"});
 await page.addScriptTag({url:BASE+"/tla-v495-select.js"});
 await page.locator(".v49-overview-panel").first().waitFor({timeout:10000});
 assert.equal(await page.locator(".tla-card-toggle").count(),0);
 assert.equal(await page.locator(".v481-event-toggle").count(),1);
 assert.equal(await page.locator(".v49-advanced-groups").count(),1);
 assert.equal(await page.locator(".v49-admin-media").count(),1);
 const order=await page.evaluate(()=>{
  const card=document.querySelector(".event-card");
  const children=[...card.children];
  return [".v481-event-toolbar",".v49-advanced-groups",
   ".v49-overview-panel",".v49-admin-media"]
   .map(q=>children.indexOf(card.querySelector(":scope > "+q)));
 });
 assert.ok(order.every(x=>x>=0)&&order.every((x,i)=>i===0||x>order[i-1]),
   "Incorrect event control ordering: "+order);
 await page.locator(".v49-overview-panel > summary").click();
 await page.locator(".v491-capacity-bar").first().waitFor({timeout:10000});
 assert.equal(await page.locator(".v491-capacity-bar").count(),1,
   "Exactly one occupancy bar is rendered per group");
 assert.equal(await page.locator(".v491-capacity-segment").count(),2,
   "Bar must contain only categories with configured capacity");
 assert.equal(await page.locator(".v491-category-caption").count(),2);
 assert.equal(await page.locator(".v49-overview-category").count(),0);
 assert.equal(await page.locator(".v491-overview-summary-toggle").textContent(),"⌃");
 assert.equal(await page.locator(".v491-overview-summary-toggle").isVisible(),false);
 await checkWidths(page,"admin",".v49-overview-panel",[1440,390,320]);
 const bannerPanel=page.locator(".v49-admin-media");
 await bannerPanel.locator("summary").click();
 await page.waitForFunction(()=>document.querySelector(".v492-banner-state")?.dataset.status==="optional");
 assert.match(await bannerPanel.locator(".v492-banner-state").textContent(),/Opcional/);
 await page.evaluate(path=>{window.__bannerPath=path;},BANNER);
 await bannerPanel.locator("summary").click();
 await bannerPanel.locator("summary").click();
 await page.waitForFunction(()=>document.querySelector(".v492-banner-state")?.dataset.status==="published");
 assert.equal(await bannerPanel.locator(".v492-banner-state").textContent(),"Publicado");
 const pngBase64=await page.evaluate(()=>{
  const canvas=document.createElement("canvas");
  canvas.width=64;canvas.height=64;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#a77cfa";ctx.fillRect(0,0,64,64);
  return canvas.toDataURL("image/png").split(",")[1];
 });
 const zip=makeZip(Buffer.from(pngBase64,"base64"));
 const importer=page.locator(".v49-neo-upload-panel");
 await importer.locator("summary").first().click();
 await importer.locator(".v492-mascot-panel > summary").click();
 await page.waitForFunction(()=>document.querySelector(".v492-neo-state")?.dataset.status==="pending");
 assert.equal(await importer.locator(".v492-neo-state").getAttribute("data-status"),"pending");
 await importer.locator('input[accept=".zip,application/zip"]').setInputFiles({
  name:"POSES PNG.zip",mimeType:"application/zip",buffer:zip
 });
 page.on("dialog",dialog=>dialog.accept());
 await importer.getByText("Publicar poses NEO",{exact:true}).click();
 try {
  await page.waitForFunction(()=>[...document.querySelectorAll(
    ".v49-neo-upload-panel [role=status]")].some(n=>
      n.textContent?.includes("13 poses publicadas")),
    null,{timeout:15000});
 } catch (error) {
  console.error("ZIP import diagnostic:",await importer.locator('[role=status]').allTextContents());
  console.error("ZIP import button:",await importer.getByText("Adicionar / atualizar poses",{exact:true}).isDisabled());
  console.error("Uploaded files:",await page.evaluate(()=>window.__neoUploads));
  throw error;
 }
 const uploads=await page.evaluate(()=>window.__neoUploads);
 assert.equal(uploads.length,13);
 assert.equal(new Set(uploads.map(x=>x.name)).size,13);
 assert.ok(uploads.some(x=>x.name==="neo-extra.png"));
 assert.ok(uploads.every(x=>x.size>0&&x.type==="image/png"));
 assert.equal(await importer.locator(".v492-neo-state").getAttribute("data-status"),"published");
 assert.equal(await importer.locator(".v492-neo-state").textContent(),"13 poses publicadas");
 await importer.getByText("Apagar todas as poses",{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector(".v492-neo-state")?.textContent?.includes("0 poses publicadas"));
 assert.equal(await page.evaluate(()=>window.__neoUploads.length),0);
 console.log("Admin ZIP importer: 13 original PNGs uploaded, counted and removed (mock) PASS");

 // The admin uses the same component with category+availability detail, up to 20 groups.
 await page.evaluate(()=>{
   const holder=document.createElement("label");
   holder.textContent="Atribuir vaga — grupo, horário e categoria";
   const selector=document.createElement("select");
   selector.required=true;
   selector.setAttribute("aria-label","Vaga de destino do participante");
   selector.id="tla-test-admin-group";
   selector.add(new Option("Selecione uma vaga",""));
   for(let i=1;i<=20;i++){
     const hh=String(18+Math.floor((i-1)/3)).padStart(2,"0");
     const mm=String(((i-1)%3)*20).padStart(2,"0");
     selector.add(new Option(
       "Grupo "+i+" · "+hh+":"+mm+" BRT · Sponsor ("+(i===1?"1":"2")+" vaga(s))",
       JSON.stringify(["mock-round-"+i,"sponsor"])
     ));
   }
   selector.options[10].disabled=true; // Explicitly test an unavailable destination.
   holder.append(selector);
   document.querySelector(".event-card").append(holder);
 });
 await page.waitForFunction(()=>window.TLA_GROUP_SELECT?.isEnhanced(
   document.getElementById("tla-test-admin-group")));
 await page.setViewportSize({width:360,height:900});
 const adminButton=page.locator("#tla-test-admin-group + .tla-picker-trigger");
 await adminButton.scrollIntoViewIfNeeded();
 assert.equal(await adminButton.evaluate(n=>getComputedStyle(n).backgroundColor),"rgb(22, 18, 40)");
 await adminButton.screenshot({path:path.join(OUT,"v495-admin-picker-closed-mobile.png")});
 await adminButton.click();
 const dialog=page.locator(".tla-choice-dialog");
 await dialog.waitFor({state:"visible"});
 assert.equal(await dialog.locator('[role="option"]').count(),21);
 assert.equal(await dialog.locator('[role="option"][aria-disabled="true"]').count(),1);
 assert.match(await dialog.locator('[role="option"]').nth(1).textContent(),/1 vaga/);
 await dialog.screenshot({path:path.join(OUT,"v495-admin-picker-open-mobile.png")});
 await page.keyboard.press("End");
 await page.keyboard.press("Enter");
 assert.equal(await page.locator("#tla-test-admin-group").inputValue(),
  JSON.stringify(["mock-round-20","sponsor"]));
 assert.equal(await dialog.isVisible(),false);
 await adminButton.click();
 await page.setViewportSize({width:1440,height:900});
 await dialog.screenshot({path:path.join(OUT,"v495-admin-picker-open-desktop.png")});
 await page.keyboard.press("Escape");
 await page.close();
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  await testPublic(browser);
  await testAdmin(browser);
  console.log("TLA V4.9 Chromium responsive layout and ZIP tests PASS");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
