/* TLA Events V4.9.4 — Pages build manifest watcher.
 * Detects hotfixes, avoids stale assets with a cache-busted navigation,
 * never clears cookies, CacheStorage, Supabase auth or browser storage.
 */
(() => {
 "use strict";
 const build=document.querySelector('meta[name="tla-build-id"]')?.content||"";
 const version=document.querySelector('meta[name="tla-app-version"]')?.content||"";
 // Even pages served from an older/unbuilt HTML must be able to recover.
 // A missing build identifier is not grounds to silently disable updates.
 const IS_ADMIN=document.body.classList.contains("admin-page");
 const moduleKey=IS_ADMIN?'adminBuildId':location.pathname.endsWith('/reset-password.html')?'resetBuildId':'eventsBuildId';
 const moduleBuild=document.querySelector('meta[name="tla-module-build-id"]')?.content||'';
 const currentBuild=moduleBuild||(build.startsWith("__TLA_")?"":build);
 const INTERVAL_MS=60000;
 const REQUEST_TIMEOUT_MS=10000;
 const lastGuardKey="tla-update-last-reload-v2-"+moduleKey;
 const deploymentProofTTL=30000;
 let verified=null;
 const pendingProbes=new Map();
 let lastCheckedAt=0;
 let checking=null;
 let available=null;
 let prompted=false;
 let deferred=false;
 let refreshing=false;
 const dirtyForms=new WeakMap();
 const submittingUntil=new WeakMap();
 let status="O portal está atualizado.";
 let manualFeedbackUntil=0;
 let manualFeedbackTimer=null;
 function visible(form){
   if(!form||!form.isConnected)return false;
   if(form.closest('[hidden],dialog:not([open])'))return false;
   return form.getClientRects().length>0;
 }
 function snapshot(form){
   return JSON.stringify([...form.elements].filter(field=>
     field.matches("input:not([type=hidden]),textarea,select")&&!field.disabled
   ).map(field=>[
     field.name||field.id||"",
     field.type==="checkbox"||field.type==="radio"?field.checked:field.value
   ]));
 }
 // Capture the value BEFORE editing, even when the form was populated after login.
 document.addEventListener("focusin",event=>{
   const form=event.target?.closest("form");
   if(form&&!dirtyForms.has(form))
     dirtyForms.set(form,{baseline:snapshot(form),userEdited:false});
 },true);
 function markEdited(event){
   const form=event.target?.closest("form");
   if(!form)return;
   // Ignore programmatic updates. The public custom picker dispatches
   // synthetic changes following an explicit user interaction with the form.
   if(!event.isTrusted){
     const previous=dirtyForms.get(form);
     if(form.id!=="registration-form"||!previous||
        previous.baseline===snapshot(form))return;
   }
   const previous=dirtyForms.get(form);
   if(previous)previous.userEdited=true;
   else dirtyForms.set(form,{baseline:null,userEdited:true});
 }
 document.addEventListener("input",markEdited,true);
 document.addEventListener("change",markEdited,true);
 document.addEventListener("submit",event=>{
   const form=event.target?.closest("form");
   if(form&&event.isTrusted){
     // A submitted form is never marked busy permanently. Server-side actions
     // still control whether the user may actually navigate away.
     submittingUntil.set(form,Date.now()+10000);
   }
 },true);
 document.addEventListener("reset",event=>{
   const form=event.target?.closest("form");
   if(form){
     dirtyForms.delete(form);
     submittingUntil.delete(form);
   }
 },true);
 function unsafe(){
   if(!IS_ADMIN && window.TLAPublicActions?.protectUpdates())return true;
   if(document.querySelector("dialog[open]") || (IS_ADMIN && window.TLAAdminHeader?.hasUnsaved()))return true;
   return [...document.forms].some(form=>{
     if(!visible(form))return false;
     if(Number(submittingUntil.get(form)||0)>Date.now())return true;
     if(window.TLAAdminHeader && form.closest('#own-account-panel'))return false;
     const state=dirtyForms.get(form);
     return Boolean(state?.userEdited &&
       (state.baseline===null||state.baseline!==snapshot(form)));
   });
 }
 function setStatus(value){
   status=value;
   const node=document.getElementById("tla-update-status");
   if(!node)return;
   node.textContent=value;
   node.dataset.state=/não foi possível/i.test(value)?'error':'status';
   const quiet=value==="O portal está atualizado." ||
     value==="Verificando atualizações...";
   node.hidden=quiet&&Date.now()>manualFeedbackUntil;
   if(manualFeedbackTimer){clearTimeout(manualFeedbackTimer);manualFeedbackTimer=null;}
   if(quiet&&!node.hidden){
     manualFeedbackTimer=setTimeout(()=>{
       if(node.textContent===value)node.hidden=true;
     },6000);
   }
 }
 function guardMatches(id){
   try{
     const previous=JSON.parse(sessionStorage.getItem(lastGuardKey)||"null");
     return previous?.id===id && Date.now()-Number(previous.when)<120000;
   }catch{return false;}
 }
 function cacheBustedUrl(next){
   const url=new URL(location.href);
   url.searchParams.set("tla_build",next.buildId);
   return url.href;
 }
 // Confirm the target HTML has actually reached the edge before navigating.
 // GitHub Pages may temporarily serve a new manifest with old cached HTML.
 async function verifyHtml(next){
   const key=(next.moduleIdentity?"module:":"legacy:")+next.buildId;
   if(verified?.id===key&&Date.now()-verified.when<deploymentProofTTL)
     return true;
   if(pendingProbes.has(key))return pendingProbes.get(key);
   const request=(async()=>{
     const pageFile=location.pathname.endsWith("/")?"index.html":
       (location.pathname.split("/").pop()||"index.html");
     const url=new URL("./"+pageFile,location.href);
     url.searchParams.set("tla_html_probe",next.buildId);
     url.searchParams.set("at",Date.now().toString(36));
     const response=await fetch(url.href,{cache:"no-store",redirect:"follow",
       headers:{"Accept":"text/html"},signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
     if(!response.ok)throw Error("Nova página ainda não disponível");
     const html=await response.text();
     const match=next.moduleIdentity?html.match(/<meta\s+name=["']tla-module-build-id["']\s+content=["']([^"']+)/i):html.match(/<meta\s+name=["']tla-build-id["']\s+content=["']([^"']+)/i);
     if(match?.[1]!==next.buildId)return false;
     verified={id:key,when:Date.now()};
     return true;
   })();
   pendingProbes.set(key,request);
   try{return await request;}finally{pendingProbes.delete(key);}
 }
 function stillAvailable(next){
   return available?.buildId===next.buildId&&Boolean(available.moduleIdentity)===Boolean(next.moduleIdentity);
 }
 function navigate(next,force=false){
   if(refreshing)return;
   if(!force&&unsafe()){showPrompt();return;}
   if(guardMatches(next.buildId)&&!force){
     setStatus("Nova versão disponível. O navegador ainda pode estar atualizando os arquivos.");
     showPrompt();return;
   }
   refreshing=true;
   setStatus("Atualizando...");
   try{
     sessionStorage.setItem(lastGuardKey,
       JSON.stringify({id:next.buildId,when:Date.now()}));
   }catch{}
   location.replace(cacheBustedUrl(next));
 }
 function showPrompt(){
   if(!available)return;
   let box=document.getElementById("tla-update-prompt");
   if(!box){
     box=document.createElement("aside");
     box.id="tla-update-prompt";
     box.className="tla-update-prompt";
     box.setAttribute("role","status");
     box.setAttribute("aria-live","polite");
     const label=document.createElement("p");
     label.textContent=IS_ADMIN?"Nova versão do TLA Admin disponível.":"Nova versão do TLA Events disponível.";
     const actions=document.createElement("div");
     const apply=document.createElement("button");
     apply.type="button";apply.textContent="Atualizar agora";
     apply.addEventListener("click",async()=>{
       if(unsafe()&&!confirm("Há alterações que ainda não foram salvas ou uma operação em andamento. "+
         "Quer atualizar mesmo assim? Você pode perder os dados preenchidos."))return;
       if(!available)return;
       const target=available;
       apply.disabled=true;
       try{
         if(!await verifyHtml(target)){
           setStatus("A publicação ainda está em andamento. Verifique a atualização novamente.");
           return;
         }
         if(!stillAvailable(target)){
           setStatus("A versão disponível mudou. Verifique a atualização novamente.");
           return;
         }
         deferred=false;
         navigate(target,true);
       }catch{
         setStatus("Ainda não foi possível confirmar a nova página.");
       }finally{apply.disabled=false;}
     });
     const later=document.createElement("button");
     later.type="button";later.className="secondary";later.textContent="Mais tarde";
     later.addEventListener("click",()=>{
       deferred=true;box.hidden=true;
       setStatus("Atualização adiada.");
     });
     actions.append(apply,later);
     box.append(label,actions);
     document.body.append(box);
   }
   box.hidden=false;
   prompted=true;
 }
 async function maybeApply(){
   if(!available||refreshing)return;
   if(unsafe()||deferred){if(!deferred)showPrompt();return;}
   const target=available;
   if(guardMatches(target.buildId)){showPrompt();return;}
   try{
     if(!await verifyHtml(target)){
       setStatus("Nova versão detectada. Aguardando a conclusão da publicação.");
       return;
     }
   }catch{
     setStatus("Nova versão detectada. Verificando a disponibilidade da página.");
     return;
   }
   if(!stillAvailable(target)||unsafe()||deferred)return;
   navigate(target);
 }
 async function check(force=false){
   if(checking)return checking;
   if(!force&&document.hidden)return null;
   setStatus("Verificando atualizações...");
   checking=(async()=>{
     try{
       const nonce=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
       const response=await fetch("./version.json?b="+nonce,{
         method:"GET",cache:"no-store",
         headers:{"Accept":"application/json"},signal:AbortSignal.timeout(REQUEST_TIMEOUT_MS)
       });
       if(!response.ok)throw Error("Arquivo de versão indisponível");
       const manifest=await response.json();
       const moduleIdentity=typeof manifest?.[moduleKey]==="string"&&/^[a-zA-Z0-9._-]+$/.test(manifest[moduleKey]);
       const next=moduleIdentity?{...manifest,buildId:manifest[moduleKey],moduleIdentity:true}:manifest;
       if(!next||typeof next.buildId!=="string"||
          typeof next.appVersion!=="string"||
          !/^[a-zA-Z0-9._-]+$/.test(next.buildId)){
         throw Error("Manifesto de versão inválido");
       }
       lastCheckedAt=Date.now();
       if(next.buildId!==currentBuild){
         available=next;
         setStatus("Nova versão disponível.");
         await maybeApply();
       }else{
         available=null;
         deferred=false;
         setStatus("O portal está atualizado.");
         document.getElementById("tla-update-prompt")?.setAttribute("hidden","");
       }
       return next;
     }catch{
       setStatus("Não foi possível verificar atualizações.");
       return null;
     }finally{checking=null;}
   })();
   return checking;
 }
 function installAdmin(){
   if(!IS_ADMIN)return;
   const target=document.getElementById("tla-update-header");
   const button=document.getElementById("tla-update-check");
   if(!target||!button||target.querySelector(".tla-update-version"))return;
   const versionDisplay=document.createElement("span");
   versionDisplay.className="tla-update-version";
   versionDisplay.textContent=/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(version)?
     "v"+version:"Versão indisponível";
   target.append(versionDisplay);
   button.addEventListener("click",()=>{
     manualFeedbackUntil=Date.now()+6000;
     deferred=false;
     button.disabled=true;button.setAttribute("aria-busy","true");
     void check(true).finally(()=>{button.disabled=false;button.removeAttribute("aria-busy");});
   });

 }
 function init(){
   installAdmin();
   void check(true);
   // One owner for polling across this page: no accumulated timers on return from background.
   window.setInterval(()=>{if(!document.hidden)void check();},INTERVAL_MS);
   document.addEventListener("visibilitychange",()=>{
     if(!document.hidden){void check(true);if(!deferred)void maybeApply();}
   });
   window.addEventListener("online",()=>void check(true));
   window.addEventListener("focus",()=>{
     if(Date.now()-lastCheckedAt>15000)void check(true);
     else if(!deferred)void maybeApply();
   });
   document.addEventListener("reset",()=>queueMicrotask(()=>{
     if(!deferred)void maybeApply();
   }),true);
   window.TLA_APP_UPDATES=Object.freeze({
     check:()=>check(true),isDirty:unsafe,currentBuild,currentVersion:version
   });
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
 else init();
})();
