/* TLA Events V4.2 — Administração: ações em massa e exclusão protegida.
 * Usa o mesmo cliente Supabase autenticado da V4 e não altera dados
 * sem confirmação explícita do administrador.
 */
(() => {
  "use strict";
  const list = document.getElementById("admin-events");
  if (!list) return;
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (label, action, secondary = false) => {
    const b = el("button",label,secondary ? "secondary" : "");
    b.type = "button";
    b.addEventListener("click",action);
    return b;
  };
  async function rpc(name,params) {
    if (!window.tlaV4Supabase) throw new Error("Sessão administrativa indisponível.");
    const {data,error} = await window.tlaV4Supabase.rpc(name,params);
    if (error) throw new Error(error.message || "Falha na base de dados.");
    if (!data || data.success === false) throw new Error(data?.error || "Operação não confirmada.");
    return data;
  }
  async function query(name,params) {
    if (!window.tlaV4Supabase) throw new Error("Sessão administrativa indisponível.");
    const {data,error} = await window.tlaV4Supabase.rpc(name,params);
    if (error) throw new Error(error.message || "Falha na base de dados.");
    return data;
  }
  function decorate(card) {
    if (card.dataset.v42Installed === "1") return;
    const eventId = card.dataset.eventId;
    if (!eventId) return;
    card.dataset.v42Installed = "1";
    const title = card.querySelector(":scope > h3")?.textContent?.trim() || "Evento";
    const identifier = [...card.querySelectorAll(":scope > p")].find(p=>p.textContent.includes("Identificador:"));
    const slug = identifier?.textContent?.split("Identificador:")[1]?.trim() || "";
    const meta = card.querySelector(":scope > p")?.textContent || "";
    const status = (meta.match(/Estado:\s*([^|]+)/)?.[1] || "").trim();
    const archived = status==="Arquivado";
    const display = el("div",undefined,"tla-v42-management");
    const state = el("p", "Consultando controles do evento...", "tla-v42-state");
    state.setAttribute("role","status");
    display.append(state);
    const buttons = el("div",undefined,"tla-v42-button-grid");
    display.append(buttons);
    const categories = [
      {name:"TLA",value:"tla"},
      {name:"Sponsor",value:"sponsor"},
      {name:"Público",value:"public"}
    ];
    let currentSettings = null;
    async function refresh() {
      buttons.replaceChildren();
      display.querySelectorAll(".v45-manage-summary").forEach(node=>node.remove());
      try {
        currentSettings = await query("tla_v4_get_event_settings",{p_event_id:eventId});
        const isSuperAdmin=$("admin-role")?.textContent?.trim()==="Super Administrador";
        state.textContent =
          "Estado: "+({
            draft:"Rascunho",open:"Aberto",paused:"Pausado",
            closed:"Fechado",completed:"Concluído"
          }[currentSettings.status] || currentSettings.status)+
          " · Inscrições gerais: "+(currentSettings.registration_enabled?"ATIVAS":"DESATIVADAS");

        const queue=await query("tla_v47_waitlist_settings",{p_event_id:eventId});
        const isQueueOpen=queue?.enabled===true;
        state.textContent+=" · Lista de espera: "+
          (isQueueOpen?"ATIVA ("+queue.waiting_count+")":"DESATIVADA");
        let queueToggle=null;
        if(!currentSettings.archived &&
          (currentSettings.status==="open" || isQueueOpen)){
          queueToggle=button(isQueueOpen?"Desativar lista de espera":"Ativar lista de espera",
            async()=>{
              if(!confirm("Tem a certeza que quer "+
                (isQueueOpen?"desativar":"ativar")+" a lista de espera de "+title+
                "?\n\nA lista pode ser aberta mesmo com vagas disponíveis."))return;
              queueToggle.disabled=true;
              try {
                await rpc("tla_v47_set_waitlist_enabled",{
                  p_event_id:eventId,p_enabled:!isQueueOpen
                });
                await refresh();
              }catch(error){state.textContent=error.message;queueToggle.disabled=false;}
            },isQueueOpen);
          queueToggle.classList.add(isQueueOpen?"v45-red":"v45-gold");
        }
        const current = await query("tla_v45_management_summary",{p_event_id:eventId});
        const isEnabled = current.registration_enabled===true;
        if(!currentSettings.archived && ["draft","open","paused"].includes(currentSettings.status)){
          const label=isEnabled?"Desativar inscrições gerais":"Ativar inscrições gerais";
          const toggle=button(label,async()=>{
            if(!confirm("Tem a certeza que quer "+(isEnabled?"desativar":"ativar")+
              " as inscrições gerais?\n\nEvento: "+title))return;
            toggle.disabled=true;
            try{
              await rpc("tla_v4_set_registration_enabled",{
                p_event_id:eventId,p_enabled:!isEnabled
              });
              await refresh();
            }catch(error){state.textContent=error.message;toggle.disabled=false;}
          },isEnabled);
          toggle.classList.add(isEnabled?"v45-red":"v45-gold");
          buttons.append(toggle);
        }

        if(!currentSettings.archived && currentSettings.status==="open"){
          const total=Number(current.groups_total||0);
          const allGroupsOpen=total>0&&Number(current.groups_open)===total;
          const groupLabel=allGroupsOpen?"Fechar todos os grupos":"Abrir todos os grupos";
          const groupToggle=button(groupLabel,async()=>{
            if(!confirm("Tem a certeza que quer "+(allGroupsOpen?"fechar":"abrir")+
              " todos os grupos do evento "+title+"?"))return;
            groupToggle.disabled=true;
            try{
              await rpc("tla_v42_bulk_group_status",{p_event_id:eventId,p_open:!allGroupsOpen});
              await refresh();
            }catch(error){state.textContent=error.message;groupToggle.disabled=false;}
          },allGroupsOpen);
          groupToggle.classList.add(allGroupsOpen?"v45-red":"v45-gold");
          buttons.append(groupToggle);

          for(const category of categories){
            const entry=current.categories?.[category.value]||{open:0,total};
            const allOpen=Number(entry.total)>0&&Number(entry.open)===Number(entry.total);
            const next=!allOpen;
            const label=(next?"Abrir ":"Fechar ")+category.name;
            const toggle=button(label,async()=>{
              if(!confirm("Tem a certeza que quer "+(next?"abrir":"fechar")+
                " as inscrições "+category.name+" em todos os grupos?\n\nEvento: "+title+
                (next?"\nA abertura também ativa as inscrições gerais e os grupos necessários.":"")))return;
              toggle.disabled=true;
              try{
                await rpc("tla_v42_bulk_category",{
                  p_event_id:eventId,p_category:category.value,p_is_open:next
                });
                await refresh();
              }catch(error){state.textContent=error.message;toggle.disabled=false;}
            },!next);
            toggle.classList.add(next?"v45-gold":"v45-red");
            buttons.append(toggle);
          }
          const hint=el("p","Grupos abertos: "+current.groups_open+"/"+total+
            " · TLA "+(current.categories?.tla?.open||0)+"/"+total+
            " · Sponsor "+(current.categories?.sponsor?.open||0)+"/"+total+
            " · Público "+(current.categories?.public?.open||0)+"/"+total);
          hint.className="v45-manage-summary";
          display.append(hint);
        }

        // Event pausing and closing belong in advanced group settings.
        if(!currentSettings.archived &&
           ["open","paused"].includes(currentSettings.status)){
          const transitions=currentSettings.status==="open"
            ? [["paused","Pausar evento"],["closed","Fechar evento"]]
            : [["closed","Fechar evento"]];
          for(const [nextStatus,label] of transitions){
            const action=button(label,async()=>{
              if(!confirm(label+"?\n\nEvento: "+title))return;
              action.disabled=true;
              try{
                await rpc("tla_change_event_status",{
                  p_event_id:eventId,p_new_status:nextStatus
                });
                $("reload-events")?.click();
              }catch(error){state.textContent=error?.message||"Erro ao alterar evento.";
                action.disabled=false;}
            },true);
            if(nextStatus==="closed")action.classList.add("v45-red");
            buttons.append(action);
          }
        }

        // Keep queue toggle immediately adjacent to the destructive action,
        // not at the start of the bulk actions row.
        if (queueToggle) buttons.append(queueToggle);

        if (!currentSettings.archived && currentSettings.status!=="completed" && isSuperAdmin) {
          const del = button("Excluir evento",async () => {
            if (!slug) {
              state.textContent="Não foi possível identificar o evento para exclusão.";
              return;
            }
            const typed=prompt("EXCLUSÃO DEFINITIVA: evento "+title+
              "\n\nSó é possível excluir se não houver nenhuma inscrição, nem mesmo rejeitada."+
              "\n\nDigite exatamente o identificador:\n"+slug);
            if(typed===null) return;
            if(typed!==slug) {
              state.textContent="Identificador incorreto. Exclusão cancelada.";
              return;
            }
            if(!confirm("Última confirmação: excluir DEFINITIVAMENTE o evento "+title+
              "?\n\nEsta ação não pode ser desfeita.")) return;
            del.disabled=true;
            try {
              await rpc("tla_v42_delete_draft_event",{
                p_event_id:eventId,p_confirm_slug:typed
              });
              card.remove();
              state.textContent="Evento excluído.";
              const refreshEvents=$("reload-events");
              refreshEvents?.click();
            } catch(error) {
              state.textContent=error.message;
              del.disabled=false;
            }
          },true);
          del.classList.add("tla-danger");
          buttons.append(del);
        }
      } catch(error) {state.textContent=error.message;}
    }
    const expandable=el("details");
    const summary=el("summary","Definições avançadas · Todos os grupos");
    expandable.append(summary,display);
    // Advanced group controls follow the single top toolbar and public-page link.
    const toolbar=card.querySelector(":scope > .v481-event-toolbar");
    const anchor=toolbar||card.querySelector(":scope > button");
    if (anchor) anchor.insertAdjacentElement("afterend",expandable);
    else card.append(expandable);
    expandable.classList.add("v49-advanced-groups");
    expandable.addEventListener("toggle",()=>{
      if(expandable.open) refresh();
    });
  }
  let scheduled=false;
  function paint() {
    scheduled=false;
    for(const card of list.querySelectorAll(".event-card[data-event-id]")) {
      decorate(card);
    }
  }
  new MutationObserver(()=>{
    if (scheduled) return;
    scheduled=true;
    queueMicrotask(paint);
  }).observe(list,{childList:true});
  paint();
})();