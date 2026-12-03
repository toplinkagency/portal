/* TLA Events V4.7: private waiting-list management for authorized organizers. */
(() => {
  "use strict";
  const list = document.getElementById("admin-events");
  if (!list) return;
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const timeBR = stamp => {
    if (!stamp) return "";
    try {
      return new Intl.DateTimeFormat("pt-BR",{
        timeZone:"America/Sao_Paulo",hour:"2-digit",
        minute:"2-digit",hourCycle:"h23"
      }).format(new Date(stamp))+" BRT";
    } catch { return ""; }
  };
  function mount(card) {
    if (card.dataset.v47Waitlist === "1") return;
    const eventId = card.dataset.eventId;
    if (!eventId) return;
    card.dataset.v47Waitlist = "1";
    const details = el("details",undefined,"v47-waitlist-admin");
    const title = el("summary","Lista de espera · Ver participantes");
    const state = el("p","Aguardando consulta...","v47-waitlist-count");
    state.setAttribute("role","status");
    const entries = el("div",undefined,"v47-waitlist-entries");
    const toolbar = el("div",undefined,"v471-waitlist-tools");
    const csvButton=el("button","Exportar CSV","v471-export-csv");
    const whatsappButton=el("button","Copiar para WhatsApp","v471-whatsapp");
    csvButton.type=whatsappButton.type="button";
    csvButton.disabled=whatsappButton.disabled=true;
    const exportStatus=el("p","","v471-export-status");
    exportStatus.setAttribute("role","status");
    let rowsCache=[];
    const titleText=card.querySelector(":scope > h3")?.textContent?.trim()||"Evento TLA";
    csvButton.addEventListener("click",()=>{
      if(!rowsCache.length)return;
      try{
        const exporter=window.TLA_V471_EXPORT;
        exporter.downloadCsv(exporter.waitlistCsv(rowsCache),"tla-espera-"+titleText);
        exportStatus.textContent="CSV exportado.";
      }catch(error){exportStatus.textContent=error?.message||"Erro ao exportar CSV.";}
    });
    whatsappButton.addEventListener("click",async()=>{
      if(!rowsCache.length)return;
      whatsappButton.disabled=true;
      try{
        const exporter=window.TLA_V471_EXPORT;
        await exporter.copyText(exporter.formatWaitlist(rowsCache,titleText));
        exportStatus.textContent="Fila copiada. Cole o texto no WhatsApp.";
      }catch(error){exportStatus.textContent=error?.message||"Erro ao copiar.";}
      finally{whatsappButton.disabled=false;}
    });
    toolbar.append(csvButton,whatsappButton);
    details.append(title,state,toolbar,exportStatus,entries);
    // Show pending count on the collapsed event card too.
    window.tlaV4Supabase?.rpc("tla_v47_waitlist_settings",{p_event_id:eventId})
      .then(({data,error})=>{
        if(!error&&data)title.textContent=
          "Lista de espera ("+Number(data.waiting_count||0)+") · "+
          (data.enabled?"ATIVA":"DESATIVADA");
      }).catch(()=>{});

    let busy = false;
    async function refresh() {
      if (busy) return;
      const supabase = window.tlaV4Supabase;
      if (!supabase) {state.textContent="Sessão administrativa indisponível.";return;}
      busy = true;
      state.textContent="A carregar lista de espera...";
      try {
        const {data: settings,error: settingsError}=await supabase.rpc(
          "tla_v47_waitlist_settings",{p_event_id:eventId}
        );
        if(settingsError)throw settingsError;
        const {data,error}=await supabase.rpc(
          "tla_v47_list_waitlist",{p_event_id:eventId}
        );
        if(error || !Array.isArray(data))throw error||new Error("Resposta inválida");
        rowsCache=data;
        csvButton.disabled=whatsappButton.disabled=data.length===0;
        title.textContent="Espera · "+data.length+" inscrito(s)";
        state.textContent="Estado: "+(settings.enabled?"ATIVA":"DESATIVADA")+
          " · "+data.length+" pessoa(s) em espera · ordem de chegada";
        entries.replaceChildren();
        if(data.length===0) {
          entries.append(el("p","Ainda não há inscritos na lista de espera."));
          return;
        }
        for(const participant of data) {
          const line=el("article",undefined,"v47-waitlist-entry");
          line.append(el("strong","#"+participant.position+" · "+participant.name));
          const group=participant.preferred_group
            ? "Grupo "+participant.preferred_group+" · "+timeBR(participant.preferred_time)
            : "Sem preferência de grupo";
          line.append(el("p","ID Poppo: "+participant.poppo_id+
            " · Preferência: "+group));
          line.append(el("p","Inscrito: "+new Intl.DateTimeFormat("pt-BR",{
            timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"
          }).format(new Date(participant.created_at))));
          if(participant.flagged)line.append(el("p","⚠️ Inscrição sinalizada para revisão"));
          const remove=el("button","Remover da lista","v47-waitlist-remove");
          remove.type="button";
          remove.addEventListener("click",async()=>{
            const reason=prompt("Motivo da remoção de "+
              participant.name+" (#"+participant.position+") — mínimo 5 caracteres:");
            if(reason===null)return;
            if(reason.trim().length<5||reason.trim().length>500){
              state.textContent="Indique um motivo entre 5 e 500 caracteres.";return;
            }
            if(!confirm("Remover "+participant.name+" da lista de espera?\n"+
              "A posição #"+participant.position+" ficará no histórico e não será reutilizada."))return;
            remove.disabled=true;
            const {data:result,error:removeError}=await supabase.rpc(
              "tla_v47_remove_waitlist",{
                p_waitlist_id:participant.id,p_reason:reason.trim()
              }
            );
            if(removeError||result?.success!==true){
              state.textContent=removeError?.message||"Remoção não confirmada.";
              remove.disabled=false;
            }else {
              busy=false;
              await refresh();
            }
          });
          line.append(remove);
          entries.append(line);
        }
      } catch(error) {
        state.textContent=error?.message||"Não foi possível consultar a lista.";
      } finally {busy=false;}
    }
    details.addEventListener("toggle",()=>{
      if(details.open)refresh();
    });
    const participantsButton=[...card.querySelectorAll("button")]
      .find(button=>button.textContent?.trim()==="Ver participantes");
    if(participantsButton)participantsButton.insertAdjacentElement("beforebegin",details);
    else card.append(details);
  }
  let scheduled=false;
  function paint() {
    scheduled=false;
    for(const card of list.querySelectorAll(".event-card[data-event-id]")) mount(card);
  }
  new MutationObserver(()=>{
    if(!scheduled){scheduled=true;queueMicrotask(paint);}
  }).observe(list,{childList:true});
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden) {
      for(const opened of list.querySelectorAll(".v47-waitlist-admin[open]")){
        opened.dispatchEvent(new Event("toggle"));
      }
    }
  });
  paint();
})();