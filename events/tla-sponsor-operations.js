(() => {
  "use strict";
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  function mount(root,status,id,client,config,refresh){
    const box=el("details"), title=el("summary","Inscrições, libertação de vagas e estatísticas");
    const sponsor=el("select"), group=el("select"), stats=el("div");
    sponsor.setAttribute("aria-label","Patrocinador");group.setAttribute("aria-label","Grupo para libertação");
    sponsor.add(new Option("Todos os patrocinadores",""));group.add(new Option("Todos os grupos",""));
    for(const m of config.members)sponsor.add(new Option(m.name+(m.is_open?" · Aberto":" · Fechado"),m.id));
    const groups=new Map(config.slots.map(s=>[s.round_id,s.group]));
    for(const [key,n] of groups)group.add(new Option("Grupo "+n,key));
    box.append(title,sponsor,group);
    const controls=[];
    const call=async(action,ids=null)=>{
      const {data,error}=await client.rpc("tla_sponsor_operations",{p_event_id:id,p_action:action,p_sponsor_id:sponsor.value||null,p_round_id:action==="preview"||action==="release"?group.value||null:null,p_slots:ids,...(action==='release'?{p_request_id:crypto.randomUUID()}:{})});
      if(error)throw error;return data;
    };
    for(const [action,label] of [["open","Abrir inscrições"],["close","Fechar inscrições"],["release","Libertar vagas para Público"]]){
      const b=el("button",label);b.type="button";b.className="secondary";controls.push(b);
      b.onclick=async()=>{
        for(const c of [sponsor,group,...controls])c.disabled=true;
        try{
          let ids=null;
          const name=sponsor.selectedOptions[0].textContent;
          let question=label+" · "+name+"?";
          if(action==="release"){
            ids=await call("preview");if(!ids.length){status.textContent="Sem vagas livres para libertar.";return;}
            question="Converter definitivamente "+ids.length+" vaga(s) de "+name+" em vagas para Público, em "+group.selectedOptions[0].textContent+"?";
          }
          if(!await window.tlaConfirmWaitlist(question,b))return;
          const result=await call(action,ids);
          await refresh();status.textContent="Alteração confirmada. Registos alterados: "+result.affected+".";
        }catch(e){status.textContent=e.message;}finally{for(const c of [sponsor,group,...controls])c.disabled=false;}
      };
      box.append(b);
    }
    box.append(stats);root.append(box);
    if(groups.size){
      const quota=el("details"),selector=el("select"),fields=el("div"),save=el("button","Guardar distribuição");
      const feedback=el("p");feedback.setAttribute("role","status");save.type="button";save.className="secondary";
      selector.setAttribute("aria-label","Aplicar distribuição ao grupo");
      for(const [key,n] of groups)selector.add(new Option("Grupo "+n,key));
      selector.add(new Option("Todos os grupos",""));
      function renderFields(){
        fields.replaceChildren();
        const sample=selector.value||groups.keys().next().value;
        for(const m of config.members){
          const field=el("label","Vagas · "+m.name);const input=el("input");
          input.type="number";input.min="0";input.max="8";input.step="1";input.required=true;
          input.value=String(config.slots.filter(s=>s.round_id===sample&&s.sponsor_id===m.id).length);
          input.dataset.owner=m.id;field.append(input);fields.append(field);
        }
      }
      selector.onchange=renderFields;renderFields();
      save.onclick=async()=>{
        const quantities={};
        for(const input of fields.querySelectorAll("input")){if(!input.reportValidity())return;quantities[input.dataset.owner]=input.valueAsNumber;}
        if(!await window.tlaConfirmWaitlist("Aplicar a distribuição a "+selector.selectedOptions[0].textContent+"? As vagas ocupadas serão preservadas.",save))return;
        save.disabled=true;
        try{
          const {data,error}=await client.rpc("tla_redistribute_sponsor_slots",{p_event_id:id,p_round_id:selector.value||null,p_quantities:quantities});if(error)throw error;
          await refresh();status.textContent="Distribuição guardada. Vagas alteradas: "+data+".";
        }catch(e){feedback.textContent=e.message;}finally{save.disabled=false;}
      };
      quota.append(el("summary","Redistribuir vagas entre patrocinadores"),selector,fields,save,feedback);root.append(quota);
    }
    box.ontoggle=async()=>{
      if(!box.open)return;
      try{const rows=await call("metrics");stats.replaceChildren();
        for(const r of rows)stats.append(el("p",r.name+" · "+r.available+"/"+r.total+" vagas livres · "+r.confirmed+" aprovadas · "+r.pending+" pendentes · "+r.waiting+" em espera · "+r.released+" libertadas · ocupação "+r.occupancy+"%"));
      }catch(e){status.textContent=e.message;}
    };
  }
  window.TLASponsorOperations=Object.freeze({mount});
})();
