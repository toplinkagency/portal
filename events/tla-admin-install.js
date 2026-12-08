(() => {
  "use strict";
  const trigger = document.getElementById("install-admin");
  const help = document.getElementById("admin-install-help");
  const instructions = help.querySelector("p");
  const standalone = matchMedia("(display-mode: standalone)");
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let installPrompt = null;
  let installed = false;
  function refresh() {
    trigger.hidden = installed || standalone.matches || navigator.standalone === true;
  }
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    refresh();
  });
  window.addEventListener("appinstalled", () => { installed = true; installPrompt = null; refresh(); });
  standalone.addEventListener("change", refresh);
  trigger.addEventListener("click", async () => {
    if (installPrompt) {
      const current = installPrompt;
      installPrompt = null;
      try { await current.prompt(); await current.userChoice; return; }
      catch { /* The browser may have withdrawn its installation prompt. */ }
    }
    instructions.textContent = ios
      ? "No Safari, toque em Partilhar e depois em Adicionar ao ecrã principal. Se aparecer Abrir como aplicação web, ative a opção e toque em Adicionar."
      : /Android/.test(navigator.userAgent)
        ? "No Chrome, abra o menu ⋮ e escolha Instalar aplicação ou Adicionar ao ecrã principal."
        : "No Edge, abra o menu e procure Aplicações → Instalar este site como uma aplicação. No Chrome, abra o menu e procure a opção de instalação em Transmitir, guardar e partilhar.";
    help.showModal();
  });
  help.addEventListener("close", () => trigger.focus({preventScroll:true}));
  refresh();
})();
