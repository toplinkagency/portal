"use strict";
(() => {
  const labels = {
    global: "Emergência global", events_public: "Events · página pública",
    events_admin: "Gestão de eventos", financeiro: "Financeiro", notes: "Notas pessoais",
    automation: "Automatizações", admin_access: "Acesso administrativo"
  };
  const modes = {
    online: "Online", notice: "Aviso", read_only: "Somente leitura",
    maintenance: "Manutenção", emergency: "Emergência"
  };
  /** @typedef {keyof typeof labels} Scope */
  /** @typedef {keyof typeof modes} Mode */
  /** @typedef {{module:Scope, mode:Mode, effective:Mode, revision:number, title:string,
   * message:string, starts_at?:string|null, ends_at?:string|null, auto_resume:boolean}} State */
  /** @typedef {{states:State[], history:{module:Scope, after_state:State, created_at:string, reason:string}[]}} Snapshot */
  /** @typedef {{rpc:(name:string, args?:object)=>Promise<{data:any, error?:{code:string}}>}} Client */
  const scopes = /** @type {Scope[]} */ (Object.keys(labels));
  const TTL = 300000, REFRESH_AFTER = 240000, TIMEOUT = 10000;
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const portugal = new Intl.DateTimeFormat("pt-PT", {dateStyle:"short", timeStyle:"short", timeZone:"Europe/Lisbon"});
  const date = value => portugal.format(new Date(value)) + " (Portugal)";
  const local = value => {
    if (!value) return "";
    const d = new Date(value);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16);
  };
  const iso = input => input.disabled || !input.value ? null : new Date(input.value).toISOString();
  const canResume = mode => ["notice", "read_only", "maintenance"].includes(mode);
  /** @type {Map<Scope, ReturnType<typeof makeCard>>} */
  const cards = new Map();
  /** @type {Client|null} */
  let db = null;
  let owner = null, generation = 0, busy = false, reading = null, verified = false;
  let checkedAt = null, nextBoundary = Infinity;
  const allowed = () => !!db && !!owner && !$("admin-panel")?.hidden &&
    $("admin-role")?.textContent.trim() === "Super Administrador";
  const fresh = () => verified && checkedAt !== null && Date.now() >= checkedAt &&
    Date.now() - checkedAt < TTL && Date.now() < nextBoundary;
  const feedback = text => { $("v590-feedback").textContent = text; };
  function summary(text, level) {
    const badge = $("v590-quick-state");
    badge.textContent = text;
    badge.dataset.level = level;
  }
  function actions() {
    const blocked = !allowed() || busy || !!reading || !fresh();
    const global = cards.get("global");
    $("v590-quick-emergency").disabled = blocked || !global || global.conflict;
    $("v590-refresh").disabled = busy || !!reading;
    $("v590-cards").inert = busy || !!reading?.manual;
    for (const card of cards.values()) {
      card.submit.disabled = blocked || card.conflict;
      card.reload.disabled = busy || !!reading || !fresh();
      card.lock.textContent = busy ? "A confirmar a operação…" : reading ? "A verificar o estado…" :
        !fresh() ? "Atualize o estado para poder aplicar alterações. O seu rascunho será mantido." : "";
      card.lock.hidden = !card.lock.textContent;
    }
  }
  function expire() {
    verified = false;
    summary("Informação desatualizada", "warning");
    feedback("A verificação expirou. Atualize o estado para continuar sem perder os rascunhos.");
    actions();
  }
  // Refresh only visible controls. A deadline applies to reads, never to a mutation.
  function check() {
    if (!allowed() || reading || busy) return;
    if (verified && !fresh()) expire();
    if (!document.hidden && $("v590-maintenance").open &&
        (!fresh() || Date.now() - checkedAt >= REFRESH_AFTER)) void refresh();
  }
  async function readStatus(client) {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => client.rpc("tla_operational_admin_status")),
        new Promise((_,reject) => {
          timer = setTimeout(() => reject(Error("A consulta demorou demasiado.")), TIMEOUT);
        })
      ]);
    } finally { clearTimeout(timer); }
  }
  /** @param {Snapshot} data */
  function validate(data) {
    const rows = data?.states;
    if (!Array.isArray(rows) || rows.length !== scopes.length ||
        !scopes.every(scope => rows.some(row => row?.module === scope)) ||
        rows.some(s => !Object.hasOwn(modes,s.mode) || !Object.hasOwn(modes,s.effective) ||
          !Number.isSafeInteger(s.revision) || s.revision < 1 ||
          typeof s.title !== "string" || typeof s.message !== "string" || typeof s.auto_resume !== "boolean" ||
          (s.module === "global" && !["online","emergency"].includes(s.mode)) ||
          (s.auto_resume && (!canResume(s.mode) || !s.ends_at)) ||
          [s.starts_at,s.ends_at].some(t => t != null && !Number.isFinite(Date.parse(t))))) {
      throw Error("O servidor devolveu um estado incompleto.");
    }
  }
  function field(form, name, label, tag, value) {
    const wrap = el("label", label, "v590-field v590-" + name);
    const input = el(tag);
    input.name = name;
    if (tag === "input") input.type = name.endsWith("_at") ? "datetime-local" : "text";
    if (tag === "textarea") input.rows = 2;
    if (tag === "select") {
      for (const [key,text] of Object.entries(modes)) {
        if (form.dataset.module !== "global" || ["online","emergency"].includes(key)) {
          input.add(new Option(text,key));
        }
      }
    }
    input.value = value ?? "";
    wrap.append(input);
    form.append(wrap);
    return input;
  }
  /** @param {State} state */
  function makeCard(state) {
    const scope = state.module;
    const section = el("details", null, "v590-section");
    section.id = "v590-section-" + scope;
    const head = el("summary");
    const status = el("span", "", "v590-state");
    const draft = el("span", "Por guardar", "v590-draft");
    draft.hidden = true;
    const name = el("span", labels[scope], "v590-name");
    name.append(draft);
    head.append(name, status);
    const form = el("form", null, "v590-card");
    form.dataset.module = scope;
    form.setAttribute("aria-label", labels[scope]);
    const conflict = el("div", null, "v590-conflict");
    const reload = el("button", "Carregar versão do servidor", "secondary");
    reload.type = "button";
    conflict.append(el("p","Este módulo mudou noutro dispositivo. Reveja o rascunho antes de o substituir."), reload);
    conflict.hidden = true;
    form.append(conflict);
    const mode = field(form, "mode", "Modo", "select", state.mode);
    const hint = el("p", null, "v590-hint");
    form.append(hint);
    const title = field(form,"title","Título público","input",state.title);
    title.maxLength = 100;
    title.required = true;
    const body = field(form,"message","Mensagem","textarea",state.message);
    body.maxLength = 600;
    body.required = true;
    const start = field(form,"starts_at","Início · hora local","input",local(state.starts_at));
    const end = field(form,"ends_at","Fim previsto · hora local","input",local(state.ends_at));
    const toggle = el("label",null,"v590-switch");
    const auto = el("input");
    auto.type = "checkbox";
    auto.name = "auto_resume";
    auto.setAttribute("role","switch");
    auto.setAttribute("aria-label","Reativação automática");
    auto.checked = state.auto_resume;
    const switchState = el("strong");
    toggle.append(auto, el("span","Reativação automática"), switchState);
    form.append(toggle);
    const reason = field(form,"reason","Motivo interno obrigatório","textarea","");
    reason.maxLength = 600;
    reason.required = true;
    const notice = el("p", null, "v590-notice");
    notice.setAttribute("role","status");
    const lock = el("p", null, "v590-lock");
    const submit = el("button","Aplicar alterações");
    submit.type = "submit";
    form.append(notice, lock, submit);
    section.append(head,form);
    const card = {section, status, form, mode, start, end, title, body, auto, reason, notice, submit,
      lock, reload, revision:state.revision, current:state, dirty:false, conflict:false, sync, prepare, update};
    function sync() {
      const emergency = mode.value === "emergency", online = mode.value === "online";
      start.parentElement.hidden = start.disabled = !canResume(mode.value);
      end.parentElement.hidden = end.disabled = online;
      toggle.hidden = auto.disabled = !canResume(mode.value);
      if (auto.disabled) auto.checked = false;
      end.required = auto.checked;
      switchState.textContent = auto.checked ? "Ligada" : "Desligada";
      hint.textContent = emergency ? "Início imediato. O fim é apenas uma previsão. A reposição é sempre manual." :
        online ? "O modo Online remove as restrições deste módulo e cancela a sua programação." :
        auto.checked ? "Escolha o fim obrigatório para regressar a Online. Deixe o início vazio para começar agora." :
        "Sem início definido, começa agora. O fim é indicativo e a reposição é manual.";
      submit.textContent = scope === "global" && mode.value !== card.current.mode ?
        (emergency ? "Ativar emergência global" : "Desativar emergência global") : "Aplicar alterações";
      submit.dataset.mode = mode.value;
    }
    function edit() {
      draft.hidden = false;
      card.dirty = true;
      notice.textContent = "";
    }
    function prepare(value) {
      section.open = true;
      mode.value = value;
      sync();
      edit();
      reason.focus({preventScroll:true});
      section.scrollIntoView({block:"start"});
    }
    function update(row, globalEmergency) {
      card.current = row;
      card.conflict = card.revision !== row.revision;
      conflict.hidden = !card.conflict;
      const overridden = globalEmergency && scope !== "global";
      const pending = row.effective === "online" && row.mode !== "online" && row.starts_at &&
        (!row.auto_resume || Date.parse(row.ends_at) > Date.now());
      const timing = pending ? " · " + modes[row.mode] + " a partir de " + date(row.starts_at) :
        row.effective !== "online" && row.ends_at ? (row.auto_resume ? " · Retoma " : " · Previsão ") + date(row.ends_at) : "";
      status.textContent = overridden ? "Emergência global · Configurado: " + modes[row.mode] :
        modes[row.effective] + timing;
      status.dataset.level = overridden || row.effective === "emergency" ? "critical" :
        pending || row.effective !== "online" ? "warning" : "normal";
      sync();
    }
    reload.onclick = () => {
      if (!fresh() || busy || reading || !card.conflict ||
          !window.confirm("Descartar o rascunho deste módulo e carregar a versão confirmada?")) return;
      const replacement = replaceCard(card.current);
      replacement.update(card.current, cards.get("global").current.effective === "emergency");
      actions();
      replacement.mode.focus();
    };
    form.addEventListener("input", edit);
    form.addEventListener("change", edit);
    mode.addEventListener("change", sync);
    auto.addEventListener("change", sync);
    form.addEventListener("submit", event => { event.preventDefault(); void apply(card); });
    return card;
  }
  /** @param {State} state */
  function replaceCard(state) {
    const old = cards.get(state.module);
    const card = makeCard(state);
    if (old) {
      card.section.open = old.section.open;
      old.section.replaceWith(card.section);
    } else $("v590-cards").append(card.section);
    cards.set(state.module,card);
    return card;
  }
  /** @param {Snapshot} data */
  function render(data) {
    const states = new Map(data.states.map(row => [row.module,row]));
    const emergency = states.get("global").effective === "emergency";
    const count = data.states.filter(s => s.module !== "global" && s.effective !== "online").length;
    summary(emergency ? "Emergência ativa" : count ? count + (count === 1 ? " módulo com restrições ou aviso" :
      " módulos com restrições ou avisos") : "Operacional", emergency ? "critical" : count ? "warning" : "normal");
    const quick = $("v590-quick-emergency");
    quick.dataset.active = String(emergency);
    quick.textContent = emergency ? "Preparar reposição" : "Preparar emergência";
    nextBoundary = Infinity;
    for (const scope of scopes) {
      const row = states.get(scope);
      for (const value of [row.starts_at, row.auto_resume && row.ends_at]) {
        if (value && Date.parse(value) > Date.now()) nextBoundary = Math.min(nextBoundary,Date.parse(value));
      }
      // Never rebase an edited form onto a newer revision or discard another module's draft.
      const current = cards.get(scope);
      const card = !current || (!current.dirty && current.revision !== row.revision) ? replaceCard(row) : current;
      card.update(row, emergency);
    }
    const items = [];
    for (const row of Array.isArray(data.history) ? data.history.slice(0,50) : []) {
      if (!row || !Object.hasOwn(labels,row.module) || !Object.hasOwn(modes,row.after_state?.mode) ||
          !Number.isFinite(Date.parse(row.created_at))) continue;
      items.push(el("li",date(row.created_at)+" · "+labels[row.module]+" · "+modes[row.after_state.mode]+" · "+String(row.reason||"")));
    }
    $("v590-history").replaceChildren(...(items.length ? items : [el("li","Sem alterações registadas.")]));
  }
  async function refresh(manual = false) {
    if (!allowed() || busy || reading) return;
    const token = generation, request = {manual};
    reading = request;
    summary("A verificar…","neutral");
    feedback("A consultar o estado…");
    actions();
    try {
      const {data,error} = await readStatus(db);
      if (token !== generation || !allowed() || reading !== request) return;
      if (error) throw Error("Não foi possível consultar o estado.");
      validate(data);
      render(data);
      checkedAt = Date.now();
      verified = true;
      $("v590-last-check").textContent = date(checkedAt);
      feedback([...cards.values()].some(card => card.conflict) ?
        "Há alterações noutro dispositivo. Reveja os módulos com conflitos." : "Estado de manutenção confirmado pelo servidor.");
    } catch (error) {
      if (token === generation && allowed() && reading === request) {
        verified = false;
        summary("Não confirmado","warning");
        feedback("Estado por confirmar. Verifique a ligação e selecione Atualizar estado. Os rascunhos foram mantidos.");
      }
    } finally {
      if (token === generation && reading === request) { reading = null; actions(); }
    }
  }
  /** @param {ReturnType<typeof makeCard>} card */
  async function apply(card) {
    const {mode, title, body, start, end, auto, reason, notice, current, revision} = card;
    const scope = current.module;
    if (!allowed() || busy || reading || card.conflict || cards.get(scope) !== card) return;
    if (!fresh()) { expire(); void refresh(); return; }
    const args = {
      p_module:scope, p_mode:mode.value, p_title:title.value.trim(), p_message:body.value.trim(),
      p_starts_at:iso(start), p_ends_at:iso(end), p_auto_resume:!auto.disabled && auto.checked,
      p_expected:revision, p_reason:reason.value.trim()
    };
    if (!args.p_title || !args.p_message || !args.p_reason) {
      notice.textContent = "Preencha o título, a mensagem e o motivo interno.";
      return;
    }
    if (args.p_ends_at && args.p_starts_at && Date.parse(args.p_ends_at) <= Date.parse(args.p_starts_at)) {
      notice.textContent = "O fim deve ser posterior ao início.";
      end.focus();
      return;
    }
    if (args.p_auto_resume && (!args.p_ends_at || Date.parse(args.p_ends_at) <= Date.now())) {
      notice.textContent = "Defina uma hora de fim futura para a reativação automática.";
      end.focus();
      return;
    }
    const impact = scope === "global" && args.p_mode === "emergency" ?
      "Ativar a emergência global agora? As operações abrangidas ficam suspensas até à reposição manual." :
      scope === "global" && current.effective === "emergency" ?
      "Desativar a emergência global agora? As restrições próprias de cada módulo mantêm-se." :
      "Aplicar o modo " + modes[args.p_mode] + " em " + labels[scope] + "?";
    if (!window.confirm(impact)) return;
    const token = generation;
    busy = true;
    actions();
    let sent = false, reload = false, saved = false;
    try {
      const proof = await window.TLASecurity.proof("maintenance_change", owner, "Confirmar alteração operacional", {requirePassword:true});
      if (!proof || token !== generation || !allowed()) return;
      if (!fresh()) {
        expire();
        notice.textContent = "A verificação expirou durante a confirmação. Reveja e confirme novamente.";
        reload = true;
        return;
      }
      if (args.p_auto_resume && Date.parse(args.p_ends_at) <= Date.now()) {
        notice.textContent = "O fim previsto já passou. Escolha uma nova hora.";
        return;
      }
      sent = true;
      const result = await db.rpc("tla_operational_change",{...args, p_proof:proof});
      if (token !== generation || !allowed()) return;
      if (result.error || result.data?.module !== scope || result.data.mode !== args.p_mode ||
          result.data.revision !== revision + 1) {
        notice.textContent = result.error?.code === "40001" ? "O estado mudou noutro dispositivo. Reveja o rascunho." :
          "Alteração não confirmada. Verifique o estado antes de repetir.";
      } else {
        saved = true;
        card.dirty = false;
        reason.value = "";
        notice.textContent = "Alteração registada. A verificar o estado…";
      }
    } catch (error) {
      if (token !== generation || !allowed()) return;
      notice.textContent = sent ? "Resposta não recebida. Confirme o estado antes de repetir." :
        error?.message === "Operação cancelada." ? "Operação cancelada. O rascunho foi mantido." :
        "Não foi possível confirmar a identidade. Tente novamente.";
    } finally {
      if (token === generation) {
        busy = false;
        if (sent) verified = false;
        actions();
        // Reconcile an uncertain response with one read. Never retry a write.
        if (sent || reload) await refresh();
        const updated = cards.get(scope);
        if (saved && token === generation && allowed() && fresh() && updated?.revision === revision + 1) {
          updated.notice.textContent = "Alteração confirmada. Estado do módulo: " + modes[updated.current.effective] + ".";
        }
      }
    }
  }
  function stop() {
    generation++;
    db = owner = reading = checkedAt = null;
    verified = busy = false;
    nextBoundary = Infinity;
    cards.clear();
    const panel = $("v590-maintenance");
    if (!panel) return;
    panel.hidden = true;
    panel.open = false;
    for (const child of panel.querySelectorAll("details[open]")) child.open = false;
    $("v590-quick").hidden = true;
    $("v590-cards").replaceChildren();
    $("v590-history").replaceChildren();
    $("v590-last-check").textContent = "Não confirmado";
    summary("A verificar…","neutral");
    feedback("");
    actions();
  }
  /** @param {Client} client @param {string} user @param {boolean} isSuper */
  function start(client, user, isSuper) {
    stop();
    if (!isSuper) return;
    db = client;
    owner = user;
    $("v590-maintenance").hidden = $("v590-quick").hidden = false;
    void refresh();
  }
  function init() {
    const panel = $("v590-maintenance");
    if (!panel) return;
    panel.addEventListener("toggle", () => { if (panel.open) check(); });
    window.setInterval(check,30000);
    window.addEventListener("online",check);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    $("v590-refresh").onclick = () => void refresh(true);
    $("v590-quick-emergency").onclick = () => {
      if (!allowed() || busy || reading) return;
      if (!fresh()) { check(); return; }
      const card = cards.get("global");
      if (!card || card.conflict) return;
      panel.open = true;
      card.prepare(card.current.effective === "emergency" ? "online" : "emergency");
    };
    new MutationObserver(() => { if ($("admin-panel").hidden) stop(); })
      .observe($("admin-panel"),{attributes:true,attributeFilter:["hidden"]});
  }
  window.TLA_MAINTENANCE = Object.freeze({start,stop});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
