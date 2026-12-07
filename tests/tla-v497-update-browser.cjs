"use strict";
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const NEW="sha-new-build-44";
function fixture(build="sha-old-build-33",form=false){
 return '<!doctype html><html lang="pt-PT"><head>'+
  '<meta charset="UTF-8">'+
  '<meta name="tla-build-id" content="'+build+'">'+
  '<meta name="tla-app-version" content="4.9.7">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<link rel="stylesheet" href="'+BASE+'/tla-v47.css">'+
  '<link rel="stylesheet" href="'+BASE+'/tla-v471.css">'+
  '<link rel="stylesheet" href="'+BASE+'/tla-v494-update.css">'+
  '</head><body class="admin-page">'+
  '<header><div class="brand tla-brand"><span class="tla-wordmark">TLA EVENTS</span></div>'+
  '<nav class="v47-topnav">'+
  '<div id="tla-update-header" class="tla-update-header"></div>'+
  '<details id="admin-profile-menu" class="v47-profile"><summary>Definições de conta</summary></details>'+
  '<a href="./">Portal público</a></nav></header>'+
  (form?'<form id="edit"><input id="entry" autocomplete="off"></form>':'')+
  '</body></html>';
}
async function harness(browser,options={}){
 const page=await browser.newPage();
 let manifest=options.manifest||NEW;
 let htmlReady=options.ready!==false;
 const records=[];
 await page.route('**/test-v497',route=>route.fulfill({
  status:200,contentType:"text/html",body:fixture(options.build,options.form)
 }));
 await page.route('**/version.json?b=*',route=>{
  records.push("manifest");
  return route.fulfill({status:200,contentType:"application/json",
    body:JSON.stringify({appVersion:"4.9.7",buildId:manifest,gitSha:"0123",builtAt:"2026-12-06T00:00:00Z"})});
 });
 await page.route('**/admin.html?tla_html_probe=*',route=>{
  records.push("html-probe");
  return route.fulfill({status:200,contentType:"text/html",
   body:fixture(htmlReady?manifest:"sha-old-build-33")});
 });
 await page.route('**/admin.html?tla_build=*',route=>{
  records.push("navigation");
  return route.fulfill({status:200,contentType:"text/html",
   body:fixture(manifest)+'<script>window.__newBuild=true</script>'});
 });
 await page.goto(BASE+"/test-v497");
 await page.evaluate(()=>history.replaceState(null,"",location.origin+"/admin.html"));
 return {page,records,setReady:v=>{htmlReady=v;},setManifest:v=>{manifest=v;}};
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  // 1. Manifest deployed before cached HTML: never reload stale code.
  const a=await harness(browser,{ready:false});
  await a.page.addScriptTag({url:BASE+"/tla-v494-update.js"});
  await a.page.evaluate(()=>window.TLA_APP_UPDATES?.check());
  const diag=await a.page.evaluate(()=>({
    text:document.querySelector("#tla-update-status")?.textContent,
    meta:document.querySelector('meta[name="tla-build-id"]')?.content,
    watcher:!!window.TLA_APP_UPDATES,
    url:location.href
  }));
  assert.match(diag.text||"",/Aguardando a conclusão da publicação|Verificando a disponibilidade da página/,
    "Initial deployment preflight not detected: "+JSON.stringify({diag,records:a.records}));
  assert.equal(a.records.includes("navigation"),false);
  a.setReady(true);
  await a.page.evaluate(()=>window.TLA_APP_UPDATES.check());
  await a.page.waitForURL(url=>url.searchParams.get("tla_build")===NEW);
  assert.equal(a.records.includes("navigation"),true);
  await a.page.close();

  // 2. Unsaved user input blocks auto update, explicit action requires confirmation.
  const b=await harness(browser,{form:true,manifest:"sha-old-build-33",ready:true});
  await b.page.addScriptTag({url:BASE+"/tla-v494-update.js"});
  await b.page.waitForFunction(()=>
    document.querySelector("#tla-update-status")?.textContent==="O portal está atualizado.");
  await b.page.locator("#entry").fill("Texto que não pode desaparecer");
  b.setManifest(NEW);
  await b.page.evaluate(()=>window.TLA_APP_UPDATES.check());
  await b.page.locator("#tla-update-prompt").waitFor({state:"visible"});
  assert.equal(b.records.includes("navigation"),false);
  let denied=false;
  b.page.once("dialog",async d=>{denied=true;await d.dismiss();});
  await b.page.getByRole("button",{name:"Atualizar agora"}).click();
  assert.equal(denied,true);
  assert.equal(b.records.includes("navigation"),false);
  b.page.once("dialog",d=>d.accept());
  await b.page.getByRole("button",{name:"Atualizar agora"}).click();
  await b.page.waitForURL(url=>url.searchParams.get("tla_build")===NEW);
  await b.page.close();

  // 3. Older HTML without a compiled build meta should not disable the watcher.
  const c=await harness(browser,{build:"__TLA_BUILD_ID__",ready:true});
  await c.page.addScriptTag({url:BASE+"/tla-v494-update.js"});
  await c.page.waitForURL(url=>url.searchParams.get("tla_build")===NEW);
  assert.equal(c.records.includes("navigation"),true);
  await c.page.close();

  // 4. A focused but unchanged input is NOT an unsaved edit.
  const d=await harness(browser,{form:true,manifest:"sha-old-build-33"});
  await d.page.addScriptTag({url:BASE+"/tla-v494-update.js"});
  await d.page.waitForFunction(()=>
    document.querySelector("#tla-update-status")?.textContent==="O portal está atualizado.");
  await d.page.locator("#entry").focus();
  assert.equal(await d.page.evaluate(()=>window.TLA_APP_UPDATES.isDirty()),false,
    "Input focus without changes must not block automatic updates");
  d.setManifest(NEW);
  await d.page.evaluate(()=>window.TLA_APP_UPDATES.check());
  await d.page.waitForURL(url=>url.searchParams.get("tla_build")===NEW);
  await d.page.close();

  // 5. Real source-branch metadata and version manifest do not loop.
  const e=await harness(browser,{build:"source-4.9.9",manifest:"source-4.9.9"});
  await e.page.addScriptTag({url:BASE+"/tla-v494-update.js"});
  await e.page.waitForFunction(()=>
    document.querySelector("#tla-update-status")?.textContent==="O portal está atualizado.");
  assert.equal(e.records.includes("navigation"),false);
  assert.equal(await e.page.locator("#tla-update-header #tla-update-check").count(),1);
  assert.equal(await e.page.locator("#v47-account-tools #tla-update-check").count(),0);
  assert.equal(await e.page.locator(".tla-update-version").textContent(),"v4.9.7");
  const path=require("node:path"),fs=require("node:fs");
  const OUT=path.resolve(__dirname,"../test-results");
  fs.mkdirSync(OUT,{recursive:true});
  for(const width of [390,1440]){
    await e.page.setViewportSize({width,height:900});
    await e.page.locator("header").screenshot({
      path:path.join(OUT,"v499-header-"+width+".png")
    });
    const overlap=await e.page.evaluate(()=>{
      const indicator=document.querySelector("#tla-update-header").getBoundingClientRect();
      const account=document.querySelector("#admin-profile-menu").getBoundingClientRect();
      return indicator.right>account.left+2;
    });
    assert.equal(overlap,false,"Update header overlaps account at "+width+"px");
  }
  e.setManifest("source-4.9.10");
  await e.page.evaluate(()=>window.TLA_APP_UPDATES.check());
  await e.page.waitForURL(url=>url.searchParams.get("tla_build")==="source-4.9.10");
  await e.page.close();
  console.log("V4.9.9 build updates: pristine focus, source Pages mode, header and guard PASS");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
