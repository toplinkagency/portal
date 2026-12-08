/* Admin-only booking. The database enforces event access and allocates the slot. */
(() => {
  "use strict";
  const categories={tla:"TLA",sponsor:"Sponsor",public:"Público"};
  function element(tag,text){
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function field(form,title,node){
    const label=element("label",title);label.append(node);form.append(label);node.required=true;
    return node;
  }
  function open(client,event,opener,onSaved){
    if(document.querySelector(".v52-manual-dialog"))return;
    const dialog=element("dialog");dialog.className="v52-manual-dialog";
    const form=element("form"),heading=element("h3","Adicionar participante");
    heading.id="v52-manual-title";dialog.setAttribute("aria-labelledby",heading.id);
    form.append(heading,element("p",event.event_name));
    const name=field(form,"Nome na Poppo Live",element("input"));name.minLength=2;name.maxLength=100;
    const id=field(form,"ID Poppo",element("input"));id.inputMode="numeric";id.pattern="[0-9]{1,30}";id.maxLength=30;
    const group=field(form,"Grupo e horário",element("select"));
    const category=field(form,"Categoria",element("select"));
    const note=element("p","A inscrição será aprovada e ocupará uma vaga no grupo escolhido.");
    const status=element("p");status.setAttribute("role","status");
    const retry=element("button","Atualizar vagas");retry.type="button";retry.className="secondary";
    const close=element("button","Cancelar");close.type="button";close.className="secondary";
    const save=element("button","Adicionar participante");save.type="submit";
    const footer=element("footer");footer.append(close,save);form.append(note,status,retry,footer);
    dialog.append(form);document.body.append(dialog);
    let options=[],busy=false,loading=false,intent=null;
    function setCategories(){
      const previous=category.value;
      category.replaceChildren(new Option("Selecione a categoria",""));
      for(const row of options.filter(r=>r.round_id===group.value)){
        category.add(new Option(window.TLASponsors.label(row)+" · "+row.available+(Number(row.available)===1?" vaga":" vagas"),row.sponsor_id||row.category));
      }
      if([...category.options].some(o=>o.value===previous))category.value=previous;
      if(category.options.length===2)category.selectedIndex=1;
      category.disabled=busy||!group.value;
      save.disabled=loading||busy||!category.value;
    }
    async function load(){
      if(loading||busy)return;
      loading=true;const previous=group.value;group.disabled=true;category.disabled=true;save.disabled=true;retry.disabled=true;
      status.textContent="A consultar vagas…";
      try{
        const {data,error}=await client.rpc("tla_v471_admin_available_slots",{p_event_id:event.event_id});
        if(error)throw error;
        options=(data||[]).filter(row=>Number(row.available)>0 && Object.hasOwn(categories,row.category));
        const groups=new Map(options.map(row=>[row.round_id,row]));
        group.replaceChildren(new Option("Selecione o grupo",""));
        for(const row of groups.values()){
          const time=row.start_time?window.TLA_V471_EXPORT.formatTime(row.start_time):"";
          group.add(new Option("Grupo "+row.round_number+(time?" · "+time:""),row.round_id));
        }
        if(groups.has(previous))group.value=previous;
        if(groups.size===1)group.selectedIndex=1;
        status.textContent=groups.size?"":"Sem vagas disponíveis neste evento.";
      }catch(error){options=[];group.replaceChildren();status.textContent=error.message||"Não foi possível consultar as vagas.";}
      finally{loading=false;group.disabled=!options.length;retry.disabled=false;setCategories();}
    }
    group.addEventListener("change",setCategories);category.addEventListener("change",setCategories);
    retry.onclick=load;close.onclick=()=>dialog.close();
    dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
    dialog.addEventListener("close",()=>{dialog.remove();if(opener.isConnected)opener.focus();},{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||loading||!form.reportValidity()||!category.value)return;
      const params={p_event_id:event.event_id,p_name:name.value.trim(),p_poppo_id:id.value.trim(),p_round_id:group.value,p_category:category.value};
      const selected=options.find(row=>row.round_id===group.value&&(row.sponsor_id||row.category)===category.value);
      if(!selected)return;
      if(selected.sponsor_id){params.p_category=selected.category;params.p_sponsor_id=selected.sponsor_id;}
      const fingerprint=JSON.stringify(params);
      if(!intent||intent.fingerprint!==fingerprint)intent={fingerprint,id:crypto.randomUUID()};
      busy=true;for(const control of [name,id,group,category,save,retry,close])control.disabled=true;
      status.textContent="A adicionar participante…";
      let saved=false;
      try{
        const {data,error}=await (window.TLARequirementAdmin?.rpc || ((c,n,a)=>c.rpc(n,a)))(client,selected.sponsor_id?"tla_sponsor_add_participant":"tla_admin_add_participant",{...params,p_request_id:intent.id});
        if(error)throw error;if(data!==intent.id)throw Error("Não foi possível confirmar a inscrição. Atualize os participantes.");
        saved=true;dialog.close();onSaved();
      }catch(error){status.textContent=error.message||"Falha ao adicionar participante. Tente novamente.";}
      finally{busy=false;if(!saved){for(const control of [name,id,group,category,save,retry,close])control.disabled=false;setCategories();}}
    };
    dialog.showModal();void load();
  }
  window.TLA_MANUAL_REGISTRATION=Object.freeze({open});
})();
