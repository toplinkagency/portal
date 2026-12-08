(() => {
  "use strict";
  const title = "Requisito mínimo para participar";
  const changed = "O requisito de participação foi atualizado. Leia as novas condições e confirme para continuar.";
  const consent = "Li, compreendi e confirmo que atendo ao requisito mínimo para participar deste evento.";
  const action = "Entendi e confirmo";
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function icon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns,"svg");
    const path = document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    path.setAttribute("d","M8 5H5v16h14V5h-3 M9 3h6v4H9z M8 14l3 3 5-6");
    svg.append(path);
    return svg;
  }
  function formatted(text) {
    const fragment = document.createDocumentFragment();
    let list = null;
    for (const line of String(text || "").split(/\r?\n/)) {
      if (!line.trim()) { list = null; continue; }
      const marker = /^\s*(?:(\d+)[.)]|[-•*])\s+/.exec(line);
      const tag = marker?.[1] ? "ol" : "ul";
      const item = el(marker ? "li" : "p");
      if (marker) {
        if (list?.localName !== tag) {
          list = el(tag);
          if (tag === "ol") list.start = Number(marker[1]);
          fragment.append(list);
        }
        list.append(item);
      } else {
        list = null;
        fragment.append(item);
      }
      const content = marker ? line.slice(marker[0].length) : line;
      for (const piece of content.split(/(\*\*[^*\n]+\*\*)/)) {
        if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4)
          item.append(el("strong",piece.slice(2,-2)));
        else item.append(document.createTextNode(piece));
      }
    }
    return fragment;
  }
  function applies(cfg, category, sponsorId) {
    return Boolean(cfg?.id && Array.isArray(cfg.audience) &&
      (cfg.audience.includes(category) || (category === "sponsor" && cfg.audience.includes(sponsorId))));
  }
  function content(cfg, onChange, notice) {
    const section = el("section");
    section.className = "req-content";
    const heading = el("h2",title);
    heading.id = "req-" + crypto.randomUUID();
    heading.tabIndex = -1;
    heading.prepend(icon());
    const body = el("div");
    body.className = "req-body";
    body.append(formatted(cfg.body));
    const label = el("label");
    label.className = "req-consent";
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.onchange = () => onChange(checkbox.checked);
    label.append(checkbox,el("span",consent));
    section.append(heading,el("p","Leitura e confirmação obrigatórias"));
    if (notice) {
      const status = el("p",notice);
      status.setAttribute("role","status");
      section.append(status);
    }
    section.append(body,label);
    return {section,heading,checkbox};
  }
  function dialogFor(heading) {
    const dialog = el("dialog");
    dialog.className = "req-dialog";
    dialog.setAttribute("aria-labelledby",heading.id);
    return dialog;
  }
  function confirm(cfg, notice) {
    const previous = document.activeElement;
    return new Promise(resolve => {
      const yes = el("button",action), back = el("button","Voltar");
      back.className = "secondary";
      back.type = yes.type = "button";
      yes.disabled = true;
      const {section,heading,checkbox} = content(cfg,checked => { yes.disabled = !checked; },notice);
      const dialog = dialogFor(heading);
      const actions = el("div");
      actions.className = "req-actions";
      actions.append(back,yes);
      dialog.append(section,actions);
      function finish(value) {
        dialog.close(); dialog.remove();
        if (previous?.isConnected) previous.focus({preventScroll:true});
        resolve(value);
      }
      back.onclick = () => finish(false);
      yes.onclick = () => { if (checkbox.checked) finish(true); };
      dialog.oncancel = e => { e.preventDefault(); finish(false); };
      document.body.append(dialog);
      dialog.showModal();
      heading.focus();
    });
  }
  let direct = null;
  function closeDirect() {
    if (!direct) return;
    const {dialog, panel, card, original, button,block} = direct;
    direct = null;
    block.remove(); dialog.close(); panel.append(card); dialog.remove();
    button.textContent = original;
  }
  function openDirect(cfg,row,notice) {
    closeDirect();
    if (!applies(cfg,row?.category,row?.sponsor_id)) return;
    const panel = document.getElementById("registration-confirmation");
    const card = panel.firstElementChild;
    const button = document.getElementById("confirmation-submit");
    const security = document.getElementById("tla-security-confirmation");
    const {section,heading,checkbox} = content(cfg,() => window.TLA_TURNSTILE?.sync?.(),notice);
    const dialog = dialogFor(heading);
    dialog.classList.add("req-direct");
    direct = {cfg,checkbox,dialog,panel,card,original:button.textContent,button,block:section};
    button.textContent = action;
    button.disabled = true;
    security.before(section);
    panel.append(dialog);
    dialog.append(card);
    dialog.oncancel = e => { e.preventDefault(); document.getElementById("confirmation-back").click(); };
    dialog.showModal(); heading.focus();
  }
  window.TLARequirement = Object.freeze({title,changed,el,icon,formatted,applies,confirm,closeDirect,openDirect,
    allowed:() => !direct || direct.checkbox.checked,
    reset:() => { if (direct) direct.checkbox.checked = false; },
    proof:() => direct?.checkbox.checked ? {requirement_version:direct.cfg.id,requirement_confirmed:true} : {}
  });
})();
