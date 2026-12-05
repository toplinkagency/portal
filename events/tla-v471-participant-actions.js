/* TLA Events V4.7.1 — audited participant actions. */
(() => {
  "use strict";
  const make = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const field = (labelText, value, options = {}) => {
    const label = make("label", labelText);
    const input = make("input");
    input.value = value || "";
    input.required = true;
    input.maxLength = options.maxLength || 100;
    input.minLength = options.minLength || 2;
    if (options.pattern) input.pattern = options.pattern;
    if (options.numeric) input.inputMode = "numeric";
    input.autocomplete = "off";
    label.append(input);
    return { label, input };
  };
  function mount(item, registration, supabase, reload, notify) {
    if (!["pending","confirmed"].includes(registration.status)) return;
    const actions = make("div", undefined, "v471-participant-actions");
    const remove = make("button", "Remover participante", "secondary");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      const reason = prompt(
        "Motivo para remover " + registration.participant_name +
        " (5 a 500 caracteres):"
      );
      if (reason === null) return;
      const explanation = reason.trim();
      if (explanation.length < 5 || explanation.length > 500) {
        notify("Indique um motivo entre 5 e 500 caracteres."); return;
      }
      const paid = registration.payment_status === "paid"
        ? "\nATENÇÃO: Pagamento PAGO registado. A remoção não gera reembolso." : "";
      if (!confirm(
        "Remover " + registration.participant_name +
        " · ID " + registration.poppo_id + "?\n" +
        "A vaga " + registration.category + " voltará a ficar livre." + paid
      )) return;
      remove.disabled = true;
      notify("A remover participante...");
      try {
        const { data, error } = await supabase.rpc(
          "tla_v471_admin_remove_registration",
          { p_registration_id: registration.registration_id, p_reason: explanation }
        );
        if (error || data?.success !== true) throw new Error(
          error?.message || "A remoção não foi confirmada."
        );
        await reload();
        notify("Participante removido. Vaga " +
          data.released_category + " libertada.", true);
      } catch (error) {
        notify(error?.message || "Não foi possível remover o participante.");
      } finally { remove.disabled = false; }
    });
    const details = make("details", undefined, "v471-replace-panel");
    details.append(make("summary", "Substituir participante"));
    const form = make("form", undefined, "v471-replace-form");
    const name = field("Novo nome (Poppo Live)", "", {maxLength:100});
    const poppo = field("Novo ID Poppo", "", {
      maxLength:30, minLength:1, pattern:"[0-9]{1,30}", numeric:true
    });
    const reason = field("Motivo administrativo", "", {
      minLength:5, maxLength:500
    });
    const note = make("p", "A vaga, o grupo e a categoria são mantidos. " +
      "Se houver taxa pública, o pagamento do novo participante ficará PENDENTE. " +
      "O estado PAGO e o consentimento anterior não são transferidos.", "muted");
    const send = make("button", "Confirmar substituição");
    send.type = "submit";
    const feedback = make("p", "", "message");
    feedback.setAttribute("role", "status");
    form.append(name.label, poppo.label, reason.label, note, send, feedback);
    details.append(form);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const nameValue = name.input.value.trim();
      const idValue = poppo.input.value.trim();
      const reasonValue = reason.input.value.trim();
      if (!nameValue || !/^[0-9]{1,30}$/.test(idValue) ||
          reasonValue.length < 5 || reasonValue.length > 500 ||
          idValue === registration.poppo_id) {
        feedback.textContent = "Indique outro ID Poppo e um motivo válido.";
        return;
      }
      if (!confirm("Substituir " + registration.participant_name + " (ID " +
        registration.poppo_id + ") por " + nameValue + " (ID " + idValue +
        ")?\nA substituição ficará registada na auditoria.")) return;
      send.disabled = true;
      feedback.textContent = "A substituir participante...";
      try {
        const { data, error } = await supabase.rpc(
          "tla_v471_admin_replace_registration", {
            p_registration_id:registration.registration_id,
            p_name:nameValue, p_poppo_id:idValue, p_reason:reasonValue
          }
        );
        if (error || data?.success !== true) throw new Error(
          error?.message || "Substituição não confirmada."
        );
        await reload();
        notify("Participante substituído com sucesso.", true);
      } catch (error) {
        feedback.textContent = error?.message || "Erro ao substituir participante.";
      } finally { send.disabled = false; }
    });
    actions.append(remove, details);
    item.append(actions);
  }
  window.TLA_V471_PARTICIPANTS = Object.freeze({mount});
})();
