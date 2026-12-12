"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium,webkit,firefox,devices}=require("playwright");
const {open}=require("./event-management-browser.cjs");
const origin="http://127.0.0.1:8765",out=path.resolve(__dirname,"../test-results/admin-header");
const widths=[320,360,375,390,412,430,768,1024,1280,1440,1920];
const channel=process.env.TLA_EVENT_CHANNEL;
const profiles=channel?[[channel,chromium,{},channel],...(process.env.TLA_QA_LOCAL_ASSETS?[["android-emulado",chromium,devices["Pixel 7"],channel]]:[])]:[
 ["desktop",chromium,{}],["android",chromium,devices["Pixel 7"]],["ios",webkit,devices["iPhone 13"]],["firefox",firefox,{}]];
fs.mkdirSync(out,{recursive:true});
async function checkGeometry(page,context){
 const g=await page.evaluate(()=>{
   const bounds=e=>{const r=e.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom,r.width,r.height];};
   const bar=document.querySelector(".admin-bar"),panel=bar.querySelector("details[open]>.admin-popover");
   const vp=visualViewport;
   return {w:vp.width,h:vp.height,page:document.documentElement.scrollWidth,
     layout:document.documentElement.clientWidth,logo:bounds(bar.querySelector(".admin-logo")),
     buttons:[...bar.querySelectorAll(".admin-menu>summary")].map(bounds),panel:bounds(panel),scrollable:getComputedStyle(panel).overflowY};
 });
 assert.ok(g.page<=g.layout+1,context+" page overflow "+JSON.stringify(g));
 assert.ok(g.logo[4]>=64&&g.logo[5]>=18&&Math.abs(g.logo[4]/g.logo[5]-2840/790)<.04,context+" logo "+g.logo);
 assert.ok(g.buttons.every(r=>r[4]>=43.9&&r[5]>=43.9)&&g.buttons[0][1]<=g.buttons[1][0]+1&&g.logo[1]<=g.buttons[0][0],context+" controls");
 assert.ok(g.panel[0]>=-1&&g.panel[1]<=g.w+1&&g.panel[2]>=-1&&g.panel[3]<=g.h+1&&g.panel[5]>0&&g.scrollable==="auto",context+" panel "+JSON.stringify(g));
}
(async()=>{
 for(const [name,engine,device,installedChannel] of profiles){
   const browser=await engine.launch(installedChannel?{channel:installedChannel}:{});
   try{
     const vp={width:device.isMobile?390:1440,height:device.isMobile?844:900};
     const options={...device,viewport:vp,locale:"pt-PT",reducedMotion:"reduce"};
     if(process.env.TLA_HEADER_BASELINE&&["desktop","android","ios"].includes(name)){
       const previous=await browser.newPage(options);await open(previous,process.env.TLA_HEADER_BASELINE,false,false);
       await previous.locator("#admin-profile-menu>summary").click();await previous.screenshot({path:path.join(out,name+"-antes-562.png")});await previous.close();
     }
     const page=await browser.newPage(options);
     const errors=[];page.on("pageerror",err=>errors.push(err.message));page.setDefaultTimeout(7500);
     const superAdmin=["desktop","msedge","ios","android-emulado"].includes(name);
     await open(page,origin,superAdmin,false);
     const account=page.locator("#admin-profile-menu>summary"),portal=page.locator("#admin-portal-menu>summary");
     const edit=page.locator("#own-account-details>summary");
     const security=page.locator("#security-sessions>summary"),updates=page.locator("#tla-update-check"),install=page.locator("#install-admin");
     await page.locator(".tla-update-version").waitFor();
     assert.equal(await page.locator(".tla-update-version").innerText(),"v"+await page.locator('meta[name="tla-app-version"]').getAttribute("content"));
     assert.equal(await page.locator(".admin-bar details[open]").count(),0);
     assert.equal(await account.getAttribute("aria-label"),"Minha conta");assert.equal(await portal.getAttribute("aria-label"),"Menu do portal");
     await account.focus();await page.keyboard.press("Enter");await security.waitFor();
     assert.equal(await page.locator("#admin-email").innerText(),"Conta de demonstração");assert.ok((await page.locator("#admin-role").innerText()).trim());
     assert.equal(await page.locator("#own-account-panel details[open]").count(),0);
     const metrics=await page.locator("#own-account-panel>details>summary").evaluateAll(els=>els.map(e=>{
       const a=e.querySelector(".header-chevron"),r=e.getBoundingClientRect();return [r.height,getComputedStyle(e).listStyleType,!!a,a?.getBoundingClientRect().right];}));
     assert.equal(metrics.length,2);assert.ok(metrics.every(m=>m[0]>=44&&m[1]==="none"&&m[2])&&Math.abs(metrics[0][0]-metrics[1][0])<1&&Math.abs(metrics[0][3]-metrics[1][3])<1,JSON.stringify(metrics));
     for(const width of widths){
       await page.setViewportSize({width,height:width===768?390:900});
       await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
       await checkGeometry(page,name+" "+width);
     }
     await page.setViewportSize({width:1024,height:600});
     for(const zoom of [1.25,1.5,2]){
       await page.evaluate(z=>{document.documentElement.style.zoom=String(z);dispatchEvent(new Event("resize"));},zoom);
       await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await checkGeometry(page,name+" zoom "+zoom);
     }
     await page.evaluate(()=>{document.documentElement.style.zoom="";});await page.setViewportSize(vp);
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     await page.screenshot({path:path.join(out,name+"-minha-conta.png")});
     await security.focus();await page.keyboard.press("Space");
     await page.waitForFunction(()=>document.querySelector("#security-sessions").open);
     assert.equal(await page.evaluate(()=>document.activeElement.tagName),"SUMMARY");
     await security.click();await edit.click();await page.locator("#own-name").fill("Nome por guardar");
     await portal.click();assert.equal(await account.getAttribute("aria-expanded"),"false");assert.equal(await page.locator(".admin-menu[open]").count(),1);
     assert.ok(await page.evaluate(()=>window.TLA_APP_UPDATES.isDirty()));
     // The new feature must not change the existing menu while disabled.
     const notes=page.locator("#tla-notes-open");
     assert.equal(await notes.count(),1);
     assert.equal(await notes.textContent(),"Minhas notas");
     assert.equal(await notes.isVisible(),false,"Notes must be hidden until the backend flag is enabled");
     assert.equal(await page.locator("#tla-notes-nav").isVisible(),false);
     assert.deepEqual(await page.locator("#admin-tools-popover .header-action").allTextContents(),["Minhas notas","Verificar atualizações","Instalar","Portal público"]);
     assert.deepEqual(await page.locator("#admin-tools-popover .header-action:not(#tla-notes-open)").allTextContents(),["Verificar atualizações","Instalar","Portal público"]);
     assert.equal(await page.locator("#admin-tools-popover a").getAttribute("href"),"./");
     assert.ok(await page.locator(".admin-bar .header-action").evaluateAll(els=>els.every(el=>getComputedStyle(el).backgroundImage==="none")),"Header actions must remain secondary");
     const contrast=await page.locator(".admin-bar .header-action").evaluateAll(els=>els.map(el=>{
       const luminance=css=>{const [r,g,b]=css.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
       const bg=luminance(getComputedStyle(el.closest(".admin-popover")).backgroundColor),fg=luminance(getComputedStyle(el).color);return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
     }));assert.ok(contrast.every(r=>r>=4.5),"Header contrast "+contrast);
     await page.screenshot({path:path.join(out,name+"-menu-portal.png")});
     await page.keyboard.press("Escape");assert.ok(await portal.evaluate(e=>document.activeElement===e));
     await account.click();assert.equal(await page.locator("#own-name").inputValue(),"Nome por guardar");
     const warning=page.waitForEvent("dialog");await Promise.all([warning.then(async d=>{assert.equal(d.type(),"confirm");await d.dismiss();}),page.locator("#logout-button").click()]);
     assert.equal(await page.locator("#own-name").inputValue(),"Nome por guardar");
     await page.locator("#own-name-save").click();await page.getByText("Nome atualizado com sucesso.",{exact:true}).waitFor();assert.equal(await page.locator("#admin-email").innerText(),"Nome por guardar");
     await portal.click();await updates.click();await page.waitForFunction(()=>!document.querySelector("#tla-update-check").disabled);
     await page.locator("#tla-update-status:not([hidden])").waitFor();
     await install.click();const assistant=page.locator("#smart-install[open]");await assistant.locator(".install-counter").waitFor();
     const platform=await assistant.locator(".install-env>strong").innerText();
     assert.match(platform,device.isMobile?(name==="ios"?/iPhone.*Safari/:/Android.*Chrome/):name==="msedge"?/Edge/:name==="firefox"?/Firefox/:/Chrome/);
     await assistant.getByRole("button",{name:"Fechar",exact:true}).click();
     await page.waitForFunction(()=>document.activeElement.id==="install-admin");
     await page.evaluate(()=>{const e=new Event("beforeinstallprompt",{cancelable:true});e.prompt=async()=>{window.qaPrompt=true;};e.userChoice=Promise.resolve({outcome:"dismissed"});dispatchEvent(e);});
     await install.click();assert.ok(await page.evaluate(()=>window.qaPrompt));assert.ok(await install.isVisible());
     await page.evaluate(()=>dispatchEvent(new Event("appinstalled")));assert.equal(await install.isVisible(),false);
     await page.locator(".admin-brand").click();assert.equal(await page.locator(".admin-menu[open]").count(),0);
     assert.deepEqual(errors,[],name+" JS errors");
     // Exercise the real admin entry point in a separate feature-enabled UI fixture.
     // Real database authorization is covered separately by notes-auth.cjs.
     const enabled=await browser.newPage(options);
     try{
       const enabledErrors=[];enabled.on("pageerror",err=>enabledErrors.push(err.message));
       await open(enabled,origin,superAdmin,false,true);
       await enabled.locator("#admin-portal-menu>summary").click();
       const entry=enabled.locator("#tla-notes-open");
       await entry.waitFor({state:"visible"});
       assert.equal(await entry.getAttribute("aria-haspopup"),"dialog");
       await checkGeometry(enabled,name+" notes enabled");
       await enabled.locator("#admin-portal-menu>summary").click();
       const direct=enabled.locator("#tla-notes-nav");await direct.waitFor({state:"visible"});assert.equal(await direct.locator("svg").count(),1);
       const priorView=await enabled.locator("#admin-panel").getAttribute("data-v5-view");await direct.click();
       assert.equal(await enabled.locator("#admin-panel").getAttribute("data-v5-view"),priorView,"Notes action must not change dashboard navigation");
       const workspace=enabled.getByRole("dialog",{name:"Minhas notas"});
       await workspace.waitFor({state:"visible"});
       await workspace.getByText("Nenhuma nota encontrada.").waitFor();
       assert.equal(await workspace.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
       await workspace.getByRole("button",{name:"Fechar",exact:true}).click();
       await workspace.waitFor({state:"detached"});
       await enabled.locator('[data-view="management"]').click();
       const reminders=enabled.locator("#tla-notes-personal-notifications");await reminders.waitFor({state:"visible"});assert.equal(await reminders.locator("#tla-notes-unread").textContent(),"2");
       await reminders.locator("summary").click();await reminders.getByRole("button",{name:"Consultar meus lembretes"}).click();await workspace.waitFor({state:"visible"});
       await workspace.getByRole("heading",{name:"Lembretes pessoais",exact:true}).waitFor();
       await workspace.getByRole("button",{name:"Fechar",exact:true}).click();await workspace.waitFor({state:"detached"});
       if(superAdmin){
         const cap=enabled.locator("#tla-notes-capacity-panel");await cap.waitFor({state:"visible"});
         assert.equal(await cap.evaluate(n=>n.parentElement.dataset.area),"infrastructure");
         assert.equal(await cap.locator(":scope > summary svg").count(),2);
         assert.equal(await cap.locator("#tla-notes-capacity-state").getAttribute("data-level"),"normal");
         assert.equal(await cap.evaluate(n=>n.open),false);
         await cap.locator(":scope > summary").click();
         const checkbox=cap.getByRole("checkbox",{name:"Ativar Minhas notas"});await checkbox.waitFor();
         assert.equal(await checkbox.isChecked(),true);
         for(const width of [320,390,1440]){
           await enabled.setViewportSize({width,height:900});
           const bounds=await checkbox.boundingBox();assert.ok(bounds&&bounds.width<=30&&bounds.height<=30,"Checkbox must stay compact");
           assert.ok(await cap.evaluate(n=>n.scrollWidth<=n.clientWidth+1),"Notes capacity must not overflow");
         }
       }else assert.equal(await enabled.locator("#tla-notes-capacity-panel").isVisible(),false);
       assert.deepEqual(enabledErrors,[],name+" notes entry JS errors");
     }finally{await enabled.close();}
     console.log(name+": 11 widths, landscape, 3 zoom levels, roles, menus, focus, drafts, updates, shortcut and gated notes entry passed.");
   }finally{await browser.close();}
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
