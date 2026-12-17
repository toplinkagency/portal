"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const future=new Date(Date.now()+14*86400000).toISOString().slice(0,10);
const cats=[
 {tla:7,sponsor:0,public:0},
 {tla:2,sponsor:3,public:0},
 {tla:1,sponsor:3,public:4},
 {tla:0,sponsor:0,public:0}
];
const events=cats.map((freeBy,i)=>({
 name:"TLA · Catálogo "+(i+1),slug:"v414-catalog-"+i,
 event_date:future,description:"Evento TLA de teste",status:"open",
 registration_enabled:i!==3,waitlist_enabled:i===3,waitlist_count:4,
 free_total:Object.values(freeBy).reduce((a,b)=>a+b,0),
 open_free:i===3?0:Object.values(freeBy).reduce((a,b)=>a+b,0),
 free_by_category:freeBy,rounds_count:1,banner_path:null
}));
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(9000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
    if(url.hostname==="127.0.0.1")return route.continue();
    if(url.pathname.endsWith("/functions/v1/t-la-public-catalog"))
      return route.fulfill({status:200,contentType:"application/json",
        headers:{"access-control-allow-origin":"*"},body:JSON.stringify({events})});
    if(url.pathname.endsWith("/rest/v1/rpc/tla_v493_list_poses"))
      return route.fulfill({status:200,contentType:"application/json",
        headers:{"access-control-allow-origin":"*"},body:"[]"});
    return route.abort("blockedbyclient");
  });
  await page.goto(BASE+"/",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>document.querySelectorAll("#catalog-cards .catalog-card").length===4);
  const cards=page.locator("#catalog-cards .catalog-card");
  assert.equal(await cards.count(),4);
  assert.deepEqual(await page.locator("#catalog-cards .catalog-availability").allTextContents(),[
    "Vagas totais livres: 7",
    "Vagas totais livres: 5",
    "Vagas totais livres: 8",
    "Vagas totais livres: 0Lista de espera disponível"
  ]);
  assert.equal(await page.locator("#catalog-cards .v412-catalog-free-categories").count(),0);
  assert.doesNotMatch(await page.locator("#catalog-cards").textContent(),/Categorias com vagas:/);
  assert.match(await cards.last().textContent(),/Lista de espera disponível/);
  for(const width of [320,390,430,768,1440,1920]){
    await page.setViewportSize({width,height:900});
    const dim=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
    }));
    assert.ok(dim.scroll<=dim.viewport+3,"Catalog overflow "+width+" "+JSON.stringify(dim));
    if([390,1440].includes(width))
      await page.locator("#catalog-cards").screenshot({
        path:path.join(OUT,"v414-catalog-"+width+".png"),animations:"disabled"
      });
  }
  assert.deepEqual(errors,[]);
  console.log("V4.14 catalog 1/2/3/0 categories & waitlist QA PASS");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
