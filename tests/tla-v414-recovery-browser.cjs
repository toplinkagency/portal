"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=source.indexOf('<!-- V4.11 — BACKUP');
const last=source.indexOf('<!-- DEFINIÇÕES PRÓPRIAS',first);
if(first<0||last<=first)throw new Error("Backup panel markup missing from Admin");
const recovery=source.slice(first,last).replace('id="v411-recovery-panel" hidden','id="v411-recovery-panel"');
const markup='<!doctype html><html lang="pt-PT"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v411-recovery.css">'+
 '<link rel="stylesheet" href="'+BASE+'/tla-v414-ux.css">'+
 '<style>body{background:#121027;color:#f4edff;font:14px system-ui;margin:0}'+
 '#admin-panel{padding:15px;margin:auto;max-width:1180px}'+
 'button{min-height:40px}[hidden]{display:none!important}</style></head>'+
 '<body class="admin-page"><main id="admin-panel"><strong id="admin-role">Super Administrador</strong>'+
 '<details id="v410-capacity-panel"><summary>▤ Capacidade Supabase · Normal</summary>'+
 '<div id="v410-database-meter"><p>14,3 MB / 500 MB</p></div>'+
 '<div id="v410-storage-meter"><p>27 MB / 1000 MB</p></div>'+
 '<p id="v410-capacity-status">Capacidade atualizada</p></details>'+
 recovery+'</main></body></html>';
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route(BASE+"/v414-backup-fixture",route=>route.fulfill({
    status:200,contentType:"text/html; charset=utf-8",body:markup
  }));
  await page.route(/api\.github\.com\/repos\/toplinkagency\/portal\/actions\/workflows\/tla-disaster-backup\.yml\/runs/,
    route=>route.fulfill({status:200,contentType:"application/json",body:'{"workflow_runs":[]}'}));
  await page.goto(BASE+"/v414-backup-fixture",{waitUntil:"domcontentloaded"});
  await page.addScriptTag({url:BASE+"/tla-v411-recovery.js"});
  const section=page.locator("#v411-recovery-panel");
  assert.equal(await section.isVisible(),true);
  assert.ok(await section.evaluate(n=>{
    const cap=document.getElementById("v410-capacity-panel");
    return n.compareDocumentPosition(cap)&Node.DOCUMENT_POSITION_PRECEDING;
  }));
  await section.locator(":scope > summary").click();
  await page.waitForFunction(()=>document.querySelector("#v411-recovery-state")?.textContent.includes("Sem backup válido"),
    null,{timeout:5000});
  assert.match(await page.locator("#v411-last-backup").textContent(),/Nenhum arquivo (?:encriptado )?confirmado/);
  assert.match(await page.locator("#v411-size-estimate").textContent(),/MB/);
  assert.equal(await page.locator("a#v411-workflow-link").getAttribute("href"),
    "https://github.com/toplinkagency/portal/actions/workflows/tla-disaster-backup.yml");
  for(const width of [320,390,1440,1920]){
    await page.setViewportSize({width,height:900});
    const dim=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
    }));
    assert.ok(dim.scroll<=dim.viewport+3,"Backup overflow "+width+" "+JSON.stringify(dim));
    if([390,1440].includes(width))
      await section.screenshot({path:path.join(OUT,"v414-backup-"+width+".png"),animations:"disabled"});
  }
  // Existing source guard always hides the panel for non-Super Admins.
  assert.ok(source.includes('$("v411-recovery-panel").hidden = !isSuperAdmin;'));
  console.log("V4.14 recovery panel present, safely unconfigured and responsive PASS");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
