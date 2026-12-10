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
    const details = el("details",undefined,"v47-waitlist-admin v497-waitlist-admin");
    const title = el("summary","Lista de espera (0)","v481-waitlist-button");
    const activity=el("span","—","v497-wait-activity");
    activity.setAttribute("aria-label","Estado da lista de espera");
    title.append(activity);
    const setCount=count=>{
      title.firstChild.textContent="Lista de espera ("+count+")";
      title.dataset.count=String(count);
      title.setAttribute("aria-label","Lista de espera · "+count+" participante"+(count===1?"":"s")+
        " · "+activity.textContent);
    };
    const setActivity=enabled=>{
      activity.textContent=enabled?"Ativa":"Inativa";
      activity.classList.toggle("v497-active",!!enabled);
    };
    title.dataset.count="0";
    title.setAttribute("aria-label","Lista de espera · sem pessoas em espera");
    const state = el("p","Aguardando consulta...","v47-waitlist-count");
    state.setAttribute("role","status");
    const entries = el("div",undefined,"v47-waitlist-entries");
    const toolbar = el("div",undefined,"v471-waitlist-tools");
    const csvButton=el("button","↓ CSV","secondary v471-export-csv");
    csvButton.setAttribute("aria-label","Exportar lista de espera CSV");
    const whatsappButton=el("button","⧉ WhatsApp","secondary v471-whatsapp");
    whatsappButton.setAttribute("aria-label","Copiar lista de espera para WhatsApp");
    csvButton.type=whatsappButton.type="button";
    csvButton.disabled=whatsappButton.disabled=true;
    const exportStatus=el("p","","v471-export-status");
    exportStatus.setAttribute("role","status");
    let rowsCache=[];
    const filter=el("select");filter.setAttribute("aria-label","Filtrar a lista de espera por patrocinador");filter.hidden=true;
    function applyFilter(){for(const row of entries.children)row.hidden=!!filter.value&&row.dataset.sponsorId!==filter.value;const has=rowsCache.some(r=>!filter.value||r.sponsor_id===filter.value);csvButton.disabled=whatsappButton.disabled=!has;}
    filter.onchange=applyFilter;
    const filteredRows=()=>rowsCache.filter(r=>!filter.value||r.sponsor_id===filter.value);
    const titleText=card.querySelector(":scope > h3")?.textContent?.trim()||"Evento TLA";
    csvButton.addEventListener("click",()=>{
      if(!rowsCache.length)return;
      try{
        const exporter=window.TLA_V471_EXPORT;
        exporter.downloadCsv(exporter.waitlistCsv(filteredRows()),"tla-espera-"+titleText);
        exportStatus.textContent="CSV exportado.";
      }catch(error){exportStatus.textContent=error?.message||"Erro ao exportar CSV.";}
    });
    whatsappButton.addEventListener("click",async()=>{
      if(!rowsCache.length)return;
      whatsappButton.disabled=true;
      try{
        const exporter=window.TLA_V471_EXPORT;
        await exporter.copyText(exporter.formatWaitlist(filteredRows(),titleText));
        exportStatus.textContent="Fila copiada. Cole o texto no WhatsApp.";
      }catch(error){exportStatus.textContent=error?.message||"Erro ao copiar.";}
      finally{whatsappButton.disabled=false;}
    });
    toolbar.append(filter,csvButton,whatsappButton);
    const header=el("div",undefined,"v497-wait-header");
    header.append(state,toolbar);
    details.append(title,header,exportStatus,entries);
    // Show pending count on the collapsed event card too.
    window.tlaV4Supabase?.rpc("tla_v47_waitlist_settings",{p_event_id:eventId})
      .then(({data,error})=>{
        if(!error&&data){
          const count=Number(data.waiting_count||0);
          setActivity(data.enabled===true);
          setCount(count);
        }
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
          "tla_v471_list_waitlist",{p_event_id:eventId}
        );
        if(error || !Array.isArray(data))throw error||new Error("Resposta inválida");
        const {data:destinations,error:slotsError}=await supabase.rpc(
          "tla_v471_admin_available_slots",{p_event_id:eventId}
        );
        if(slotsError || !Array.isArray(destinations))
          throw slotsError||new Error("Não foi possível consultar vagas.");
        rowsCache=data;
        const last=filter.value;const sponsors=new Map(data.filter(r=>r.sponsor_id).map(r=>[r.sponsor_id,r.sponsor_name]));filter.replaceChildren(new Option('Todos os patrocinadores',''));for(const [id,name] of sponsors)filter.add(new Option(name,id));filter.value=sponsors.has(last)?last:'';filter.hidden=sponsors.size===0;
        csvButton.disabled=whatsappButton.disabled=data.length===0;
        setActivity(settings.enabled===true);
        setCount(data.length);
        state.textContent="Prioridade: TLA e Sponsor, depois Público";
        entries.replaceChildren();
        if(data.length===0) {
          entries.append(el("p","Ainda não há inscritos na lista de espera."));
          return;
        }
        for(const participant of data) {
          const line=el("article",undefined,"v47-waitlist-entry v497-wait-entry");
          const categoryNames={tla:"TLA",sponsor:"Sponsor",public:"Público"};
          const header=el("div",undefined,"v497-wait-identity");
          const participantName=el("strong","#"+participant.queue_rank+" · "+participant.name);
          const category=el("span",
            participant.sponsor_name?"Sponsor · "+participant.sponsor_name:categoryNames[participant.declared_category]||"Público",
            "v497-wait-category v497-wait-cat-"+participant.declared_category);
          header.append(participantName,category);
          const created=new Intl.DateTimeFormat("pt-BR",{
            timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"
          }).format(new Date(participant.created_at));
          const info=el("p","ID "+participant.poppo_id+
            " · Ordem original #"+participant.position+" · "+created,"v497-wait-info");
          const preferred=participant.preferred_group
            ? "Grupo "+participant.preferred_group+" · "+timeBR(participant.preferred_time)
            : "Sem preferência de grupo";
          const preference=el("p","Preferência: "+preferred,"v497-wait-preference");
          line.append(header,info,preference);
          window.TLARequirementAdmin?.appendInfo(line,participant.requirement,eventId,supabase);
          if(typeof participant.whatsapp==="string" && /^\+[1-9]\d{6,14}$/.test(participant.whatsapp)){
            const contact=el("a",undefined,"v497-wait-contact");
            contact.title="Contactar "+participant.name+" pelo WhatsApp";
            contact.setAttribute("aria-label",contact.title);
            const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
            svg.setAttribute("viewBox","0 0 24 24");
            svg.setAttribute("width","21");
            svg.setAttribute("height","21");
            svg.setAttribute("aria-hidden","true");
            const path=document.createElementNS(svg.namespaceURI,"path");
            path.setAttribute("d","M20.5 3.6a11.2 11.2 0 0 0-17.6 13.5L1.3 23l6.1-1.6a11.2 11.2 0 0 0 13.1-17.8Zm-8 16.9a9.3 9.3 0 0 1-4.7-1.3l-.3-.2-3.6 1 1-3.5-.3-.4a9.3 9.3 0 1 1 7.9 4.4Zm5.1-6.9c-.3-.1-1.7-.8-1.9-.9-.3-.1-.5-.1-.7.2l-.9 1.1c-.2.2-.3.2-.6.1-1.8-.9-3-1.8-4.2-3.9-.2-.3 0-.4.1-.6l.6-.7c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6L9.5 5.9c-.2-.5-.5-.5-.7-.5h-.6c-.3 0-.6.1-.8.4-.8.8-1.2 1.7-1 2.9.4 2.2 2.5 4.8 4.5 6.2 2.4 1.6 4.7 2.5 6.2 1.5.6-.4 1-1.4 1-2.1 0-.4-.2-.5-.5-.7Z");
            svg.append(path);contact.append(svg);
            contact.href="https://wa.me/"+participant.whatsapp.slice(1);
            contact.target="_blank";contact.rel="noopener noreferrer";
            header.insertBefore(contact,category);
          }
          if(participant.flagged){
            const flag=el("p","⚠️ Inscrição sinalizada para revisão","v497-wait-flag");
            line.append(flag);
          }
          const slotOptions=destinations.filter(slot=>Number(slot.available)>0);
          const assign=el("button","Atribuir vaga","v471-assign-button");
          assign.type="button";assign.disabled=true;
          const destination=el("select");
          destination.required=true;
          destination.setAttribute("aria-label","Vaga de destino de "+participant.name);
          destination.add(new Option("Selecionar vaga",""));
          for(const slot of slotOptions){
            const count=Number(slot.available);
            destination.add(new Option(
              "Grupo "+slot.round_number+" · "+timeBR(slot.start_time)+
              " · "+window.TLASponsors.label(slot)+
              " · "+count+" "+(count===1?"vaga":"vagas"),
              JSON.stringify([slot.round_id,slot.category,slot.sponsor_id||null])
            ));
          }
          if(!slotOptions.length){
            destination.options[0].textContent="Sem vagas disponíveis";
            destination.disabled=true;
          }
          destination.value="";
          let pending=false;
          const actions=el("div",undefined,"v497-wait-actions");
          const remove=el("button","🗑","secondary v47-waitlist-remove v497-wait-remove");
          remove.type="button";
          remove.title="Remover da lista";
          remove.setAttribute("aria-label","Remover "+participant.name+" da lista de espera");
          const changeBusy=value=>{
            pending=value;
            destination.disabled=value||!slotOptions.length;
            assign.disabled=value||!destination.value;
            remove.disabled=value;
            actions.classList.toggle("v497-pending",value);
          };
          destination.addEventListener("change",()=>{if(!pending)assign.disabled=!destination.value;});
          assign.addEventListener("click",async()=>{
            if(pending||!destination.value)return;
            let selected;
            try{selected=JSON.parse(destination.value);}catch{return;}
            const slot=slotOptions.find(s=>s.round_id===selected[0]&&s.category===selected[1]&&(s.sponsor_id||null)===selected[2]);
            if(!slot)return;
            if(!await window.tlaConfirmWaitlist("Atribuir a vaga de "+window.TLASponsors.label(slot)+" do grupo "+slot.round_number+" a "+participant.name+" (ID "+participant.poppo_id+")? Categoria declarada: "+(participant.sponsor_name||categoryNames[participant.declared_category])+".",assign))return;
            changeBusy(true);
            state.textContent="A atribuir vaga...";
            try{
              const {data:result,error:promotionError}=await (window.TLARequirementAdmin?.rpc || ((c,n,a)=>c.rpc(n,a)))(supabase,
                (slot.sponsor_id||participant.sponsor_id)?"tla_sponsor_promote_waitlist":"tla_v471_admin_promote_waitlist",{
                  ...((slot.sponsor_id||participant.sponsor_id)?{p_sponsor_id:slot.sponsor_id||null,p_change_sponsor:(slot.sponsor_id||null)!==(participant.sponsor_id||null)}:{}),
                  p_waitlist_id:participant.id,p_round_id:slot.round_id,
                  p_category:slot.category,p_reason:"Atribuição confirmada pelo administrador."
                }
              );
              if(promotionError||result?.success!==true)throw promotionError||
                new Error("A atribuição não foi confirmada.");
              card.dispatchEvent(new CustomEvent("tla-v471-participants-updated"));
              busy=false;
              await refresh();
            }catch(error){
              state.textContent=error?.message||"Falha ao atribuir a vaga.";
              changeBusy(false);
            }
          });
          remove.addEventListener("click",async()=>{
            if(pending)return;
            if(!await window.tlaConfirmWaitlist("Remover "+participant.name+" (ID "+participant.poppo_id+") da lista de espera?",remove))return;
            changeBusy(true);
            state.textContent="A remover participante da lista...";
            try{
              const {data:result,error:removeError}=await supabase.rpc(
                "tla_v47_remove_waitlist",{
                  p_waitlist_id:participant.id,p_reason:"Remoção confirmada pelo administrador."
                }
              );
              if(removeError||result?.success!==true)throw removeError||
                new Error("Remoção não confirmada.");
              busy=false;
              await refresh();
            }catch(error){
              state.textContent=error?.message||"Remoção não confirmada.";
              changeBusy(false);
            }
          });
          actions.append(destination,assign,remove);
          line.append(actions);
          line.dataset.sponsorId=participant.sponsor_id||'';
          entries.append(line);
        }
        applyFilter();
      } catch(error) {
        state.textContent=error?.message||"Não foi possível consultar a lista.";
      } finally {busy=false;}
    }
    card.addEventListener("tla:withdrawal-resolved",()=>void refresh());
    details.addEventListener("toggle",()=>{
      if(details.open)refresh();
    });
    const participantsButton=card.querySelector(".v481-participants-button");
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
