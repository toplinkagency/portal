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
  // One floating action menu at a time; portal to body avoids clipping in cards.
  let activePopup=null;
  function closePopup(restoreFocus=true){
    if(!activePopup)return;
    const {trigger,popup,store}=activePopup;
    activePopup=null;
    for(const button of [...popup.children])store.append(button);
    popup.remove();
    trigger.setAttribute("aria-expanded","false");
    if(restoreFocus&&trigger.isConnected)trigger.focus({preventScroll:true});
  }
  function showPopup(trigger,store){
    if(activePopup?.trigger===trigger){closePopup();return;}
    closePopup(false);
    const popup=el("div",undefined,"v497-action-popup");
    popup.setAttribute("role","menu");
    popup.setAttribute("aria-label","Ações do participante");
    for(const button of [...store.children])popup.append(button);
    document.body.append(popup);
    trigger.setAttribute("aria-expanded","true");
    activePopup={trigger,popup,store};
    const rect=trigger.getBoundingClientRect();
    const width=Math.min(250,window.innerWidth-24);
    popup.style.width=width+"px";
    popup.style.left=Math.max(12,Math.min(window.innerWidth-width-12,rect.right-width))+"px";
    popup.style.top=(rect.bottom+popup.offsetHeight+6>window.innerHeight
      ?Math.max(12,rect.top-popup.offsetHeight-6):rect.bottom+6)+"px";
    popup.querySelector("button")?.focus({preventScroll:true});
    popup.addEventListener("click",event=>{
      if(event.target.closest("button"))queueMicrotask(()=>closePopup(false));
    },{once:true});
    popup.addEventListener("keydown",event=>{
      if(event.key!=="ArrowDown"&&event.key!=="ArrowUp")return;
      event.preventDefault();
      const buttons=[...popup.querySelectorAll("button:not(:disabled)")];
      const index=buttons.indexOf(document.activeElement);
      const delta=event.key==="ArrowDown"?1:-1;
      buttons[(index+delta+buttons.length)%buttons.length]?.focus();
    });
  }
  document.addEventListener("pointerdown",event=>{
    if(activePopup&&!activePopup.popup.contains(event.target)&&
       !activePopup.trigger.contains(event.target))closePopup(false);
  },true);
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&activePopup){event.preventDefault();closePopup();}
  });
  window.addEventListener("scroll",()=>closePopup(false),true);
  window.addEventListener("resize",()=>closePopup(false));
  // Clean up any floating menu if the underlying row is replaced by a refresh.
  new MutationObserver(()=>{
    if(activePopup&&!activePopup.trigger.isConnected)closePopup(false);
  }).observe(document.body,{childList:true,subtree:true});
  function mount(item, registration, supabase, reload, notify, eventId) {
    // Pending requests must only expose approve/reject in the participant row.
    // Transfers, replacements and removal become available after confirmation.
    if (registration.status!=="confirmed") return;
    const actions = el("div", undefined, "v471-participant-actions");
    const remove = el("button", "Remover participante", "secondary v481-compact-action");
    const replace = el("button", "Substituir participante", "secondary v481-compact-action");
    const transfer = el("button", "Transferir participante", "secondary v481-compact-action v494-transfer-trigger");
    remove.type = replace.type = transfer.type = "button";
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
    replace.addEventListener("click",async()=>{
      form.reset();
      try {
        const config=registration.sponsor_id||registration.sponsor_mode==="multiple"?await window.TLASponsorAdmin.configFor(supabase,eventId||registration.event_id):{mode:registration.sponsor_mode||"single"};
        category.replaceChildren(new Option("TLA","tla"));
        if(config.mode==="single")category.add(new Option("Sponsor","sponsor"));
        if(config.mode==="multiple")for(const m of config.members)category.add(new Option("Sponsor · "+m.name,m.id));
        category.add(new Option("Público","public"));
      }catch(e){notify(e.message);return;}
      category.value=registration.sponsor_id||registration.category;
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
      const member=["tla","sponsor","public"].includes(category.value)?null:category.value;
      const selectedCategory=member?"sponsor":category.value;
      if(!confirm("Substituir "+registration.participant_name+" (ID "+
        registration.poppo_id+") por "+newName+" (ID "+newId+
        ") na categoria "+category.options[category.selectedIndex].text+
        "?\nA operação será registada na auditoria."))return;
      submit.disabled=true;
      cancel.disabled=true;
      feedback.textContent="A confirmar substituição...";
      try{
        const {data,error}=await (window.TLARequirementAdmin?.rpc || ((c,n,a)=>c.rpc(n,a)))(supabase,(member||registration.sponsor_id)?"tla_sponsor_replace":"tla_v481_admin_replace_registration",{
          ...((member||registration.sponsor_id)?{p_sponsor_id:member}:{}),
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

    const transferDialog=el("dialog",undefined,"v481-replace-dialog v494-transfer-dialog");
    const transferForm=el("form",undefined,"v481-replace-form");
    transferForm.method="dialog";
    const transferHeading=el("h3","Transferir participante");
    transferHeading.id="v494-transfer-"+registration.registration_id;
    transferDialog.setAttribute("aria-labelledby",transferHeading.id);
    const transferIntro=el("p","Participante: "+registration.participant_name+
      " · ID "+registration.poppo_id+
      " · Grupo atual "+registration.round_number+
      " · Categoria "+registration.category+". O pagamento e o estado de inscrição serão preservados.","muted");
    const destinationLabel=el("label",undefined,"v481-field");
    destinationLabel.append(el("span","Novo grupo e horário (mesma categoria)"));
    const destination=document.createElement("select");
    destination.required=true;
    destination.setAttribute("aria-label","Grupo de destino");
    destinationLabel.append(destination);
    const changeLabel=el("label","Alterar a categoria ou o patrocinador de destino");
    const change=el("input");change.type="checkbox";changeLabel.prepend(change);changeLabel.hidden=!registration.sponsor_mode&&!registration.sponsor_id;
    destinationLabel.before(changeLabel);
    const transferMessage=el("p","", "message");
    transferMessage.setAttribute("role","status");
    const transferButtons=el("div",undefined,"v481-dialog-actions");
    const cancelTransfer=el("button","Cancelar","secondary");
    cancelTransfer.type="button";
    cancelTransfer.addEventListener("click",()=>transferDialog.close());
    const submitTransfer=el("button","Confirmar transferência");
    submitTransfer.type="submit";
    transferButtons.append(cancelTransfer,submitTransfer);
    transferForm.append(transferHeading,transferIntro,changeLabel,destinationLabel,transferMessage,transferButtons);
    transferDialog.append(transferForm);
    transfer.addEventListener("click",async()=>{
      transfer.disabled=true;
      destination.replaceChildren();
      transferMessage.textContent="A consultar vagas da mesma categoria...";
      const id=eventId || registration.event_id;
      try{
        if(!id)throw new Error("Evento não identificado.");
        const {data,error}=await supabase.rpc("tla_admin_get_rounds",{p_event_id:id});
        if(error)throw new Error(error.message);
        change.checked=false;
        function destinations(){
        destination.replaceChildren();
        const candidates=(data||[]).flatMap(round=>{
          const source=(round.categories||[]).flatMap(slot=>slot.category==="sponsor"&&round.sponsor_breakdown?.length?round.sponsor_breakdown:[slot]);
          return source.filter(slot=>Number(slot.available)>0 && (change.checked || slot.category===registration.category && (slot.sponsor_id||null)===(registration.sponsor_id||null)) && (round.number!==registration.round_number || slot.category!==registration.category || (slot.sponsor_id||null)!==(registration.sponsor_id||null)))
            .map(slot=>({round,slot,available:Number(slot.available)}));
        });
        for(const {round,slot,available} of candidates){
          const time=round.start_time?window.TLA_V471_EXPORT.formatTime(round.start_time):"Horário não definido";
          const option=new Option("Grupo "+round.number+" · "+time+" · "+window.TLASponsors.label(slot)+" · "+available+" vaga(s)",change.checked||slot.sponsor_id?[round.id,slot.category,slot.sponsor_id||""].join("|"):round.id);
          option.dataset.groupId=round.id;option.dataset.category=slot.category;option.dataset.sponsorId=slot.sponsor_id||"";destination.add(option);
        }
        transferMessage.textContent=candidates.length
          ?"Escolha o grupo de destino. A vaga atual será libertada automaticamente."
          :"Não existem vagas livres da categoria "+registration.category+" noutros grupos.";
        submitTransfer.disabled=!candidates.length;
        }
        change.onchange=destinations;destinations();transferDialog.showModal();
        if(destination.options.length)destination.focus();
      }catch(error){notify(error?.message||"Falha ao carregar os grupos.");}
      finally{transfer.disabled=false;}
    });
    transferForm.addEventListener("submit",async event=>{
      event.preventDefault();
      if(!destination.value||!transferForm.reportValidity())return;
      const label=destination.selectedOptions[0]?.textContent||"o grupo selecionado";
      if(!confirm("Transferir "+registration.participant_name+" para "+label+
        (change.checked?"?\nConfirma a elegibilidade para a categoria ou o patrocinador de destino?":"?")+"\nO pagamento será mantido."))return;
      submitTransfer.disabled=true;
      cancelTransfer.disabled=true;
      transferMessage.textContent="A transferir participante...";
      try{
        const {data,error}=await (window.TLARequirementAdmin?.rpc || ((c,n,a)=>c.rpc(n,a)))(supabase,registration.sponsor_id||change.checked?"tla_sponsor_transfer":"tla_v494_admin_transfer_registration",{
          ...(registration.sponsor_id||change.checked?{p_destination_category:destination.selectedOptions[0].dataset.category,p_sponsor_id:destination.selectedOptions[0].dataset.sponsorId||null,p_change_sponsor:change.checked}:{}),
          p_registration_id:registration.registration_id,
          p_destination_round_id:destination.selectedOptions[0].dataset.groupId
        });
        if(error||data?.success!==true)throw new Error(error?.message||"Transferência não confirmada.");
        transferDialog.close();
        await reload();
        notify("Transferido do Grupo "+data.from_group+" para o Grupo "+data.to_group+
          ". Vaga anterior libertada. Pagamento preservado.",true);
      }catch(error){
        transferMessage.textContent=error?.message||"Falha ao transferir participante.";
      }finally{submitTransfer.disabled=false;cancelTransfer.disabled=false;}
    });

    remove.addEventListener("click",async()=>{
      const paid=registration.payment_status==="paid"
        ?"\nPagamento PAGO fica no histórico; não há reembolso automático.":"";
      if(!confirm("Remover "+registration.participant_name+
        " · ID "+registration.poppo_id+"?\nSerá libertada a vaga "+
        registration.category+"."+paid))return;
      remove.disabled=true;
      replace.disabled=true;
      transfer.disabled=true;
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
      finally{remove.disabled=false;replace.disabled=false;transfer.disabled=false;}
    });
    const trigger=el("button","⋮","secondary v497-more-trigger");
    trigger.type="button";
    trigger.title="Gerir participante";
    trigger.setAttribute("aria-label","Ações de "+registration.participant_name);
    trigger.setAttribute("aria-haspopup","menu");
    trigger.setAttribute("aria-expanded","false");
    const store=el("div",undefined,"v497-actions-store");
    store.hidden=true;
    for(const button of [transfer,replace,remove]){
      button.setAttribute("role","menuitem");
      store.append(button);
    }
    remove.classList.add("v497-destructive");
    trigger.addEventListener("click",()=>showPopup(trigger,store));
    actions.append(trigger,store);
    item.append(actions,dialog,transferDialog);
  }
  window.TLA_V471_PARTICIPANTS=Object.freeze({mount});
})();
