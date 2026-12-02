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
    const header = el("h4","Gestão rápida · Todos os grupos");
    const state = el("p", "Consultando controles do evento...", "tla-v42-state");
    state.setAttribute("role","status");
    display.append(header,state);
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
      try {
        currentSettings = await query("tla_v4_get_event_settings",{p_event_id:eventId});
        const isSuperAdmin=$("admin-role")?.textContent?.trim()==="Super Administrador";
        state.textContent =
          "Estado: "+({
            draft:"Rascunho",open:"Aberto",paused:"Pausado",
            closed:"Fechado",completed:"Concluído"
          }[currentSettings.status] || currentSettings.status)+
          " · Inscrições gerais: "+(currentSettings.registration_enabled?"ATIVAS":"DESATIVADAS");

        if (!currentSettings.archived && ["draft","open","paused"].includes(currentSettings.status)) {
          const enable = !currentSettings.registration_enabled;
          buttons.append(button(enable ? "Ativar inscrições gerais" : "Desativar inscrições gerais",async () => {
            if (!confirm((enable?"Ativar":"Desativar")+
              " inscrições gerais no evento "+title+"?")) return;
            try {
              await rpc("tla_v4_set_registration_enabled",{
                p_event_id:eventId,p_enabled:enable
              });
              await refresh();
            } catch(error) {state.textContent=error.message;}
          },!enable));
        }

        if (!currentSettings.archived && currentSettings.status==="open") {
          for (const [open,desc] of [[true,"Abrir todos os grupos"],[false,"Fechar todos os grupos"]]) {
            buttons.append(button(desc,async () => {
              if(!confirm(desc+" do evento "+title+"?")) return;
              try {
                const result=await rpc("tla_v42_bulk_group_status",{p_event_id:eventId,p_open:open});
                state.textContent=result.groups_changed+" grupos atualizados. Atualize a visualização dos grupos se estiver aberta.";
              } catch(error) {state.textContent=error.message;}
            },!open));
          }
          for (const category of categories) {
            for (const isOpen of [true,false]) {
              const action=(isOpen?"Abrir":"Fechar")+" "+category.name+" · Todos os grupos";
              buttons.append(button(action,async () => {
                if(!confirm(action+"?\n\nEvento: "+title+
                  (isOpen?"\nAo abrir, os grupos serão abertos e as inscrições gerais serão ativadas, caso ainda estejam desativadas.":""))) return;
                try {
                  const result=await rpc("tla_v42_bulk_category",{
                    p_event_id:eventId,p_category:category.value,p_is_open:isOpen
                  });
                  state.textContent=category.name+": "+
                    result.categories_changed+" grupo(s) atualizado(s).";
                  await refresh();
                } catch(error) {state.textContent=error.message;}
              },!isOpen));
            }
          }
        }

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
    const summary=el("summary","Ações em massa, inscrições e exclusão");
    expandable.append(summary,display);
    // Keep quick tools close to the title; full event controls remain under "Gerir evento".
    const anchor=card.querySelector(":scope > button");
    if (anchor) anchor.insertAdjacentElement("afterend",expandable);
    else card.append(expandable);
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