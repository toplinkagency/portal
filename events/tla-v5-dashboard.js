/* Executive overview. No participant-level data is requested or cached. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const panel = byId("admin-panel");
  if (!panel || !byId("v5-nav")) return;
  const period = byId("v5-period");
  const range = byId("v5-range");
  const dataArea = byId("v5-data");
  const detail = byId("v5-detail");
  const status = byId("v5-status");
  const fmt = new Intl.NumberFormat("pt-PT", {maximumFractionDigits: 1});
  const date = value => value ? new Intl.DateTimeFormat("pt-PT", {
    day:"2-digit",month:"short",year:"2-digit",timeZone:"UTC"
  }).format(new Date(value + "T12:00:00Z")) : "Data por definir";
  const brt = value => value ? new Intl.DateTimeFormat("pt-PT", {
    timeZone:"America/Sao_Paulo", hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).format(new Date(value)) + " BRT" : "";
  const eventStates = {draft:"Rascunho",open:"Aberto",paused:"Pausado",closed:"Fechado",completed:"Concluído"};
  const iconNames = {events:"calendar-days",confirmed:"users-round",occupancy:"check-circle",pending:"clock"};
  const filterOptions = new Set([...period.options].map(option => option.value));
  const kpis = [
    ["events","Eventos no período"], ["confirmed","Inscrições confirmadas"],
    ["occupancy","Ocupação global"], ["pending","Aprovações pendentes"]
  ];
  const services = [
    ["Supabase","v410-capacity-panel","v410-capacity-summary-state"],
    ["GitHub","v416-github-panel","v416-github-summary"],
    ["Backup","v411-recovery-panel","v411-recovery-state"]
  ];
  let user = null, isSuper = false, client, loadManagement;
  let generation = 0, request = null, management = null, latest = null;
  let loadedAt = 0, selected = "", shownRows = 10, shownWork = 5;
  let filter = {period:"next7",from:"",to:""};
  const key = () => "tla.v5.dashboard.period." + user;
  function element(tag, value, css) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (css) node.className = css;
    return node;
  }
  function button(label, fn) {
    const b = element("button",label,"v5-action");
    b.type = "button";
    b.addEventListener("click",fn);
    return b;
  }
  function note(target,text) { target.append(element("p",text,"v5-note")); }
  function row(target, label, subtitle, action) {
    const line = element("div",undefined,"v5-row");
    const content = element("span",label);
    if (subtitle) content.append(element("small",subtitle));
    line.append(content);
    if (action) line.append(action);
    target.append(line);
  }
  function message(state,text) {
    status.dataset.state = state;
    status.textContent = text;
  }
  const visible = () => user && !panel.hidden && panel.dataset.v5View === "overview" && !document.hidden;
  function setView(view) {
    if (!user) return;
    const returningFromManagement = panel.dataset.v5View === "management";
    panel.dataset.v5View = view;
    for (const b of byId("v5-nav").querySelectorAll("button[data-view]"))
      b.setAttribute("aria-pressed",String(b.dataset.view === view));
    if (view === "overview") void refresh(returningFromManagement);
    else if (!management) management = Promise.resolve(loadManagement()).catch(() => {
      management = null;
      byId("events-status").textContent = "Não foi possível carregar a gestão. Tente atualizar.";
    });
  }
  async function openEvent(event, pending = false) {
    const identity = user;
    setView("management");
    await management;
    if (identity !== user || !user) return;
    const card = [...panel.querySelectorAll(".event-card[data-event-id]")].find(node => node.dataset.eventId === event.id);
    if (!card) {
      setView("overview");
      message("stale","Este evento já não está na gestão disponível. Atualize os dados.");
      return;
    }
    if (card.hidden) {
      const field = byId("v498-event-search"), state = byId("v498-event-status"), sort = byId("v414-event-sort");
      if (field) field.value = "";
      if (state) state.selectedIndex = 0;
      if (sort) sort.value = "event_asc";
      window.TLA_V414_ADMIN_VIEWS?.apply();
    }
    await window.TLA_V496_NOTIFICATIONS?.openEvent({
      event_id:event.id, kind:pending ? "pending_review" : "event", pending_count:pending ? event.pending : 0
    });
  }
  function occupancy(reserved,capacity) {
    return capacity ? fmt.format(100 * reserved / capacity) + "%" : "—";
  }
  function renderDetails() {
    detail.hidden = !selected || !latest;
    for (const card of byId("v5-kpis").children)
      card.setAttribute("aria-expanded",String(card.dataset.metric === selected));
    if (detail.hidden) return;
    const list = byId("v5-detail-list");
    list.replaceChildren();
    byId("v5-detail-title").textContent = kpis.find(([id]) => id === selected)[1];
    const records = latest.events.filter(e => selected === "confirmed" ? e.confirmed > 0 :
      selected === "pending" ? !e.archived && e.pending > 0 : true);
    for (const e of records.slice(0,shownRows)) {
      let description = date(e.day) + (e.archived ? " · Arquivado" : "");
      if (selected === "confirmed") description += " · " + fmt.format(e.confirmed) + " confirmadas";
      if (selected === "occupancy") description += " · " + fmt.format(e.confirmed+e.pending) + "/" + fmt.format(e.capacity) + " vagas";
      if (selected === "pending") description += " · " + fmt.format(e.pending) + " por aprovar";
      row(list,e.name,description,button("Abrir",() => void openEvent(e,selected === "pending")));
    }
    if (!records.length) note(list,"Sem eventos para este indicador no período selecionado.");
    if (records.length > shownRows) list.append(button("Ver mais eventos",() => { shownRows += 10; renderDetails(); }));
  }
  function renderWork() {
    const list = byId("v5-operations");
    list.replaceChildren();
    for (const op of latest.operations.slice(0,shownWork)) {
      const pending = op.kind === "pending";
      row(list,op.name,pending ? fmt.format(op.pending) + " por aprovar" : "Concluído · aguarda validação",
        button(pending ? "Rever" : "Validar",() => void openEvent(op,pending)));
    }
    if (!latest.operations.length) note(list,"Todas as pendências estão resolvidas.");
    if (latest.operations.length > shownWork) list.append(button("Ver mais pendências",() => { shownWork += 5; renderWork(); }));
  }
  function renderServices() {
    const list = byId("v5-services");
    list.replaceChildren();
    byId("v5-infra").hidden = !user || !isSuper;
    if (!isSuper || !user) return;
    for (const [label,target,summary] of services) {
      row(list,label,byId(summary)?.textContent.trim() || "Por consultar",button("Consultar",() => {
        setView("management");
        const section = byId(target);
        if (!section || section.hidden) return;
        section.open = true;
        section.querySelector("summary")?.focus();
        section.scrollIntoView({block:"start"});
      }));
    }
  }
  function render() {
    const t = latest.totals;
    const values = {events:fmt.format(t.events),confirmed:fmt.format(t.confirmed),pending:fmt.format(t.pending),
      occupancy:occupancy(t.reserved,t.capacity)};
    const cards = byId("v5-kpis");
    for (const [id,label] of kpis) {
      let card = cards.querySelector('[data-metric="' + id + '"]');
      if (!card) {
        card = button("",() => {
          selected = selected === id ? "" : id;
          shownRows = 10; renderDetails();
          if (selected) byId("v5-detail-title").focus();
        });
        card.className = "v5-kpi"; card.dataset.metric = id;
        card.setAttribute("aria-controls","v5-detail");
        const title = element("span",label,"v5-kpi-label");
        const icon = window.TLA_V415_ADMIN_DESIGN?.icon(iconNames[id]);
        if (icon) title.prepend(icon);
        card.append(title,element("strong"));
        if (id === "occupancy") card.append(element("small",undefined,"v5-kpi-caption"));
        cards.append(card);
      }
      card.querySelector("strong").textContent = values[id];
      if (id === "occupancy") card.querySelector("small").textContent = t.capacity ?
        fmt.format(t.reserved) + " de " + fmt.format(t.capacity) + " vagas" : "Sem vagas configuradas";
      if (id === "pending") card.classList.toggle("v5-attention",t.pending > 0);
    }
    renderDetails(); renderWork();
    const agenda = byId("v5-agenda");
    agenda.replaceChildren();
    for (const e of latest.agenda)
      row(agenda,e.name,[date(e.day),brt(e.first_time),eventStates[e.status]].filter(Boolean).join(" · "),button("Abrir",() => void openEvent(e)));
    if (!latest.agenda.length) note(agenda,"Sem próximos eventos agendados.");
    const stats = byId("v5-stats");
    stats.replaceChildren();
    for (const [id,label] of [["tla","TLA"],["sponsor","Sponsor"],["public","Público"]]) {
      const progress = element("progress"); progress.max = Math.max(1,t.confirmed);
      progress.value = t[id]; progress.setAttribute("aria-label",label + ": " + t[id]);
      row(stats,label + " · " + fmt.format(t[id]),"",progress);
    }
    row(stats,"Em lista de espera",null,element("strong",fmt.format(t.waiting)));
    const withdrawal=latest.withdrawal;
    for(const [key,label,subtitle] of [["pending","Pedidos de desistência pendentes","Todos os eventos autorizados"],["approved","Desistências confirmadas","Decisões no período"],["recovered_seats","Vagas recuperadas","Decisões no período"],["withdrawal_rate","Taxa de desistência","Inscrições confirmadas dos eventos no período"]]){
      const value=withdrawal?.[key];
      row(stats,label,subtitle,element("strong",value==null?"—":fmt.format(Number(value))+(key==="withdrawal_rate"?"%":"")));
    }
    const trend = latest.trend;
    const comparison = trend.previous ? " (" + (trend.current >= trend.previous ? "+" : "") +
      fmt.format((trend.current-trend.previous)*100/trend.previous) + "%)" : "";
    byId("v5-trend").textContent = "Confirmadas nos últimos 7 dias: " + fmt.format(trend.current) +
      ". Nos 7 anteriores: " + fmt.format(trend.previous) + comparison + ".";
    renderServices();
    dataArea.hidden = false;
  }
  function refresh(force = false) {
    if (!user || !visible()) return;
    if (request) return request;
    if (!force && latest && Date.now()-loadedAt < 60000) return;
    const ticket = generation;
    const args = {p_period:filter.period,p_from:filter.period==="custom" ? filter.from : null,
      p_to:filter.period==="custom" ? filter.to : null};
    byId("v5-refresh").disabled = true;
    byId("v5-overview").setAttribute("aria-busy","true");
    message("loading",latest ? "A atualizar os indicadores…" : "A carregar o dashboard…");
    request = (async () => {
      try {
        const {data,error} = await client.rpc("tla_v5_dashboard",args);
        if (ticket !== generation) return;
        if (error) {
          if (["42501","PGRST301","PGRST303"].includes(error.code)) {
            latest = null; loadedAt = 0; dataArea.hidden = true;
            message("error","Sessão expirada ou acesso alterado. Volte a entrar no painel.");
            return;
          }
          throw error;
        }
        if (!data?.totals || !Array.isArray(data.events) || !Array.isArray(data.operations) ||
          !Array.isArray(data.agenda) || !data.trend) throw Error("Resposta incompleta");
        let withdrawal=null;
        try{
          const metrics=await client.rpc("tla_v576_dashboard_metrics",{p_from:data.from||null,p_to:data.to||null});
          if(!metrics.error)withdrawal=metrics.data;
        }catch{}
        if(ticket!==generation)return;
        latest = {...data,withdrawal}; loadedAt = Date.now(); render();
        const time = new Intl.DateTimeFormat("pt-PT",{hour:"2-digit",minute:"2-digit"}).format(new Date(data.as_of));
        message("ok",(data.from ? date(data.from) + " – " + date(data.to) : "Todo o histórico") + " · Atualizado às " + time);
      } catch {
        if (ticket === generation) message(latest ? "stale" : "error",latest ?
          "Dados desatualizados. A mostrar a última consulta deste período. Tente atualizar." :
          "Não foi possível carregar os indicadores. Tente atualizar ou abra Gestão.");
      } finally {
        if (ticket === generation) {
          request = null; byId("v5-refresh").disabled = false;
          byId("v5-overview").setAttribute("aria-busy","false");
        }
      }
    })();
    return request;
  }
  function selectFilter(value) {
    filter = value; generation++; request = null; latest = null;
    selected = ""; shownWork = 5; dataArea.hidden = true;
    try { localStorage.setItem(key(),JSON.stringify(filter)); } catch {}
    void refresh(true);
  }
  function stop() {
    generation++; user = null; isSuper = false; client = null; loadManagement = null;
    latest = null; management = null; request = null; selected = ""; loadedAt = 0;
    for (const id of ["v5-kpis","v5-detail-list","v5-operations","v5-agenda","v5-stats","v5-services"])
      byId(id).replaceChildren();
    dataArea.hidden = true; detail.hidden = true; byId("v5-infra").hidden = true;
    byId("v5-trend").textContent = ""; byId("v5-scope").textContent = "";
    byId("v5-refresh").disabled = false;
    byId("v5-overview").setAttribute("aria-busy","false"); message("","");
  }
  function start(id,superAdmin,api,managementLoader) {
    stop(); user = id; isSuper = superAdmin; client = api; loadManagement = managementLoader;
    filter = {period:"next7",from:"",to:""};
    try {
      const saved = JSON.parse(localStorage.getItem(key()));
      if (saved && filterOptions.has(saved.period) && (saved.period !== "custom" ||
        (/^\d{4}-\d{2}-\d{2}$/.test(saved.from) && /^\d{4}-\d{2}-\d{2}$/.test(saved.to) && saved.from <= saved.to))) filter = saved;
    } catch {}
    period.value = filter.period;
    byId("v5-from").value = filter.from || ""; byId("v5-to").value = filter.to || "";
    range.hidden = filter.period !== "custom"; shownWork = 5;
    byId("v5-scope").textContent = superAdmin ? "Todos os eventos · Super Admin" : "Eventos sob a sua gestão";
    setView("overview");
  }
  for (const b of byId("v5-nav").querySelectorAll("button[data-view]")) b.addEventListener("click",() => setView(b.dataset.view));
  period.addEventListener("change",() => {
    range.hidden = period.value !== "custom";
    if (range.hidden) selectFilter({period:period.value,from:"",to:""});
    else byId("v5-from").focus();
  });
  range.addEventListener("submit",event => {
    event.preventDefault();
    const from = byId("v5-from").value, to = byId("v5-to").value;
    if (!from || !to || from > to) { message("error","Escolha uma data final igual ou posterior à inicial."); return; }
    selectFilter({period:"custom",from,to});
  });
  byId("v5-close-detail").addEventListener("click",() => {
    const previous = selected; selected = ""; renderDetails();
    byId("v5-kpis").querySelector('[data-metric="' + previous + '"]')?.focus();
  });
  byId("v5-refresh").addEventListener("click",() => void refresh(true));
  const changes = new MutationObserver(() => { if (visible() && isSuper) renderServices(); });
  for (const [, , summary] of services) {
    const node = byId(summary);
    if (node) changes.observe(node,{childList:true,characterData:true,subtree:true});
  }
  document.addEventListener("visibilitychange",() => { if (visible()) void refresh(); });
  window.addEventListener("online",() => { if (visible()) void refresh(true); });
  window.setInterval(() => { if (visible()) void refresh(); },60000);
  window.TLA_DASHBOARD = Object.freeze({start,stop});
})();
