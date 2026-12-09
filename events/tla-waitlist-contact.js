(() => {
  "use strict";
  let library;
  function load() {
    if (window.libphonenumber) return Promise.resolve();
    if (!library) library = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = "./libphonenumber-1.12.23.js?v=5.6.4";
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); library = null; reject(new Error("Falha ao carregar os países.")); };
      document.head.append(script);
    });
    return library;
  }
  function create() {
    const field = document.createElement("div");
    let contact;
    async function prepare() {
      try { await load(); if (contact) return; contact = build(); field.replaceChildren(contact.field); }
      catch { const retry = document.createElement("button"); retry.type = "button";
        retry.textContent = "Carregar campo opcional de WhatsApp"; retry.onclick = prepare; field.replaceChildren(retry); }
    }
    return {field,prepare,data:() => contact ? contact.data() : {}};
  }
  function build() {
    const phone = window.libphonenumber;
    const field = document.createElement("fieldset");
    field.className = "wait-contact";
    const legend = document.createElement("legend");
    legend.textContent = "WhatsApp (opcional)";
    const hint = document.createElement("p");
    hint.textContent = "Informe seu WhatsApp para facilitar o contato caso uma vaga seja liberada. Informar o número não dá prioridade na fila.";
    const privacy = document.createElement("small");
    privacy.textContent = "Seu número só poderá ser consultado pela administração autorizada do evento.";
    const country = document.createElement("select");
    country.setAttribute("aria-label", "País e código de telefone");
    const names = new Intl.DisplayNames(["pt-BR"], {type:"region"});
    const preferred = ["BR", "PT", "CO", "US"];
    const supported = phone.getCountries().filter(code => !preferred.includes(code));
    supported.sort((a,b) => names.of(a).localeCompare(names.of(b),"pt-BR"));
    for (const code of [...preferred,...supported]) {
      country.add(new Option(names.of(code) + " (+" + phone.getCountryCallingCode(code) + ")",code));
    }
    const input = document.createElement("input");
    input.id = "waitlist-whatsapp";
    input.type = "tel";
    input.autocomplete = "tel-national";
    input.maxLength = 32;
    input.setAttribute("aria-label", "Número do WhatsApp");
    input.placeholder = "(11) 99999-9999";
    const row = document.createElement("div");
    row.className = "wait-contact-number";
    row.append(country,input);
    const agreement = document.createElement("label");
    agreement.className = "v47-waitlist-consent";
    const accepted = document.createElement("input");
    accepted.type = "checkbox";
    agreement.append(accepted,document.createTextNode("Autorizo a administração a entrar em contato pelo WhatsApp sobre este evento."));
    function normalized() {
      if (!input.value.trim()) return null;
      const parsed = phone.parsePhoneNumberFromString(input.value,country.value);
      return parsed?.isPossible() && parsed.countryCallingCode === phone.getCountryCallingCode(country.value) ? parsed.number : null;
    }
    function sync() {
      const provided = Boolean(input.value.trim());
      agreement.hidden = !provided;
      accepted.required = provided;
      if (!provided) accepted.checked = false;
      input.setCustomValidity(provided && !normalized() ? "Confira o país e o número do WhatsApp com o código de área." : "");
    }
    input.addEventListener("input", () => {
      const raw = input.value;
      const end = input.selectionStart ?? raw.length;
      const digitsAfter = raw.slice(end).replace(/\D/g,"").length;
      const pasted = raw.trim().startsWith("+") ? phone.parsePhoneNumberFromString(raw) : null;
      if (pasted?.country) country.value = pasted.country;
      input.value = new phone.AsYouType(country.value).input(pasted?.nationalNumber || raw);
      let cursor = input.value.length;
      let left = digitsAfter;
      while (cursor && left) { if (/\d/.test(input.value[--cursor])) left--; }
      input.setSelectionRange(cursor,cursor);
      sync();
    });
    country.addEventListener("change", () => {
      input.placeholder = country.value === "BR" ? "(11) 99999-9999" : "Número com código de área";
      input.value = new phone.AsYouType(country.value).input(input.value.replace(/\D/g,""));
      accepted.checked = false;
      sync();
    });
    field.append(legend,hint,row,privacy,agreement);
    sync();
    return {field, data: () => input.value.trim() ? {whatsapp:normalized(),whatsapp_consent:accepted.checked} : {}};
  }
  window.TLAWaitlistContact = Object.freeze({create});
})();
