/* TLA Events V4.3 — Cloudflare Turnstile verification at FINAL confirmation.
 * Tokens are single-use and expire after 5 minutes. Never submit without a
 * verified, fresh token; never keep tokens or visitor data in storage.
 */
(() => {
  "use strict";

  const SITE_KEY = "0x4AAAAAAFryZbTtLGzNVwh4";
  const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  const TOKEN_MAX_AGE_MS = 4 * 60 * 1000; // conservative (< Cloudflare 5min)
  const $ = id => document.getElementById(id);
  let scriptLoad = null;
  let widgetId = null;
  let currentToken = "";
  let verifiedAt = 0;
  let revision = 0;
  let verifying = false;

  function setStatus(message, failed = false) {
    const status = $("tla-security-status");
    if (status) {
      status.textContent = message;
      status.dataset.state = failed ? "failed" : "pending";
    }
    const retry = $("tla-security-retry");
    if (retry) retry.hidden = !failed;
  }

  function enableConfirm(ready) {
    ready = ready && (window.TLARequirement?.allowed() ?? true);
    const submit = $("confirmation-submit");
    if (submit) {
      submit.disabled = !ready;
      submit.style.opacity = ready ? "1" : "0.5";
      submit.style.cursor = ready ? "pointer" : "not-allowed";
    }
  }

  function invalidate() {
    currentToken = "";
    verifiedAt = 0;
    enableConfirm(false);
  }

  function loadTurnstile() {
    if (window.turnstile?.render && window.turnstile?.getResponse) {
      return Promise.resolve(window.turnstile);
    }
    if (scriptLoad) return scriptLoad;

    scriptLoad = new Promise((resolve, reject) => {
      const existing = document.getElementById("tla-turnstile-script");
      if (existing) existing.remove();
      const script = document.createElement("script");
      script.id = "tla-turnstile-script";
      script.src = SCRIPT_URL;
      script.async = true;
      const deadline = window.setTimeout(() => {
        script.remove();
        reject(new Error("Tempo limite ao carregar o Turnstile."));
      }, 15000);
      script.onload = () => {
        window.clearTimeout(deadline);
        if (window.turnstile?.render && window.turnstile?.getResponse) {
          resolve(window.turnstile);
        } else {
          reject(new Error("Turnstile não ficou disponível depois do carregamento."));
        }
      };
      script.onerror = () => {
        window.clearTimeout(deadline);
        script.remove();
        reject(new Error("O navegador não conseguiu carregar a verificação de segurança."));
      };
      document.head.append(script);
    }).catch(error => {
      scriptLoad = null; // manual retry should fetch the script again
      throw error;
    });
    return scriptLoad;
  }

  function removeWidget() {
    if (widgetId !== null) {
      try { window.turnstile?.remove?.(widgetId); } catch { /* no secret state */ }
      widgetId = null;
    }
    const container = $("tla-security-widget");
    if (container) container.replaceChildren();
  }

  async function prepare() {
    const currentRevision = ++revision;
    invalidate();
    removeWidget();
    verifying = true;
    setStatus("Carregando verificação de segurança...");
    const panel = $("registration-confirmation");
    const container = $("tla-security-widget");
    if (!panel || panel.hidden || !container) {
      verifying = false;
      return;
    }
    try {
      const turnstile = await loadTurnstile();
      if (currentRevision !== revision || panel.hidden) return;
      setStatus("Verificando navegador. Conclua o desafio, caso seja solicitado.");

      const options = {
        sitekey: SITE_KEY,
        action: "tla_register",
        theme: "dark",
        size: "flexible",
        callback: token => {
          if (currentRevision !== revision || panel.hidden) return;
          currentToken = typeof token === "string" ? token : "";
          verifiedAt = Date.now();
          verifying = false;
          enableConfirm(Boolean(currentToken));
          if (currentToken) setStatus("Verificação concluída. Pode confirmar sua inscrição.");
          else setStatus("A verificação não devolveu uma confirmação válida.", true);
        },
        "expired-callback": () => {
          if (currentRevision !== revision) return;
          invalidate();
          setStatus("A verificação expirou. Clique em Tentar novamente.", true);
        },
        "timeout-callback": () => {
          if (currentRevision !== revision) return;
          invalidate();
          setStatus("A verificação demorou muito. Clique em Tentar novamente.", true);
        },
        "error-callback": code => {
          if (currentRevision !== revision) return true;
          invalidate();
          // Do not display raw codes to visitors; they are diagnostic only.
          console.warn("TLA_TURNSTILE_CLIENT_ERROR", typeof code === "string" ? code.slice(0,32) : "unknown");
          setStatus("Não foi possível verificar este navegador. Confira a conexão e clique em Tentar novamente.", true);
          return true;
        }
      };

      widgetId = turnstile.render(container, options);
      if (widgetId === undefined || widgetId === null) {
        throw new Error("Não foi possível iniciar a verificação.");
      }
      window.setTimeout(() => {
        if (currentRevision === revision && !panel.hidden && !currentToken) {
          // A slow interactive challenge may still succeed; offer recovery
          // without submitting or automatically refreshing it.
          setStatus("A verificação está demorando. Conclua o desafio ou clique em Tentar novamente.", true);
        }
      }, 20000);
    } catch (error) {
      if (currentRevision !== revision) return;
      invalidate();
      verifying = false;
      console.warn("TLA_TURNSTILE_LOAD_FAILED", error instanceof Error ? error.name : "unknown");
      setStatus("A verificação não carregou. Verifique a conexão, desative bloqueadores para este site ou tente novamente.", true);
    }
  }

  function getToken() {
    if (!currentToken || widgetId === null || verifying || Date.now() - verifiedAt >= TOKEN_MAX_AGE_MS) {
      invalidate();
      if (!verifying) setStatus("A verificação não está pronta ou expirou. Clique em Tentar novamente.", true);
      return "";
    }
    let liveToken = "";
    try { liveToken = window.turnstile?.getResponse?.(widgetId) || ""; } catch { /* no token */ }
    if (liveToken !== currentToken) {
      invalidate();
      setStatus("A verificação expirou. Clique em Tentar novamente.", true);
      return "";
    }
    return currentToken;
  }

  function onBack() {
    ++revision;
    invalidate();
    removeWidget();
    verifying = false;
    setStatus("A verificação será iniciada ao voltar à confirmação.");
  }

  function onResult(success) {
    // Successful inscription is already final: do not ask for another challenge.
    if (success) {
      onBack();
      return;
    }
    // A verification token may have been used at the server, so ALWAYS
    // request a fresh token before another attempt. Never auto-resubmit.
    prepare();
  }

  function initialize() {
    const retry = $("tla-security-retry");
    if (retry) retry.addEventListener("click", prepare);
    enableConfirm(false);
    setStatus("A verificação será iniciada depois de rever seus dados.");
  }
  window.TLA_TURNSTILE = Object.freeze({ prepare, getToken, onBack, onResult, sync: () => enableConfirm(Boolean(currentToken) && Boolean(getToken())) });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
