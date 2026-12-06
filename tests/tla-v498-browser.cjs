"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const styles=["tla-theme.css","tla-v42-compact.css","tla-v45-premium.css",
  "tla-v49.css","tla-v497-admin.css","tla-v498-layout.css"]
  .map(name=>'<link rel="stylesheet" href="'+BASE+'/'+name+'">').join("");
const markup='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
 '<style>body{background:#121027;color:#f6f3ff;font:14px system-ui;margin:0;padding:12px}'+
 '#admin-panel{max-width:1180px;margin:0 auto}.event-card{padding:10px;border:1px solid #55436c;border-radius:12px}</style>'+
 '</head><body class="admin-page"><main id="admin-panel">'+
 '<details id="accounts-panel" open><summary>Gestão de administradores</summary>'+
 '<button id="reload-accounts">Atualizar administradores</button>'+
 '<details id="create-admin-details"><summary>+ Criar administrador</summary></details>'+
 '<div id="accounts-list"><article class="event-card" data-account-id="test">'+
 '<details class="v45-admin-folded"><summary>Conta teste · Ativo</summary>'+
 '<h3>Participante administrativo de nome longo 🔗 TLA</h3>'+
 '<p>Username: organizador_tla</p><p>Permissão: Administrador</p>'+
 '<p>Estado: Ativo</p><div class="actions">'+
 '<button type="button" class="secondary">Suspender</button>'+
 '<button type="button" class="secondary">Bloquear</button>'+
 '<button type="button" class="v47-delete-account">Eliminar conta permanentemente</button>'+
 '</div></details></article></div></details>'+
 '<details id="events-section" open><summary>Gestão de eventos</summary>'+
 '<button id="reload-events">Atualizar eventos</button>'+
 '<div id="admin-events"><article class="event-card" data-event-id="test" data-v481-collapsed="false">'+
 '<h3>09.12 CHAIR CHALLENGE 🔗 TLA</h3>'+
 '<div class="v481-event-toolbar"><button type="button" class="v481-event-toggle">Gerir evento</button>'+
 '<a class="public-event-link" href="./?slug=test">Ver página pública</a></div>'+
 '<p>Estado: Aberto | Data: 9 Dez. 26</p><p>Grupos: 8 | Inscrições ativas: 8</p>'+
 '<div class="actions"><button type="button">Retomar evento</button></div>'+
 '<details class="v49-advanced-groups" open><summary>Definições avançadas · Todos os grupos</summary>'+
 '<div class="tla-v42-management"><p class="tla-v42-state">'+
 'Estado: Aberto · Inscrições gerais: ATIVAS · Lista de espera: ATIVA (3)</p>'+
 '<div class="tla-v42-button-grid">'+
 '<button type="button">Desativar inscrições gerais</button>'+
 '<button type="button">Fechar todos os grupos</button>'+
 '<button type="button">Fechar TLA</button><button type="button">Fechar Sponsor</button>'+
 '<button type="button">Fechar Público</button><button type="button">Pausar evento</button>'+
 '<button type="button">Fechar evento</button><button type="button">Desativar lista de espera</button>'+
 '<button type="button">Excluir evento</button></div>'+
 '<p class="v45-manage-summary">Grupos abertos: 8/8 · TLA 8/8 · Sponsor 8/8 · Público 8/8</p>'+
 '</div></details></article></div></details></main></body></html>';
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.setContent(markup,{waitUntil:"domcontentloaded"});
  page.on("pageerror",error=>{throw error});
  await page.addScriptTag({url:BASE+"/tla-v498-layout.js"});
  await page.waitForFunction(()=>document.querySelectorAll(".v498-bulk-block").length===5);
  const names=await page.locator(".v498-bulk-block h4").allTextContents();
  assert.deepEqual(names,["Inscrições gerais","Gestão de grupos e categorias",
    "Estado do evento","Lista de espera","Zona de risco"]);
  assert.equal(await page.locator('[data-block="danger"] button').textContent(),"Excluir evento");
  assert.equal(await page.locator('[data-block="groups"] .v498-group-item').count(),4);
  assert.equal(await page.locator('[data-block="general"] button').count(),1);
  assert.equal(await page.locator('[data-block="event"] button').count(),3);
  assert.match(await page.locator('[data-group="sponsor"] .v498-group-label').textContent(),/8\/8 abertos/);
  assert.equal(await page.locator(".v498-account").count(),1);
  assert.equal(await page.locator(".v498-account .v498-menu-trigger").count(),1);
  await page.locator(".v498-menu-trigger").click();
  assert.equal(await page.locator(".v498-menu[open] .v498-popup button").count(),3);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".v498-menu[open]").count(),0);
  await page.locator("#v498-account-search").fill("inexistente");
  assert.equal(await page.locator(".v498-account:visible").count(),0);
  await page.locator("#v498-account-search").fill("organizador_tla");
  assert.equal(await page.locator(".v498-account:visible").count(),1);
  await page.locator("#v498-event-search").fill("sem correspondência");
  assert.equal(await page.locator(".v498-event:visible").count(),0);
  await page.locator("#v498-event-search").fill("CHAIR");
  assert.equal(await page.locator(".v498-event:visible").count(),1);
  // A hover or click on the event name must never activate the manage button.
  await page.evaluate(()=>{
    const card=document.querySelector(".v498-event");
    card.dataset.v481Collapsed="true";
    window.__manageClicks=0;
    card.querySelector(".v481-event-toggle").addEventListener("click",()=>{
      window.__manageClicks++;
    });
  });
  const title=page.locator(".v498-event > h3");
  assert.equal(await title.evaluate(node=>getComputedStyle(node).cursor),"default");
  await title.click();
  assert.equal(await page.evaluate(()=>window.__manageClicks),0);
  await page.locator(".v498-event > .v481-event-toolbar .v481-event-toggle").click();
  assert.equal(await page.evaluate(()=>window.__manageClicks),1);
  await page.evaluate(()=>document.querySelector(".v498-event").dataset.v481Collapsed="false");
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   const result=await page.evaluate(()=>({
     viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth
   }));
   assert.ok(result.scroll<=result.viewport+3,"Horizontal overflow "+width+" "+JSON.stringify(result));
   await page.locator(".v49-advanced-groups").screenshot({
    path:path.join(OUT,"v498-admin-quick-"+width+".png")
   });
   await page.locator(".v498-account").screenshot({
    path:path.join(OUT,"v498-admin-account-"+width+".png")
   });
  }
  console.log("V4.9.8 admin QA: PASS");
  await page.close();
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1;});
