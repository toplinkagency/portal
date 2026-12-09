(() => {
  "use strict";
  const {el,icon,title,confirm:preview,formatted} = window.TLARequirement;
  const example = "Você precisa atender a pelo menos uma das opções abaixo:\n\n• Opção A – Nível de riqueza 10 ou superior + mínimo de 10 horas mensais.\n\n• Opção B – Nível de transmissão 6 ou superior + mínimo de 10 horas mensais.";
  const states = {participant:"Requisito confirmado",exempt:"Não aplicável",prior:"Sem confirmação registada — anterior à ativação",admin:"Sem confirmação registada — inscrição administrativa"};
  function button(label, fn) {
    const b = el("button",label); b.type="button"; b.className="secondary"; b.onclick=fn;
    return b;
  }
  function planned(config) {
    const choices=[{key:"tla",label:"TLA"}];
    if(config.mode!=="none") choices.push({key:"sponsor",label:config.mode==="multiple"?"Sponsor · Todos os patrocinadores":"Sponsor"});
    if(config.mode==="multiple") for(const m of config.members) choices.push({key:m.id,label:m.name || "Patrocinador sem nome"});
    choices.push({key:"public",label:"Público"});
    return choices;
  }
  function scopeLabel(enabled,scope,options){
    if(!enabled)return "Desativado";
    const general=options.filter(o=>["public","sponsor","tla"].includes(o.key));
    const named=scope.filter(k=>!["public","sponsor","tla"].includes(k));
    const label=scope.length===1?({tla:"TLA",sponsor:"Sponsor",public:"Público"}[scope[0]]||"1 patrocinador"):
      general.length&&general.every(o=>scope.includes(o.key))?"Todas as categorias":
      named.length===scope.length?named.length+" patrocinadores":named.length?"Seleção mista":scope.length+" categorias";
    return "Ativado · "+label;
  }
  function shell(root) {
    const section=el("details"), summary=el("summary"), badge=el("span","Desativado"), area=el("div");
    section.className="req-editor sponsor-admin-section"; badge.className="req-summary";
    summary.append(icon(),el("span",title),badge);section.append(summary,area);root.append(section);
    if(root.matches(".event-card"))window.TLAEventManagement?.section(section,"clipboard-check",title,badge);
    return {section,badge,area};
  }
  function editor(box,initial,getOptions) {
    const {badge,area}=box;
    const enabled=el("input"),toggle=el("label"),fields=el("div"),options=el("fieldset");
    enabled.type="checkbox";enabled.checked=initial.enabled===true;
    toggle.className="req-check";toggle.append(enabled,el("span","Ativar requisito mínimo de participação"));
    fields.className="req-fields";
    const text=el("textarea"), label=el("label","Texto do requisito"), count=el("small");
    text.value=initial.body??""; label.append(text);
    let seeded=initial.body!=null, selected=new Set(initial.audience??(getOptions().some(o=>o.key==="tla")?["tla"]:[]));
    const tools=el("div");tools.className="req-tools";
    for(const [name,left,right] of [["Negrito","**","**"],["Lista numerada","1. ",""],["Lista com marcadores","• ",""]])tools.append(button(name,()=>{
      const from=text.selectionStart,to=text.selectionEnd;
      text.setRangeText(left+text.value.slice(from,to)+right,from,to,"end");updateCount();text.focus();
    }));
    function updateCount(){count.textContent=Array.from(text.value).length+" / 3000 caracteres";}
    function read(){
      if(enabled.checked && (!selected.size || !/[\p{L}\p{N}]/u.test(text.value)))throw Error("Preencha o requisito e selecione pelo menos uma categoria.");
      if(Array.from(text.value).length>3000 || /<\s*[/!?a-z]/i.test(text.value))throw Error("Utilize texto sem HTML, com até 3000 caracteres.");
      return {enabled:enabled.checked,body:text.value,audience:[...selected]};
    }
    function refresh(){
      const available=getOptions();
      const keys=new Set(available.map(o=>o.key));
      selected=new Set([...selected].filter(k=>keys.has(k)));
      options.replaceChildren(el("legend","Categorias abrangidas"));
      for(const {key,label} of available){
        const check=el("input");check.type="checkbox";
        const named=!["public","sponsor","tla"].includes(key);
        check.disabled=named && selected.has("sponsor");
        check.checked=selected.has(key)||check.disabled;
        check.onchange=()=>{
          if(check.checked){
            if(key==="sponsor") for(const k of selected) if(!["public","sponsor","tla"].includes(k)) selected.delete(k);
            selected.add(key);
          }else selected.delete(key);
          refresh();
          [...options.querySelectorAll("input")][available.findIndex(o=>o.key===key)]?.focus();
        };
        const item=el("label");item.className="req-check";item.append(check,el("span",label));options.append(item);
      }
      // In an existing event the header describes the saved configuration.
      if(!box.section.closest(".event-card"))badge.textContent=scopeLabel(enabled.checked,[...selected],available);
      fields.hidden=!enabled.checked;
    }
    enabled.onchange=()=>{if(enabled.checked&&!seeded){text.value=example;seeded=true;updateCount();}refresh();};
    text.oninput=updateCount;
    const restore=button("Restaurar texto de exemplo",()=>{text.value=example;seeded=true;updateCount();});
    const message=el("p");message.setAttribute("role","status");
    const show=button("Pré-visualizar requisito",async()=>{try{read();await preview({body:text.value});}catch(e){message.textContent=e.message;}});
    fields.append(options,tools,label,count,restore,show);
    if(initial.has_entries) fields.append(el("p","As alterações aplicam-se às próximas inscrições. As declarações anteriores mantêm a versão original."));
    area.replaceChildren(toggle,fields,message);updateCount();refresh();
    return {read,refresh,message};
  }
  function create(root,config) {
    root.replaceChildren();
    const box=shell(root);
    const ui=editor(box,{},()=>planned(config()));
    box.section.ontoggle=()=>{if(box.section.open)ui.refresh();};
    return ui;
  }
  function mount(card,event,client){
    const box=shell(card);const eid=event.event_id;
    box.badge.textContent="A consultar…";
    let initial;
    function summary(){return initial??=client.rpc("tla_requirement_settings",{p_event_id:eid}).then(result=>{
      if(!result.error){
        const c=result.data, scope=c.audience||[], options=c.options||[];
        box.badge.textContent=scopeLabel(c.enabled,scope,options);
        box.badge.dataset.status=c.enabled?"active":"inactive";
      }else {box.badge.dataset.status="error";box.badge.textContent="Estado indisponível";}
      return result;
    }).catch(error=>{box.badge.dataset.status="error";box.badge.textContent="Estado indisponível";return {error};});}
    card.querySelector(".v481-event-toggle")?.addEventListener("click",summary,{once:true});
    let first=true;
    let busy=false,loaded=false;
    async function load(){
      if(busy)return;busy=true;box.area.textContent="A carregar…";
      try{
        const {data,error}=await (first?summary():client.rpc("tla_requirement_settings",{p_event_id:eid}));first=false;
        if(error)throw error;
        const opts=data.options.length?data.options:planned(await window.TLASponsorAdmin.configFor(client,eid));
        box.badge.textContent=scopeLabel(data.enabled,data.audience||[],opts);
        box.badge.dataset.status=data.enabled?"active":"inactive";
        const ui=editor(box,data,()=>opts);
        if(!data.options.length)box.area.append(el("p","Rascunho. Defina as vagas dos grupos antes de abrir as inscrições ou a lista de espera."));
        const save=button("Guardar requisito",async()=>{
          try{save.disabled=true;const c=ui.read();
            const {error}=await client.rpc("tla_save_requirement",{p_event_id:eid,p_previous:data.id,p_enabled:c.enabled,p_body:c.body,p_audience:c.audience});
            if(error)throw error;await load();box.area.append(el("p","Requisito guardado."));
          }catch(e){ui.message.textContent=e.message;}finally{save.disabled=false;}
        });
        box.area.append(save);loaded=true;
      }catch(e){box.area.replaceChildren(el("p",e.message),button("Tentar novamente",load));}
      finally{busy=false;}
    }
    box.section.ontoggle=()=>{if(box.section.open&&!loaded)void load();};
  }
  function appendInfo(container,info,eid,client){
    if (!info || info.state === "exempt" || !Object.hasOwn(states, info.state)) return;
    const details=el("details"),summary=el("summary"),body=el("div");
    details.className="req-indicator";summary.append(icon(),el("span",states[info.state]));
    details.append(summary,body);container.append(details);
    details.ontoggle=async()=>{
      if(!details.open)return;
      body.replaceChildren(el("p",["Categoria "+({tla:"TLA",public:"Público",sponsor:"Sponsor"}[info.category]||""),info.revision&&"Versão "+info.revision,info.at&&new Date(info.at).toLocaleString("pt-PT")].filter(Boolean).join(" · ")));
      if(info.version_id){
        const {data,error}=await client.rpc("tla_requirement_history",{p_event_id:eid,p_version:info.version_id});
        if(details.open)body.append(error?el("p","Não foi possível consultar a versão."):formatted(data?.body));
      }
    };
  }
  async function rpc(client,name,args) {
    const promote=["tla_sponsor_promote_waitlist","tla_v471_admin_promote_waitlist"].includes(name);
    const result=promote ? await client.rpc("tla_acknowledge_admin_operation",{p_action:name,p_args:args,p_version:null}) : await client.rpc(name,args);
    if(result.error?.code!=="P5502")return result;
    if(!window.confirm("O participante passa a estar abrangido por um requisito. Confirma que assume a responsabilidade por esta operação? A sua ação ficará registada como administrativa."))return {data:null,error:{message:"Operação cancelada."}};
    return client.rpc("tla_acknowledge_admin_operation",{p_action:name,p_args:args,p_version:result.error.details});
  }
  window.TLARequirementAdmin={create,mount,appendInfo,rpc,states};
})();
