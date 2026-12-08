"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const sheets=["tla-theme.css","tla-v471.css","tla-v495-select.css",
 "tla-v496-admin.css","tla-v497-admin.css",
 "tla-v410-admin-layout.css","tla-v415-admin-design.css",
 "tla-v417-notifications.css","tla-v418-mobile.css","tla-v419-admin.css"];
const styles=sheets.map(n=>'<link rel="stylesheet" href="'+BASE+'/'+n+'">').join("");
const groupRows=Array.from({length:8},(_,i)=>
 '<div class="v45-release-row"><div>Grupo '+(i+1)+' · TLA '+(6+i%3)+
 ' · Sponsor 0 · Livres público 0</div><button class="v45-gold">Liberar '+
 (6+i%3)+' vagas</button></div>').join("");
const fixture='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
 '<style>body{margin:0;background:#110d21;color:#f8edff;font:14px/1.45 system-ui}'+
 '#admin-panel{box-sizing:border-box;max-width:980px;margin:auto;padding:12px}'+
 '.event-card{padding:10px;border:1px solid #55436b;border-radius:12px}'+
 'button,input,select{font:inherit}</style></head>'+
 '<body class="admin-page"><main id="admin-panel">'+
 '<article class="event-card"><details class="v45-release-section" open>'+
 '<summary>Libertar vagas TLA/Sponsor para Público</summary>'+
 '<div class="v45-release-groups"><p class="muted">54 vagas TLA/Sponsor livres. '+ 
 'Só as posições desocupadas serão convertidas; as inscrições mantêm-se.</p>'+
 '<button class="v481-release-all v45-gold">Liberar todas (54)</button>'+
 groupRows+'</div></details></article>'+
 '<section id="archive-section"><div id="archive-events">'+
 '<article class="event-card" data-v481-collapsed="true">'+
 '<h3>Party Elimination 2.0 <span class="v419-review-tag">A validar</span></h3>'+
 '<div class="v481-event-toolbar"><button class="v481-event-toggle secondary">Gerir evento</button></div>'+
 '</article></div></section>'+
 '<section id="event-form-panel"><div class="field">'+
 '<label for="ev-fee-select">Taxa de inscrição · Público</label>'+
 '<select id="ev-fee-select">'+
 '<option value="">Desativada — sem taxa de inscrição</option>'+
 '<option value="10">10k</option><option value="15">15k</option>'+
 '<option value="20">20k</option><option value="25">25k</option>'+
 '<option value="30">30k</option><option value="custom">Outro</option>'+
 '</select></div></section></main></body></html>';

async function check(browser,engine,width){
 const context=await browser.newContext({
   viewport:{width,height:860},
   ...(engine==="chromium"&&width<=430?{isMobile:true,hasTouch:true,deviceScaleFactor:3}:{})
 });
 try{
   const page=await context.newPage();
   const errors=[];page.on("pageerror",err=>errors.push(err.message));
   await page.setContent(fixture,{waitUntil:"load"});
   await page.addScriptTag({url:BASE+"/tla-v495-select.js"});
   const sel=page.locator("#ev-fee-select+.tla-picker-trigger");
   await sel.waitFor({state:"visible"});
   const geometry=await page.evaluate(()=>{
     const rows=[...document.querySelectorAll(".v45-release-row")];
     const rect=el=>{const r=el.getBoundingClientRect();
       return {left:r.left,right:r.right,height:r.height,top:r.top}};
     return {
       viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
       rows:rows.map(rect),
       actions:rows.map(r=>rect(r.querySelector("button"))),
       archive:rect(document.querySelector("#archive-events .event-card")),
       picker:rect(document.querySelector("#ev-fee-select+.tla-picker-trigger"))
     };
   });
   assert.ok(geometry.scrollWidth<=geometry.viewport+2,
     engine+" "+width+" horizontal overflow "+JSON.stringify(geometry));
   assert.ok(geometry.rows.length===8);
   for(const row of [...geometry.rows,...geometry.actions,geometry.archive,geometry.picker]){
     assert.ok(row.left>=-2&&row.right<=geometry.viewport+2,
       engine+" "+width+" out-of-screen "+JSON.stringify(row));
   }
   if(width<=430){
     assert.ok(geometry.rows.every(r=>r.height<=110),
       engine+" "+width+" oversized category rows "+geometry.rows.map(r=>r.height));
     assert.ok(geometry.actions.every(r=>r.height>=39),
       engine+" "+width+" undersized controls "+geometry.actions.map(r=>r.height));
     assert.ok(geometry.archive.height<=120,
       engine+" "+width+" archive card too tall "+geometry.archive.height);
   }
   if(engine==="chromium"&&[320,393,430,1440].includes(width))
     await page.screenshot({path:path.join(OUT,"v419-release-archive-"+width+".png"),
       fullPage:true});
   await sel.click();
   assert.equal(await page.locator(".tla-choice-dialog").evaluate(el=>el.open),true);
   assert.equal(await page.locator(".tla-choice-option").count(),7);
   const options=page.locator(".tla-choice-option");
   await options.filter({hasText:"20k"}).click();
   assert.equal(await page.locator("#ev-fee-select").inputValue(),"20");
   await sel.click();
   await options.filter({hasText:"Desativada"}).click();
   assert.equal(await page.locator("#ev-fee-select").inputValue(),"");
   if(engine==="chromium"&&width===393){
     await sel.click();
     await page.locator(".tla-choice-dialog").screenshot({
       path:path.join(OUT,"v419-fee-selector-android.png")
     });
   }
   assert.deepEqual(errors,[]);
 }finally{await context.close();}
}
(async()=>{
 for(const [name,type] of Object.entries({chromium,firefox,webkit})){
   const browser=await type.launch({
     headless:true,args:name==="chromium"?["--no-sandbox"]:[]
   });
   try{
     for(const width of (name==="chromium"?[320,360,393,430,768,1440]:[390,768]))
       await check(browser,name,width);
   }finally{await browser.close();}
 }
 console.log("TLA V4.19 browser fee, release and review archive QA PASS");
})().catch(err=>{console.error(err);process.exitCode=1;});
