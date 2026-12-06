"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const BASE="http://127.0.0.1:8765";
const OUT=path.resolve(__dirname,"../test-results");
fs.mkdirSync(OUT,{recursive:true});
const styles=["tla-v42-compact.css","tla-v47.css","tla-v471.css",
  "tla-v49.css","tla-v498-layout.css","tla-v410-admin-layout.css"]
  .map(name=>'<link rel="stylesheet" href="'+BASE+'/'+name+'">').join("");
const fixture='<!doctype html><html lang="pt-PT"><head>'+
 '<meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
 '<style>body{background:#121027;color:#f6f3ff;font:14px system-ui;margin:0}'+
 '#admin-panel{box-sizing:border-box;max-width:1180px;padding:12px;margin:0 auto}'+
 '.event-card{padding:10px;border:1px solid #55436c;border-radius:12px}'+
 'header{display:flex;align-items:center;justify-content:space-between;padding:12px 16px}'+
 'button{cursor:pointer} [hidden]{display:none!important}</style>'+
 '</head><body class="admin-page"><header><div class="tla-brand">TOP LINK · TLA EVENTS</div>'+
 '<nav class="v47-topnav"><div id="tla-update-header"></div>'+
 '<details class="v47-profile" id="admin-profile-menu">'+
 '<summary>⚙ Definições de conta</summary>'+
 '<div class="v47-profile-dropdown"><p>Conta: TLA Super Admin</p>'+
 '<p>Permissão: Super Administrador</p>'+
 '<div id="v47-account-tools"><section id="own-account-panel">'+
 '<details open id="own-account-details"><summary>Alterar nome ou palavra-passe</summary>'+
 '<form><label>Nome do administrador <input value="TLA Super Admin"></label>'+
 '<button>Guardar nome</button></form><h3>Alterar palavra-passe</h3>'+
 '<form><label>Palavra-passe atual<input type="password"></label>'+
 '<label>Nova palavra-passe<input type="password"></label></form></details>'+
 '</section></div><button>Terminar sessão</button></div></details>'+
 '<a href="./">Portal público</a></nav></header>'+
 '<main><div id="admin-panel"><strong id="admin-role">Super Administrador</strong>'+
 '<details id="v410-capacity-panel" class="v410-capacity-panel" open>'+
 '<summary>▤ Capacidade Supabase <span id="v410-capacity-summary-state">A verificar</span></summary>'+
 '<div class="v410-capacity-content">'+
 '<div id="v410-capacity-content" class="v410-capacity-meters" hidden>'+
 '<section id="v410-database-meter" class="v410-capacity-meter"><strong></strong><p></p><progress max="100" value="0"></progress></section>'+
 '<section id="v410-storage-meter" class="v410-capacity-meter"><strong></strong><p></p><progress max="100" value="0"></progress></section>'+
 '</div><p id="v410-capacity-status"></p><button id="v410-capacity-refresh">Atualizar capacidade</button></div></details>'+
 '<details id="accounts-panel" open><summary>Gestão de administradores</summary>'+
 '<div id="accounts-list"></div></details>'+
 '<details id="events-section" open><summary>Gestão de eventos</summary>'+
 '<button id="reload-events">Atualizar eventos</button>'+
 '<div id="admin-events"><article class="event-card" data-event-id="11111111-1111-4111-8111-111111111111" data-v481-collapsed="false">'+
 '<h3>09.12 CHAIR CHALLENGE 🔗 TLA</h3>'+
 '<div class="v481-event-toolbar"><button type="button" class="v481-event-toggle">Recolher</button>'+
 '<a class="public-event-link" href="./?slug=test">Página pública</a></div>'+
 '<p>Estado: Aberto | Data: 9 Dez. 26</p><p>Grupos: 8 | Inscrições ativas: 8</p>'+
 '<div class="actions"><button type="button">Retomar evento</button></div>'+
 '<details class="v49-advanced-groups" open><summary>Definições avançadas · Todos os grupos</summary>'+
 '<div class="tla-v42-management"><p class="tla-v42-state">Estado: Aberto · Inscrições gerais: ATIVAS · Lista de espera: ATIVA (3)</p>'+
 '<div class="tla-v42-button-grid"><button>Desativar inscrições gerais</button>'+
 '<button>Fechar todos os grupos</button><button>Fechar TLA</button>'+
 '<button>Fechar Sponsor</button><button>Fechar Público</button>'+
 '<button>Pausar evento</button><button>Fechar evento</button>'+
 '<button>Desativar lista de espera</button><button>Excluir evento</button></div>'+
 '<p class="v45-manage-summary">Grupos abertos: 8/8 · TLA 8/8 · Sponsor 8/8 · Público 8/8</p>'+
 '</div></details></article></div></details></div></main></body></html>';
