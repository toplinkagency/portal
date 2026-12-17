"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit,devices}=require("playwright");
const root=path.resolve(__dirname,"../events"),out=path.resolve(__dirname,"../test-results/smart-install");fs.mkdirSync(out,{recursive:true});
const widths=[320,360,375,390,412,430,768,1024,1280,1440,1920,2560],origin="http://127.0.0.1:8765";
const profiles=process.env.TLA_EVENT_CHANNEL?[["windows",chromium,{},process.env.TLA_EVENT_CHANNEL],["android",chromium,devices["Pixel 7"],process.env.TLA_EVENT_CHANNEL]]:[["desktop",chromium,{}],["android",chromium,devices["Pixel 7"]],["ios",webkit,devices["iPhone 13"]],["mac",webkit,devices["Desktop Safari"]]];
async function integrated(browser,device,label,admin){
 const ctx=await browser.newContext({...device,viewport:{width:device.isMobile?390:1440,height:device.isMobile?844:920},reducedMotion:"reduce"});
 try{
  const page=await ctx.newPage();
  await page.route("**/*",route=>{
    const u=new URL(route.request().url()),p=u.pathname.slice(1)||"index.html";
    if(u.origin===origin&&/^[a-zA-Z0-9._-]+$/.test(p)&&fs.existsSync(path.join(root,p))){
      return route.fulfill({path:path.join(root,p),contentType:({".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".json":"application/json"})[path.extname(p)]});
    }
    if(u.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
    if(u.pathname.endsWith("/t-la-public-catalog"))return route.fulfill({json:{events:[]}});
    return route.abort();
  });
  await page.goto(origin+(admin?"/admin.html":"/index.html"));if(admin)await page.locator("#admin-portal-menu>summary").click();
  if(!admin){for(const width of widths){await page.setViewportSize({width,height:844});const geometry=await page.locator(".topbar-inner").evaluate(e=>{const brand=e.querySelector(".tla-brand"),logo=e.querySelector(".tla-logo-window"),title=e.querySelector(".tla-wordmark"),actions=e.querySelector(".install-entry"),a=brand.getBoundingClientRect(),b=actions.getBoundingClientRect(),r=logo.getBoundingClientRect(),t=title.getBoundingClientRect();const fits=(x,y)=>x.left>=y.left-1&&x.right<=y.right+1&&x.top>=y.top-1&&x.bottom<=y.bottom+1;return {noOverflow:e.scrollWidth<=e.clientWidth+1,logoWidth:logo.clientWidth,titleFits:title.scrollWidth<=title.clientWidth+1&&fits(t,a),logoFits:fits(r,a),noOverlap:a.right<=b.left+1||a.bottom<=b.top+1,brandFits:fits(a,e.getBoundingClientRect()),actionsFit:fits(b,e.getBoundingClientRect()),brand:a.toJSON(),actions:b.toJSON(),logo:r.toJSON(),title:t.toJSON()};});assert.ok(geometry.noOverflow&&geometry.logoWidth>=150&&geometry.titleFits&&geometry.logoFits&&geometry.noOverlap&&geometry.brandFits&&geometry.actionsFit,label+" header "+width+" "+JSON.stringify(geometry));}await page.setViewportSize({width:device.isMobile?390:1440,height:device.isMobile?844:920});}
  await page.locator("#install-guide-help").click();const dialog=page.locator("#smart-install[open]");await dialog.locator(".install-counter").waitFor();
  assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1));
  assert.ok(await dialog.locator("footer button").first().evaluate(e=>getComputedStyle(e).backgroundImage==="none"),"secondary navigation picked up a primary gradient");
  await page.screenshot({path:path.join(out,label+"-"+(admin?"admin":"events")+".png")});
 }finally{await ctx.close();}
}
async function before(browser,device,label){
 const url=process.env.TLA_SMART_INSTALL_BEFORE;if(!url)return;
 const page=await browser.newPage({...device,viewport:{width:device.isMobile?390:1440,height:device.isMobile?844:920}});
 try{
  await page.route("**/*",route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await page.goto(url+"/admin.html");await page.locator("#admin-portal-menu>summary").click();await page.locator("#install-admin").click();
  await page.locator("#admin-install-help[open]").waitFor();await page.screenshot({path:path.join(out,label+"-antes-admin.png")});
 }finally{await page.close();}
}
async function run(browser,device,label,admin){
 const context=await browser.newContext({...device,locale:"en-US",viewport:{width:device.isMobile?390:1440,height:device.isMobile?844:920},reducedMotion:"reduce"});
 const page=await context.newPage(),requested=[],errors=[];let fail=false;
 await context.route("**/*",route=>{
   const url=new URL(route.request().url()),p=url.pathname.slice(1);
   if(url.origin!==origin)return route.abort();
   if(p==="review")return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./tla-install-assistant.css"><body class="'+(admin?'admin-page':'tla-public')+'"><button id="'+(admin?'install-admin':'install-app')+'" hidden>Instalar</button><button id="install-guide-help" hidden>Guia de instalação</button><script defer src="./tla-install-assistant.js"></script>'});
   if(!/^[a-zA-Z0-9._-]+$/.test(p))return route.abort();
   requested.push(p);if(p==="tla-install-guides.js"&&fail)return route.abort();
   const asset=path.join(root,p);if(!fs.existsSync(asset))return route.abort();
   return route.fulfill({path:asset,contentType:({".css":"text/css",".js":"application/javascript",".svg":"image/svg+xml",".webp":"image/webp"})[path.extname(p)]});
 });
 page.on("pageerror",err=>errors.push(err.message));page.setDefaultTimeout(7500);
 try{
   await page.goto(origin+"/review");const primary=page.locator(admin?"#install-admin":"#install-app"),guide=page.locator("#smart-install"),help=page.locator("#install-guide-help");
   assert.equal(await guide.count(),0);assert.ok(!requested.includes("tla-install-guides.js"));assert.ok(await primary.isVisible());
   if(label==="windows"||label==="desktop"){fail=true;await help.click();await guide.getByText("Tentar novamente").waitFor();fail=false;await guide.getByText("Tentar novamente").click();}else await help.click();
   await guide.locator(".install-counter").waitFor();assert.equal(await guide.getAttribute("lang"),admin?"pt-PT":"pt-BR");
   assert.match(await guide.locator("h2").innerText(),admin?/TLA Admin/:/TLA Events/);
   assert.equal(await page.evaluate(()=>document.activeElement.tagName),"BUTTON");
   if(label==="windows"||label==="desktop"){
     await guide.locator(".install-env summary").click();await guide.locator("#install-os").selectOption("windows");await guide.locator("#install-browser").selectOption("edge");await guide.locator(".install-env summary").click();
     const photo=guide.locator("figure img");if(admin){await photo.evaluate(img=>img.decode());assert.ok(await photo.evaluate(img=>img.naturalWidth>600&&img.alt.length>12));assert.match(await guide.locator("figcaption").innerText(),/Windows.*Edge.*TLA Admin/);}else if(await photo.count()){await photo.evaluate(img=>img.decode());assert.match(await guide.locator("figcaption").innerText(),/TLA Events/);}else{assert.match(await guide.locator("figcaption").innerText(),/sem captura/);}
     await guide.locator("#install-zoom").click();if(await photo.count())await photo.evaluate(img=>img.decode());await page.keyboard.press("Escape");
   }
   if(label==="windows"||label==="desktop"){
     await guide.locator(".install-env summary").click();await guide.locator("#install-browser").selectOption("chrome");await guide.locator(".install-env summary").click();
     await guide.locator(".install-env summary").click();await guide.locator("#install-language").selectOption("pt-BR");assert.equal(await guide.locator("#install-language").inputValue(),"pt-BR");assert.doesNotMatch(await guide.locator("figcaption").innerText(),/EN-US/);await guide.locator("#install-language").selectOption("pt-PT");assert.doesNotMatch(await guide.locator("figcaption").innerText(),/EN-US/);await guide.locator("#install-language").selectOption("en-US");await guide.locator(".install-env summary").click();
     await guide.locator(".install-dots button").nth(3).click();const extra=guide.locator("figure details");
     if(admin||await extra.count()){assert.equal(await extra.locator("img").count(),0);await extra.locator("summary").click();await extra.locator("img").evaluate(img=>img.decode());assert.ok(await extra.locator("img").evaluate(img=>img.naturalWidth>600));}else assert.equal(await extra.count(),0);
   }
   await guide.locator(".install-env summary").click();await guide.locator("#install-os").selectOption("iphone");
   await guide.locator("#install-browser").selectOption("safari");await guide.locator(".install-env summary").click();
   assert.match(await guide.locator("h3").innerText(),admin?/Partilhar/:/Compartilhar/);assert.ok(await guide.locator("footer button").first().isDisabled());
   if(!admin){assert.match(await guide.locator(".install-visual>img").first().getAttribute("src"),/compact-menu/);}else{assert.ok(await guide.locator(".install-compact-hint").isVisible());}
   await guide.locator(".install-next").click();assert.match(await guide.locator(".install-counter").innerText(),/2 de 4/);
   assert.match(await guide.locator(".install-visual>img").first().getAttribute("src"),/more-pt-br/);assert.ok(await guide.locator("figure details").evaluate(e=>e.open));assert.match(await guide.locator("figure details img").getAttribute("src"),admin?/safari-add-to-home/:/add-br/);
   await guide.locator("#install-zoom").click();assert.equal(await guide.locator("#install-zoom").getAttribute("aria-expanded"),"true");
   await page.keyboard.press("Escape");assert.ok(await guide.isVisible());assert.match(await guide.locator(".install-counter").innerText(),/2 de 4/);
   for(const width of widths){await page.setViewportSize({width,height:width===768?360:800});assert.ok(await guide.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth+1),label+" "+width);}
   await page.evaluate(()=>document.documentElement.style.zoom="1.25");await page.setViewportSize({width:1024,height:600});assert.ok(await guide.evaluate(d=>d.scrollWidth<=d.clientWidth+1));await page.evaluate(()=>document.documentElement.style.zoom="");
   await page.keyboard.press("Escape");assert.ok(await help.evaluate(b=>document.activeElement===b));
   await page.setViewportSize({width:device.isMobile?390:1440,height:device.isMobile?844:920});
   await primary.click();await guide.locator(".install-counter").waitFor();
   await page.screenshot({path:path.join(out,label+"-"+(admin?"admin":"events")+".png")});
   await guide.locator(".install-env summary").click();await guide.locator("#install-os").selectOption("android");await guide.locator("#install-browser").selectOption("internal");await guide.locator(".install-env summary").click();
   await guide.getByRole("button",{name:admin?"Copiar ligação":"Copiar link"}).waitFor();
   await guide.locator(".install-dots button").last().click();await guide.getByRole("button",{name:"Rever instruções"}).click();assert.match(await guide.locator(".install-counter").innerText(),/1 de 3/);
   await guide.locator(".install-dots button").last().click();await guide.getByRole("button",{name:"Entendi"}).click();
   if(label==="windows"||label==="desktop"){
     await page.evaluate(()=>{const original=window.TLAInstallGuides;window.TLAInstallGuides={...original,guide(...args){const result=original.guide(...args);result.steps[0].photo={src:"./fixture-only-missing.webp",label:"QA",app:args[3],alt:{"pt-BR":"Imagem de teste","pt-PT":"Imagem de teste"}};return result;}};});
     await help.click();await guide.getByText(/^Imagem indisponível/).waitFor();assert.equal(await guide.locator("img").count(),0);
     await guide.locator(".install-next").click();assert.match(await guide.locator(".install-counter").innerText(),/2 de/);await page.keyboard.press("Escape");
   }
   for(const outcome of ["accepted","dismissed"]){await page.evaluate(outcome=>{const e=new Event("beforeinstallprompt",{cancelable:true});e.prompt=async()=>{window.used=(window.used||0)+1;};e.userChoice=Promise.resolve({outcome});dispatchEvent(e);},outcome);await primary.click();assert.equal(await guide.isVisible(),outcome==="dismissed");if(outcome==="dismissed")await page.keyboard.press("Escape");}
   assert.equal(await page.evaluate(()=>window.used),2);assert.ok(await primary.isVisible());
   await page.evaluate(()=>dispatchEvent(new Event("appinstalled")));assert.ok(await primary.isHidden()&&await help.isHidden());assert.deepEqual(errors,[]);
 }catch(e){console.error(label,admin,errors,await page.locator('#install-body').innerText().catch(()=>''));throw e;}finally{await context.close();}
}
(async()=>{for(const [label,engine,device,channel] of profiles){const browser=await engine.launch(channel?{channel}:{});try{await before(browser,device,label);for(const admin of [false,true]){await run(browser,device,label,admin);await integrated(browser,device,label,admin);}}finally{await browser.close();}console.log(label+": 2 locales, 12 widths, manual choice, progress, zoom, focus, recovery and install states passed.");}})().catch(e=>{console.error(e);process.exitCode=1;});
