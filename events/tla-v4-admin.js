/* TLA Events V4 — event management extension.
 * Uses the authenticated Supabase client from admin.html.
 * No global deployment side effects; every operation requires a user action.
 */
(() => {
  "use strict";
  const lists = ["admin-events","archive-events"].map(id=>document.getElementById(id)).filter(Boolean);
  if (!lists.length) return;
  const supabase = () => window.tlaV4Supabase;
  const el = (tag, text, cls = "") => {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (text, handler, secondary = false) => {
    const node = el("button", text, secondary ? "secondary" : "");
    node.type = "button";
    node.addEventListener("click", handler);
    return node;
  };
  const field = (label, value, multiline) => {
    const wrap = el("label");
    wrap.style.cssText = "display:grid;gap:7px;margin:6px 0;";
    wrap.append(el("span", label));
    const input = document.createElement(multiline ? "textarea" : "input");
    input.value = value || "";
    input.maxLength = multiline ? 8000 : 500;
    input.style.width = "100%";
    wrap.append(input);
    return { wrap, input };
  };
  async function rpc(name, params) {
    const client = supabase();
    if (!client) throw new Error("Sessão administrativa indisponível.");
    if (name==="tla_v481_update_event_details" || name==="tla_v45_update_event") await window.TLA_AUTOMATION?.beforeManual(params.p_event_id);
    const { data, error } = await client.rpc(name, params);
    if (error) throw new Error(error.message || "Falha na base de dados.");
    if (data?.success === false) throw new Error(data.error || "A operação não foi confirmada.");
    return data;
  }
  async function mount(card) {
    if (card.dataset.v4Mounted === "1") return;
    const eventId = card.dataset.eventId;
    if (!eventId) return;
    card.dataset.v4Mounted = "1";
    const details = el("details");
    details.className="v52-event-audit";
    details.append(el("summary", "Configuração · Auditoria avançada"));
    const area = el("div");
    area.style.cssText = "display:grid;gap:14px;padding-top:14px;";
    details.append(area);
    window.TLAEventManagement?.section(details,"shield-check","Configuração · Auditoria avançada");
    card.insertBefore(details,card.querySelector(":scope > .v420-lifecycle-actions"));
    details.addEventListener("toggle", () => { if (details.open) render(); });

    async function render() {
      area.replaceChildren();
      const info = el("p", "A carregar configuração...");
      info.setAttribute("role", "status");
      area.append(info);
      let config;
      try {
        config = await rpc("tla_v4_get_event_settings", { p_event_id: eventId });
      } catch (e) {
        info.textContent = e.message;
        return;
      }
      info.textContent = "Inscrições gerais: " +
        (config.registration_enabled ? "ATIVAS" : "DESATIVADAS") +
        ". Consulte as Definições avançadas para abrir ou fechar grupos e categorias.";

      if (document.getElementById("admin-role")?.textContent === "Super Administrador") {
        area.append(el("p","Identificador URL: "+config.slug,"v45-super-slug"));
      }

      if (!config.archived && config.status !== "completed") {
        const edit = el("details");
        edit.append(el("summary", "Editar dados do evento"));
        const form = el("form");
        form.style.cssText = "display:grid;gap:12px;margin:12px 0;";
        const isSuperAdmin=document.getElementById("admin-role")?.textContent?.trim()==="Super Administrador";
        if(isSuperAdmin){
          const date=field("Data do evento",config.event_date,false);
          date.input.type="date";
          date.input.required=true;
          date.input.id="v481-event-date-"+eventId;
          form.append(date.wrap);
          form.dataset.v481DateField=date.input.id;
          const note=el("p","Se alterar a data, os horários dos grupos serão deslocados para o novo dia, mantendo a hora de Brasília. Participantes ativos poderão ser afetados.","muted");
          form.append(note);
        }
        const fields = [
          ["Nome do evento", "p_name", config.name, false],
          ["Descrição", "p_description", config.description, true],
          ["Organizador / Host", "p_host_name", config.host_name, false],
          ["Poppo ID do Host", "p_host_poppo_id", config.host_poppo_id, false],
          ["Premiação", "p_prize_description", config.prize_description, true],
          ["Patrocinadores", "p_sponsors", config.sponsors, true],
          ["Regras", "p_rules", config.rules, true],
          ["Link WhatsApp", "p_whatsapp_url", config.whatsapp_url, false]
        ];
        const inputs = {};
        for (const [label, key, value, multi] of fields) {
          const f = field(label, value, multi);
          inputs[key] = f.input;
          if (key === "p_name") f.input.required = true;
          form.append(f.wrap);
        }
        // Taxa meramente informativa, aplicável apenas à categoria Público.
        const feeWrap = el("label");
        feeWrap.style.cssText="display:grid;gap:7px;margin:6px 0;";
        feeWrap.append(el("span","Taxa de inscrição · Público"));
        const feeSelect=document.createElement("select");
        feeSelect.className="v45-fee-select";
        const fees=[["","Desativada — sem taxa de inscrição"],["10000","10k"],["15000","15k"],
          ["20000","20k"],["25000","25k"],["30000","30k"],["custom","Outro"]];
        for(const [value,label] of fees)feeSelect.add(new Option(label,value));
        const currentFee=config.registration_fee_coins;
        feeSelect.value=currentFee==null?"":fees.some(x=>x[0]===String(currentFee))
          ?String(currentFee):"custom";
        const customWrap=el("label");
        customWrap.style.cssText="display:grid;gap:7px;";
        customWrap.append(el("span","Valor personalizado (k)"));
        const customFee=document.createElement("input");
        customFee.type="number";customFee.min="1";customFee.max="10000";customFee.step="1";
        if(currentFee!=null)customFee.value=String(Number(currentFee)/1000);
        customWrap.append(customFee);
        customWrap.style.display=feeSelect.value==="custom"?"grid":"none";
        customFee.required=feeSelect.value==="custom";
        feeSelect.addEventListener("change",()=>{
          customWrap.style.display=feeSelect.value==="custom"?"grid":"none";
          customFee.required=feeSelect.value==="custom";
        });
        feeWrap.append(feeSelect,customWrap);
        form.append(feeWrap);

        const submit = el("button", "Guardar informações");
        submit.type = "submit";
        form.append(submit);
        form.addEventListener("submit", async ev => {
          ev.preventDefault();
          submit.disabled = true;
          const values = { p_event_id: eventId };
          for (const [key, inp] of Object.entries(inputs)) values[key] = inp.value.trim() || null;
          let feeCoins=null;
          if(feeSelect.value==="custom"){
            const k=Number(customFee.value);
            if(!Number.isInteger(k)||k<1||k>10000){
              info.textContent="A taxa personalizada deve ser entre 1k e 10000k.";
              submit.disabled=false;return;
            }
            feeCoins=k*1000;
          }else if(feeSelect.value!=="")feeCoins=Number(feeSelect.value);
          values.p_registration_fee_coins=feeCoins;
          const dateField=form.dataset.v481DateField
            ? document.getElementById(form.dataset.v481DateField):null;
          const chosenDate=dateField?.value;
          if(dateField && (!chosenDate || !/^\d{4}-\d{2}-\d{2}$/.test(chosenDate))){
            info.textContent="Indique uma data válida.";submit.disabled=false;return;
          }
          if(dateField && chosenDate!==config.event_date &&
             !confirm("Alterar a data do evento de "+config.event_date+" para "+
               chosenDate+"?\\nOs horários de TODOS os grupos serão deslocados, "+
               "incluindo grupos com inscrições. Confirme que irá informar os participantes.")){
            submit.disabled=false;return;
          }
          try {
            if(dateField){
              values.p_event_date=chosenDate;
              await rpc("tla_v481_update_event_details", values);
            }else{
              await rpc("tla_v45_update_event", values);
            }
            await render();
            const updated=area.querySelector('[role="status"]');
            if(updated)updated.textContent="Informações atualizadas com sucesso.";
          } catch (e) { info.textContent = e.message; submit.disabled = false; }
        });
        edit.append(form);
        area.append(edit);
      }

      if (!config.archived && config.status !== "completed" && document.getElementById("admin-role")?.textContent === "Super Administrador") {
        const section = el("details");
        section.append(el("summary", "Autorizações dos organizadores"));
        const contents = el("div");
        contents.style.marginTop = "12px";
        section.append(contents);
        section.addEventListener("toggle", async () => {
          if (!section.open) return;
          contents.textContent = "A consultar organizadores...";
          try {
            const organizers = await rpc("tla_v4_list_organizers", { p_event_id: eventId });
            contents.replaceChildren();
            if (!organizers.length) contents.append(el("p", "Ainda não existem organizadores."));
            for (const person of organizers) {
              const row = el("div");
              row.style.cssText = "display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #30405b;";
              const name = el("span");
              const refreshLabel = () => {
                name.textContent = (person.display_name || person.username) +
                  (person.is_active ? "" : " (inativo)") +
                  (person.assigned ? " — com acesso" : " — sem acesso");
              };
              refreshLabel();
              const grant = button(person.assigned ? "Revogar acesso" : "Autorizar", async () => {
                const allow = !person.assigned;
                if (!confirm((allow ? "Autorizar " : "Revogar acesso de ") +
                  (person.display_name || person.username) + "?")) return;
                grant.disabled = true;
                try {
                  await rpc("tla_v4_set_organizer_access", {
                    p_event_id: eventId, p_user_id: person.user_id, p_can_manage: allow,
                    p_proof: await window.TLASecurity.proof((allow?"grant":"revoke")+"_event_access:"+person.user_id,
                      eventId,(allow?"Autorizar ":"Revogar o acesso de ")+(person.display_name||person.username)+" neste evento")
                  });
                  person.assigned = allow;
                  refreshLabel();
                  grant.textContent = allow ? "Revogar acesso" : "Autorizar";
                } catch (e) { info.textContent = e.message; }
                grant.disabled = !person.is_active && !person.assigned;
              }, true);
              grant.disabled = !person.is_active && !person.assigned;
              row.append(name, grant);
              contents.append(row);
            }
          } catch (e) { contents.textContent = e.message; }
        });
        area.append(section);
      }

      const audit = el("details");
      audit.append(el("summary", "Histórico de auditoria"));
      const log = el("div");
      log.style.marginTop = "12px";
      audit.append(log);
      audit.addEventListener("toggle", async () => {
        if (!audit.open) return;
        log.textContent = "A carregar histórico...";
        try {
          const entries = await rpc("tla_v4_list_audit_logs", { p_event_id: eventId, p_limit: 50 });
          log.replaceChildren();
          if (!entries.length) log.append(el("p", "Sem alterações registadas."));
          for (const entry of entries) {
            log.append(el("p", new Date(entry.created_at).toLocaleString("pt-PT") +
              " · " + entry.action + " · " + entry.actor));
          }
        } catch (e) { log.textContent = e.message; }
      });
      area.append(audit);
    }
  }

  // The legacy screen rebuilds the list after every action.
  let scheduled = false;
  function decorate() {
    scheduled = false;
    for (const list of lists) {
      for (const card of list.querySelectorAll(".event-card[data-event-id]")) mount(card);
    }
  }
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(decorate);
  });
  for(const list of lists)observer.observe(list,{childList:true});
  decorate();
})();
