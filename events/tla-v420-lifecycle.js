/* TLA Events V4.20 — Super Admin event lifecycle. No privileged keys in browser.
 * DB RPC validates role and performs transactional deletes/snapshots. Storage
 * objects are removed only via Supabase Storage API, with durable retry jobs.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const api=()=>window.tlaV4Supabase;
const activeSuper=()=>$("admin-role")?.textContent?.trim()==="Super Administrador" &&
 !$("admin-panel")?.hidden;
const busy=new Set();
const node=(tag,cls="",label)=>{
 const n=document.createElement(tag);
 if(cls)n.className=cls;
 if(label!==undefined)n.textContent=label;
 return n;
};
async function rpc(name,args={}){
 const client=api();
 if(!client)throw new Error("Sessão administrativa indisponível.");
 const {data,error}=await client.rpc(name,args);
 if(error||data?.success!==true)throw new Error(error?.message||data?.error||
   "Operação não confirmada.");
 return data;
}
// One batch is limited to 100 paths. A hard upper bound avoids endless loops
// if an upload keeps racing with deletion or Storage becomes inconsistent.
async function cleanup(eventId){
 if(!activeSuper())throw new Error("Sessão de Super Admin obrigatória.");
 for(let attempt=0;attempt<100;attempt++){
  const result=await rpc("tla_v420_pending_cleanup",{p_event_id:eventId});
  if(result.complete)return;
  const paths=Array.isArray(result.files)?result.files:[];
  if(paths.length===0){
   await rpc("tla_v420_finish_cleanup",{p_event_id:eventId});
   return;
  }
  if(!paths.every(path=>typeof path==="string"&&path.startsWith(eventId+"/")))
   throw new Error("A limpeza devolveu um caminho inválido.");
  const {error}=await api().storage.from("tla-event-banners").remove(paths);
  if(error)throw new Error("Storage: "+error.message);
 }
 throw new Error("Limite de limpeza atingido. Retome a operação pelo Arquivo.");
}
function resultNote(message,ok=false){
 const box=$("v420-lifecycle-message");
 if(!box)return;
 box.hidden=false;
 box.textContent=message;
 box.classList.toggle("success",ok);
 box.classList.toggle("v420-error",!ok);
 if(!ok){
  const archive=$("archive-section");
  if(archive&&!archive.hidden)archive.open=true;
 }
}
async function run(id,operation,perform){
 if(!activeSuper())throw new Error("Acesso exclusivo ao Super Admin.");
 if(busy.has(id))throw new Error("Já existe uma operação em curso para este evento.");
 busy.add(id);
 try{return await perform();}
 finally{busy.delete(id);}
}
async function archive(event){
 return run(event.event_id,"archive",async()=>{
  await rpc("tla_v420_archive_event",{p_event_id:event.event_id});
  let cleaned=true;
  try{await cleanup(event.event_id);}
  catch(error){
   cleaned=false;
   resultNote("Evento arquivado e métricas guardadas, mas a limpeza do banner continua pendente: "+
     error.message);
  }
  await window.loadAdminEvents?.();
  if(cleaned)resultNote("Evento validado e arquivado. Banners removidos; métricas preservadas.",true);
  return {success:true,cleanup_complete:cleaned};
 });
}
async function recover(event){
 return run(event.event_id,"recover",async()=>{
  await rpc("tla_v420_unarchive_event",{p_event_id:event.event_id});
  await window.loadAdminEvents?.();
  resultNote("Evento recuperado. O banner eliminado não é restaurado automaticamente.",true);
  return {success:true};
 });
}
async function erase(event){
 if(!activeSuper())return;
 // One confirmation only. The user never has to find or type an event slug.
 const typed=window.prompt(
   "Tem a certeza que quer ELIMINAR DEFINITIVAMENTE o evento “"+
   event.event_name+"”?"+
   "\n\nTodos os grupos, inscrições, estatísticas e banners serão eliminados."+
   "\nEsta ação é irreversível.\n\nEscreva SIM para confirmar:"
 );
 if(typed===null)return;
 if(typed.trim()!=="SIM"){
   resultNote("Eliminação cancelada. Escreva exatamente SIM para confirmar.");
   return;
 }
 try{
  await run(event.event_id,"delete",async()=>{
   const result=await rpc("tla_v420_delete_event",{
    p_event_id:event.event_id,p_confirm_slug:"SIM",
    p_proof:await window.TLASecurity.proof("delete_event",event.event_id,"Eliminar definitivamente "+event.event_name)
   });
   // The DB deletion succeeded. Remove every rendering of the event NOW,
   // before an unrelated Storage failure could leave a stale card on screen.
   document.querySelectorAll(".event-card[data-event-id]").forEach(card=>{
     if(card.dataset.eventId===event.event_id)card.remove();
   });
   let refreshError=null;
   try{await window.loadAdminEvents?.();}
   catch(error){refreshError=error;}
   let storageError=null;
   try{await cleanup(event.event_id);}
   catch(error){storageError=error;}
   if(storageError){
     resultNote("Evento eliminado definitivamente e removido do painel. "+
       "A limpeza dos banners está pendente: "+storageError.message);
     void renderPending();
   }else if(refreshError){
     resultNote("Evento eliminado definitivamente. "+
       "A atualização da lista falhou; use Atualizar para sincronizar.");
   }else{
     resultNote("Evento eliminado definitivamente e removido do painel. "+
       result.registrations_deleted+" inscrições eliminadas.",true);
   }
  });
 }catch(error){resultNote(error.message||"Não foi possível eliminar o evento.");}
}
let pendingBusy=false;
async function renderPending(){
 const wrapper=$("v420-asset-cleanup");
 if(!wrapper)return;
 if(!activeSuper()){
  wrapper.hidden=true;wrapper.replaceChildren();return;
 }
 if(pendingBusy)return;
 pendingBusy=true;
 try{
  const result=await rpc("tla_v420_list_cleanup");
  if(!activeSuper())return;
  const items=Array.isArray(result.items)?result.items:[];
  wrapper.replaceChildren();
  wrapper.hidden=items.length===0;
  if(!items.length)return;
  wrapper.append(node("strong","v420-cleanup-title",
   "Limpeza de ficheiros pendente ("+items.length+")"));
  const text=node("p","muted","As operações de base de dados estão confirmadas. "+
    "Repita a limpeza dos banners para concluir a libertação de espaço.");
  wrapper.append(text);
  for(const entry of items){
   if(typeof entry.event_id!=="string")continue;
   const line=node("div","v420-cleanup-row");
   line.append(node("span","",entry.event_name+" · "+
    (entry.operation==="delete"?"Eliminação":"Arquivo")));
   const retry=node("button","secondary","Retomar limpeza");
   retry.type="button";
   retry.addEventListener("click",async()=>{
    if(busy.has(entry.event_id))return;
    retry.disabled=true;
    retry.textContent="A limpar...";
    try{
     await run(entry.event_id,"cleanup",async()=>cleanup(entry.event_id));
     resultNote("Limpeza de ficheiros concluída.",true);
     await renderPending();
    }catch(error){
     resultNote("Limpeza incompleta: "+error.message);
     retry.disabled=false;retry.textContent="Retomar limpeza";
    }
   });
   line.append(retry);wrapper.append(line);
  }
 }catch(error){
  if(activeSuper()){
   wrapper.hidden=false;
   wrapper.replaceChildren(node("p","v420-error",
     "Não foi possível consultar os ficheiros pendentes: "+error.message));
  }
 }finally{pendingBusy=false;}
}
window.TLA_V420_LIFECYCLE=Object.freeze({archive,recover,erase,renderPending,cleanup});
})();