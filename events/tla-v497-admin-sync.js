/* TLA Events V4.9.7 — safe background synchronization of admin event summaries.
 * Uses only the existing authorized event-list RPC; never mutates Supabase.
 * Refuses to rebuild open event cards, dialogs or unsaved forms.
 */
(() => {
 "use strict";
 const $=id=>document.getElementById(id);
 const client=()=>window.tlaV4Supabase;
 const notice=$("v497-admin-data-notice");
 const button=$("v497-admin-data-refresh");
 if(!notice||!button)return;
 let last=null;
 let checking=null;
 let refreshBusy=false;
 let changed=false;
 function fingerprint(items){
   if(!Array.isArray(items))return null;
   return JSON.stringify(items.map(e=>[
     e.event_id,e.event_name,e.event_date,e.event_status,
     e.rounds_count,e.registrations_count,e.archived
   ]));
 }
 function active(){
   return !$("admin-panel")?.hidden&&Boolean($("admin-role")?.textContent?.trim());
 }
 function busy(){
   if(window.TLA_APP_UPDATES?.isDirty())return true;
   if(document.querySelector("dialog[open]"))return true;
   if(document.querySelector(
      '#admin-events .event-card[data-v481-collapsed="false"],'+
      '#archive-events .event-card[data-v481-collapsed="false"]'))return true;
   if(document.querySelector(
      '#event-form-panel:not([hidden]),#rounds-panel:not([hidden])'))return true;
   return false;
 }
 function snapshot(items){
   const next=fingerprint(items);
   if(next===null)return;
   last=next;
   changed=false;
   notice.hidden=true;
 }
 async function refreshNow(confirmUnsafe=false){
   if(refreshBusy||!active())return;
   if(!confirmUnsafe&&busy())return;
   if(confirmUnsafe&&busy()&&!confirm(
     "Existem dados em edição ou eventos abertos. Atualizar a gestão poderá recolher os painéis. Pretende continuar?"
   ))return;
   refreshBusy=true;
   button.disabled=true;
   try{
     if(typeof window.loadAdminEvents!=="function")return;
     await window.loadAdminEvents();
     if(changed){
       notice.hidden=false;
       $("v497-admin-data-label").textContent=
         "Não foi possível confirmar a atualização. Utilize Atualizar gestão.";
     }else notice.hidden=true;
   }catch(error){
     notice.hidden=false;
     $("v497-admin-data-label").textContent=
       "Não foi possível atualizar a gestão: "+(error?.message||"Falha de ligação");
   }finally{
     refreshBusy=false;button.disabled=false;
   }
 }
 async function check(){
   if(!active()||document.hidden||checking||refreshBusy)return;
   const api=client();
   if(!api)return;
   checking=(async()=>{
     try{
       const {data,error}=await api.rpc("tla_admin_list_events");
       if(error||!Array.isArray(data))return;
       const next=fingerprint(data);
       if(last===null){last=next;return;}
       if(next!==last){
         changed=true;
         if(!busy()){
           await refreshNow();
         }else{
           notice.hidden=false;
           $("v497-admin-data-label").textContent=
             "A lista de eventos foi alterada. Atualize quando terminar a operação atual.";
         }
       }
     }catch{
       // A transient network failure should not replace or clear an open form.
     }finally{checking=null;}
   })();
   return checking;
 }
 button.addEventListener("click",()=>void refreshNow(true));
 window.addEventListener("online",()=>void check());
 document.addEventListener("visibilitychange",()=>{
   if(!document.hidden)void check();
 });
 window.setInterval(()=>{if(!document.hidden)void check();},60000);
 window.TLA_V497_ADMIN_SYNC=Object.freeze({snapshot,check});
})();
