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
    if (trigger.disabled || trigger.hidden) return;
    if (installPrompt) {
      const current = installPrompt;
      installPrompt = null;
      trigger.disabled=true;trigger.setAttribute("aria-busy","true");
      try { await current.prompt(); await current.userChoice; return; }
      catch { /* The browser may have withdrawn its installation prompt. */ }
      finally { trigger.disabled=false;trigger.removeAttribute("aria-busy"); }
    }
    const ua=navigator.userAgent;
    instructions.textContent = ios
      ? "No Safari, toque em Partilhar e depois em Adicionar ao ecrã principal. Se aparecer Abrir como aplicação web, ative a opção e toque em Adicionar."
      : /Android/.test(navigator.userAgent)
        ? "No Android, abra o menu do navegador e escolha Instalar aplicação ou Adicionar ao ecrã principal. Se tiver de escolher, selecione Instalar. Um atalho simples apenas abre a página no navegador."
        : /Edg\//.test(ua) ? "No Edge, abra o menu (…) e procure Aplicações → Instalar este site como uma aplicação."
        : /Chrome\//.test(ua) ? "No Chrome, abra o menu ⋮ e procure Instalar página como aplicação em Transmitir, guardar e partilhar."
        : /Macintosh/.test(ua)&&/Safari\//.test(ua)&&!/Firefox\//.test(ua) ? "No Safari, abra Ficheiro → Adicionar à Dock, se disponível."
        : "Este navegador não disponibiliza a instalação direta. Para instalar o painel, abra-o no Chrome ou Edge. Um favorito apenas guarda o endereço.";
    help.showModal();
  });
  help.addEventListener("close", () => trigger.focus({preventScroll:true}));
  refresh();
})();
