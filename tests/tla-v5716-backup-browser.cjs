"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {chromium,firefox,webkit,devices}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const source=fs.readFileSync(path.resolve(__dirname,"../events/admin.html"),"utf8");
const first=source.indexOf("<!-- V4.11 — BACKUP"),last=source.indexOf('<details id="version-history-panel"',first);
assert.ok(first>=0&&last>first);
const recovery=source.slice(first,last).replace('id="v411-recovery-panel" hidden','id="v411-recovery-panel"');
const css=["tla-theme.css","tla-v47.css","tla-v49.css","tla-v410-admin-layout.css","tla-v411-recovery.css","tla-v414-ux.css","tla-v415-admin-design.css"].map(n=>'<link rel="stylesheet" href="'+BASE+'/'+n+'">').join("");
const markup='<!doctype html><html lang="pt-PT"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+css+
 '<style>body{margin:0;background:#100b22;color:#eadeee;font-family:system-ui}#admin-panel{max-width:1220px;margin:auto;padding:12px;box-sizing:border-box}[hidden]{display:none!important}</style></head>'+
 '<body class="admin-page"><main id="admin-panel"><strong id="admin-role">Super Administrador</strong><details id="v410-capacity-panel"><summary>Capacidade</summary><div id="v410-database-meter"><p>14,3 MB</p></div><div id="v410-storage-meter"><p>27 MB</p></div><p id="v410-capacity-status">Atualizado</p></details>'+recovery+'</main></body></html>';
