/* TLA Events V4.17 — unified, permission-aware notifications.
 * Organizers only query the existing RLS-scoped pending-summary RPC.
 * Durable audit notifications and GitHub monitoring remain Super Admin only.
 * Pending work is not a read receipt and cannot be dismissed as resolved.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const panel=$("v496-notifications-panel");
if(!panel)return;
const list=$("v496-notification-list");
const status=$("v496-notification-status");
const badge=$("v496-notifications-badge");
const quiet=$("v496-notifications-zero");
const markAll=$("v496-mark-all-read");
const refreshButton=$("v496-refresh-notifications");
const more=$("v417-notifications-more");
const historyButton=$("v419-notifications-history");
const clearButton=$("v419-notifications-clear");
const api=()=>window.tlaV4Supabase;
const node=(tag,cls="",value)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(value!==undefined)el.textContent=String(value);
  return el;
};
const icon=name=>window.TLA_V415_ADMIN_DESIGN?.icon?.(name,"tla-ds-icon")||null;
const countText=n=>n===1?"1 nova":n+" novas";
const timestamp=value=>{
  if(!value||Number.isNaN(Date.parse(value)))return "";
  return new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short"})
    .format(new Date(value));
};
let role=null,epoch=0,request=null,actionBusy=false;
let autoNotices=[];
let firstResult=false,pageSize=10,lastData=null,historyOpen=false;
const active=()=>role!==null&&!panel.hidden&&!$("admin-panel")?.hidden&&
  $("admin-role")?.textContent?.trim()===(role==="super"?"Super Administrador":"Administrador");
const isDurable=n=>n.kind==="event_archived"||n.kind==="event_completed"||
  (n.kind==="github_capacity"&&String(n.id||"").startsWith("github:"));
function pendingNotices(rows){
  if(!Array.isArray(rows))throw new Error("Resposta de gestão de eventos inválida.");
  return rows.filter(r=>r&&typeof r.event_id==="string"&&
    (Number(r.pending_count)>0||Number(r.flagged_count)>0)).map(r=>{
    const pending=Math.max(0,Number(r.pending_count)||0);
    const flagged=Math.max(0,Number(r.flagged_count)||0);
    return {
      id:"pending:"+r.event_id,event_id:r.event_id,
      event_name:String(r.event_name||"Evento TLA"),kind:"pending_review",
      pending_count:pending,flagged_count:flagged,read_at:null,created_at:null
    };
  });
}
function externalBackupNotices(){if(role!=="super")return [];const result=[];const alert=window.TLA_BACKUP_REMINDER?.alert();if(alert)result.push({id:"backup:status",kind:"backup_status",title:alert.title,read_at:null,created_at:null});if(!window.TLA_BACKUP_REMINDER?.privateManaged?.()&&window.TLA_BACKUP_REMINDER?.due())result.push({id:"backup:external",kind:"backup_external",read_at:null,created_at:null});const privateAlert=window.TLA_BACKUP_REMINDER?.privateAlert();if(privateAlert)result.push({id:"backup:private-status",kind:"backup_status",title:privateAlert.title,read_at:null,created_at:null});if(window.TLA_BACKUP_REMINDER?.privateDue())result.push({id:"backup:private-external",kind:"backup_external",private_copy:true,read_at:null,created_at:null});return result;}
function display(n){
  if(n.kind==="backup_status")return {title:"Backup · "+n.title,detail:"Consulte a última execução e a última cópia disponível na Central de Backup.",icon:"alert-circle"};
  if(n.kind==="backup_external")return {title:"Guardar backup no Google Drive",detail:n.private_copy?"Confirme a cópia privada semanal na Central de Backup. O lembrete usa o registo centralizado.":"Confirme a cópia externa semanal na Central de Backup. O lembrete é local a este dispositivo.",icon:"database"};
  if(n.kind==="withdrawal_requested")return {title:"Pedido de desistência",detail:n.event_name||"Evento TLA",icon:"clipboard-list"};
  if(n.automation)return {title:n.kind==="full"?"Evento lotado":"Falha na automatização",detail:n.event_name,icon:n.kind==="full"?"users-round":"alert-circle"};
  const title=n.kind==="pending_review"
    ?(n.pending_count>0?n.pending_count+" "+
       (n.pending_count===1?"inscrição por aprovar":"inscrições por aprovar"):
       n.flagged_count+" "+
       (n.flagged_count===1?"inscrição sinalizada":"inscrições sinalizadas"))
    :n.kind==="event_archived"?"Evento arquivado"
    :n.kind==="event_completed"?"Evento concluído"
    :n.kind==="github_capacity"?"Alerta de capacidade GitHub"
    :"Notificação";
  const detail=n.kind==="pending_review"
    ?n.event_name+(n.flagged_count>0?" · "+n.flagged_count+
       (n.flagged_count===1?" sinalizada para revisão":" sinalizadas para revisão"):"")
    :n.kind==="github_capacity"
      ?"Nível: "+(n.level==="critical"?"crítico":
        n.level==="elevated"?"elevado":"atenção")+
        ". Consulte a capacidade GitHub."
      :(n.actor_name||"Administrador")+
        (n.kind==="event_archived"?" arquivou ":" concluiu ")+
        "o evento “"+(n.event_name||"Evento TLA")+"”.";
  return {title,detail,icon:n.kind==="pending_review"?"clock":
    n.kind==="event_archived"?"archive":
    n.kind==="github_capacity"?"github":"check-circle"};
}
function updateButtons(data){
  const unread=Math.max(0,Number(data.unread_count)+autoNotices.length+externalBackupNotices().length||0);
  badge.hidden=unread===0;
  badge.textContent=unread?countText(unread):"";
  badge.setAttribute("aria-label",unread+" notificações ou pendências por ler");
  if(quiet)quiet.hidden=unread>0;
  panel.classList.toggle("v496-has-unread",unread>0);
  const markable=role==="super"&&(data.durable_unread+autoNotices.length)>0;
  const readCount=role==="super"?data.items.filter(n=>isDurable(n)&&Boolean(n.read_at)).length:0;
  if(historyButton){
    historyButton.hidden=readCount===0;
    historyButton.textContent="Histórico ("+readCount+")";
    historyButton.setAttribute("aria-pressed",String(historyOpen));
  }
  if(clearButton){
    clearButton.hidden=readCount===0;
    clearButton.disabled=readCount===0||actionBusy;
  }
  markAll.hidden=!markable;
  markAll.disabled=!markable||actionBusy;
  refreshButton.disabled=Boolean(request)||actionBusy;
}
function empty(hasHistory=false){
  const item=node("div","v417-notifications-empty");
  const symbol=icon("bell-off");
  if(symbol)item.append(symbol);
  const copy=node("div","v417-empty-copy");
  copy.append(node("strong","",hasHistory?"Tudo em dia":"Sem notificações"),
    node("span","",hasHistory?"Não existem notificações por ler.":"Não existem novidades de momento."));
  item.append(copy);
  list.append(item);
}
function row(notice){
  const meta=display(notice);
  const unread=!notice.read_at;
  const item=node("article","v496-notification-item");
  item.classList.toggle("v496-unread",unread);
  item.dataset.notificationId=String(notice.id||"");
  const lead=node("div","v417-notification-leading");
  const symbol=icon(meta.icon);
  if(symbol)lead.append(symbol);
  const body=node("div","v417-notification-body");
  const title=node("strong","v496-notification-title",meta.title);
  if(unread){
    const dot=node("span","v417-unread-dot");
    dot.setAttribute("aria-label","Pendente ou por ler");
    title.prepend(dot);
  }
  body.append(title,node("p","v496-notification-description",meta.detail));
  const when=timestamp(notice.created_at);
  if(when){
    const time=node("time","v496-notification-time",when);
    time.dateTime=notice.created_at;
    body.append(time);
  }else if(notice.kind==="pending_review"){
    body.append(node("span","v417-pending-state","Por resolver"));
  }
  const actions=node("div","v496-notification-actions");
  const navigate=node("button","secondary v417-notification-link",
    notice.kind==="pending_review"?"Rever inscrições":
      notice.kind==="github_capacity"?"Ver capacidade":["backup_external","backup_status"].includes(notice.kind)?"Ver backups":"Ver evento");
  navigate.type="button";
  navigate.addEventListener("click",()=>void navigateTo(notice));
  actions.append(navigate);
  if(notice.automation){const b=node("button","secondary","Marcar como lida");b.type="button";b.onclick=()=>window.TLA_AUTOMATION.readNotice(notice.noticeId).catch(e=>{status.hidden=false;status.textContent=e.message;});actions.append(b);}
  if(role==="super"&&unread&&isDurable(notice)){
    const read=node("button","secondary v496-read-button","Marcar como lida");
    read.type="button";
    read.addEventListener("click",()=>void markRead(notice.id));
    actions.append(read);
  }
  if(notice.kind==="withdrawal_requested"){
    const feature=window.TLA_V576_ADMIN;
    if(feature){
      const detail=node("div","v576-admin");
      detail.append(feature.renderItem(notice,api(),async result=>{
        await feature.resolve(findEvent(notice.event_id),result);
        await refresh();
        status.hidden=false;status.textContent=feature.messageFor(result);
      }));
      body.append(detail);
    }
    if(unread){
      const read=node("button","secondary","Marcar como lida");read.type="button";
      read.addEventListener("click",async()=>{
        read.disabled=true;
        try{
          const {error}=await api().rpc("tla_v576_mark_withdrawal_read",{p_request_id:notice.id});
          if(error)throw error;
          await refresh();
        }catch{status.hidden=false;status.textContent="Não foi possível marcar como lida.";read.disabled=false;}
      });actions.append(read);
    }
  }
  item.append(lead,body,actions);
  return item;
}
function paint(){
  for(const [button,name] of [[refreshButton,"refresh-cw"],[markAll,"check-check"]]){
    if(!button.querySelector(".tla-ds-icon")){
      const svg=icon(name);
      if(svg)button.prepend(svg);
    }
  }
  if(!lastData||!active())return;
  updateButtons(lastData);
  // Read receipts leave the active inbox immediately, but the history remains
  // accessible until Super Admin explicitly clears it on the server.
  const history=role==="super"?lastData.items.filter(n=>isDurable(n)&&Boolean(n.read_at)):[];
  const items=externalBackupNotices().concat(autoNotices,lastData.items.filter(n=>n.kind==="pending_review"||n.kind==="withdrawal_requested"||!n.read_at)
    .concat(historyOpen?history:[]));
  list.replaceChildren();
  if(!items.length){
    if(!lastData.partial)empty(history.length>0);
  }else{
    for(const n of items.slice(0,pageSize))list.append(row(n));
  }
  more.hidden=items.length<=pageSize;
  if(lastData.partial){
    status.hidden=false;
    status.textContent=lastData.partial;
    status.classList.add("v417-notifications-error");
  }else if(items.length>0&&lastData.unread_count===0&&externalBackupNotices().length===0){
    status.hidden=false;
    status.textContent="Tudo em dia";
    status.classList.remove("v417-notifications-error");
  }else{
    status.hidden=true;
    status.textContent="";
    status.classList.remove("v417-notifications-error");
  }
}
window.addEventListener("tla:external-backup-confirmed",()=>{if(active()&&lastData)paint();});
function findEvent(id){
  return [...document.querySelectorAll(
    "#admin-events .event-card[data-event-id],#archive-events .event-card[data-event-id]")]
    .find(el=>el.dataset.eventId===String(id));
}
async function navigateTo(notice){
  if(!active()||actionBusy)return;
  if(notice.automation){await window.TLA_AUTOMATION.manager(notice.event_id,notice.event_name,notice.operation_id);return;}
  if(["backup_external","backup_status"].includes(notice.kind)){if(role!=="super")return;const dest=$("v411-recovery-panel");if(dest&&!dest.hidden){dest.open=true;const target=notice.kind==="backup_external"?document.getElementById(notice.private_copy?"v5716-external":"v5716-public"):null;if(target){target.open=true;target.scrollIntoView({block:"start"});}else dest.scrollIntoView({block:"start"});}return;}
  if(notice.kind==="github_capacity"){
    if(role!=="super")return;
    const dest=$("v416-github-panel");
    if(dest&&!dest.hidden){dest.open=true;dest.scrollIntoView({block:"start"});}
    return;
  }
  // Never rebuild the management list implicitly: forms may contain unsaved edits.
  const card=findEvent(notice.event_id);
  if(!card){
    status.hidden=false;
    status.textContent="O evento não está disponível na sua gestão. Atualize os eventos.";
    return;
  }
  const section=card.closest("#archive-section,#events-section");
  if(section)section.open=true;
  const toggle=card.querySelector(".v481-event-toggle");
  if(toggle?.getAttribute("aria-expanded")==="false"||
    card.dataset.v481Collapsed==="true")toggle?.click();
  if(notice.kind==="pending_review"){
    const people=card.querySelector(".v52-event-people");
    if(people)people.open=true;
    const participants=card.querySelector(".v481-participants-button");
    if(participants?.textContent?.includes("Ver participantes"))participants.click();
    if(notice.pending_count>0){
      const selectPending=()=>{
        const select=card.querySelector(
          '.participant-toolbar select[aria-label="Filtrar por estado"]');
        if(!select)return false;
        select.value="pending";
        select.dispatchEvent(new Event("change",{bubbles:true}));
        return true;
      };
      if(!selectPending()){
        const observer=new MutationObserver(()=>{
          if(selectPending())observer.disconnect();
        });
        observer.observe(card,{subtree:true,childList:true});
        window.setTimeout(()=>observer.disconnect(),10000);
      }
    }
  }
  if(notice.kind==="withdrawal_requested"){const people=card.querySelector(".v52-event-people");if(people)people.open=true;window.TLA_V576_ADMIN?.open(card);}
  card.scrollIntoView({block:"start",behavior:"smooth"});
  toggle?.focus({preventScroll:true});
}
async function refresh(){
  if(!active())return;
  if(request)return request;
  const current=epoch,client=api();
  if(!client){
    status.hidden=false;
    status.classList.add("v417-notifications-error");
    status.textContent="A ligação às notificações não está disponível. Tente novamente.";
    return;
  }
  refreshButton.disabled=true;
  if(!lastData){
    status.hidden=false;
    status.textContent="A carregar notificações...";
  }
  request=(async()=>{
    try{
      // This RPC enforces active account status and per-event can_manage.
      const pendingResponse=await client.rpc("tla_v44_pending_summary");
      if(pendingResponse.error)throw pendingResponse.error;
      const pending=pendingNotices(pendingResponse.data);
      let durable=[],durableUnread=0,partial="",withdrawals=[],withdrawalTotal=0;
      try{
        const {data,error}=await client.rpc("tla_v576_pending_withdrawals");
        if(error||!Array.isArray(data?.items))throw error||new Error("invalid response");
        withdrawals=data.items.map(item=>({...item,kind:"withdrawal_requested"}));
        withdrawalTotal=Number(data.pending_count)||withdrawals.length;
        if(active()&&epoch===current)window.TLA_V576_ADMIN?.updateSummaries(data.summaries);
      }catch{partial="Não foi possível atualizar os pedidos de desistência.";}
      if(role==="super"){
        const stream=await client.rpc("tla_v496_notifications",{p_limit:50});
        if(stream.error)throw stream.error;
        if(!Array.isArray(stream.data?.items))
          throw new Error("Resposta de notificações inválida.");
        durable=stream.data.items.filter(isDurable);
        durableUnread=Math.max(0,Number(stream.data.unread_count)||0);
        // Optional Super Admin integration. No GitHub API calls for organizers.
        try{
          const github=await client.functions.invoke("tla-github-capacity",
            {body:{action:"alerts"}});
          if(github.error||github.data?.success!==true)
            throw github.error||new Error("Monitor GitHub indisponível.");
          const gh=Array.isArray(github.data.items)?github.data.items.filter(isDurable):[];
          durable.push(...gh);
          durableUnread+=Math.max(0,Number(github.data.unread_count)||0);
        }catch{
          partial="Não foi possível atualizar os alertas GitHub. Os restantes dados estão disponíveis.";
        }
      }
      if(!active()||epoch!==current)return;
      durable.sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0));
      // Active work remains first; all other records retain reverse chronology.
      lastData={
        items:[...pending,...withdrawals,...durable],
        unread_count:pending.length+withdrawalTotal+durableUnread,durable_unread:durableUnread,partial
      };
      if(!firstResult){
        firstResult=true;
        if(role==="organizer")panel.open=pending.length+withdrawalTotal>0;
      }
      paint();
    }catch(error){
      if(!active()||epoch!==current)return;
      status.hidden=false;
      status.classList.add("v417-notifications-error");
      status.textContent="Não foi possível atualizar as notificações: "+
        (error?.message||"Falha de ligação.")+" Tente novamente.";
      if(!lastData){list.replaceChildren();more.hidden=true;}
      // Last valid data is retained. Never misrepresent a network error as empty.
    }finally{
      if(epoch===current){
        request=null;
        refreshButton.disabled=false;
      }
    }
  })();
  return request;
}
async function markRead(id=null){
  if(!active()||role!=="super"||actionBusy||request)return;
  if(id!==null&&(!lastData||!lastData.items.some(
    n=>n.id===id&&isDurable(n))))return;
  const client=api();
  if(!client)return;
  actionBusy=true;
  markAll.disabled=true;
  refreshButton.disabled=true;
  let errorMessage="";
  try{
    if(id===null&&autoNotices.length)await window.TLA_AUTOMATION.readNotice(-1);
    if(id!==null&&String(id).startsWith("github:")){
      const result=await client.functions.invoke("tla-github-capacity",
        {body:{action:"mark_read",id}});
      if(result.error||result.data?.success!==true)
        throw result.error||new Error("Alerta GitHub não atualizado.");
    }else{
      const response=await client.rpc("tla_v496_mark_notifications_read",
        {p_notification_id:id});
      if(response.error||response.data?.success!==true)
        throw response.error||new Error("Leitura não confirmada.");
      if(id===null){
        const gh=await client.functions.invoke("tla-github-capacity",
          {body:{action:"mark_read"}});
        if(gh.error||gh.data?.success!==true)
          throw gh.error||new Error("Alertas GitHub não atualizados.");
      }
    }
  }catch(error){
    errorMessage=error?.message||"Não foi possível marcar como lida.";
  }finally{
    actionBusy=false;
    await refresh();
    if(errorMessage&&active()){
      status.hidden=false;
      status.classList.add("v417-notifications-error");
      status.textContent=errorMessage;
    }
  }
}
async function clearRead(){
  if(!active()||role!=="super"||actionBusy||request)return;
  const readCount=lastData?.items.filter(n=>isDurable(n)&&Boolean(n.read_at)).length||0;
  if(!readCount)return;
  if(!window.confirm("Limpar as notificações já lidas? Os eventos e a auditoria serão preservados."))return;
  actionBusy=true;
  clearButton.disabled=true;
  refreshButton.disabled=true;
  try{
    const response=await api().rpc("tla_v419_clear_read_notifications");
    if(response.error||response.data?.success!==true)
      throw response.error||new Error("Limpeza não confirmada.");
    historyOpen=false;
    await refresh();
  }catch(error){
    status.hidden=false;
    status.classList.add("v417-notifications-error");
    status.textContent="Não foi possível limpar as notificações lidas: "+
      (error?.message||"Falha de comunicação.");
  }finally{
    actionBusy=false;
    if(lastData)paint();
  }
}
function show(isSuper){
  epoch++;
  autoNotices=[];
  role=isSuper===true?"super":"organizer";
  panel.hidden=false;
  panel.open=false;
  firstResult=false;
  lastData=null;
  request=null;
  pageSize=10;
  historyOpen=false;
  list.replaceChildren();
  badge.hidden=true;
  if(quiet)quiet.hidden=true;
  markAll.hidden=true;
  if(historyButton)historyButton.hidden=true;
  if(clearButton)clearButton.hidden=true;
  more.hidden=true;
  status.hidden=false;
  status.textContent="A carregar notificações...";
  void refresh();
}
refreshButton.addEventListener("click",()=>void refresh());
markAll.addEventListener("click",()=>void markRead());
more?.addEventListener("click",()=>{
  pageSize+=10;
  paint();
});
historyButton?.addEventListener("click",()=>{
  if(role!=="super")return;
  historyOpen=!historyOpen;
  pageSize=10;
  paint();
});
clearButton?.addEventListener("click",()=>void clearRead());
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden)void refresh();
});
window.addEventListener("online",()=>void refresh());
window.setInterval(()=>{
  if(!document.hidden)void refresh();
},60000);
document.addEventListener("tla:github-capacity-updated",()=>void refresh());
window.TLA_V496_NOTIFICATIONS=Object.freeze({show,refresh,openEvent:navigateTo,automations(rows){autoNotices=rows.map(n=>({...n,automation:true,noticeId:n.id,id:"auto:"+n.id,created_at:n.at}));if(active()&&lastData)paint();}});
if(!$("admin-panel")?.hidden){
  const currentRole=$("admin-role")?.textContent?.trim();
  if(currentRole==="Super Administrador"||currentRole==="Administrador")
    show(currentRole==="Super Administrador");
}
})();