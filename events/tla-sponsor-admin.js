(() => {
  "use strict";
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const action=(text,handler)=>{const b=el("button",text);b.type="button";b.className="secondary";b.onclick=handler;return b;};
  const wrap=(text,input)=>{const l=el("label",text);l.append(input);return l;};
  const empty=()=>({mode:"single",members:[],slots:[],registrations:[],waiting:[]});
  function createEditor(root,config=empty()) {
    const mode=el("select");
    for(const [k,v] of [["none","Sem patrocinadores"],["single","Patrocinador único"],["multiple","Múltiplos patrocinadores"]])mode.add(new Option(v,k));
    mode.value=config.mode;
    const rows=el("div"),mapping=el("div"), members=config.members.map(m=>({...m}));
    const choices={slots:{},registrations:{},waiting:{}};
    function drawMapping() {
      mapping.replaceChildren();
      if(mode.value!=="multiple")return;
      for(const type of ["slots","registrations","waiting"]){
        const records=config[type]||[];
        if(!records.length)continue;
        const section=el("details");
        section.append(el("summary",({slots:"Vagas por grupo",registrations:"Inscrições existentes",waiting:"Fila de espera"})[type]+" ("+records.length+")"));
        for(const entry of records) {
          const s=el("select");
          s.add(new Option("Selecione o patrocinador",""));
          for(const m of members)s.add(new Option(m.name||"Nome por preencher",m.id));
          s.value=choices[type][entry.id]||entry.sponsor_id||"";
          s.required=true;
          s.onchange=()=>{choices[type][entry.id]=s.value;};
          section.append(wrap(type==="slots"?"Grupo "+entry.group+" · Vaga "+entry.position:entry.name,s));
        }
        mapping.append(section);
      }
    }
    function render() {
      rows.replaceChildren();
      if(mode.value==="multiple"){
        for(const [i,m] of members.entries()){
          const line=el("div");line.className="sponsor-admin-line";
          const name=el("input");name.required=true;name.value=m.name;
          name.oninput=()=>{m.name=name.value;};name.onchange=drawMapping;
          const up=action("Subir",()=>{[members[i-1],members[i]]=[members[i],members[i-1]];render();});
          const down=action("Descer",()=>{[members[i+1],members[i]]=[members[i],members[i+1]];render();});
          up.disabled=!i;down.disabled=i===members.length-1;
          line.append(wrap("Nome do patrocinador",name),up,down,action("Remover",()=>{members.splice(i,1);render();}));rows.append(line);
        }
        rows.append(action("Adicionar patrocinador",()=>{members.push({id:crypto.randomUUID(),name:""});render();rows.querySelectorAll("input")[members.length-1]?.focus();}));
      }
      drawMapping();
    }
    mode.onchange=()=>{if(mode.value==="multiple"&&!members.length)members.push(...[1,2].map(()=>({id:crypto.randomUUID(),name:""})));render();};
    root.replaceChildren(wrap("Modalidade",mode),rows,mapping);render();
    return {read(){
      const selected=mode.value==="multiple"?members.map(m=>({id:m.id,name:m.name.trim().replace(/\s+/gu," ")})):[];
      if(mode.value==="multiple"&&(selected.length<2||selected.some(m=>!m.name)||new Set(selected.map(m=>m.name.toLocaleLowerCase())).size!==selected.length))throw Error("Indique pelo menos dois nomes diferentes.");
      if(mode.value==="multiple")for(const type of Object.keys(choices))for(const item of config[type]||[]){
        const id=choices[type][item.id]||item.sponsor_id;
        if(!selected.some(m=>m.id===id))throw Error("Atribua um patrocinador a cada vaga, inscrição e entrada na fila.");
      }
      return {p_mode:mode.value,p_members:selected,p_assignments:choices};
    }};
  }
  async function configFor(client,id) {
    const {data,error}=await client.rpc("tla_sponsor_config",{p_event_id:id});
    if(error)throw error;
    if(!data)throw Error("Configuração indisponível.");
    return data;
  }
  function mount(card,event,client,refresh) {
    const section=el("details");
    section.className="sponsor-admin-section";
    const head=el("summary","Configuração de patrocinadores");
    const content=el("div"),status=el("p");status.setAttribute("role","status");
    section.append(head,content,status);card.append(section);
    let loaded=false;
    async function render(){
      loaded=false;content.replaceChildren();status.textContent="A consultar patrocinadores…";
      try {
        const cfg=await configFor(client,event.event_id);
        const area=el("div"),editor=createEditor(area,cfg);
        const save=action("Guardar configuração",async()=>{
          try{const changes=editor.read();save.disabled=true;
            const {error}=await client.rpc("tla_set_sponsor_config",{p_event_id:event.event_id,...changes});if(error)throw error;
            await render();status.textContent="Configuração guardada.";refresh();
          }catch(e){status.textContent=e.message;}finally{save.disabled=false;}
        });
        content.append(area,save);
        if(cfg.mode==="multiple" && window.TLASponsorOperations)window.TLASponsorOperations.mount(content,status,event.event_id,client,cfg,render);
        loaded=true;status.textContent="";
      }catch(e){status.textContent=e.message;content.append(action("Tentar novamente",render));}
    }
    section.ontoggle=()=>{if(section.open&&!loaded)void render();};
  }
  function quantities(anchor,config,defaults={}) {
    const box=el("div");box.className="sponsor-quantities";
    const fields=config.members.map(m=>{
      const n=el("input");n.type="number";n.min="0";n.max="8";n.step="1";n.required=true;n.value=String(defaults[m.id]||0);
      n.dataset.sponsorId=m.id;box.append(wrap("Vagas · "+m.name,n));return n;
    });
    const sum=()=>{anchor.value=String(fields.reduce((a,n)=>a+Number(n.value||0),0));anchor.dispatchEvent(new Event("input",{bubbles:true}));};
    box.oninput=sum;anchor.closest("label").hidden=true;anchor.closest("label").after(box);sum();
  }
  function seats(container) {
    return [...container.querySelectorAll(".sponsor-quantities input")].flatMap(n=>{
      const count=Number(n.value);if(!Number.isInteger(count)||count<0||count>8)throw Error("Cada quantidade deve estar entre 0 e 8.");
      return Array(count).fill(n.dataset.sponsorId);
    });
  }
  window.TLASponsorAdmin={createEditor,configFor,mount,quantities,seats,empty};
})();
