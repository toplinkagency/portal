"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const template=`<!doctype html><html lang="pt-PT"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head><body style="margin:0;padding:16px;background:#141127;color:#f5f0ff;font:16px system-ui">
<main style="width:100%;max-width:560px;margin:0 auto">
<h1 style="font-size:21px">Atribuir vaga</h1>
<form id="transfer-form">
<label for="target">Grupo, horário e categoria de destino</label>
<select id="target" name="round" required aria-label="Grupo de destino">
<option value="">Selecione uma vaga</option>
</select>
<button id="submit" type="submit" style="min-height:44px;margin-top:12px">Confirmar</button>
</form></main></body></html>`;
async function checkEngine(name,engine){
 const browser=await engine.launch({headless:true});
 try{
   const page=await browser.newPage({viewport:{width:320,height:780}});
   await page.setContent(template,{waitUntil:"domcontentloaded"});
   await page.evaluate(()=>{
     const select=document.getElementById("target");
     for(let i=1;i<=20;i++){
       const option=new Option(
         "Grupo "+i+" · 20:"+String(((i-1)%3)*20).padStart(2,"0")+
         " BRT · Sponsor ("+(i===1?"1":"2")+" vaga(s))",
         "round-"+i
       );
       if(i===10)option.disabled=true;
       select.add(option);
     }
     window.__changes=0;
     select.addEventListener("change",()=>{window.__changes++;});
     document.getElementById("transfer-form").addEventListener("submit",event=>event.preventDefault());
   });
   await page.addStyleTag({url:BASE+"/tla-v495-select.css"});
   await page.addScriptTag({url:BASE+"/tla-v495-select.js"});
   await page.waitForFunction(()=>window.TLA_GROUP_SELECT?.isEnhanced(
     document.getElementById("target")));
   assert.equal(await page.locator("#target").evaluate(n=>n.getAttribute("aria-hidden")),"true");
   assert.equal(await page.locator("#transfer-form").evaluate(n=>n.checkValidity()),false);
   const button=page.locator("#target + .tla-picker-trigger");
   const dialog=page.locator(".tla-choice-dialog");
   await button.screenshot({path:path.join(OUT,"v495-"+name+"-closed-320.png")});
   await button.click();
   await dialog.waitFor({state:"visible"});
   assert.equal(await dialog.locator('[role="option"]').count(),21);
   assert.equal(await dialog.locator('[role="option"][aria-disabled="true"]').count(),1);
   assert.match(await dialog.locator('[role="option"]').nth(1).textContent(),/1 vaga/);
   assert.match(await dialog.locator('[role="option"]').nth(2).textContent(),/2 vagas/);
   assert.equal(await dialog.locator('[role="option"]').nth(1).textContent().then(s=>s.includes("vaga(s)")),false);
   const metrics=await page.evaluate(()=>{
     const d=document.querySelector(".tla-choice-dialog").getBoundingClientRect();
     return {left:d.left,right:d.right,viewport:innerWidth};
   });
   assert.ok(metrics.left>=0 && metrics.right<=metrics.viewport+2,
     name+" modal overflow "+JSON.stringify(metrics));
   await dialog.screenshot({path:path.join(OUT,"v495-"+name+"-open-320.png")});
   // ARIA-disabled elements correctly refuse Playwright pointer clicks.
   // Dispatching a synthetic click verifies no selection handler can bypass it.
   await dialog.locator('[role="option"]').nth(10).dispatchEvent("click");
   assert.equal(await dialog.isVisible(),true,"Disabled option must not close picker");
   await page.keyboard.press("End");
   await page.keyboard.press("Enter");
   assert.equal(await page.locator("#target").inputValue(),"round-20");
   assert.equal(await page.locator("#transfer-form").evaluate(n=>n.checkValidity()),true);
   assert.equal(await page.evaluate(()=>window.__changes),1);
   await dialog.waitFor({state:"hidden"});
   await page.waitForFunction(()=>document.querySelector(".tla-picker-trigger")?.getAttribute("aria-expanded")==="false");
   assert.equal(await button.getAttribute("aria-expanded"),"false");
   assert.equal(await button.evaluate(n=>document.activeElement===n),true);
   await page.setViewportSize({width:1440,height:900});
   await button.click();
   await dialog.screenshot({path:path.join(OUT,"v495-"+name+"-open-1440.png")});
   await page.keyboard.press("Escape");
   assert.equal(await dialog.isVisible(),false);
   // Retain a selected ID after availability refresh replaces the option nodes.
   await page.evaluate(()=>{
     const select=document.getElementById("target");
     select.replaceChildren(new Option("Selecione uma vaga",""),
       new Option("Grupo 20 · 20:20 BRT · Sponsor (2 vaga(s))","round-20"),
       new Option("Grupo 1 · 19:00 BRT · TLA (3 vaga(s))","new-round"));
   });
   await page.waitForFunction(()=>document.querySelector("#target").value==="round-20");
   // When the actual slot disappears, invalidate it and ask for another choice.
   await page.evaluate(()=>{
     const select=document.getElementById("target");
     select.replaceChildren(new Option("Selecione uma vaga",""),
       new Option("Grupo 1 · 19:00 BRT · TLA (3 vaga(s))","new-round"));
   });
   await page.waitForFunction(()=>document.querySelector("#target").value==="");
   assert.equal(await page.locator(".tla-picker-announcement").textContent()
     .then(s=>s.includes("deixou de estar disponível")),true);
   // Dynamically mounted admin group selector starts with no options.
   await page.evaluate(()=>{
     const label=document.createElement("label");
     label.textContent="Novo grupo e horário (mesma categoria)";
     const select=document.createElement("select");
     select.id="dynamic-round";
     select.required=true;
     label.append(select);
     document.querySelector("main").append(label);
     const category=document.createElement("select");
     category.id="simple-category";
     category.setAttribute("aria-label","Categoria de inscrição");
     category.add(new Option("TLA","tla"));
     category.add(new Option("Público","public"));
     document.querySelector("main").append(category);
   });
   await page.waitForFunction(()=>window.TLA_GROUP_SELECT?.isEnhanced(
     document.getElementById("dynamic-round")));
   assert.equal(await page.locator("#dynamic-round + .tla-picker-trigger").isDisabled(),true);
   assert.equal(await page.evaluate(()=>window.TLA_GROUP_SELECT.isEnhanced(
     document.getElementById("simple-category"))),false);
   await page.evaluate(()=>{
     const select=document.getElementById("dynamic-round");
     select.add(new Option("Grupo 9 · 20:20 BRT · Público (1 vaga(s))","dyn-9"));
   });
   await page.locator("#dynamic-round + .tla-picker-trigger").waitFor({state:"visible"});
   await page.waitForFunction(()=>!document.querySelector("#dynamic-round + .tla-picker-trigger").disabled);
   await page.locator("#dynamic-round + .tla-picker-trigger").click();
   await page.locator(".tla-choice-dialog [role=option]").first().click();
   assert.equal(await page.locator("#dynamic-round").inputValue(),"dyn-9");
   await page.close();
   console.log(name+": 20 groups, disabled options, keyboard, dynamic mounting, persistence and screenshots PASS");
 }finally{await browser.close();}
}
(async()=>{
 for(const [name,engine] of [["chromium",chromium],["firefox",firefox],["webkit",webkit]]){
   await checkEngine(name,engine);
 }
 console.log("TLA V4.9.5 cross-engine complex selector QA PASS");
})().catch(error=>{console.error(error);process.exitCode=1;});
