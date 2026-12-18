/* TLA Events — authorized background synchronization of admin event summaries.
 * Reuses the current session's read, never mutates Supabase, and does not
 * rebuild open event cards, dialogs or unsaved forms without confirmation.
 */
(() => {
 "use strict";
 const $=id=>document.getElementById(id);
 const notice=$("v497-admin-data-notice"),button=$("v497-admin-data-refresh");
 if(!notice||!button)return;
 let session=null,last=null,checking=null,refreshing=null,loading=null,revision=0,changed=false;
 function fingerprint(items){
   if(!Array.isArray(items))return null;
   return JSON.stringify(items.map(e=>[
     e.event_id,e.event_name,e.event_date,e.event_status,
     e.rounds_count,e.registrations_count,e.archived
   ]));
 }
 function active(scope=session){
   return !!scope&&scope===session&&!$("admin-panel")?.hidden&&Boolean($("admin-role")?.textContent?.trim());
 }
 function busy(){
   if(window.TLA_APP_UPDATES?.isDirty())return true;
   if(document.querySelector("dialog[open]"))return true;
   if(document.querySelector(
      '#admin-events .event-card[data-v481-collapsed="false"],'+
      '#archive-events .event-card[data-v481-collapsed="false"]'))return true;
   return !!document.querySelector('#event-form-panel:not([hidden]),#rounds-panel:not([hidden])');
 }
 function stop(){
   session=null;last=null;checking=null;refreshing=null;loading=null;revision++;changed=false;
   notice.hidden=true;button.disabled=false;
 }
 function start(api,load){
   stop();
   if(api&&typeof load==="function")session={api,load};
 }
 function begin(){
   const token={};loading=token;revision++;return token;
 }
 function end(token){if(loading===token)loading=null;}
 function snapshot(items){
   if(!active())return;
   const next=fingerprint(items);
   if(next===null)return;
   revision++;last=next;changed=false;notice.hidden=true;
 }
 function showNotice(label){
   notice.hidden=false;$("v497-admin-data-label").textContent=label;
 }
 async function refreshNow(confirmUnsafe=false,rows){
   const scope=session;
   if(refreshing||loading||!active(scope))return;
   if(!confirmUnsafe&&busy())return;
   if(confirmUnsafe&&busy()&&!confirm(
     "Existem dados em edição ou eventos abertos. Atualizar a gestão poderá recolher os painéis. Pretende continuar?"
   ))return;
   const request={};refreshing=request;button.disabled=true;
   try{
     const result=await scope.load(rows);
     if(!active(scope)||refreshing!==request)return;
     if(result===false||changed)showNotice("Não foi possível confirmar a atualização. Utilize Atualizar gestão.");
     else notice.hidden=true;
   }catch(error){
     if(active(scope)&&refreshing===request)showNotice("Não foi possível atualizar a gestão: "+(error?.message||"Falha de ligação"));
   }finally{
     if(refreshing===request){refreshing=null;button.disabled=false;}
   }
 }
 async function check(){
   const scope=session;
   if(!active(scope)||document.hidden||checking||refreshing||loading)return;
   const ticket=revision,request={};checking=request;
   try{
     const {data,error}=await scope.api.rpc("tla_admin_list_events");
     if(!active(scope)||checking!==request||ticket!==revision||loading||error||!Array.isArray(data))return;
     const next=fingerprint(data);
     if(next!==last){
       changed=true;
       if(!busy())await refreshNow(false,data);
       else showNotice("A lista de eventos foi alterada. Atualize quando terminar a operação atual.");
     }
   }catch{
     // A transient network failure should not replace or clear an open form.
   }finally{if(checking===request)checking=null;}
 }
 button.addEventListener("click",()=>void refreshNow(true));
 window.addEventListener("online",()=>void check());
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void check();});
 window.setInterval(()=>{if(!document.hidden)void check();},60000);
 window.TLA_V497_ADMIN_SYNC=Object.freeze({start,stop,begin,end,snapshot,check});
})();
