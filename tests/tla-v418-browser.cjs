"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium,firefox,webkit}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const css=["tla-theme.css","tla-v471.css","tla-v49.css",
  "tla-v497-admin.css","tla-v498-layout.css","tla-v410-admin-layout.css",
  "tla-v415-admin-design.css","tla-v417-notifications.css","tla-v418-mobile.css"];
const fixture=[
'<!doctype html><html lang="pt-PT"><head>',
'<meta name="viewport" content="width=device-width,initial-scale=1">',
...css.map(f=>'<link rel="stylesheet" href="'+BASE+'/'+f+'">'),
'<style>body{background:#100b21;color:#f5ebff;font:14px/1.4 system-ui;margin:0}',
'#admin-panel{padding:10px 12px;max-width:980px;margin:0 auto}',
'#tla-ds-sections,.tla-ds-area{display:grid;gap:8px}',
'.event-card{padding:12px;border:1px solid #554b65;border-radius:12px}',
'.tla-logo-window img{width:85px;height:30px;object-fit:contain}</style></head>',
'<body class="admin-page"><header><div class="brand tla-brand">',
'<span class="tla-logo-window"><img src="'+BASE+'/tla-logo.png" alt="TLA"></span>',
'<span class="tla-wordmark">TLA EVENTS · ADMIN</span></div>',
'<nav class="v47-topnav"><div class="tla-update-header">',
'<span class="tla-update-version">v4.18.0</span></div>',
'<details class="v47-profile" id="admin-profile-menu"><summary id="admin-profile-trigger">Conta</summary>',
'<div class="v47-profile-dropdown"><p>Conta: TLA Super Admin</p><p>Permissão: Super Administrador</p>',
'<section id="own-account-panel"><details id="own-account-details">',
'<summary>Alterar nome ou palavra-passe</summary><input aria-label="Nome"></details></section>',
'<div id="tla-ds-mobile-tools"><button>Verificar atualizações</button><a href="#">Portal público</a></div>',
'<button id="logout-button">Terminar sessão</button></div></details></nav></header>',
'<main><div id="admin-panel"><div id="tla-ds-sections"><section class="tla-ds-area">',
'<details class="panel v47-top-section tla-ds-accordion v496-notifications-panel" id="v496-notifications-panel" open>',
'<summary class="tla-ds-summary"><span class="tla-ds-icon">♧</span><span class="tla-ds-title">Notificações</span>',
'<span id="v496-notifications-badge">2 novas</span><span class="tla-ds-chevron">⌄</span></summary>',
'<div class="v47-section-inner"><div class="v496-notification-tools"><div class="actions">',
'<button id="v496-refresh-notifications">Atualizar</button>',
'<button id="v496-mark-all-read">Marcar todas como lidas</button></div></div>',
'<div class="v496-notification-list"><article class="v496-notification-item v496-unread">',
'<div class="v417-notification-leading">◷</div><div class="v417-notification-body">',
'<strong class="v496-notification-title">1 inscrição por aprovar</strong>',
'<p class="v496-notification-description">09.12 CHAIR CHALLENGE (TESTE PILOTO)</p></div>',
'<div class="v496-notification-actions"><button>Rever inscrições</button></div>',
'</article></div></div></details>',
'<details class="panel v47-top-section tla-ds-accordion" id="events-section" open>',
'<summary class="tla-ds-summary"><span class="tla-ds-title">Gestão de eventos (18)</span></summary>',
'<div class="v47-section-inner"><div class="v414-view-actions">',
'<span id="v414-event-result-count">12 de 18 eventos</span>',
'<button id="v414-view-save">Salvar minha vista</button>',
'<button id="v414-view-reset">Restaurar vista padrão</button></div>',
'<div id="v498-event-filters" class="v498-filters v414-event-filters">',
'<div class="v414-filter-field"><label>Pesquisar evento</label><input type="search"></div>',
'<div class="v414-filter-field"><label>Estado</label><select><option>Estado</option></select></div>',
'<div class="v414-filter-field"><label>Ordenar por</label><select><option>Próximos eventos</option></select></div></div>',
'<div id="admin-events"><article class="event-card v498-event" data-v481-collapsed="false">',
'<h3>09.12 CHAIR CHALLENGE (TESTE PILOTO)</h3>',
'<div class="v498-event-actions"><button class="v481-event-toggle">Recolher</button>',
'<a class="public-event-link" href="#">Página pública</a></div>',
'<details class="v49-advanced-groups" open><summary>Gestão rápida de inscrições e vagas</summary>',
'<div class="tla-v42-button-grid"><div class="v498-bulk-layout">',
'<section class="v498-bulk-block" data-block="general"><h4>Inscrições gerais</h4>',
'<p class="v498-block-status">ATIVAS</p><div class="v498-block-actions"><button>Desativar inscrições gerais</button></div></section>',
'<section class="v498-bulk-block" data-block="groups"><h4>Gestão de grupos e categorias</h4>',
'<div class="v498-block-actions">',
...["Todos os grupos · 8/8 abertos","TLA · 8/8 abertos",
  "Sponsor · 8/8 abertos","Público · 8/8 abertos"].map((label,i)=>
'<div class="v498-group-item"><span class="v498-group-label">'+label+'</span>'+
'<div class="v498-group-button"><button>Fechar '+["todos os grupos","TLA","Sponsor","Público"][i]+
'</button></div></div>'),
'</div></section>',
'<section class="v498-bulk-block" data-block="event"><h4>Estado do evento</h4>',
'<div class="v498-block-actions"><button>Pausar evento</button><button>Fechar evento</button></div></section>',
'<section class="v498-bulk-block" data-block="queue"><h4>Lista de espera</h4>',
'<div class="v498-block-actions"><button>Ativar lista de espera</button></div></section>',
'<section class="v498-bulk-block" data-block="danger"><h4>Zona de risco</h4>',
'<div class="v498-block-actions"><button>Excluir evento</button></div></section>',
'</div></div></details>',
'<div class="v418-event-shortcuts"><button class="v481-participants-button">Ocultar participantes</button><button class="v481-manage-groups">Gerir grupos</button></div>',
'<div class="participant-toolbar v497-participant-toolbar">',
'<input type="search" placeholder="Pesquisar nome ou Poppo ID">',
'<button class="v497-filter-toggle">Filtros</button><div class="v497-filter-grid"></div>',
'<p class="participant-count">10 de 10 participantes</p>',
'<div class="v497-toolbar-actions"><button>Atualizar</button><button>CSV</button><button>WhatsApp</button></div>',
'</div><div class="v497-participant-table">',
'<article class="v45-participant v497-participant-row"><div class="v497-cell v497-person-cell">',
'<h4>Raai</h4><span class="v497-poppo-id">ID 6527481</span></div>',
'<div class="v497-cell v497-category-cell"><span class="v45-participant-category">TLA</span></div>',
'<div class="v497-cell v497-schedule-cell">Grupo 2 · 19:30 BRT</div>',
'<div class="v497-cell v497-position-cell">3</div>',
'<div class="v497-cell v497-status-cell">Pendente<div class="v497-approval"><button>Aprovar</button><button>Rejeitar</button></div></div>',
'<div class="v497-cell v497-payment-cell"></div>',
'<div class="v497-cell v497-operations-cell"><button class="v497-more-trigger">⋮</button></div>',
'</article></div></article></div></div></details></section></div></div></main></body></html>'
].join("");
async function inspectLayout(browser,engine,width){
 const mobile=engine==="chromium"&&width<=430;
 const context=await browser.newContext({viewport:{width,height:900},
   ...(mobile?{isMobile:true,hasTouch:true,deviceScaleFactor:3}:{})});
 try{
  const page=await context.newPage();
  await page.setContent(fixture,{waitUntil:"load"});
  const dimensions=await page.evaluate(()=>{
   const sels=["header","#v496-notifications-panel",".v496-notification-tools",
      "#v414-view-save","#v414-view-reset","#v498-event-filters",
      ".v49-advanced-groups",".v498-group-item",".v418-event-shortcuts",".v497-toolbar-actions",
      ".v497-participant-row"];
   return {viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    header:document.querySelector("header").getBoundingClientRect().height,
    items:sels.map(sel=>{
      const r=document.querySelector(sel)?.getBoundingClientRect();
      return {sel,left:r?.left,right:r?.right,height:r?.height};
    })};
  });
  assert.ok(dimensions.scrollWidth<=dimensions.viewport+2,
    engine+" "+width+" horizontal overflow "+JSON.stringify(dimensions));
  for(const item of dimensions.items)assert.ok(
    Number.isFinite(item.left)&&item.left>=-2&&item.right<=dimensions.viewport+2,
    engine+" "+width+" out-of-bounds "+JSON.stringify(item));
  if(width<=760){
   assert.ok(dimensions.header<=116,
     engine+" "+width+" header too tall: "+dimensions.header);
   const buttonHeights=await page.locator(".v497-toolbar-actions>button")
     .evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
   assert.ok(buttonHeights.every(h=>h>=43),
     engine+" "+width+" small touch buttons "+buttonHeights);
   const shortcuts=await page.locator(".v418-event-shortcuts>button").evaluateAll(nodes=>
     nodes.map(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height,top:r.top}}));
   assert.ok(shortcuts.length===2&&shortcuts.every(s=>s.height>=43),
     engine+" "+width+" shortcut targets "+JSON.stringify(shortcuts));
   assert.ok(Math.abs(shortcuts[0].top-shortcuts[1].top)<2,
     engine+" "+width+" participant/group buttons not on one row");
  }
  if(engine==="chromium"&&[360,393,768,1440].includes(width)){
   await page.screenshot({path:path.join(OUT,"v418-mobile-"+width+".png"),fullPage:true});
   await page.locator("#admin-profile-trigger").click();
   await page.locator(".v47-profile-dropdown").waitFor({state:"visible"});
   const menu=await page.locator(".v47-profile-dropdown").evaluate(el=>{
     const r=el.getBoundingClientRect();
     return r.left>=0&&r.right<=innerWidth&&r.height<=innerHeight;
   });
   assert.equal(menu,true,"account dropdown escaped at "+width);
   await page.screenshot({path:path.join(OUT,"v418-account-"+width+".png")});
  }
 }finally{await context.close()}
}

