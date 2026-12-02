/* TLA Events V4.2 — public rules, availability and mobile UX.
 * Render functions are called by the existing public event page.
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, cls, content) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content !== undefined) node.textContent = content;
    return node;
  };
  let acceptedForEvent = null;
  let lastRules = "";
  function installConsent() {
    const form = $("registration-form");
    if (!form || $("registration-rules-consent")) return;
    const label = el("label","tla-consent");
    label.setAttribute("for","registration-rules-consent");
    const box = el("input");
    box.type = "checkbox"; box.id = "registration-rules-consent";
    box.required = true;
    const text = el("span","",
      "Li e concordo com o regulamento do evento e entendo que a inscrição é definitiva.");
    label.append(box,text);
    const parent = $("registration-submit")?.parentElement;
    const submit = $("registration-submit");
    if (parent && submit) parent.insertBefore(label,submit);
    form.addEventListener("reset", () => { box.checked=false; });
    box.addEventListener("change", () => {
      if (box.checked) acceptedForEvent = window.TLA_v42_lastEventId || null;
      else acceptedForEvent = null;
    });
  }
  function rules(details, text) {
    lastRules = typeof text === "string" ? text : "";
    const box = el("details","tla-rule-details");
    box.id = "event-rules";
    const summary = el("summary","", "Regulamento do evento — ver regras");
    const preview = el("p","tla-rule-preview",
      "Leia o regulamento e marque a concordância no formulário de inscrição.");
    const full = el("p","tla-rule-full",
      lastRules.trim() || "Uma inscrição ativa por ID Poppo em cada evento. Após a confirmação, não é possível alterar, cancelar ou trocar de grupo.");
    box.append(summary,preview,full);
    details.append(box);
  }
  function update(event) {
    installConsent();
    const form = $("registration-form");
    const panel = $("registration-panel");
    const confirmation = $("registration-confirmation");
    const receipt = $("registration-success");
    const notice = document.querySelector("aside.notice");
    if (!form || !panel || !notice) return;
    const groups = Array.isArray(event.rounds) ? event.rounds : [];
    const categories = groups.flatMap(group => (group.categories||[]).map(category=>({group,category})));
    const hasAvailable = categories.some(x=>Number(x.category.available)>0);
    const anyOpen = categories.some(x=>x.group.status==="open" &&
      x.category.registration_open===true && Number(x.category.available)>0);
    const allowed = event.status==="open" && event.registration_enabled===true && anyOpen;
    let heading = "Inscrições abertas", body = "Escolha a categoria e o grupo pretendidos para participar.";
    if (event.status!=="open") {
      heading="Inscrições indisponíveis";
      body="Este evento ainda não está aberto para inscrições.";
    } else if (event.registration_enabled!==true) {
      heading="Inscrições ainda não liberadas";
      body="O organizador ainda não ativou as inscrições deste evento.";
    } else if (!hasAvailable) {
      heading="Evento lotado";
      body="Todas as vagas foram ocupadas. Não há lista de espera ativa.";
    } else if (!anyOpen) {
      heading="Aguardando abertura dos grupos";
      body="Existem vagas, mas os grupos e categorias ainda não foram liberados.";
    }
    const strong=notice.querySelector("strong"), paragraph=notice.querySelector("p");
    if (strong) strong.textContent=heading;
    if (paragraph) paragraph.textContent=body;
    notice.hidden = allowed;
    const receiptVisible = receipt && !receipt.hidden;
    panel.hidden = !allowed && !receiptVisible;
    if (!allowed) form.hidden=true;
    else if (confirmation?.hidden && !receiptVisible) form.hidden=false;
    const submit = $("registration-submit");
    if (submit) submit.disabled=!allowed;
    const checkbox = $("registration-rules-consent");
    if (checkbox) checkbox.required=allowed;
    const groupStatus = document.querySelectorAll(".round-head .badge");
    for (const badge of groupStatus) {
      if (!event.registration_enabled && badge.textContent?.trim().toLowerCase()==="aberta") {
        badge.textContent="Aguardando inscrições";
        badge.classList.remove("open");badge.classList.add("closed");
      }
    }
    const categoryStatus = document.querySelectorAll(".category .badge");
    for (const badge of categoryStatus) {
      if (!event.registration_enabled && badge.textContent?.trim()==="Vagas disponíveis") {
        badge.textContent="Inscrições fechadas";
        badge.classList.remove("open");badge.classList.add("closed");
      }
    }
    if (window.TLA_v42_lastEventId && window.TLA_v42_lastEventId!==event.id) {
      if (checkbox) checkbox.checked=false;
      acceptedForEvent=null;
    }
    window.TLA_v42_lastEventId=event.id;
  }
  function consentValid() {
    const box=$("registration-rules-consent");
    return Boolean(box && box.checked && box.checkValidity() &&
      window.TLA_v42_lastEventId && acceptedForEvent===window.TLA_v42_lastEventId);
  }
  window.TLA_V42_PUBLIC = Object.freeze({update,rules,consentValid});
  installConsent();
})();