const date=delta=>new Date(Date.now()+delta).toISOString();
const artifact={id:1234,run_id:5678,created_at:date(-3600000),expires_at:date(13*86400000),size_in_bytes:85640030};
const response={success:true,vault:{repository:"toplinkagency/portal-backups",status:"available",artifact,history:[{id:5678,event:"workflow_dispatch",created_at:artifact.created_at,status:"completed",conclusion:"success",artifact_state:"available",size_in_bytes:artifact.size_in_bytes},{id:5677,event:"schedule",created_at:date(-86400000),status:"completed",conclusion:"failure",artifact_state:"unavailable"}],storage:{status:"available",count:1,bytes:artifact.size_in_bytes}},confirmation_status:"available",confirmation:{artifact_created_at:artifact.created_at,confirmed_at:date(-30000)},readiness:{recent_copies:1,scheduled_copy_verified:false,external_copy_confirmed:true,verified_operational:false}};
// Check the actual viewport after the browser has applied the resize and
// delivered layout frames. Keep the existing 3px rounding tolerance.
async function assertFits(page,name,width,state){
 await page.setViewportSize({width,height:940});
 const result=await page.evaluate(async()=>{
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const root=document.documentElement;
  const viewport=root.clientWidth,scroll=root.scrollWidth;
  const offenders=[...document.querySelectorAll("#admin-panel,#admin-panel *")].map(node=>{
   const rect=node.getBoundingClientRect(),style=getComputedStyle(node);
   return {id:node.id,tag:node.tagName,cls:typeof node.className==="string"?node.className:"",
    left:Math.round(rect.left),right:Math.round(rect.right),width:Math.round(rect.width),
    client:node.clientWidth,scroll:node.scrollWidth,display:style.display,minWidth:style.minWidth};
  }).filter(n=>n.width>0&&n.display!=="none"&&(n.right>viewport+3||n.left< -3||(n.client>0&&n.scroll>n.client+3))).slice(0,30);
  return {innerWidth,viewport,scroll,offenders};
 });
 assert.equal(result.innerWidth,width,name+" unexpected viewport");
 if(result.scroll>result.viewport+3){
  console.error("RECOVERY_LAYOUT_OVERFLOW "+JSON.stringify({name,state,width,...result}));
  await page.screenshot({path:path.join(OUT,"v5716-"+name+"-"+state+"-"+width+"-overflow.png"),animations:"disabled",fullPage:true});
 }
 assert.ok(result.scroll<=result.viewport+3,name+" overflow "+state+" "+width+" "+JSON.stringify(result));
}
async function run(engine,name,options={}){
 const browser=await engine.launch({headless:true,...options.launch});
 try{
  let publicCalls=0;
  const page=await browser.newPage({viewport:{width:1440,height:940},...options.context});
  page.setDefaultTimeout(10000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
   const url=new URL(route.request().url());
   if(url.hostname==="127.0.0.1")return url.pathname==="/v5716-backup-fixture"?route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:markup}):route.continue();
   if(url.hostname==="api.github.com"){publicCalls++;return route.abort("blockedbyclient");}
   return route.abort("blockedbyclient");
  });
  await page.goto(BASE+"/v5716-backup-fixture");
  await page.evaluate(data=>{
   window.fixtureVault=data;
   window.tlaV4Supabase={functions:{invoke:async(_name,{body})=>{
    if(body.action==="backup_vault")return {data:window.fixtureVault,error:null};
    if(body.action==="backup_external_confirm")return {data:{success:true,confirmation_status:"available",confirmation:window.fixtureVault.confirmation},error:null};
    throw Error("Unexpected action");
   }}};
  },response);
  await page.addScriptTag({url:BASE+"/tla-v415-admin-design.js"});
  await page.addScriptTag({url:BASE+"/tla-v411-recovery.js"});
  const panel=page.locator("#v411-recovery-panel");
  assert.equal(await panel.evaluate(n=>n.open),false);
  assert.equal(await page.locator("#v5715-vault-panel").isVisible(),false);
  await panel.locator(":scope > summary").click();
  await page.waitForFunction(()=>document.querySelector("#v5716-vault-badge")?.dataset.level==="normal");
  assert.match(await page.locator("#v411-recovery-state").textContent(),/Cópia privada disponível/);
  assert.match(await page.locator("#v5716-public > summary").textContent(),/Descontinuado/);
  assert.equal(await page.locator("#v411-workflow-link,#v416-download-latest,#v5714-external-confirm").count(),0);
  assert.equal(await page.locator("#v5715-vault-download").getAttribute("href"),"https://github.com/toplinkagency/portal-backups/actions/runs/5678/artifacts/1234");
  assert.equal(await page.locator("#v5716-external-badge").textContent(),"Confirmado");
  assert.equal(await page.locator("#v5716-storage-count").textContent(),"1");
  assert.equal(await page.locator("#v5717-capacity-badge").textContent(),"Dentro da meta");
  assert.match(await page.locator("#v5716-storage-projection").textContent(),/342,6 MB/);
  // A larger older live artifact must influence reservation, not the most recent alone.
  await page.evaluate(()=>{window.fixtureVault.vault.storage.bytes=340e6;window.fixtureVault.vault.history.push({id:5676,event:"schedule",status:"completed",conclusion:"success",created_at:new Date(Date.now()-86400000).toISOString(),artifact_state:"available",size_in_bytes:110e6,expires_at:new Date(Date.now()+86400000).toISOString()});});
  await page.locator("#v411-recovery-refresh").click();
  await page.waitForFunction(()=>document.getElementById("v5717-capacity-reserve").textContent.includes("Insuficiente")&&!document.getElementById("v411-recovery-refresh").disabled);
  assert.match(await page.locator("#v5717-capacity-message").textContent(),/121 MB necessários/);
  await page.evaluate(()=>{window.fixtureVault.vault.history.pop();});
  const levels=[[350e6,"Atenção · 70%+","warning"],[400e6,"Elevado · 80%+","warning"],[450e6,"Crítico · 90%+","critical"]];
  for(const [bytes,label,level] of levels){
   await page.evaluate(bytes=>{window.fixtureVault.vault.storage.bytes=bytes;},bytes);
   await page.locator("#v411-recovery-refresh").click();
   await page.waitForFunction(label=>document.getElementById("v5717-capacity-badge").textContent===label&&!document.getElementById("v411-recovery-refresh").disabled,label);
   assert.equal(await page.locator("#v5717-capacity-badge").getAttribute("data-level"),level);
   assert.equal(await page.locator("#v5717-capacity-percent").textContent(),String(bytes/5e6)+"%");
   assert.equal(await page.locator("#v5717-capacity-progress").getAttribute("value"),String(bytes));
   assert.ok(await page.evaluate(()=>Boolean(window.TLA_BACKUP_REMINDER.privateAlert())));
  }
  assert.match(await page.locator("#v5717-capacity-reserve").textContent(),/Insuficiente/);
  assert.match(await page.locator("#v5717-capacity-message").textContent(),/450 MB ocupados de 450 MB.*0 MB livres.*necessários/);
  assert.match(await page.evaluate(()=>window.TLA_BACKUP_REMINDER.privateAlert().detail),/As cópias existentes não estão em causa/);
  await page.evaluate(()=>{window.fixtureVault.vault.storage={status:"unavailable"};});
  await page.locator("#v411-recovery-refresh").click();
  await page.waitForFunction(()=>document.getElementById("v5717-capacity-badge").textContent==="Indisponível");
  assert.equal(await page.locator("#v5717-capacity-progress").getAttribute("hidden"),"");
  await page.evaluate(data=>{window.fixtureVault=data;},response);
  await page.locator("#v411-recovery-refresh").click();
  await page.waitForFunction(()=>document.getElementById("v5717-capacity-badge").textContent==="Dentro da meta"&&!document.getElementById("v411-recovery-refresh").disabled);

  const panes=page.locator("#v5716-backup-tools > details");
  assert.match(await page.locator("#v590-external-history").textContent(),/Histórico indisponível/);
  assert.equal(await panes.count(),10);
  for(const d of await panes.all()){
   assert.equal(await d.evaluate(n=>n.open),false);
   assert.equal(await d.locator(":scope > summary .tla-ds-icon").count(),1);
   assert.equal(await d.locator(":scope > summary .tla-ds-chevron").count(),1);
   assert.equal(await d.locator(":scope > summary").getAttribute("aria-expanded"),"false");
   assert.equal(await d.locator(":scope > .tla-backup-content").isVisible(),false);
  }
  assert.equal(await page.locator("#v5716-collapse-all").isDisabled(),true);
  const setup=page.locator("#v5716-setup > summary");
  await setup.focus();await page.keyboard.press("Enter");
  await page.waitForFunction(()=>document.getElementById("v5716-setup").open);
  assert.equal(await page.locator("#v5716-setup .tla-backup-content").isVisible(),true);
  assert.equal(await page.locator("#v5716-history").evaluate(n=>n.open),false);
  await page.locator("#v411-recovery-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#v5716-vault-badge")?.dataset.level==="normal"&&!document.getElementById("v411-recovery-refresh").disabled);
  assert.equal(await page.locator("#v5716-setup").evaluate(n=>n.open),true);
  assert.equal(await page.locator("#v5716-history").evaluate(n=>n.open),false);
  await page.locator("#v5716-expand-all").click();
  assert.equal(await panes.evaluateAll(ns=>ns.every(n=>n.open)),true);
  assert.match(await page.locator("#v5716-private-history").textContent(),/Manual.*Concluído/);
  assert.match(await page.locator("#v5716-private-history").textContent(),/Automático.*Falhou/);
  assert.match(await page.locator("#v580-health").textContent(),/Informação insuficiente/);
  assert.equal(await page.locator("#v580-sample").textContent(),"2 (amostra)");
  await page.locator("#v580-incident").selectOption("migration");
  assert.match(await page.locator("#v580-incident-guidance").textContent(),/Não repita/);
  await page.locator(".v580-checklist input").first().check();
  assert.match(await page.locator("#v580-check-progress").textContent(),/1\/8/);
  await page.locator("#v580-check-reset").click();
  assert.match(await page.locator("#v580-check-progress").textContent(),/0\/8/);
  const buf=Buffer.from("isolated synthetic checksum fixture");
  await page.locator("#v411-encrypted-file").setInputFiles({name:"fixture.tla.enc",mimeType:"application/octet-stream",buffer:buf});
  await page.locator("#v411-checksum-file").setInputFiles({name:"fixture.tla.enc.sha256",mimeType:"text/plain",buffer:Buffer.from(crypto.createHash("sha256").update(buf).digest("hex")+"  fixture.tla.enc\n")});
  await page.locator("#v411-file-verify").click();
  await page.waitForFunction(()=>document.getElementById("v411-file-message").textContent.includes("SHA-256 corresponde"));
  for(const width of options.widths||[320,390,768,1049,1050,1440,1920]){
   await assertFits(page,name,width,"expanded");
   if(width>=1050){const box=await page.locator("#v5716-restore").boundingBox(),grid=await page.locator("#v5716-backup-tools").boundingBox();assert.ok(box&&grid&&Math.abs(box.width-grid.width)<3,"Recovery Assistant must span full grid");}
  }
  // Revisit the minimum desktop viewport after wide layouts, not only once.
  if(!options.widths)await assertFits(page,name,320,"expanded-after-desktop");
  await page.locator("#v5716-collapse-all").click();
  assert.equal(await panes.evaluateAll(ns=>ns.every(n=>!n.open)),true);
  for(const width of options.widths||[320,390,768,1049,1050,1440,1920]){
   await assertFits(page,name,width,"collapsed");
   if(width>=1050){const box=await page.locator("#v5716-restore").boundingBox(),grid=await page.locator("#v5716-backup-tools").boundingBox();assert.ok(box&&grid&&Math.abs(box.width-grid.width)<3,"Recovery Assistant must span full grid");}
   if([390,1440].includes(width))await panel.screenshot({path:path.join(OUT,"v5716-"+name+"-"+width+".png"),animations:"disabled"});
  }
  await page.evaluate(()=>{window.fixtureVault={success:true,vault:{repository:"toplinkagency/portal-backups",status:"unavailable",artifact:null},confirmation_status:"unavailable"};});
  await page.locator("#v411-recovery-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#v5716-vault-badge")?.dataset.level==="warning");
  assert.equal(await page.locator("#v5715-vault-download").getAttribute("href"),null);
  assert.equal(await page.locator("#v5715-vault-confirm").isDisabled(),true);
  assert.equal(await panes.evaluateAll(ns=>ns.every(n=>!n.open)),true);
  await page.evaluate(()=>{document.getElementById("v411-recovery-panel").hidden=true;});
  assert.equal(await panel.isVisible(),false);
  assert.equal(publicCalls,0,"Private-only operation must never poll public backup APIs");
  assert.deepEqual(errors,[]);
  console.log("V5.7.16 "+name+" private-first, independent states, disclosures, checksum, responsive PASS");
 }finally{await browser.close();}
}
(async()=>{
 if(process.env.TLA_EVENT_CHANNEL){await run(chromium,process.env.TLA_EVENT_CHANNEL,{launch:{channel:process.env.TLA_EVENT_CHANNEL}});return;}
 await run(chromium,"chromium");
 await run(firefox,"firefox");
 await run(webkit,"webkit");
 await run(chromium,"android-profile",{context:devices["Pixel 7"],widths:[360,390,412]});
 await run(webkit,"ios-profile",{context:devices["iPhone 13"],widths:[375,390,430]});
})().catch(err=>{console.error(err);process.exitCode=1;});
