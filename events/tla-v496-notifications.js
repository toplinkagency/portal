/* TLA Events V4.9.6 — Organizer lifecycle notifications, Super Admin only.
 * Information comes exclusively from the audited, server-side notification stream.
 * No table access or service keys in the browser.
 */
(() => {
 "use strict";
 const byId=id=>document.getElementById(id);
 const panel=byId("v496-notifications-panel");
 if(!panel)return;
 const list=byId("v496-notification-list");
 const status=byId("v496-notification-status");
 const badge=byId("v496-notifications-badge");
 const markAll=byId("v496-mark-all-read");
 const refreshButton=byId("v496-refresh-notifications");
 let request=null;
 let action=false;
 let lastUnread=-1;
 const active=()=>!byId("admin-panel")?.hidden &&
  byId("admin-role")?.textContent?.trim()==="Super Administrador" &&
  !panel.hidden;
 const client=()=>window.tlaV4Supabase;
 const node=(tag,cls,content)=>{
   const n=document.createElement(tag);
   if(cls)n.className=cls;
   if(content!==undefined)n.textContent=content;
   return n;
 };
 const timestamp=value=>{
   try{
     return new Intl.DateTimeFormat("pt-PT",{
       dateStyle:"short",timeStyle:"short"
     }).format(new Date(value));
   }catch{return "Data indisponível";}
 };
 function paint(data){
   const notifications=Array.isArray(data?.items)?data.items:[];
   const unread=Number.isSafeInteger(Number(data?.unread_count))
     ?Math.max(0,Number(data.unread_count)):0;
   badge.hidden=unread===0;
   badge.textContent=unread>99?"99+":String(unread);
   badge.setAttribute("aria-label",unread+" notificações por ler");
   panel.classList.toggle("v496-has-unread",unread>0);
   markAll.disabled=!unread||action;
   if(unread!==lastUnread){
     status.textContent=unread
       ?unread+" notificação"+(unread===1?" por ler.":"ões por ler.")
       :"Todas as notificações estão lidas.";
   }
   lastUnread=unread;
   list.replaceChildren();
   if(!notifications.length){
     const empty=node("p","v496-empty","Sem notificações pendentes.");
     list.append(empty);
     return;
   }
   for(const notice of notifications){
     if(!notice||typeof notice.id!=="string")continue;
     const unreadItem=!notice.read_at;
     const item=node("article","v496-notification-item");
     item.classList.toggle("v496-unread",unreadItem);
     item.dataset.notificationId=notice.id;
     const header=node("div","v496-notification-header");
     const isGithub=notice.kind==="github_capacity";
     const kind=isGithub?(notice.title||"GitHub — Alerta de capacidade"):
       notice.kind==="event_archived"?"Evento arquivado":"Evento concluído";
     const label=node("strong","v496-notification-title",kind);
     const mark=window.TLA_V415_ADMIN_DESIGN?.icon?.(
       isGithub?"alert-circle":notice.kind==="event_archived"?"archive":"check-circle"
     );
     if(mark)label.prepend(mark);
     const when=node("time","v496-notification-time",timestamp(notice.created_at));
     if(notice.created_at)when.dateTime=notice.created_at;
     header.append(label,when);
     const description=node("p","v496-notification-description",
       isGithub?("Nível: "+(notice.level==="critical"?"crítico":
          notice.level==="elevated"?"elevado":"atenção")+
          ". Consulte Capacidade GitHub para ver os indicadores atuais."):
       (notice.actor_name||"Administrador")+
       (notice.kind==="event_archived"?" arquivou ":" concluiu ")+
       "o evento “"+(notice.event_name||"Evento TLA")+"”.");
     const actions=node("div","v496-notification-actions");
     const locate=node("button","secondary",isGithub?"Ver capacidade":"Ver evento");
     locate.type="button";
     locate.addEventListener("click",async()=>{
       await markRead(notice.id);
       if(isGithub){
         const destination=byId("v416-github-panel");
         if(destination){destination.open=true;destination.scrollIntoView({block:"start"});}
         return;
       }
       const cards=[...document.querySelectorAll(
         "#admin-events .event-card,#archive-events .event-card")];
       const card=cards.find(candidate=>candidate.dataset.eventId===notice.event_id);
       if(!card){
         status.textContent="Evento não encontrado nesta lista. Atualize os eventos.";
         return;
       }
       const section=card.closest("#archive-section,#events-section");
       if(section)section.open=true;
       const toggle=card.querySelector(".v481-event-toggle");
       if(toggle?.getAttribute("aria-expanded")==="false")toggle.click();
       card.scrollIntoView({block:"start",behavior:"smooth"});
       toggle?.focus({preventScroll:true});
     });
     actions.append(locate);
     if(unreadItem){
       const read=node("button","secondary v496-read-button","Marcar como lida");
       read.type="button";
       read.addEventListener("click",()=>markRead(notice.id));
       actions.append(read);
     }
     item.append(header,description,actions);
     list.append(item);
   }
 }
 async function refresh(){
   if(!active())return;
   if(request)return request;
   const api=client();
   if(!api)return;
   refreshButton.disabled=true;
   request=(async()=>{
     try{
       const {data,error}=await api.rpc("tla_v496_notifications",{p_limit:40});
       if(error)throw new Error(error.message);
       if(!active())return;
       // Merge independent, server-authorized Super Admin GitHub alerts.
       // Failure of the optional monitor must never block event notifications.
       let github={items:[],unread_count:0};
       try{
         const result=await api.functions.invoke("tla-github-capacity",{body:{action:"alerts"}});
         if(!result.error&&result.data?.success===true)github=result.data;
       }catch{ /* unavailable GitHub monitor: event feed remains usable */ }
       const items=[...(Array.isArray(data?.items)?data.items:[]),
         ...(Array.isArray(github.items)?github.items:[])];
       items.sort((a,b)=>Date.parse(b.created_at||"")-Date.parse(a.created_at||""));
       paint({items,unread_count:Number(data?.unread_count||0)+Number(github.unread_count||0)});
     }catch(error){
       if(active())status.textContent="Não foi possível consultar notificações: "+
         (error?.message||"Falha de ligação.");
     }finally{
       refreshButton.disabled=false;
       request=null;
     }
   })();
   return request;
 }
 async function markRead(id=null){
   if(!active()||action)return;
   const api=client();
   if(!api)return;
   action=true;
   markAll.disabled=true;
   try{
     if(id&&String(id).startsWith("github:")){
       const {data,error}=await api.functions.invoke("tla-github-capacity",
         {body:{action:"mark_read",id}});
       if(error||data?.success!==true)throw new Error(error?.message||"Alerta não atualizado.");
     }else{
       const {data,error}=await api.rpc("tla_v496_mark_notifications_read",
         {p_notification_id:id});
       if(error||data?.success!==true)throw new Error(error?.message||"Alteração não confirmada.");
       if(id===null){
         const gh=await api.functions.invoke("tla-github-capacity",
           {body:{action:"mark_read"}});
         if(gh.error||gh.data?.success!==true)
           throw new Error("Os alertas GitHub não foram atualizados.");
       }
     }
     await refresh();
   }catch(error){
     status.textContent="Não foi possível marcar como lida: "+
       (error?.message||"Erro.");
   }finally{
     action=false;
     if(active())await refresh();
   }
 }
 function show(isSuper){
   panel.hidden=!isSuper;
   panel.open=false;
   if(isSuper){
     void refresh();
   }else{
     list.replaceChildren();
     badge.hidden=true;
     lastUnread=-1;
   }
 }
 refreshButton.addEventListener("click",()=>refresh());
 markAll.addEventListener("click",()=>markRead());
 document.addEventListener("visibilitychange",()=>{
   if(!document.hidden)void refresh();
 });
 window.addEventListener("online",()=>refresh());
 window.setInterval(()=>{
   if(!document.hidden)void refresh();
 },60000);
 document.addEventListener("tla:github-capacity-updated",()=>void refresh());
 window.TLA_V496_NOTIFICATIONS=Object.freeze({show,refresh});
 if(active())void refresh();
})();