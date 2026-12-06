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
 const currentBuild=build.startsWith("__TLA_")?"":build;
 const IS_ADMIN=document.body.classList.contains("admin-page");
 const INTERVAL_MS=300000;
 const lastGuardKey="tla-update-last-reload-v2";
 const deploymentProofTTL=30000;
 let verified=null;
 let lastCheckedAt=0;
 let checking=null;
 let available=null;
 let prompted=false;
 let deferred=false;
 let refreshing=false;
 const dirtyForms=new WeakSet();
 const submittingForms=new WeakSet();
 let status="A aplicação está atualizada.";
 function visible(form){
   if(!form||!form.isConnected)return false;
   if(form.closest('[hidden],dialog:not([open])'))return false;
   return form.getClientRects().length>0;
 }
 function unsafe(){
   if(document.querySelector("dialog[open]"))return true;
   if(document.activeElement?.matches("input,textarea,select,[contenteditable=true]"))return true;
   return [...document.forms].some(form=>
     visible(form)&&(dirtyForms.has(form)||submittingForms.has(form)));
 }
 document.addEventListener("input",event=>{
   const form=event.target?.closest("form");
   if(form)dirtyForms.add(form);
 },true);
 document.addEventListener("change",event=>{
   const form=event.target?.closest("form");
   if(form)dirtyForms.add(form);
 },true);
 document.addEventListener("submit",event=>{
   const form=event.target?.closest("form");
   if(form)submittingForms.add(form);
 },true);
 document.addEventListener("reset",event=>{
   const form=event.target?.closest("form");
   if(form){dirtyForms.delete(form);submittingForms.delete(form);}
 },true);
 function setStatus(value){
   status=value;
   const node=document.getElementById("tla-update-status");
   if(node)node.textContent=value;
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
   if(verified?.id===next.buildId&&Date.now()-verified.when<deploymentProofTTL)
     return true;
   const pageFile=location.pathname.endsWith("/")?"index.html":
     (location.pathname.split("/").pop()||"index.html");
   const url=new URL("./"+pageFile,location.href);
   url.searchParams.set("tla_html_probe",next.buildId);
   url.searchParams.set("at",Date.now().toString(36));
   const response=await fetch(url.href,{cache:"no-store",redirect:"follow",
     headers:{"Accept":"text/html"}});
   if(!response.ok)throw Error("Nova página ainda não disponível");
   const html=await response.text();
   const match=html.match(/<meta\s+name=["']tla-build-id["']\s+content=["']([^"']+)/i);
   if(match?.[1]!==next.buildId)return false;
   verified={id:next.buildId,when:Date.now()};
   return true;
 }
 function navigate(next,force=false){
   if(refreshing)return;
   if(!force&&unsafe()){showPrompt();return;}
   if(guardMatches(next.buildId)&&!force){
     setStatus("Nova versão disponível. O navegador ainda pode estar a atualizar os recursos.");
     showPrompt();return;
   }
   refreshing=true;
   setStatus("A atualizar...");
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
     label.textContent="Nova versão do TLA Events disponível.";
     const actions=document.createElement("div");
     const apply=document.createElement("button");
     apply.type="button";apply.textContent="Atualizar agora";
     apply.addEventListener("click",async()=>{
       if(unsafe()&&!confirm("Existem alterações não guardadas ou uma operação em curso. "+
         "Quer atualizar mesmo assim? Os dados introduzidos podem perder-se."))return;
       if(!available)return;
       apply.disabled=true;
       try{
         if(!await verifyHtml(available)){
           setStatus("A publicação ainda está a concluir. Volte a verificar a atualização.");
           return;
         }
         deferred=false;
         navigate(available,true);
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
   if(guardMatches(available.buildId)){showPrompt();return;}
   try{
     if(!await verifyHtml(available)){
       setStatus("Nova versão detetada. A aguardar publicação completa.");
       return;
     }
   }catch{
     setStatus("Nova versão detetada. A verificar disponibilidade da página.");
     return;
   }
   if(!available||unsafe()||deferred)return;
   navigate(available);
 }
 async function check(force=false){
   if(checking)return checking;
   if(!force&&document.hidden)return null;
   setStatus("A verificar atualizações...");
   checking=(async()=>{
     try{
       const nonce=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
       const response=await fetch("./version.json?b="+nonce,{
         method:"GET",cache:"no-store",
         headers:{"Accept":"application/json"}
       });
       if(!response.ok)throw Error("Ficheiro de versão indisponível");
       lastCheckedAt=Date.now();
       const next=await response.json();
       if(!next||typeof next.buildId!=="string"||
          typeof next.appVersion!=="string"||
          !/^[a-zA-Z0-9._-]+$/.test(next.buildId)){
         throw Error("Manifesto de versão inválido");
       }
       if(next.buildId!==currentBuild){
         available=next;
         setStatus("Nova versão disponível.");
         await maybeApply();
       }else{
         available=null;
         deferred=false;
         setStatus("A aplicação está atualizada.");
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
   const target=document.getElementById("v47-account-tools");
   if(!target||target.querySelector("#tla-update-check"))return;
   const box=document.createElement("div");
   box.className="tla-update-profile";
   const detail=document.createElement("p");
   const buildShort=build.split("-")[0];
   detail.textContent="Versão "+version+" · build "+buildShort;
   const state=document.createElement("p");
   state.id="tla-update-status";
   state.textContent=status;
   state.setAttribute("role","status");
   const button=document.createElement("button");
   button.id="tla-update-check";
   button.type="button";button.className="secondary";
   button.textContent="Verificar atualizações";
   button.addEventListener("click",()=>{
     deferred=false;void check(true);
   });
   box.append(detail,state,button);
   target.append(box);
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
