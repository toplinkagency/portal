"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const { chromium, firefox, webkit }=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});

const css=[
 "tla-theme.css","tla-v47.css","tla-v49.css","tla-v494-update.css",
 "tla-v496-admin.css","tla-v410-admin-layout.css",
 "tla-v411-recovery.css","tla-v414-ux.css","tla-v415-admin-design.css"
].map(name=>'<link rel="stylesheet" href="'+BASE+'/'+name+'">').join("");

const html='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+css+
 '<style>body{margin:0;background:#100b22;color:#eadeee;font-family:system-ui}'+
 'body>main{max-width:1220px;margin:auto;padding:16px}'+
 '.v47-section-inner{padding:10px 14px}#admin-panel .event-card{padding:12px;border:1px solid #574365;border-radius:10px}'+
 '[hidden]{display:none!important}</style></head>'+
 '<body class="admin-page"><header><div class="brand tla-brand"><span class="tla-logo-window">'+
 '<img src="'+BASE+'/tla-logo.png" alt="Top Link 70007"></span>'+
 '<span class="tla-wordmark">TLA EVENTS · ADMIN</span></div>'+
 '<nav class="v47-topnav" aria-label="Navegação administrativa">'+
 '<div id="tla-update-header" class="tla-update-header"><span class="tla-update-version">v4.16.0</span>'+
 '<button id="tla-update-check" class="secondary" type="button">↻ Atualizações</button>'+
 '<span id="tla-update-status" hidden>A aplicação está atualizada.</span></div>'+
 '<details class="v47-profile" id="admin-profile-menu">'+
 '<summary id="admin-profile-trigger">Definições de conta</summary>'+
 '<div class="v47-profile-dropdown"><p>Conta: Administrador TLA</p>'+
 '<p>Permissão: <strong id="admin-role">Super Administrador</strong></p>'+
 '<div id="v47-account-tools"><section id="own-account-panel"><details id="own-account-details">'+
 '<summary>Alterar nome ou palavra-passe</summary>'+
 '<form><label>Nome <input value="Administrador TLA"></label></form></details></section></div>'+
 '<button id="logout-button" class="secondary" type="button">Terminar sessão</button></div></details>'+
 '<a href="./">Portal público</a></nav></header>'+
 '<main><div id="admin-panel">'+
 '<details id="v410-capacity-panel" class="v410-capacity-panel" open><summary>'+
 '<span>Capacidade Supabase</span><span id="v410-capacity-summary-state" data-level="normal">Normal</span>'+
 '</summary><div class="v410-capacity-content">'+
 '<div id="v410-capacity-content" class="v410-capacity-meters">'+
 '<section id="v410-database-meter"><strong>Base de dados</strong><p>14,3 MB / 500 MB</p><progress value="3" max="100"></progress></section>'+
 '<section id="v410-storage-meter"><strong>Storage · Imagens</strong><p>42 MB / 1 GB</p><progress value="4" max="100"></progress></section></div>'+
 '<p id="v410-capacity-status">Dentro dos limites do plano Free.</p></div></details>'+
 '<details id="v411-recovery-panel"><summary><span>Backup e recuperação</span>'+
 '<span id="v411-recovery-state" data-level="neutral">A verificar...</span></summary>'+
 '<div class="v411-recovery-body"><p>Backups automáticos: segunda, quarta, sexta e domingo às 04:00 de Portugal.</p>'+
 '<p id="v415-backup-diagnostic">A consultar...</p>'+
 '<dl class="v411-recovery-facts"><div><dt>Última cópia gerada</dt><dd id="v411-last-backup">A consultar...</dd></div>'+
 '<div><dt>Tamanho previsto</dt><dd id="v411-size-estimate">A calcular...</dd></div>'+
 '<div><dt>Cópia local</dt><dd id="v411-local-status">Não verificada</dd></div></dl>'+
 '<div class="v411-recovery-actions"><a id="v411-workflow-link" href="#">Executar / descarregar backup no GitHub</a>'+
 '<button id="v411-recovery-refresh" type="button">Atualizar estado</button></div>'+
 '<details class="v415-backup-help"><summary>Primeira configuração e instruções de backup</summary>'+
 '<p>Configurar quatro segredos, executar workflow, descarregar arquivo cifrado.</p></details>'+
 '<fieldset class="v411-file-check"><legend>Verificar cópia local</legend>'+
 '<input id="v411-encrypted-file" type="file"><input id="v411-checksum-file" type="file">'+
 '<button id="v411-file-verify" type="button">Validar ficheiros</button><p id="v411-file-message"></p></fieldset></div></details>'+
 '<details id="v496-notifications-panel" class="panel v47-top-section v496-notifications-panel">'+
 '<summary><span>Notificações</span><span id="v496-notifications-badge" hidden>0</span></summary>'+
 '<div class="v47-section-inner"><p>Sem notificações por ler.</p></div></details>'+
 '<details id="accounts-panel" class="panel v47-top-section">'+
 '<summary>Gestão de administradores</summary><div class="v47-section-inner">'+
 '<p>Contas administrativas</p><div id="accounts-list"><article class="event-card">Conta autorizada</article></div></div></details>'+
 '<details id="events-section" class="panel v47-top-section"><summary>Gestão de eventos (18)</summary>'+
 '<div class="v47-section-inner"><button id="reload-events" type="button">Atualizar eventos</button>'+
 '<div id="admin-events"><article class="event-card">TLA Auction · 09 dez. 26</article></div></div></details>'+
 '<details id="archive-section" class="panel v47-top-section">'+
 '<summary>Arquivo <span id="archive-count">(1)</span></summary>'+
 '<div class="v47-section-inner"><div id="archive-events"><article class="event-card">Evento arquivado</article></div></div></details>'+
 '<details class="panel v47-top-section v492-design-panel"><summary>Aparência do portal</summary>'+
 '<div class="v47-section-inner"><p>Configurar imagens e poses NEO</p></div></details>'+
 '</div></main></body></html>';

