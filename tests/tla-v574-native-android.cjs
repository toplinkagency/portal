"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright");
const out=path.resolve(__dirname,"../test-results/v574-native-android");
fs.mkdirSync(out,{recursive:true});
const adb=(...args)=>execFileSync("adb",args,{timeout:25000});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const id="a1234567-0000-4000-8000-000000000001";
const banner=id+"/a1234567-0000-4000-8000-000000000002.png";
const pose=fs.readFileSync(path.resolve(__dirname,"../events/tla-neo-hero.png"));
const report={platform:"Android emulator",browser:"Installed Google Chrome",physicalDevice:false,fixture:"Isolated catalog and official single-pose PNG, no production requests",scenarios:[]};
function saveStartupEvidence(label){
 const outputs=[["window.txt",()=>adb("shell","dumpsys","window")],["activity.txt",()=>adb("shell","dumpsys","activity","activities")],["device.png",()=>adb("exec-out","screencap","-p")],["logcat.txt",()=>adb("logcat","-d","-t","300")]];
 for(const [suffix,read] of outputs)try{fs.writeFileSync(path.join(out,label+"-"+suffix),read());}catch{}
}
async function chromeFirstRun(){
 const launch=()=>{
  adb("shell","input","keyevent","KEYCODE_WAKEUP");adb("shell","wm","dismiss-keyguard");
  const result=adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","http://127.0.0.1:8765/","com.android.chrome").toString();
  console.log("Chrome launch: "+result.trim().replace(/\s+/g," "));
 };
 for(let round=0;round<3;round++){
  if(round)adb("shell","am","force-stop","com.android.chrome");
  try{launch();}catch(error){console.log("Chrome launch attempt failed: "+error.message);}
  for(let i=0;i<20;i++){
   await sleep(1000);
   try{
    adb("shell","rm","-f","/data/local/tmp/tla-574-ui.xml");
    adb("shell","uiautomator","dump","/data/local/tmp/tla-574-ui.xml");
    const xml=adb("shell","cat","/data/local/tmp/tla-574-ui.xml").toString();
    fs.writeFileSync(path.join(out,"startup-last-ui.xml"),xml);
    const nodes=xml.match(/<node\b[^>]*>/g)||[];
    const chrome=nodes.filter(node=>/package="com.android.chrome"/.test(node));
    const button=chrome.find(node=>/text="(?:Use without an account|Accept &amp; continue|Continue without an account|No thanks|Got it|Skip|Continue|Not now|Turn off|Don.t turn on)"/i.test(node));
    if(button){
     const b=button.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
     if(b)adb("shell","input","tap",String(Math.round((+b[1]+ +b[3])/2)),String(Math.round((+b[2]+ +b[4])/2)));
     continue;
    }
    const toolbar=chrome.some(node=>/resource-id="com.android.chrome:id\/(?:url_bar|location_bar|menu_button|toolbar|tab_switcher_button|search_box)"/i.test(node)||/More options|Customize and control|Address bar|Search or type web address/i.test(node));
    if(toolbar){await verifyResponsiveNativeUI("native-chrome-startup");return;}
   }catch{}
  }
  saveStartupEvidence("startup-attempt-"+(round+1));
 }
 throw Error("Native Chrome onboarding or browser toolbar unavailable after three bounded launches");
}
async function verifyResponsiveNativeUI(label){
 // CDP can keep returning DOM data even when Android shows an ANR dialog.
 // Inspect the actual system window and accessibility tree before accepting a device frame.
 const dump=adb("shell","dumpsys","window").toString();
 const focus=dump.split("\n").filter(line=>/mCurrentFocus|mFocusedApp/.test(line)).join("\n");
 assert.doesNotMatch(focus,/Application Not Responding|ANR|AppError|Application Error/i,label+": Android error dialog");
 assert.match(focus,/com\.android\.chrome/i,label+": Chrome must own the foreground");
 let xml="";
 for(let attempt=0;attempt<3;attempt++){
   try{
     adb("shell","rm","-f","/data/local/tmp/tla-574-evidence.xml");
     adb("shell","uiautomator","dump","/data/local/tmp/tla-574-evidence.xml");
     xml=adb("shell","cat","/data/local/tmp/tla-574-evidence.xml").toString();
     if(xml.includes("<hierarchy"))break;
   }catch{}
   await sleep(1000);
 }
 assert.ok(xml.includes("<hierarchy"),label+": native UI tree unavailable");
 assert.doesNotMatch(xml,/isn.t responding|is not responding|keeps stopping|Close app|App info/i,label+": system error obscures portal");
 assert.match(xml,/package="com.android.chrome"/,label+": native Chrome not visible");
}
async function connect(){
 adb("forward","tcp:9222","localabstract:chrome_devtools_remote");
 for(let i=0;i<20;i++){
   try{const response=await fetch("http://127.0.0.1:9222/json/version");if(response.ok)return chromium.connectOverCDP("http://127.0.0.1:9222");}catch{}
   await sleep(500);
 }
 throw Error("Native Chrome DevTools unavailable");
}
async function runCase(context,port,name,{inventory="valid",withBanner=true,baseline=false}={}){
 const page=await context.newPage();
 const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS"};
 const errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 const event={slug:"tla-native-qa",name:"TLA · Teste de layout",description:"Catálogo isolado de validação",event_date:new Date(Date.now()+86400000).toISOString().slice(0,10),status:"open",registration_enabled:true,open_free:5,free_total:5,rounds_count:1,banner_path:withBanner?banner:null,waitlist_enabled:false};
 await page.route("**/*",route=>{
   const url=new URL(route.request().url()),resource=url.pathname;
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return route.fulfill({headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},...(route.request().method()==="OPTIONS"?{status:204}:{json:{mode:"online"}})});
   if(url.hostname==="127.0.0.1")return route.continue();
   if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
   if(resource.endsWith("/t-la-public-catalog"))return route.fulfill({headers,json:{events:[event]}});
   if(resource.endsWith("/tla_v493_list_poses")){
     if(inventory==="network")return route.abort("failed");
     return route.fulfill({headers,json:inventory==="empty"?[]:["neo-qa-individual.png"]});
   }
   if(resource.includes("/tla-neo-poses/")){
     if(inventory==="image-error")return route.fulfill({status:404,headers});
     return route.fulfill({headers,contentType:"image/png",body:pose});
   }
   if(resource.includes("/tla-event-banners/"))return route.fulfill({headers,contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#35214d"/></svg>'});
   return route.abort();
 });
 try{
   await page.goto("http://127.0.0.1:"+port+"/",{waitUntil:"domcontentloaded"});
   await page.locator(".catalog-card").first().waitFor({timeout:20000});
   const expected=inventory==="valid"?"neo-qa-individual.png":"tla-neo-hero.png";
   if(!baseline){
     await page.waitForFunction(expected=>{
       const img=document.querySelector(".tla-neo-crop--hero img");
       return img&&img.complete&&img.naturalWidth===200&&img.naturalHeight===285&&new URL(img.src).pathname.endsWith("/"+expected);
     },expected,{timeout:20000});
   }else await page.waitForFunction(()=>document.querySelector(".tla-neo-crop--hero img")?.complete,null,{timeout:20000});
   if(withBanner)await page.waitForFunction(()=>{const img=document.querySelector(".v493-showcase-image");return img?.complete&&img.naturalWidth>0;});
   const metrics=await page.evaluate(()=>{
     const wrapper=document.querySelector(".tla-neo-crop--hero"),img=wrapper.querySelector("img"),hero=wrapper.closest(".hero"),copy=hero.querySelector(".v493-hero-copy"),showcase=hero.querySelector(".v493-showcase");
     const rect=element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
     const overlaps=(a,b)=>a.x<b.right&&a.right>b.x&&a.y<b.bottom&&a.bottom>b.y;
     const m=rect(wrapper);
     return {viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,hero:rect(hero),mascot:m,source:new URL(img.src).pathname,natural:[img.naturalWidth,img.naturalHeight],visible:m.width>0&&m.height>0&&getComputedStyle(wrapper).opacity!=="0",copyOverlap:overlaps(m,rect(copy)),bannerOverlap:!showcase.hidden&&overlaps(m,rect(showcase)),fit:getComputedStyle(img).objectFit};
   });
   await page.screenshot({path:path.join(out,name+"-page.png"),animations:"disabled"});
   await page.bringToFront();
   await sleep(1200);
   fs.writeFileSync(path.join(out,name+"-device.png"),adb("exec-out","screencap","-p"));
   await verifyResponsiveNativeUI(name);
   report.scenarios.push({name,metrics,errors,nativeUiResponsive:true});
   if(!baseline){
     assert.ok(metrics.visible,"Mascot must be visible");
     assert.ok(metrics.scrollWidth<=metrics.viewport+1,"No horizontal overflow");
     assert.ok(!metrics.copyOverlap&&!metrics.bannerOverlap,"Mascot must not overlap copy/banner");
     assert.equal(metrics.fit,"contain","Natural proportions preserved");
     assert.equal(errors.length,0,"No uncaught page errors");
   }
 }finally{await page.close();}
}
async function verifyNotes(context){
 const page=await context.newPage(),errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
 try{
  await page.goto("http://127.0.0.1:8765/notes-native-qa.html",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__notesNativeReady===true);
  await page.getByRole("button",{name:"Abrir notas QA"}).click();
  const dialog=page.getByRole("dialog",{name:"Minhas notas"});
  await dialog.locator(".notes-item").filter({hasText:"Nota privada QA"}).click();
  const title=dialog.getByRole("textbox",{name:"Título da nota"});
  await title.waitFor();assert.equal(await title.inputValue(),"Nota privada QA");
  assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
  assert.equal(await page.evaluate(()=>document.activeElement?.matches("input,textarea,[contenteditable=true]")===true),false,"Opening a note must not focus the keyboard");
  await page.bringToFront();await sleep(800);await verifyResponsiveNativeUI("native-notes-editor");
  fs.writeFileSync(path.join(out,"native-notes-editor-device.png"),adb("exec-out","screencap","-p"));
  const controls=await dialog.evaluate(n=>{const toolbar=n.querySelector(".notes-rich-tools"),r=toolbar.getBoundingClientRect(),parts=[...toolbar.querySelectorAll(":scope > button,:scope > details > summary")];return {left:r.left,right:r.right,parts:parts.map(p=>{const b=p.getBoundingClientRect();return {w:b.width,h:b.height,left:b.left,right:b.right,top:b.top};}),titleBorder:parseFloat(getComputedStyle(n.querySelector(".notes-title")).borderTopWidth),titleBorderStyle:getComputedStyle(n.querySelector(".notes-title")).borderTopStyle,dpr:window.devicePixelRatio,viewport:window.innerWidth};});
  report.scenarios.push({name:"native-notes-title-toolbar",controls});assert.ok(controls.titleBorder>=1&&controls.titleBorderStyle==="solid","Native title border "+JSON.stringify(controls));assert.ok(controls.parts.every(p=>p.w>=36&&p.w<=48&&p.h>=36&&p.h<=48&&p.left>=controls.left-1&&p.right<=controls.right+1&&Math.abs(p.top-controls.parts[0].top)<=2),"Native toolbar geometry "+JSON.stringify(controls));
  assert.equal(await dialog.getByRole("button",{name:"Concentração",exact:true}).count(),0);
  for(const name of ["Inserir conteúdo","Mais formatação","Mais ações da nota"]){
   await dialog.locator('summary[aria-label="'+name+'"]').click();await dialog.getByRole("button",{name:"Fechar menu",exact:true}).waitFor();
   const rect=await dialog.evaluate(n=>{const menu=n.querySelector(".notes-format-more[open] .notes-format-menu,.notes-action-menu[open] .notes-action-menu-content"),r=menu.getBoundingClientRect(),v=window.visualViewport;return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:v.width,height:v.height,open:n.querySelectorAll(".notes-format-more[open],.notes-action-menu[open]").length};});
   assert.ok(rect.open===1&&rect.left>=-1&&rect.right<=rect.width+1&&rect.top>=-1&&rect.bottom<=rect.height+1,"Native menu geometry "+JSON.stringify(rect));
   await page.bringToFront();await sleep(300);fs.writeFileSync(path.join(out,"native-notes-"+name.replace(/[^a-zA-Z]+/g,"-")+"-device.png"),adb("exec-out","screencap","-p"));
   await dialog.getByRole("button",{name:"Fechar menu",exact:true}).click();
  }
  const body=dialog.getByRole("textbox",{name:"Conteúdo da nota"});await body.focus();await body.evaluate(n=>{const r=document.createRange();r.selectNodeContents(n);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);});await body.press("Enter");const next=dialog.getByRole("textbox",{name:"Bloco de texto 2"});await next.waitFor();assert.equal(await dialog.locator(".notes-block[data-type=paragraph] .notes-block-disclosure").count(),0);assert.equal(await next.evaluate(n=>getComputedStyle(n,"::before").content),"none");await next.fill("Parágrafo QA");await dialog.getByText("Guardado",{exact:true}).waitFor();await title.fill("Nota privada QA atualizada");
  await dialog.getByText("Guardado",{exact:true}).waitFor();await dialog.getByRole("button",{name:"Fechar",exact:true}).click();
  await dialog.waitFor({state:"detached"});
  await page.getByRole("button",{name:"Abrir notas QA"}).click();
  await dialog.locator(".notes-item").filter({hasText:"Nota privada QA atualizada"}).waitFor();
  await dialog.getByRole("button",{name:"Arquivar nota: Nota privada QA atualizada",exact:true}).click();
  await dialog.getByText("Nota arquivada.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Arquivo",exact:true}).click();
  await dialog.getByRole("button",{name:"Retirar do arquivo: Nota privada QA atualizada",exact:true}).click();await dialog.getByText("Nota retirada do arquivo.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Todas as notas",exact:true}).click();
  await dialog.locator(".notes-item").filter({hasText:"Nota privada QA atualizada"}).waitFor();
  await page.bringToFront();await sleep(500);await verifyResponsiveNativeUI("native-notes-list");
  fs.writeFileSync(path.join(out,"native-notes-list-device.png"),adb("exec-out","screencap","-p"));
  assert.deepEqual(errors,[]);report.scenarios.push({name:"native-notes-workspace",nativeUiResponsive:true,fixture:"Actual workspace modules; synthetic RPC data"});
 }finally{await page.close();}
}
(async()=>{
 let browser;
 try{
   const pkg=adb("shell","dumpsys","package","com.android.chrome").toString();
   report.browserVersion=pkg.match(/versionName=([^\s]+)/)?.[1];
   assert.ok(report.browserVersion,"Installed native Chrome required");
   report.osVersion=adb("shell","getprop","ro.build.version.release").toString().trim();
   await chromeFirstRun();browser=await connect();
   const context=browser.contexts()[0];assert.ok(context,"Native Chrome default context required");
   await runCase(context,8766,"before-valid",{baseline:true});
   await runCase(context,8765,"after-valid");
   await runCase(context,8765,"after-empty",{inventory:"empty"});
   await runCase(context,8765,"after-network-error",{inventory:"network"});
   await runCase(context,8765,"after-image-error",{inventory:"image-error"});
   await runCase(context,8765,"after-no-banner",{inventory:"empty",withBanner:false});
   await verifyNotes(context);
   report.passed=true;
 }catch(error){report.passed=false;report.failure=error.message;throw error;}
 finally{fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2));await browser?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