(async()=>{
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  page.on("pageerror",error=>console.error("PAGE ERROR:",error.message));
  let published=null,failRemove=false;
  await page.route(/\/storage\/v1\/object\/public\/tla-event-banners\//,route=>route.fulfill({
    status:200,contentType:"image/svg+xml",
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="700"><rect width="700" height="700" fill="#6a4389"/></svg>'
  }));
  // Serve the fixture from localhost: crypto.randomUUID requires a secure context,
  // and about:blank setContent does not reproduce the deployed origin.
  await page.route(BASE+"/v410-fixture",route=>route.fulfill({
    status:200,contentType:"text/html",body:fixture
  }));
  await page.goto(BASE+"/v410-fixture",{waitUntil:"domcontentloaded"});
  await page.evaluate(()=>{
    window.tlaV4Supabase={
      async rpc(name,params){
        if(name==="tla_v49_get_event_media")
          return {data:{success:true,banner_path:window.__banner||null,archived:false},error:null};
        if(name==="tla_v49_event_occupancy")
          return {data:{success:true,total:8,occupied:3,percentage:37.5,rounds:[]},error:null};
        if(name==="tla_v49_set_event_banner"){
          if(window.__failRemove&&params.p_path===null)
            return {data:{success:false,error:"Falha simulada de ligação"},error:null};
          const previous=window.__banner||null;
          window.__banner=params.p_path;
          return {data:{success:true,previous_path:previous,banner_path:params.p_path},error:null};
        }
        if(name==="tla_super_admin_capacity")
          return {data:{database_bytes:14341811,storage_bytes:43078019,
            measured_at:"2026-12-06T12:00:00Z"},error:null};
        return {data:{success:true},error:null};
      },
      storage:{from(){return {upload:async()=>({error:null}),remove:async()=>({error:null}),
        list:async()=>({data:[],error:null})};}}
    };
  });
  for(const name of ["tla-v498-layout.js","tla-v410-admin-layout.js",
    "tla-v49-admin.js","tla-v410-capacity.js"]){
    await page.addScriptTag({url:BASE+"/"+name});
  }
  await page.waitForTimeout(350);
  console.log("V410 initialization diagnostic",JSON.stringify(await page.evaluate(()=>({
    url:location.href,
    secure:window.isSecureContext,
    body:document.body?.className,
    events:!!document.querySelector("#admin-events"),
    banner:!!document.querySelector(".v410-banner-body"),
    groups:document.querySelectorAll(".v498-group-item").length,
    capacity:document.querySelector("#v410-capacity-summary-state")?.textContent,
    capacityStatus:document.querySelector("#v410-capacity-status")?.textContent,
    scriptLoaded:!!window.TLA_V410_CAPACITY,
    role:document.querySelector("#admin-role")?.textContent
  }))));
  await page.waitForFunction(()=>document.querySelector(".v410-banner-body")&&
    document.querySelectorAll(".v498-group-item").length===4&&
    document.querySelector("#v410-capacity-summary-state")?.textContent.includes("Normal"),
    null,{timeout:4000});
  await page.locator(".v49-admin-media").evaluate(n=>n.open=true);
  await page.waitForFunction(()=>document.querySelector(".v49-admin-media .v49-media-message")?.textContent.includes("Ainda não existe"));
  const count=await page.locator(".v498-bulk-block").count();
  assert.equal(count,5,"Expected all five quick action groups");
  assert.equal(await page.locator(".v410-banner-placeholder:visible").count(),1);
  assert.equal(await page.locator(".v410-banner-actions button").first().textContent(),"Publicar");
  const file=page.locator(".v410-file-native");
  await file.setInputFiles({name:"invalid.txt",mimeType:"text/plain",buffer:Buffer.from("invalid")});
  await page.waitForFunction(()=>document.querySelector(".v49-admin-media .v49-media-message")?.textContent.includes("PNG, JPG ou WebP válido"));
  assert.equal(await page.locator(".v410-banner-actions button").first().isDisabled(),true);
  const bytes=await page.evaluate(async()=>{
    const canvas=document.createElement("canvas");
    canvas.width=700;canvas.height=700;
    const context=canvas.getContext("2d");context.fillStyle="#7653ac";
    context.fillRect(0,0,700,700);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await file.setInputFiles({name:"tla-banner.png",mimeType:"image/png",buffer:Buffer.from(bytes)});
  await page.waitForFunction(()=>document.querySelector(".v410-banner-actions button")?.disabled===false);
  assert.equal(await page.locator(".v410-banner-thumb:visible").count(),2);
  assert.equal(await page.locator(".v410-banner-placeholder:visible").count(),1,
    "Published preview stays unchanged before publication");
  await page.locator(".v410-banner-actions button").first().click();
  await page.waitForTimeout(150);
  console.log("V410 publish diagnostic",await page.evaluate(()=>({
    badge:document.querySelector(".v49-admin-media .v492-banner-state")?.textContent,
    feedback:document.querySelector(".v49-admin-media .v49-media-message")?.textContent,
    bannerPath:window.__banner,
    secure:window.isSecureContext,
    cryptoUuid:typeof crypto.randomUUID
  })));
  await page.waitForFunction(()=>document.querySelector(".v49-admin-media .v492-banner-state")?.textContent==="Publicado",
    null,{timeout:4000});
  assert.equal(await page.locator(".v410-banner-placeholder:visible").count(),0);
  assert.equal(await page.locator(".v410-banner-thumb:visible").count(),1);
  assert.equal(await page.locator(".v410-banner-actions button").first().textContent(),"Substituir");
  await page.evaluate(()=>window.__failRemove=true);
  page.once("dialog",dialog=>dialog.accept());
  await page.locator(".v410-remove").click();
  await page.waitForFunction(()=>document.querySelector(".v49-admin-media .v49-media-message")?.textContent.includes("Falha simulada"));
  assert.equal(await page.locator(".v492-banner-state").textContent(),"Publicado",
    "Failed remove must not clear published image");
  await page.evaluate(()=>window.__failRemove=false);
  for(const width of [320,390,768,1440,1920]){
    await page.setViewportSize({width,height:940});
    const result=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,
      scroll:document.documentElement.scrollWidth
    }));
    assert.ok(result.scroll<=result.viewport+3,
      "Horizontal overflow "+width+" "+JSON.stringify(result));
    const actions=await page.locator(".v498-group-button button").evaluateAll(nodes=>
      nodes.map(n=>Math.round(n.getBoundingClientRect().width)));
    assert.ok(actions.every(w=>w>=105),"Quick action buttons are too narrow: "+width+" "+actions);
    if([390,1440].includes(width)){
      await page.locator(".v49-advanced-groups").screenshot({
        path:path.join(OUT,"v410-quick-"+width+".png")
      });
      const banner=page.locator(".v49-admin-media");
      await banner.evaluate(n=>n.open=true);
      await banner.screenshot({path:path.join(OUT,"v410-banner-"+width+".png")});
    }
  }
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:940});
    await page.locator("#admin-profile-menu > summary").click();
    await page.waitForTimeout(70);
    const pos=await page.locator(".v47-profile-dropdown").evaluate(n=>{
      const r=n.getBoundingClientRect();
      return {x:r.left,right:r.right,width:r.width,view:document.documentElement.clientWidth};
    });
    assert.ok(pos.x>=0&&pos.right<=pos.view+1,
      "Account menu off-screen "+width+" "+JSON.stringify(pos));
    if(width===390)await page.locator("header").screenshot({
      path:path.join(OUT,"v410-profile-390.png")
    });
    await page.locator("#admin-profile-menu > summary").click();
  }
  await page.setViewportSize({width:390,height:940});
  await page.locator("#v498-event-filters .v410-filter-button").click();
  assert.equal(await page.locator(".v410-filter-menu:visible").count(),1);
  await page.locator('.v410-filter-menu[role="menu"] .v410-filter-option').filter({hasText:"Pausado"}).last().click();
  assert.equal(await page.locator("#v498-event-status").inputValue(),"Pausado");
  assert.equal(await page.locator(".v410-filter-menu:visible").count(),0);
  console.log("V4.10.0 mobile admin, banner and capacity QA: PASS");
  await page.close();
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