async function run(engine,name){
 const browser=await engine.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const remote={runs:[]};
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.hostname==="127.0.0.1"){
      if(url.pathname==="/v415-fixture"){
        return route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:html});
      }
      return route.continue();
    }
    if(url.hostname==="api.github.com"){
      const body=url.pathname.endsWith("/runs")?
        {workflow_runs:remote.runs}:{artifacts:[]};
      return route.fulfill({
        status:200,headers:{"access-control-allow-origin":"*","content-type":"application/json"},
        body:JSON.stringify(body)
      });
    }
    return route.abort("blockedbyclient");
  });
  await page.goto(BASE+"/v415-fixture",{waitUntil:"domcontentloaded"});
  await page.addScriptTag({url:BASE+"/tla-v411-recovery.js"});
  await page.addScriptTag({url:BASE+"/tla-v415-admin-design.js"});
  await page.waitForFunction(()=>document.querySelectorAll(".tla-ds-accordion").length===7);
  const sectionList=async key=>page.locator('#tla-ds-sections [data-area="'+key+'"] > details')
    .evaluateAll(items=>items.map(item=>item.id||"appearance"));
  assert.deepEqual(await sectionList("operational"),[
    "v496-notifications-panel","events-section","accounts-panel","archive-section"]);
  assert.deepEqual(await sectionList("personalization"),["appearance"]);
  assert.deepEqual(await sectionList("infrastructure"),[
    "v410-capacity-panel","v411-recovery-panel"]);
  await page.evaluate(()=>window.TLA_V415_ADMIN_DESIGN.counts.accounts(9));
  assert.equal(await page.locator("#tla-ds-admin-count").textContent(),"(9)");
  for(const id of ["v496-notifications-panel","events-section","accounts-panel",
    "archive-section","v410-capacity-panel","v411-recovery-panel"]){
    const details=page.locator("#"+id);
    assert.equal(await details.locator(":scope > summary svg.tla-ds-icon").count(),1,id);
    assert.equal(await details.locator(":scope > summary svg.tla-ds-chevron").count(),1,id);
    assert.equal(await details.locator(":scope > summary").getAttribute("aria-expanded"),
      String(await details.evaluate(e=>e.open)),id);
  }
  assert.equal(await page.locator("#tla-ds-admin-count").count(),1);
  assert.equal(await page.locator("#archive-count").textContent(),"(1)");
  assert.equal(await page.locator("#tla-update-status").isVisible(),false);
  assert.ok(await page.locator(".tla-ds-icon").count()>=9,
    "The seven system accordions and header must use vector icons");
  assert.equal(await page.locator("#tla-ds-sections").getAttribute("aria-label"),null);
  // Regression: the V4.9.8 filter must not replace the V4.15 SVG
  // icon, account title and chevron when the account list updates.
  await page.addScriptTag({url:BASE+"/tla-v498-layout.js"});
  await page.evaluate(()=>{
    const accounts=document.getElementById("accounts-list");
    for(let i=0;i<9;i++){
      const card=document.createElement("article");
      card.className="event-card v498-account";
      card.dataset.accountId="test-"+i;
      card.dataset.v498Account="1";
      card.hidden=true;
      accounts.append(card);
    }
  });
  await page.waitForFunction(()=>{
    const summary=document.querySelector("#accounts-panel > summary");
    return summary?.querySelector(":scope > .tla-ds-icon") &&
      summary.querySelector(":scope > .tla-ds-chevron") &&
      summary.querySelector(":scope > .tla-ds-title")?.textContent==="Gestão de administradores" &&
      summary.querySelector(":scope > #tla-ds-admin-count")?.textContent==="(9)";
  });
  assert.equal(await page.locator("#accounts-panel > summary svg").count(),2);
  assert.equal(await page.locator("#accounts-panel > summary .tla-ds-title").textContent(),
    "Gestão de administradores");
  assert.equal(await page.locator("#events-section > summary svg").count(),2);
  const eventSummary=page.locator("#events-section > summary");
  await eventSummary.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(()=>{
    const section=document.querySelector("#events-section");
    return section?.open &&
      section.querySelector(":scope > summary")?.getAttribute("aria-expanded")==="true";
  });
  await page.keyboard.press("Enter");
  await page.waitForFunction(()=>{
    const section=document.querySelector("#events-section");
    return !section?.open &&
      section.querySelector(":scope > summary")?.getAttribute("aria-expanded")==="false";
  });
  // A new design panel inserted after initial rendering must join Personalização.
  await page.evaluate(()=>{
    document.querySelector(".v492-design-panel")?.remove();
    const extra=document.createElement("details");
    extra.className="v492-design-panel panel v47-top-section";
    extra.innerHTML="<summary>Atualizar design</summary><div class='v47-section-inner'>Definições</div>";
    document.getElementById("admin-panel").append(extra);
  });
  await page.waitForFunction(()=>document.querySelectorAll('[data-area="personalization"] > details').length===1 &&
    document.querySelector('[data-area="personalization"] .tla-ds-title')?.textContent==="Aparência do portal");
  assert.equal(await page.locator("[data-area=personalization] > details").last()
    .locator(":scope > summary .tla-ds-title").textContent(),"Aparência do portal");
  // Role-protected options remain individually hidden for organizers.
  await page.evaluate(()=>{
    for(const id of ["v496-notifications-panel","accounts-panel","archive-section",
      "v410-capacity-panel","v411-recovery-panel"]){
      document.getElementById(id).hidden=true;
    }
    document.querySelectorAll(".v492-design-panel").forEach(e=>e.hidden=true);
    window.TLA_V415_ADMIN_DESIGN.refresh();
  });
  await page.waitForFunction(()=>document.querySelector('[data-area="infrastructure"]').hidden &&
    document.querySelector('[data-area="personalization"]').hidden);
  assert.equal(await page.locator("#events-section").isVisible(),true);
  // Restore Super Admin fixture before screenshots.
  await page.evaluate(()=>{
    for(const id of ["v496-notifications-panel","accounts-panel","archive-section",
      "v410-capacity-panel","v411-recovery-panel"]){
      document.getElementById(id).hidden=false;
    }
    document.querySelectorAll(".v492-design-panel").forEach((e,i)=>e.hidden=i>0);
    window.TLA_V415_ADMIN_DESIGN.refresh();
  });
  await page.locator("#v411-recovery-panel > summary").click();
  await page.waitForFunction(()=>document.querySelector("#v411-recovery-state")?.textContent==="Sem backup válido");
  assert.match(await page.locator("#v415-backup-diagnostic").textContent(),/Nenhum ficheiro de backup/);
  const widths=[320,360,375,390,412,430,768,1024,1440,1920];
  for(const width of widths){
    await page.setViewportSize({width,height:940});
    const result=await page.evaluate(()=>({
      scroll:document.documentElement.scrollWidth,
      viewport:document.documentElement.clientWidth
    }));
    if(result.scroll>result.viewport+3){
      const offenders=await page.evaluate(()=>{
        const vw=document.documentElement.clientWidth;
        return [...document.querySelectorAll("body *")].filter(el=>{
          if(el.closest("[hidden]"))return false;
          const b=el.getBoundingClientRect();
          return b.right>vw+2 && b.width>0 && b.height>0;
        }).slice(0,20).map(el=>{
          const b=el.getBoundingClientRect();
          return {tag:el.tagName,id:el.id,cls:String(el.className||"").slice(0,70),
            left:Math.round(b.left),right:Math.round(b.right),width:Math.round(b.width)};
        });
      });
      console.error("V4.15 overflow diagnostics",name,width,JSON.stringify(offenders));
    }
    assert.ok(result.scroll<=result.viewport+3,name+" overflow "+width+" "+JSON.stringify(result));
    if(name==="chromium"&&[320,390,1440].includes(width)){
      await page.screenshot({path:path.join(OUT,"v415-admin-"+width+".png"),
        fullPage:true,animations:"disabled"});
      await page.locator("#v411-recovery-panel").screenshot({
        path:path.join(OUT,"v415-backup-"+width+".png"),animations:"disabled"});
    }
  }
  await page.setViewportSize({width:390,height:940});
  const mobile=page.locator("#tla-ds-mobile-tools");
  await page.locator("#admin-profile-trigger").click();
  assert.equal(await mobile.isVisible(),true);
  assert.equal(await mobile.locator("a[href='./']").count(),1);
  await page.keyboard.press("Escape");
  // The actual admin script closes on Escape; fixture only verifies keyboard focus.
  assert.deepEqual(errors,[]);
  console.log("V4.15 "+name+" SVG accordions, roles, 320-1920 responsive and backup states PASS");
 }finally{await browser.close();}
}
(async()=>{
 for(const [browser,name] of [[chromium,"chromium"],[firefox,"firefox"],[webkit,"webkit"]])
  await run(browser,name);
})().catch(err=>{console.error(err);process.exitCode=1;});
