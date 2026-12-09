(() => {
  "use strict";
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const action=(text,handler)=>{const b=el("button",text);b.type="button";b.className="secondary";b.onclick=handler;return b;};
  const wrap=(text,input)=>{const l=el("label",text);l.append(input);return l;};
  const empty=()=>({mode:"single",members:[],slots:[],registrations:[],waiting:[]});
  function createEditor(root,config=empty()) {
    let mode=config.mode;
    const modes=el("fieldset");
    modes.className="sponsor-mode";
    modes.append(el("legend","Modalidade"));
    const group="sponsor-mode-"+crypto.randomUUID();
    for(const [value,title] of [["none","Sem patrocinadores"],["single","Patrocinador único"],["multiple","Múltiplos patrocinadores"]]){
      const radio=el("input");
      radio.type="radio";radio.name=group;radio.value=value;radio.checked=value===mode;
      const label=el("label");
      label.append(radio,document.createTextNode(title));modes.append(label);
      radio.onchange=()=>{
        mode=value;
        if(mode==="multiple"&&!members.length)members.push(...[1,2].map(()=>({id:crypto.randomUUID(),name:""})));
        render();
      };
    }
    const rows=el("div"),mapping=el("div"), members=config.members.map(m=>({...m}));
    const choices={slots:{},registrations:{},waiting:{}};
    function drawMapping() {
      mapping.replaceChildren();
      if(mode!=="multiple")return;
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
      if(mode==="multiple"){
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
      root.dispatchEvent(new CustomEvent("sponsor-choices",{bubbles:true}));
    }
    root.replaceChildren(modes,rows,mapping);render();
    return {choices:()=>({mode,members}),read(){
      const selected=mode==="multiple"?members.map(m=>({id:m.id,name:m.name.trim().replace(/\s+/gu," ")})):[];
      if(mode==="multiple"&&(selected.length<2||selected.some(m=>!m.name)||new Set(selected.map(m=>m.name.toLocaleLowerCase())).size!==selected.length))throw Error("Indique pelo menos dois nomes diferentes.");
      if(mode==="multiple")for(const type of Object.keys(choices))for(const item of config[type]||[]){
        const id=choices[type][item.id]||item.sponsor_id;
        if(!selected.some(m=>m.id===id))throw Error("Atribua um patrocinador a cada vaga, inscrição e entrada na fila.");
      }
      return {p_mode:mode,p_members:selected,p_assignments:choices};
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
    const badge=el("span","A consultar…");
    head.append(badge);
    window.TLAEventManagement?.section(section,"handshake","Configuração de patrocinadores",badge);
    let loaded=false,pending=null;
    function settings(){
      if(pending)return pending;
      pending=configFor(client,event.event_id).then(cfg=>{
        if(!["none","single","multiple"].includes(cfg.mode))throw Error("Configuração indisponível.");
        badge.dataset.status=cfg.mode==="none"?"inactive":"info";
        badge.textContent=cfg.mode==="none"?"Sem patrocinadores":cfg.mode==="single"?"Sponsor único":cfg.members.length+" patrocinadores";
        return cfg;
      }).catch(e=>{badge.dataset.status="error";badge.textContent="Estado indisponível";throw e;}).finally(()=>{pending=null;});
      return pending;
    }
    card.querySelector(".v481-event-toggle")?.addEventListener("click",()=>void settings().catch(()=>{}),{once:true});
    async function render(){
      loaded=false;content.replaceChildren();status.textContent="A consultar patrocinadores…";
      try {
        const cfg=await settings();
        const area=el("div"),editor=createEditor(area,cfg);
        const save=action("Guardar configuração",async()=>{
          try{const changes=editor.read();save.disabled=true;
            const {error}=await (window.TLARequirementAdmin?.rpc || ((c,n,a)=>c.rpc(n,a)))(client,"tla_set_sponsor_config",{p_event_id:event.event_id,...changes});if(error)throw error;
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
