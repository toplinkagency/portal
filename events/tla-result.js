(() => {
  "use strict";
  const states = {
    confirmed: { icon: "check", title: "Inscrição confirmada!", detail: "Sua participação no evento está confirmada.", note: "Guarde esta confirmação. Você não poderá alterar ou cancelar sua inscrição." },
    pending: { icon: "check", title: "Inscrição registrada com sucesso!", detail: "Recebemos sua inscrição e reservamos sua vaga para análise do organizador.", note: "Guarde este comprovante. Você pode acompanhar sua inscrição pelo ID Poppo." },
    waiting: { icon: "check", title: "Você está na lista de espera!", detail: "Sua entrada na fila está confirmada.", note: "Acompanhe o grupo oficial de WhatsApp do evento para receber atualizações sobre a lista de espera e a liberação de novas vagas." }
  };
  const paths = {
    check: "M22 11a10 10 0 1 1-6-8M7 11l4 4L22 4",
    clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 6v6l4 2",
    queue: "M9 5h12M9 12h8M9 19h8M3 5h1M3 12h1M3 19h1",
    user: "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2",
    id: "M2 5h20v14H2zM5 10h3m-3 4h3m4-4h7m-7 4h5",
    layers: "m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    medal: "M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10M8 12l-2 9 6-3 6 3-2-9",
    tag: "M3 3h8l10 10-8 8L3 11zM7 7h.01",
    info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 11v6m0-10h.01",
    chat: "M21 11a9 9 0 0 1-13 8l-6 2 2-6A9 9 0 1 1 21 11z",
    volume: "M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
    mute: "M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"
  };
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    const path = document.createElementNS(svg.namespaceURI,"path");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true"); svg.setAttribute("focusable","false");
    path.setAttribute("d",paths[name]); svg.append(path);
    return svg;
  }
  const sounds = {
    confirmed: [[0,523,.23],[.13,659,.28],[.28,784,.43]],
    pending: [[0,392,.2],[.16,440,.33]],
    waiting: [[0,494,.23],[.17,587,.44]],
    error: [[0,247,.25]]
  };
  const preference = "tla.events.sfx";
  let enabled = true, context, activeGain;
  try { enabled = localStorage.getItem(preference) !== "off"; } catch {}
  function syncSwitch(button) {
    const label = enabled ? "Desativar efeitos sonoros" : "Ativar efeitos sonoros";
    button.replaceChildren(icon(enabled ? "volume" : "mute"), document.createTextNode(enabled ? "Som ligado" : "Som desligado"));
    button.setAttribute("aria-label",label); button.title = label;
    button.setAttribute("aria-pressed",String(enabled));
  }
  function soundSwitch() {
    const button = node("button",null,"tla-sound-switch"); button.type = "button";
    syncSwitch(button);
    button.onclick = () => {
      enabled = !enabled;
      if (!enabled && activeGain) activeGain.disconnect();
      try { localStorage.setItem(preference, enabled ? "on" : "off"); } catch {}
      document.querySelectorAll(".tla-sound-switch").forEach(syncSwitch);
    };
    return button;
  }
  function submission() {
    let played = false;
    if (enabled) {
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (Audio) {
          context ||= new Audio();
          if (context.state !== "running") void context.resume().catch(()=>{});
        }
      } catch {}
    }
    return function finish(kind) {
      if (played) return;
      played = true;
      if (!enabled || context?.state !== "running") return;
      try {
        activeGain?.disconnect();
        const bus = context.createGain(); activeGain = bus;
        bus.gain.value = .1; bus.connect(context.destination);
        const now = context.currentTime, notes = sounds[kind];
        notes.forEach(([delay,hz,duration],i) => {
          const osc = context.createOscillator(), envelope = context.createGain();
          const start = now + delay, end = start + duration;
          osc.type = "sine"; osc.frequency.value = hz;
          envelope.gain.setValueAtTime(.0001,start);
          envelope.gain.exponentialRampToValueAtTime(.65,start+.025);
          envelope.gain.exponentialRampToValueAtTime(.0001,end);
          osc.connect(envelope); envelope.connect(bus);
          osc.onended = () => {
            osc.disconnect(); envelope.disconnect();
            if (i === notes.length-1) { bus.disconnect(); if (activeGain === bus) activeGain = null; }
          };
          osc.start(start); osc.stop(end);
        });
      } catch {}
    };
  }
  function officialGroup(raw) {
    try {
      const url = new URL(raw);
      if (url.origin === "https://chat.whatsapp.com" && !url.username && !url.password && /^\/[a-z\d_-]+\/?$/i.test(url.pathname)) return url.href;
    } catch {}
    return null;
  }
  function card(kind, data, dismiss) {
    const state = states[kind], section = node("article",null,"tla-result");
    section.dataset.result = kind;
    const head = node("header"), emblem = node("span",null,"result-emblem");
    emblem.append(icon(state.icon));
    const copy = node("div"), title = node("h3",state.title);
    title.id = "tla-result-"+kind; title.tabIndex = -1;
    copy.append(title,node("p",state.detail)); head.append(emblem,copy); section.append(head);
    if (kind === "waiting") {
      const priority = node("div",null,"result-position");
      priority.append(node("strong",String(data.position).padStart(2,"0")),node("span","Sua posição na lista de espera"));
      section.append(priority,node("p","A posição poderá mudar conforme a fila for atualizada.","position-hint"));
    }
    const list = node("dl");
    const rows = [["user","Nome no Poppo Live",data.name],["id","Poppo ID",data.poppoId],["layers","Grupo",data.group],
      ["clock","Horário BRT",data.schedule],["clock","Na sua região",data.local],
      ["medal","Posição",kind === "waiting" ? null : data.position],["tag","Categoria",data.category],
      ["chat","Contato",data.contact ? "WhatsApp informado" : null]];
    for (const [symbol,label,value] of rows) {
      if (value == null || value === "") continue;
      const row = node("div"), key = node("dt");
      key.append(icon(symbol),document.createTextNode(label)); row.append(key,node("dd",String(value))); list.append(row);
    }
    section.append(list);
    const note = node("div",null,"result-note");
    note.append(icon(kind === "waiting" ? "chat" : "info"),node("span",state.note));
    section.append(note);
    const link = kind === "waiting" && officialGroup(data.groupUrl);
    if (link) {
      const a = node("a","Acessar grupo do WhatsApp"); a.href = link; a.target="_blank"; a.rel="noopener noreferrer"; section.append(a);
    }
    const ok = node("button","Entendi","result-dismiss"); ok.type="button"; ok.onclick=dismiss; section.append(ok);
    return {section,title};
  }
  function present(host,kind,data) {
    const compact=node("button",kind === "waiting" ? "Sua posição: #"+data.position+" · Ver comprovante" : "Ver comprovante da inscrição","result-reopen");
    compact.type="button"; host.hidden=false; host.replaceChildren(compact);
    const restore=()=>{compact.hidden=false;compact.focus({preventScroll:true});};
    function open() {
      const modal = kind === "waiting" ? node("dialog",null,"tla-result-dialog") : null;
      const {section,title}=card(kind,data,()=>{if(modal) modal.close(); else {section.remove();restore();}});
      if (modal) {
        modal.setAttribute("aria-labelledby",title.id); modal.append(section); document.body.append(modal);
        modal.addEventListener("close",()=>{modal.remove();restore();},{once:true}); modal.showModal();
      } else {
        compact.hidden=true; host.append(section);
      }
      title.focus({preventScroll:true});
    }
    compact.onclick=open; open();
  }
  window.TLAResult=Object.freeze({present,submission,soundSwitch});
})();
