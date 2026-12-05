/* TLA Events V4.8.1 — compact, auditable participant operations. */
(() => {
  "use strict";
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const makeField = (title, type, options = {}) => {
    const wrapper = el("label", undefined, "v481-field");
    wrapper.append(el("span", title));
    const input = document.createElement("input");
    input.type = type;
    input.required = true;
    input.minLength = options.minLength ?? 1;
    input.maxLength = options.maxLength ?? 100;
    if (options.pattern) input.pattern = options.pattern;
    if (options.inputMode) input.inputMode = options.inputMode;
    input.autocomplete = "off";
    wrapper.append(input);
    return {wrapper, input};
  };
  function mount(item, registration, supabase, reload, notify) {
    if (!["pending","confirmed"].includes(registration.status)) return;
    const actions = el("div", undefined, "v471-participant-actions");
    const remove = el("button", "Remover participante", "secondary v481-compact-action");
    const replace = el("button", "Substituir participante", "secondary v481-compact-action");
    remove.type = replace.type = "button";
    const dialog = el("dialog", undefined, "v481-replace-dialog");
    dialog.setAttribute("aria-labelledby","v481-replace-"+registration.registration_id);
    const form = el("form", undefined, "v481-replace-form");
    form.method="dialog";
    const heading=el("h3", "Substituir participante");
    heading.id="v481-replace-"+registration.registration_id;
    const description=el("p","Atual: "+registration.participant_name+
      " · ID "+registration.poppo_id+
      " · Grupo "+registration.round_number,"muted");
    const name=makeField("Novo nome (Poppo Live)","text",{minLength:2,maxLength:100});
    const poppo=makeField("Novo ID Poppo","text",{
      minLength:1,maxLength:30,pattern:"[0-9]{1,30}",inputMode:"numeric"
    });
    const categoryLabel=el("label",undefined,"v481-field");
    categoryLabel.append(el("span","Categoria do novo participante"));
    const category=document.createElement("select");
    category.required=true;
    for(const [id,title] of [
      ["tla","TLA"],["sponsor","Sponsor"],["public","Público"]
    ])category.add(new Option(title,id));
    category.value=registration.category;
    categoryLabel.append(category);
    const note=el("p",undefined,"muted");
    const updateNote=()=>{
      note.textContent=category.value==="public"
        ? "Se existir taxa de inscrição, o novo participante ficará PENDENTE de pagamento. Não herdará pagamentos anteriores."
        : "A inscrição não exige estado de pagamento público. É necessária uma vaga livre desta categoria no mesmo grupo se houver mudança.";
    };
    category.addEventListener("change",updateNote);
    updateNote();
    const feedback=el("p","", "message");
    feedback.setAttribute("role","status");
    const buttons=el("div",undefined,"v481-dialog-actions");
    const cancel=el("button","Cancelar","secondary");
    cancel.type="button";
    cancel.addEventListener("click",()=>dialog.close());
    const submit=el("button","Confirmar substituição");
    submit.type="submit";
    buttons.append(cancel,submit);
    form.append(heading,description,name.wrapper,poppo.wrapper,categoryLabel,note,feedback,buttons);
    dialog.append(form);
    replace.addEventListener("click",()=>{
      form.reset();
      category.value=registration.category;
      feedback.textContent="";
      updateNote();
      dialog.showModal();
      name.input.focus();
    });
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      if(!form.reportValidity())return;
      const newName=name.input.value.trim();
      const newId=poppo.input.value.trim();
      if(newName.length<2 || !/^[0-9]{1,30}$/.test(newId) ||
        newId===registration.poppo_id) {
        feedback.textContent="Indique um nome válido e outro ID Poppo.";return;
      }
      const selectedCategory=category.value;
      if(!confirm("Substituir "+registration.participant_name+" (ID "+
        registration.poppo_id+") por "+newName+" (ID "+newId+
        ") na categoria "+category.options[category.selectedIndex].text+
        "?\nA operação será registada na auditoria."))return;
      submit.disabled=true;
      cancel.disabled=true;
      feedback.textContent="A confirmar substituição...";
      try{
        const {data,error}=await supabase.rpc("tla_v481_admin_replace_registration",{
          p_registration_id:registration.registration_id,
          p_name:newName,p_poppo_id:newId,p_category:selectedCategory
        });
        if(error||data?.success!==true)throw new Error(
          error?.message||"Substituição não confirmada.");
        dialog.close();
        await reload();
        notify("Participante substituído. Categoria: "+
          category.options[category.selectedIndex].text+
          (data.payment_status==="pending"?" · 🔴 PENDENTE":"")+".",true);
      }catch(error){feedback.textContent=error?.message||"Falha ao substituir participante.";}
      finally{submit.disabled=false;cancel.disabled=false;}
    });
    remove.addEventListener("click",async()=>{
      const paid=registration.payment_status==="paid"
        ?"\nPagamento PAGO fica no histórico; não há reembolso automático.":"";
      if(!confirm("Remover "+registration.participant_name+
        " · ID "+registration.poppo_id+"?\nSerá libertada a vaga "+
        registration.category+"."+paid))return;
      remove.disabled=true;
      replace.disabled=true;
      notify("A remover participante...");
      try{
        const {data,error}=await supabase.rpc("tla_v481_admin_remove_registration",{
          p_registration_id:registration.registration_id
        });
        if(error||data?.success!==true)throw new Error(
          error?.message||"Remoção não confirmada.");
        await reload();
        notify("Participante removido. Vaga "+data.released_category+" libertada.",true);
      }catch(error){notify(error?.message||"Não foi possível remover o participante.");}
      finally{remove.disabled=false;replace.disabled=false;}
    });
    actions.append(remove,replace);
    item.append(actions,dialog);
  }
  window.TLA_V471_PARTICIPANTS=Object.freeze({mount});
})();
