"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {chromium,firefox,webkit}=require("playwright");
const engineName=process.env.TLA_NOTES_BROWSER||"chromium",engine={chromium,firefox,webkit}[engineName];assert.ok(engine,"Unknown Notes test browser");
const {buildSync}=require("esbuild");
const {createClient}=require("@supabase/supabase-js");
const {integrateFinanceNav}=require("../financeiro/integration/production-build.cjs");
process.loadEnvFile(path.join(process.env.RUNNER_TEMP,"auth-test.env"));
const api=process.env.API_URL;
assert.equal(api,"http://127.0.0.1:54321");
const service=createClient(api,process.env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const root=path.join(__dirname,".."), asset=n=>fs.readFileSync(path.join(root,"events",n),"utf8");
const sdk=buildSync({stdin:{contents:'export {createClient} from "@supabase/supabase-js"',resolveDir:root},platform:"browser",format:"iife",globalName:"SupabaseQA",bundle:true,write:false}).outputFiles[0].text;
async function main(){
 const role=process.env.TLA_NOTES_ROLE||"organizer";assert.ok(["organizer","super_admin"].includes(role));
 const credentials={email:randomUUID()+"@example.test",password:randomUUID()};
 const user=await service.auth.admin.createUser({...credentials,email_confirm:true});assert.ifError(user.error);
 assert.ifError((await service.from("admin_users").insert({user_id:user.data.user.id,role})).error);
 const fixtureDir=fs.mkdtempSync(path.join(os.tmpdir(),"tla-notes-image-"));
 const fixturePath=path.join(fixtureDir,"qa-pixel.png");
 const fixtureBytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGO8ty6CgRTARJLqUQ2jGoaUBgD7WQIE+gq2uAAAAABJRU5ErkJggg==","base64");fs.writeFileSync(fixturePath,fixtureBytes);
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(20000);
  let edgeUploads=0,edgeDownloads=0,bulkProofCalls=0;
  const stage=label=>console.log("QA "+engineName+": "+label);
  page.on("pageerror",error=>stage("page error: "+error.name+": "+error.message));
  page.on("console",msg=>{if(msg.text().startsWith("QA image:"))stage(msg.text());});
  // Cross-engine test transport: read the actual Fetch Request in the browser,
  // transfer raw bytes explicitly and call only the real disposable Edge service.
  // This avoids engine-specific Playwright interception of Blob upload bodies.
  await page.exposeBinding("qaNotesEdge",async({page:source},request)=>{
   assert.equal(source,page);assert.equal(request.url,api+"/functions/v1/tla-notes-attachments");
   assert.equal(request.method,"POST");
   const headers=new Headers(request.headers);
   headers.delete("content-length");headers.delete("host");headers.set("origin","https://toplinkagency.github.io");
   const body=Buffer.from(request.body);
   const action=headers.get("x-tla-attachment-action");
   const response=await fetch(request.url,{method:"POST",headers,body,redirect:"error",signal:AbortSignal.timeout(15000)});
   const bytes=Buffer.from(await response.arrayBuffer());
   if(action==="upload"){edgeUploads++;assert.deepEqual(body,fixtureBytes,"Selected PNG bytes must reach the real Edge without modification");stage("real Edge upload HTTP "+response.status+" ("+body.length+" bytes)");}
   if(action==="download"){edgeDownloads++;stage("real Edge download HTTP "+response.status);}
   return {status:response.status,headers:[...response.headers].filter(([key])=>!["content-encoding","content-length","transfer-encoding"].includes(key)),body:[...bytes]};
  });
  // Local disposable fixture: reproduce the exact production browser origin expected by
  // the existing security Edge. Keep the actual authenticated request and response intact.
  await page.route(api+"/functions/v1/tla-security",async route=>{
   assert.equal(new URL(route.request().url()).origin,"http://127.0.0.1:54321");
   const response=await route.fetch({headers:{...route.request().headers(),origin:"https://toplinkagency.github.io"},maxRedirects:0,timeout:15000});
   if(route.request().method()==="POST"){const body=route.request().postDataJSON();if(body?.action==="verify"&&body.operation==="notes_purge")bulkProofCalls++;}
   stage("Disposable security Edge HTTP "+response.status());
   await route.fulfill({response});
  });
  // Reproduce production's cascade, including the global details styles absent from the previous fixture.
  const adminHtml=asset("admin.html");
  const adminStyles=Array.from(adminHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|<link\b[^>]*href="\.\/([^"?]+\.css)(?:\?[^"]*)?"[^>]*>/gi),m=>m[1]??asset(m[2])).join("\n");
  assert.ok(adminStyles.includes("details {")&&adminStyles.includes("margin: 20px 0"),"ADMIN details cascade must be included");
  const securityDialog=adminHtml.match(/<dialog id="security-dialog"[\s\S]*?<\/dialog>/)?.[0];
  const securityPanel=adminHtml.match(/<details id="security-sessions"[\s\S]*?<\/details>/)?.[0];
  assert.ok(securityDialog&&securityPanel,"Production security markup missing");
  const dialogOutsideMain=adminHtml.indexOf(securityDialog)>adminHtml.indexOf("</main>");
  const fixturePanel='<main><div id="admin-panel" data-v5-view="overview"><section id="v5-overview">Dashboard</section>'+securityPanel+(dialogOutsideMain?"":securityDialog)+'</div></main>';
  await page.route(api+"/notes-qa.html",r=>r.fulfill({contentType:"text/html",body:'<!doctype html><html lang="pt-PT"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+adminStyles+'</style><body class="admin-page">'+fixturePanel+(dialogOutsideMain?securityDialog:"")+'</body></html>'}));
  await page.route(api+"/tla-notes-privacy.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-privacy.js")}));
  await page.route(api+"/tla-notes-workspace.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-workspace.js")}));
  await page.route(api+"/tla-notes-attachments.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-attachments.js")}));
  await page.route(api+"/tla-notes-planning.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-planning.js")}));
  await page.route(api+"/tla-notes-export.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-export.js")}));
  await page.route(api+"/tla-notes-capacity.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-capacity.js")}));
  await page.route(api+"/tla-notes-editor.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-editor.js")}));
  await page.route(api+"/tla-notes-drafts.js",r=>r.fulfill({contentType:"application/javascript",body:asset("tla-notes-drafts.js")}));
  await page.route(api+"/tla-notes-workspace.css",r=>r.fulfill({contentType:"text/css",body:asset("tla-notes-workspace.css")}));
  // Exercise the actual Financeiro popup contract once; all engines run the Notes workflow.
  if(engineName==="chromium"){
  const sourceNav=asset("admin.html").match(/<nav id="v5-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0];
  assert.ok(sourceNav,"Actual ADMIN navigation missing");
  const compiledNav=integrateFinanceNav(sourceNav);
  assert.match(compiledNav,/id="finance-menu-link"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*hidden/);
  const menu=compiledNav.replace(/(<a id="finance-menu-link"[^>]*?) hidden>/,"$1>");
  assert.notEqual(menu,compiledNav,"Super Admin fixture must expose the Financeiro link");
  await page.context().route(api+"/events/finance-nav-qa.html",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Admin fixture</title><input id=unsaved value=preserve>"+menu}));
  await page.context().route(api+"/financeiro/",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Financeiro fixture</title>"}));
  await page.goto(api+"/events/finance-nav-qa.html");
  await page.locator("#unsaved").fill("Alterações não guardadas");
  const original=page.url();const opening=page.context().waitForEvent("page");await page.locator("#finance-menu-link").click();const popup=await opening;await popup.waitForURL(api+"/financeiro/");await popup.waitForLoadState("domcontentloaded");
  assert.equal(popup.url(),api+"/financeiro/");assert.equal(await popup.evaluate(()=>window.opener===null),true);assert.equal(page.url(),original);assert.equal(await page.locator("#unsaved").inputValue(),"Alterações não guardadas");await popup.close();
  console.log("PASS: actual compiled Financeiro link opens a separate context and preserves unsaved Admin input");
  }
  await page.goto(api+"/notes-qa.html");
  await page.addScriptTag({content:sdk});
  await page.addScriptTag({content:asset("tla-security.js")});
  const initialBodyText=await page.locator("body").innerText();
  assert.equal(initialBodyText,"Dashboard","Dashboard fixture must remain present");
  await page.evaluate(async({api,key,credentials,role})=>{
   const {createPrivateNotesFetch}=await import(api+"/tla-notes-privacy.js");
   const realFetch=window.fetch.bind(window);
   window.qaEdgeResponses=[];window.qaImageEvents=[];
   for(const eventName of ["input","change","cancel"])document.addEventListener(eventName,event=>{
    if(event.target?.getAttribute("aria-label")!=="Inserir imagem privada")return;
    const file=event.target.files?.[0];const record={event:eventName,size:file?.size||0};window.qaImageEvents.push(record);
    console.log("QA image: picker "+eventName+" size="+record.size);
   },true);
   const qaFetch=async(input,init)=>{
    const req=new Request(input,init);
    if(req.url!==api+"/functions/v1/tla-notes-attachments")return realFetch(input,init);
    console.log("QA image: SDK request "+req.headers.get("x-tla-attachment-action"));
    let bytes;try{bytes=new Uint8Array(await req.arrayBuffer());}catch(error){console.log("QA image: request read failed "+error.name);throw error;}
    console.log("QA image: request body "+bytes.length+" bytes");
    const result=await window.qaNotesEdge({url:req.url,method:req.method,headers:[...req.headers],body:[...bytes]});
    window.qaEdgeResponses.push({action:req.headers.get("x-tla-attachment-action"),status:result.status});
    return new Response(new Uint8Array(result.body),{status:result.status,headers:result.headers});
   };
   window.notesClient=SupabaseQA.createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:createPrivateNotesFetch(api,qaFetch)}});
   const {data,error}=await notesClient.auth.signInWithPassword(credentials);if(error)throw Error(error.message);
   window.TLAChangelog={start(){},stop(){}}; // Unrelated changelog UI is outside this fixture.
   window.tlaEndAdminSession=()=>{throw Error("Unexpected QA session termination");};
   window.TLASecurity.start(notesClient,data.user.id,role==="super_admin");
   const {createNotesWorkspace}=await import(api+"/tla-notes-workspace.js");
   window.workspace=createNotesWorkspace(notesClient);await workspace.open();
  },{api,key:process.env.ANON_KEY,credentials,role});
  const dialog=page.getByRole("dialog",{name:"Minhas notas"});
  stage("workspace opened");
  await dialog.getByText("Nenhuma nota encontrada.").waitFor();
  const recovery=await page.evaluate(async()=>{const {createDraftJournal}=await import("/tla-notes-drafts.js");const {data}=await notesClient.auth.getUser();const owner=data.user.id;const phrase="Synthetic QA recovery phrase only";const slot=crypto.randomUUID(),id=crypto.randomUUID();const payload={id,revision:1,title:"Sensitive QA title",content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Sensitive QA body"}]}]},notebook_id:null};const j=createDraftJournal(owner);await j.enable(phrase);const wrote=await j.write(slot,payload);j.close();const ciphertext=Object.keys(localStorage).filter(k=>k.startsWith("tla-notes-recovery-v1:")).map(k=>localStorage.getItem(k)).join("");const other=createDraftJournal(crypto.randomUUID());const isolated=other.count()===0;other.close();const fresh=createDraftJournal(owner);let rejected=false;try{await fresh.enable("Incorrect recovery phrase");}catch{rejected=true;}const restored=await fresh.enable(phrase);await fresh.remove(slot);const cleared=fresh.count()===0;fresh.close();return {wrote,isolated,rejected,cleared,private:!ciphertext.includes(payload.title)&&!ciphertext.includes("Sensitive QA body"),restored:JSON.stringify(restored[0]?.payload)===JSON.stringify(payload)};});
  assert.deepEqual(recovery,{wrote:true,isolated:true,rejected:true,cleared:true,private:true,restored:true});
  stage("encrypted journal validated");
  assert.equal(await dialog.getByRole("button",{name:"+ Nova nota",exact:true}).count(),1,"Exactly one visible create action");
  await dialog.getByRole("button",{name:"+ Nova nota",exact:true}).click();
  await dialog.getByRole("textbox",{name:"Título da nota"}).fill("QA privada");
  await dialog.getByRole("textbox",{name:"Conteúdo da nota"}).fill("Premiação de dezembro");
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>[localStorage,sessionStorage].some(storage=>Object.keys(storage).some(key=>String(storage.getItem(key)).includes("Premiação de dezembro")))),false,"Private note content must not enter web storage");
  const field=dialog.getByRole("textbox",{name:"Conteúdo da nota"});
  await field.focus();await page.keyboard.press("ControlOrMeta+a");await page.keyboard.press("ArrowRight");
  await field.evaluate(n=>{const r=document.createRange();r.selectNodeContents(n);const s=getSelection();s.removeAllRanges();s.addRange(r);n.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));});
  await dialog.getByRole("button",{name:"Negrito",exact:true}).click();
  await field.locator("strong").waitFor();
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  await dialog.locator('summary[aria-label="Inserir conteúdo"]').waitFor();
  await field.evaluate(n=>{n.focus();const r=document.createRange();r.selectNodeContents(n);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);});
  await page.keyboard.press("Enter");
  const next=dialog.getByRole("textbox",{name:"Bloco de texto 2"});
  await next.waitFor();
  assert.equal(await dialog.locator(".notes-block[data-type=paragraph] .notes-block-disclosure").count(),0);
  assert.equal(await dialog.locator(".notes-empty-document").count(),0);
  assert.equal(await next.evaluate(n=>getComputedStyle(n,"::before").content),"none");
  await next.fill("Segundo parágrafo");await next.evaluate(n=>{n.focus();const r=document.createRange();r.selectNodeContents(n);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);n.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertParagraph",bubbles:true,cancelable:true}));});
  const third=dialog.getByRole("textbox",{name:"Bloco de texto 3"});await third.waitFor();await third.press("Backspace");await third.waitFor({state:"detached"});
  await next.fill("");
  await next.fill("/checklist");
  await dialog.getByRole("group",{name:"Comandos rápidos"}).getByRole("button",{name:"Checklist",exact:true}).waitFor();
  await next.press("Enter");
  await dialog.getByRole("textbox",{name:"Bloco de texto 2"}).fill("Tarefa QA");
  await dialog.getByRole("checkbox",{name:"Concluir tarefa 1"}).check();
  await dialog.getByText("1 de 1 concluídas · 100%").waitFor();
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  // File picker cancel bubbles in Firefox. It must not close the parent dialog.
  await dialog.locator('input[aria-label="Inserir imagem privada"]').evaluate(input=>input.dispatchEvent(new Event("cancel",{bubbles:true,cancelable:true})));
  assert.equal(await dialog.isVisible(),true,"File input cancellation must never close notes");
  const stored=await page.evaluate(async()=>{const {data,error}=await notesClient.rpc("tla_notes_search",{p_query:"Premiação"});if(error)throw Error(error.message);const r=await notesClient.rpc("tla_notes_read",{p_id:data[0].id});if(r.error)throw Error(r.error.message);return r.data.content;});
  assert.equal(stored.content[0].content[0].marks[0].type,"bold");
  assert.equal(stored.content[1].content[0].attrs.checked,true);
  await dialog.locator('summary[aria-label="Inserir conteúdo"]').click();
  stage("opening image file picker");
  const choosing=page.waitForEvent("filechooser",{timeout:20000});choosing.catch(()=>{});
  await dialog.getByRole("button",{name:"Imagem",exact:true}).click();
  const chooser=await choosing;
  stage("image file picker opened");

  await chooser.setFiles(fixturePath);
  stage("image file selected from real disk fixture");
  try{
   await page.waitForFunction(()=>window.qaImageEvents.some(r=>r.size>0),null,{timeout:5000});
   await page.waitForFunction(()=>window.qaEdgeResponses.some(r=>r.action==="upload"),null,{timeout:20000});
  }catch(error){
   stage("image diagnostics "+JSON.stringify(await page.evaluate(()=>({events:window.qaImageEvents,saveStatus:document.querySelector(".notes-save-status")?.textContent,attachmentStatus:document.querySelector(".notes-attachments [role=status]")?.textContent,responses:window.qaEdgeResponses}))));
   throw error;
  }
  const uploadStatus=await page.evaluate(()=>window.qaEdgeResponses.find(r=>r.action==="upload").status);
  assert.equal(uploadStatus,200,"Real Edge image upload failed");assert.equal(edgeUploads,1,"Must upload through the actual isolated Edge function");
  const figure=dialog.locator(".notes-inline-image").first();await figure.waitFor();await figure.scrollIntoViewIfNeeded();
  await figure.locator("img").waitFor({state:"visible"});await page.waitForFunction(()=>{const img=document.querySelector(".notes-inline-image img");return img?.complete&&img.naturalWidth>0;});
  assert.match(await figure.locator("img").getAttribute("src"),/^blob:/);assert.ok(edgeDownloads>=1,"Must download private image through the actual isolated Edge function");
  stage("private image decoded");
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  const imageStored=await page.evaluate(async()=>{const r=await notesClient.rpc("tla_notes_search",{p_query:"Premiação"});const d=await notesClient.rpc("tla_notes_read",{p_id:r.data[0].id});return d.data;});
  assert.equal(imageStored.content_schema_version,2);assert.ok(imageStored.content.content.some(n=>n.type==="image"));assert.ok(!JSON.stringify(imageStored.content).includes("blob:"));
  // WebKit can normalize spaces in a browser-provided download filename.
  // Assert the exact filename requested by the app as well as the actual download and its content.
  await page.evaluate(()=>{window.qaRequestedDownload=null;document.addEventListener("click",event=>{const a=event.target?.closest?.("a[download]");if(a)window.qaRequestedDownload=a.download;},true);});
  const downloading=page.waitForEvent("download");
  await dialog.locator("summary[aria-label=\"Mais ações da nota\"]").click();
  await dialog.getByRole("combobox",{name:"Formato de exportação"}).selectOption("md");
  await dialog.getByRole("button",{name:"Exportar nota",exact:true}).click();
  const downloaded=await downloading;
  assert.equal(await page.evaluate(()=>window.qaRequestedDownload),"QA privada.md");
  const actual=downloaded.suggestedFilename();
  assert.ok(engineName==="webkit"?["QA privada.md","QA_privada.md"].includes(actual):actual==="QA privada.md","Unexpected exported filename: "+actual);
  assert.equal(await downloaded.failure(),null);
  const exported=fs.readFileSync(await downloaded.path(),"utf8");assert.match(exported,/\*\*Premiação de dezembro\*\*/);assert.match(exported,/- \[x\] Tarefa QA/);
  // Export the real authenticated image bytes in a standalone inert HTML document.
  await dialog.getByRole("combobox",{name:"Formato de exportação"}).selectOption("html");
  const htmlDownloading=page.waitForEvent("download");
  await dialog.getByRole("button",{name:"Exportar nota",exact:true}).click();
  const htmlDownloaded=await htmlDownloading;assert.equal(await htmlDownloaded.failure(),null);
  const htmlExported=fs.readFileSync(await htmlDownloaded.path(),"utf8");
  assert.match(htmlExported,/src="data:image\/png;base64,iVBORw0KGgo/);
  assert.match(htmlExported,/alt="qa-pixel\.png"/);
  assert.match(htmlExported,/img-src data:/);
  assert.ok(!htmlExported.includes("blob:")&&!htmlExported.includes(api));
  stage("standalone HTML export verified");
  // Export menu stays open after export; pin remains accessible under organization.
  await dialog.getByRole("button",{name:"Fixar",exact:true}).click();
  await dialog.locator(".notes-item[data-pinned=true]").waitFor();
  await dialog.locator("summary[aria-label=\"Mais ações da nota\"]").click();
  await dialog.getByRole("button",{name:"Desafixar",exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Fechar menu",exact:true}).click();
  await dialog.getByRole("searchbox",{name:"Pesquisar notas"}).fill("premiacao");
  await dialog.getByRole("button",{name:/Fixada · QA privada/}).waitFor();
  assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth),true);
  fs.mkdirSync(path.join(root,"test-results"),{recursive:true});
  await page.screenshot({path:path.join(root,"test-results/v577-notes-"+engineName+"-desktop.png")});
  await page.setViewportSize({width:390,height:844});
  await dialog.getByRole("button",{name:"Voltar às notas"}).click();
  await dialog.getByRole("button",{name:/Fixada · QA privada/}).click();
  await dialog.getByRole("textbox",{name:"Título da nota"}).waitFor();
  await dialog.getByRole("textbox",{name:"Conteúdo da nota"}).fill("Texto atualizado no mobile");
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth),true);
  await page.screenshot({path:path.join(root,"test-results/v577-notes-"+engineName+"-mobile.png")});
  // One matrix in the existing authenticated test, no additional workflow.
  for(const [width,height] of [[320,640],[360,800],[393,852],[430,932],[768,1024],[640,360]]){
   await page.setViewportSize({width,height});
   await dialog.locator(".notes-rich-tools").scrollIntoViewIfNeeded();
   const geometry=await dialog.evaluate(n=>{const toolbar=n.querySelector(".notes-rich-tools"),parts=[...toolbar.querySelectorAll(":scope > button,:scope > details > summary")],r=toolbar.getBoundingClientRect();return {controls:parts.map(p=>{const b=p.getBoundingClientRect();return {w:b.width,h:b.height,left:b.left,right:b.right,top:b.top};}),left:r.left,right:r.right,titleBorder:parseFloat(getComputedStyle(n.querySelector(".notes-title")).borderTopWidth),titleBorderStyle:getComputedStyle(n.querySelector(".notes-title")).borderTopStyle,concentration:!![...n.querySelectorAll("button")].find(b=>b.textContent==="Concentração")};});
   assert.equal(geometry.concentration,false);assert.ok(geometry.titleBorder>=1&&geometry.titleBorderStyle==="solid","Title border "+JSON.stringify(geometry));
   assert.ok(geometry.controls.every(p=>p.w>=36&&p.w<=48&&p.h>=36&&p.h<=48&&p.left>=geometry.left-1&&p.right<=geometry.right+1&&Math.abs(p.top-geometry.controls[0].top)<=2),"Compact single-row toolbar at "+width+": "+JSON.stringify(geometry));
   const insert=dialog.locator('summary[aria-label="Inserir conteúdo"]'),more=dialog.locator('summary[aria-label="Mais formatação"]');
   await insert.click();await dialog.locator(".notes-format-more[open] .notes-format-menu").waitFor();
   // Verify actual user-accessible dismissal, even when a short sheet covers the toolbar.
   await dialog.getByRole("button",{name:"Fechar menu",exact:true}).click();
   await more.click();await page.waitForFunction(()=>document.querySelectorAll(".notes-format-more[open],.notes-action-menu[open],.notes-block-disclosure[open]").length===1&&document.querySelector('summary[aria-label="Mais formatação"]').parentElement.open);
   await dialog.getByRole("group",{name:"Cor do texto"}).waitFor();
   await page.waitForFunction(()=>{const n=document.querySelector(".notes-format-more[open] .notes-format-menu"),r=n.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&r.width>0;});
   if(width===320||width===393)await page.screenshot({path:path.join(root,"test-results/v5710-notes-"+engineName+"-"+width+"-menu.png")});
   await dialog.getByRole("button",{name:"Fechar menu",exact:true}).click();
   if(width===393){await insert.click();await more.evaluate(n=>n.click());await page.waitForFunction(()=>document.querySelectorAll(".notes-format-more[open]").length===1&&document.querySelector('summary[aria-label="Mais formatação"]').parentElement.open);await dialog.getByRole("button",{name:"Fechar menu",exact:true}).click();}
  }
  await page.setViewportSize({width:390,height:844});
  await dialog.getByRole("button",{name:"Voltar às notas"}).click();
  await dialog.getByRole("searchbox",{name:"Pesquisar notas"}).fill("");
  await dialog.getByRole("button",{name:"Arquivar nota: QA privada",exact:true}).click();
  await dialog.getByText("Nota arquivada.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Arquivo",exact:true}).click();
  await dialog.getByRole("button",{name:"Retirar do arquivo: QA privada",exact:true}).click();await dialog.getByText("Nota retirada do arquivo.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Todas as notas",exact:true}).click();
  await dialog.locator(".notes-item").filter({hasText:"QA privada"}).click();
  page.once("dialog",d=>d.accept());await dialog.getByRole("button",{name:"Eliminar nota atual",exact:true}).click();await dialog.getByText("Nota movida para a lixeira.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Lixeira",exact:true}).click();
  // Use the real owner-scoped RPCs in the disposable DB. Enable retention only for this fixture.
  const psql=sql=>execFileSync("psql",["postgresql://postgres:postgres@127.0.0.1:54322/postgres","-v","ON_ERROR_STOP=1","-Atc",sql],{encoding:"utf8"}).trim();
  const oldSettings=JSON.parse(psql("select json_build_object('release_ready',release_ready,'retention_enabled',retention_enabled,'backup_verified_at',backup_verified_at) from tla_notes.settings where singleton"));
  const trashIds=await page.evaluate(async()=>{const ids=[];for(const label of ["QA lixeira A","QA lixeira B"]){const id=crypto.randomUUID();const created=await notesClient.rpc("tla_notes_create",{p_id:id,p_title:label,p_content:{type:"doc",content:[]}});if(created.error)throw Error(created.error.message);const trashed=await notesClient.rpc("tla_notes_state",{p_id:id,p_expected:created.data.revision,p_action:"trash"});if(trashed.error)throw Error(trashed.error.message);ids.push(id);}return ids;});
  psql("update tla_notes.settings set release_ready=true,retention_enabled=false,backup_verified_at=null where singleton");
  try{
   await dialog.getByRole("button",{name:"Esvaziar lixeira",exact:true}).click();await dialog.getByText(/2 aguardam um backup de segurança validado/).waitFor();
   psql("update tla_notes.settings set release_ready=true,retention_enabled=true,backup_verified_at=now() where singleton");
   assert.equal(bulkProofCalls,0);
   const cancelDialog=page.waitForEvent("dialog");const cancelClick=dialog.getByRole("button",{name:"Esvaziar lixeira",exact:true}).click();const cancellation=await cancelDialog;assert.match(cancellation.message(),/Tem a certeza de que pretende esvaziar a lixeira/);assert.match(cancellation.message(),/2 nota\(s\) serão eliminadas/);await cancellation.dismiss();await cancelClick;await dialog.getByText("Operação cancelada.",{exact:true}).waitFor();assert.equal(bulkProofCalls,0);
   const identity=page.getByRole("dialog",{name:"Confirmar identidade"});
   const passwordCancel=page.waitForEvent("dialog");const passwordCancelClick=dialog.getByRole("button",{name:"Esvaziar lixeira",exact:true}).click();await (await passwordCancel).accept();await passwordCancelClick;
   await identity.getByLabel("Palavra-passe atual").waitFor({state:"visible"});
   await identity.getByRole("button",{name:"Cancelar",exact:true}).click();
   await dialog.getByText("Operação cancelada. Nenhuma nota foi eliminada.",{exact:true}).waitFor();assert.equal(bulkProofCalls,0);
   const purgeDialog=page.waitForEvent("dialog");const purgeClick=dialog.getByRole("button",{name:"Esvaziar lixeira",exact:true}).click();const confirmation=await purgeDialog;assert.match(confirmation.message(),/Tem a certeza/);await confirmation.accept();await purgeClick;
   await identity.getByLabel("Palavra-passe atual").fill(credentials.password);
   await identity.getByRole("button",{name:"Confirmar e continuar",exact:true}).click();
   await identity.waitFor({state:"hidden"});
   try{await dialog.getByText("2 notas eliminadas definitivamente. 1 com anexos protegidos.",{exact:true}).waitFor({timeout:30000});}catch(error){stage("Bulk trash diagnostic: "+JSON.stringify(await page.evaluate(()=>({status:document.querySelector(".notes-list .notes-status")?.textContent,securityDialogOpen:!!document.querySelector("#security-dialog[open]"),workspaceOpen:!!document.querySelector("#tla-notes-workspace[open]")}))));throw error;}
   assert.equal(bulkProofCalls,1);stage("PASS real identity confirmation and purge for "+role);
   const remains=await page.evaluate(async ids=>{const r=await notesClient.rpc("tla_notes_search",{p_query:"",p_view:"trash",p_limit:100,p_offset:0});if(r.error)throw Error(r.error.message);return r.data.map(x=>x.id).filter(id=>ids.includes(id));},trashIds);assert.deepEqual(remains,[]);
  }finally{const stamp=oldSettings.backup_verified_at;assert.ok(stamp===null||Number.isFinite(Date.parse(stamp)));psql("update tla_notes.settings set release_ready="+Boolean(oldSettings.release_ready)+",retention_enabled="+Boolean(oldSettings.retention_enabled)+",backup_verified_at="+(stamp===null?"null":"'"+new Date(stamp).toISOString()+"'::timestamptz")+" where singleton");}
  await dialog.getByRole("button",{name:"Recuperar nota: QA privada",exact:true}).click();await dialog.getByText("Nota recuperada.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Organização",exact:true}).click();await dialog.getByRole("button",{name:"Todas as notas",exact:true}).click();
  await page.setViewportSize({width:320,height:780});assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth),true);
  await dialog.getByRole("button",{name:"Fechar",exact:true}).click();await dialog.waitFor({state:"detached"});
  await page.evaluate(async()=>{const {createNotesWorkspace}=await import("/tla-notes-workspace.js");window.workspace=createNotesWorkspace(window.notesClient);await workspace.open();});
  await dialog.locator(".notes-item").filter({hasText:"QA privada"}).waitFor();
  // Real workspace recovery: failed remote create, encrypted local draft, remount, unlock and save as independent copy.
  await page.setViewportSize({width:1440,height:900});
  await dialog.locator(".notes-settings>summary").click();
  await dialog.locator(".notes-recovery-settings>summary").click();
  await dialog.getByLabel("Frase de recuperação",{exact:true}).fill("Synthetic workspace recovery phrase");
  await dialog.getByRole("button",{name:"Ativar / desbloquear"}).click();
  await dialog.getByRole("button",{name:"Recuperação ativa"}).waitFor();
  await page.route(api+"/rest/v1/rpc/tla_notes_create_in_folder",route=>route.abort());
  await dialog.getByRole("button",{name:"+ Nova nota",exact:true}).click();
  const draftTitle=dialog.getByRole("textbox",{name:"Título da nota"}),draftBody=dialog.getByRole("textbox",{name:"Conteúdo da nota"});
  await draftTitle.fill("QA rascunho pendente");
  await draftBody.fill("Texto privado ainda não sincronizado");
  assert.equal(await draftTitle.inputValue(),"QA rascunho pendente","Delayed focus must not redirect body input into title");
  assert.equal(await draftBody.innerText(),"Texto privado ainda não sincronizado");
  await page.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith("tla-notes-recovery-v1:")));
  await dialog.getByText("Rascunho cifrado neste dispositivo.",{exact:true}).waitFor();
  await page.evaluate(()=>window.workspace.destroy());await dialog.waitFor({state:"detached"});
  await page.unroute(api+"/rest/v1/rpc/tla_notes_create_in_folder");
  await page.evaluate(async()=>{const {createNotesWorkspace}=await import("/tla-notes-workspace.js");window.workspace=createNotesWorkspace(window.notesClient);await workspace.open();});
  await dialog.getByRole("button",{name:"Recuperar rascunhos"}).click();
  await dialog.getByLabel("Frase de recuperação",{exact:true}).fill("Synthetic workspace recovery phrase");
  await dialog.getByRole("button",{name:"Ativar / desbloquear"}).click();
  await dialog.getByRole("button",{name:"Recuperar como nova nota"}).click();
  await dialog.getByRole("textbox",{name:"Título da nota"}).waitFor();
  assert.equal(await dialog.getByRole("textbox",{name:"Título da nota"}).inputValue(),"QA rascunho pendente (recuperada)");
  assert.equal(await dialog.getByRole("textbox",{name:"Conteúdo da nota"}).innerText(),"Texto privado ainda não sincronizado");
  await dialog.getByText("Guardado",{exact:true}).waitFor();
  await page.waitForFunction(()=>!Object.keys(localStorage).some(k=>k.startsWith("tla-notes-recovery-v1:")));
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true})));
  await dialog.waitFor({state:"detached"});
  assert.equal(await page.locator("body").innerText(),initialBodyText,"Workspace cleanup must restore the original dashboard without private text");
  assert.equal(await page.locator("#tla-notes-workspace").count(),0,"Private workspace must be removed from the DOM");
  assert.equal(await page.locator("#security-dialog").evaluate(n=>n.open),false,"Identity confirmation must be closed");
  assert.equal(await page.locator("#security-dialog input[name=password]").inputValue(),"","Identity password must be cleared");
  assert.doesNotMatch(await page.locator("body").textContent(),/QA rascunho pendente|Texto privado ainda não sincronizado|QA privada/,"Private note contents must not survive DOM cleanup");
  console.log("PASS: real notes workspace "+engineName+" desktop/mobile, autosave, pin, search and DOM cleanup");
 }finally{await browser.close();fs.rmSync(fixtureDir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