async function testPublicFocus(){
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const context=await browser.newContext({viewport:{width:393,height:873},
    isMobile:true,hasTouch:true,deviceScaleFactor:3});
  const page=await context.newPage();
  const html=[
    '<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body>',
    '<section id="registration-panel" hidden><span id="v411-registration-status"></span>',
    '<p id="v411-registration-description"></p><button id="v411-registration-open" disabled>Quero inscrever agora!</button>',
    '<div id="v411-registration-body" hidden><button id="v411-registration-close">Recolher</button>',
    '<p id="v411-registration-change" hidden></p><form id="registration-form">',
    '<input id="registration-name" type="text"></form><button id="registration-submit" disabled>Confirmar</button>',
    '<div id="registration-confirmation" hidden></div><div id="registration-success" hidden></div></div></section>',
    '<section id="v413-lookup-section"><div class="v413-lookup-description">Consultar inscrição</div>',
    '<details id="v413-lookup-details"><summary id="v413-lookup-trigger">Consultar minha inscrição</summary>',
    '<div id="v413-lookup-view"><form id="v413-lookup-form">',
    '<input type="text" id="v413-lookup-poppo"><button id="v413-lookup-submit">Consultar</button></form>',
    '<div id="v413-lookup-captcha"></div><button id="v413-lookup-retry-captcha">Repetir CAPTCHA</button>',
    '<div id="v413-lookup-result" hidden></div><p id="v413-lookup-message"></p></div></details>',
    '<button id="v414-lookup-new" hidden>Nova consulta</button></section>',
    '<div id="v47-waitlist-section"></div><details id="event-rules"><summary>Regras</summary></details>',
    '</body></html>'
  ].join("");
  await page.setContent(html);
  await page.evaluate(()=>{
   window.__captchaRenders=0;
   window.turnstile={render:()=>++window.__captchaRenders,
     remove:()=>{},reset:()=>{},getResponse:()=>""};
  });
  for(const file of ["tla-sponsor-options.js","tla-result.js","tla-waitlist-contact.js","tla-v411-registration.js","tla-v413-lookup.js","tla-v47-waitlist.js"])
    await page.addScriptTag({url:BASE+"/"+file});
  const event={id:"e-1",status:"open",registration_enabled:true,
    waitlist_enabled:true,waitlist_count:0,
    rounds:[{id:"round-1",number:1,status:"open",
      start_time:"2026-12-09T22:00:00Z",
      categories:[{category:"public",total:8,available:4,registration_open:true}]}]};
  await page.evaluate(e=>{
    window.TLA_V411_REGISTRATION.update(e);
    window.TLA_V413_LOOKUP.update(e);
    window.TLA_V47_WAITLIST.update(e);
  },event);
  await page.locator("#v411-registration-open").click();
  assert.equal(await page.locator("#v411-registration-body").isVisible(),true);
  assert.notEqual(await page.evaluate(()=>document.activeElement?.id),"registration-name");
  await page.locator("#v413-lookup-trigger").click();
  assert.equal(await page.locator("#v413-lookup-details").evaluate(el=>el.open),true);
  assert.notEqual(await page.evaluate(()=>document.activeElement?.id),"v413-lookup-poppo");
  await page.locator("#v47-waitlist-details>summary").click();
  assert.equal(await page.locator("#v47-waitlist-details").evaluate(el=>el.open),true);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>window.__captchaRenders),1,
    "Waitlist CAPTCHA must not initialize on disclosure open");
  assert.notEqual(await page.evaluate(()=>document.activeElement?.id),"v47-waitlist-name");
  await page.locator("#v47-waitlist-name").click();
  await page.waitForFunction(()=>window.__captchaRenders===2);
  assert.equal(await page.evaluate(()=>document.activeElement?.id),"v47-waitlist-name");
  await context.close();
 }finally{await browser.close()}
}
(async()=>{
 for(const [name,type] of Object.entries({chromium,firefox,webkit})){
  const browser=await type.launch({headless:true,args:name==="chromium"?["--no-sandbox"]:[]});
  try{
   for(const width of (name==="chromium"?[320,360,393,430,768,1440]:[360,393,768]))
     await inspectLayout(browser,name,width);
  }finally{await browser.close()}
 }
 await testPublicFocus();
 console.log("TLA V4.18 Android mobile layout, toolbar and focus QA PASS");
})().catch(err=>{console.error(err);process.exitCode=1;});
