/* TLA Events · Pilar 02. Every mutation is revalidated by the database. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const scope = "America/Sao_Paulo";
  const clock = new Intl.DateTimeFormat("pt-PT",{timeZone:scope,dateStyle:"short",timeStyle:"short"});
  const kinds = {publish:"Publicar evento",open:"Abrir inscrições",close:"Encerrar inscrições",release:"Libertar vagas"};
  const cats = {all:"Gerais",tla:"TLA",sponsor:"Sponsor",public:"Público"};
  const states = {draft:"Por confirmar",scheduled:"Agendada",review:"Requer revisão",failed:"Falhou",done:"Executada",cancelled:"Cancelada"};
  const reason = {release_window_expired:"Passaram os 15 minutos. Reveja e reagende a libertação.",permission_revoked:"Permissão revogada",event_expired:"Prazo do evento terminado"};
  let api, superUser=false, generation=0, reloadEvents, fetching=false, dialog, catalog=[], counts={};
  const stamp = date => date ? clock.format(new Date(date))+" BRT" : "—";
  const titleOf = o => kinds[o.kind]+(o.kind==="publish"?"":" · "+(o.sponsor_name?"Sponsor · "+o.sponsor_name:cats[o.category]));
  const asState = o => o.paused && o.state==="scheduled"?"Pausada":o.state==="done"&&o.affected===0?"Executada sem alterações":states[o.state];
  const el = (tag,txt,cls) => {const e=document.createElement(tag); if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;};
  function button(label,fn) {
    const b=el("button",label,"secondary");b.type="button";
    b.addEventListener("click",async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){issue(e);}finally{b.disabled=false;}});return b;
  }
  function field(parent,label,input) {const l=el("label",label);input.setAttribute("aria-label",label);l.append(input);parent.append(l);return input;}
  function input(type,value="") {const e=el("input");e.type=type;e.value=value;return e;}
  function select(options,value) {const e=el("select");for(const [v,t] of Object.entries(options))e.add(new Option(t,v));if(value!==undefined)e.value=value;return e;}
  function message(parent,txt){const e=el("p",txt,"v5a-note");e.setAttribute("role","status");parent.append(e);return e;}
  function issue(err){const e=dialog?.querySelector(".v5a-feedback")||byId("v5a-feedback");if(e)e.textContent=err?.message||"Falha de comunicação. Tente novamente.";}
  async function rpc(name,args) {
    const token=generation,client=api;if(!client)throw Error("Sessão terminada");
    const {data,error}=await client.rpc(name,args);
    if(token!==generation)throw Error("Sessão alterada");
    if(error){if(error.code==="42501"||error.code==="PGRST301"){dialog?.close();catalog=[];counts={};countsLoaded=false;byId("v5a-overview").replaceChildren();window.TLA_V496_NOTIFICATIONS?.automations?.([]);}const friendly=error.code==="P0001"?error.message:error.code==="23505"?"Já existe uma programação equivalente.":error.code==="42501"?"Sem permissão para esta operação.":"Não foi possível concluir o pedido. Atualize e tente novamente.";
      throw Error(friendly);}return data;
  }
  function modal(title) {
    dialog?.close();const d=el("dialog",undefined,"v5a-dialog");const h=el("h2",title);h.id="v5a-dialog-title";d.setAttribute("aria-labelledby",h.id);
    const head=el("div",undefined,"v5a-bar");head.append(h,button("Fechar",()=>d.close()));const body=el("div",undefined,"v5a-body");
    const feedback=message(d,"");feedback.classList.add("v5a-feedback");feedback.setAttribute("aria-live","polite");d.prepend(head,body);
    document.body.append(d);dialog=d;d.addEventListener("close",()=>{d.remove();if(dialog===d)dialog=null;},{once:true});d.showModal();return body;
  }
  const view=(event=null,filters={})=>rpc("tla_v5_automation_view",{p_event:event,p_filters:filters});
  const mutate=(event,action,data)=>rpc("tla_v5_automation_command",{p_event:event,p_action:action,p_data:{...data,confirmed:true}});
  function row(parent,op,fn){const line=el("div",undefined,"v5a-row");const txt=el("div");
    txt.append(el("strong",titleOf(op)),el("small",(op.event_name?op.event_name+" · ":"")+stamp(op.due_at)+" · "+asState(op)));
    line.append(txt,button("Gerir",fn));parent.append(line);}
  async function refresh() {
    if(!api||fetching||document.hidden)return;let token=generation;fetching=true;
    try{
      const data=await view();if(!data||!Array.isArray(data.top))throw Error("Resumo indisponível. Tente atualizar.");
      if(Array.isArray(data.events))catalog=data.events;counts=data.event_counts||{};countsLoaded=true;countsFailed=false;
      for(const summary of document.querySelectorAll("summary[data-automation-event]"))summarize(summary);
      const box=byId("v5a-overview");box.replaceChildren();message(box,data.scheduled+" agendadas · "+data.done7+" executadas nos últimos 7 dias · "+data.failed+" por resolver");
      for(const op of data.top)row(box,op,()=>operation(op));
      if(!data.top.length)message(box,"Sem automatizações.");
      const infra=byId("v5a-engine");if(infra&&superUser&&data.engine){const e=data.engine;
        infra.textContent=(e.enabled?(e.last?(Date.now()-Date.parse(e.last)>180000?"Última execução em atraso":"Agendador operacional"):"A aguardar a primeira execução"):"Agendador desativado")+" · "+stamp(e.last)+" · "+e.overdue+" em atraso";}
      byId("v5a-feedback").textContent="";
      const notes=await rpc("tla_v5_automation_notices",{p_read:null});window.TLA_V496_NOTIFICATIONS?.automations?.(notes||[]);
    }catch(e){if(token===generation){
      countsFailed=true;
      for(const badge of document.querySelectorAll(".automation-count")){badge.dataset.status="error";badge.textContent="Estado indisponível";}
      issue(e);
    }}finally{if(token===generation)fetching=false;}
  }
  function localValue(iso){const parts=Object.fromEntries(new Intl.DateTimeFormat("sv-SE",{timeZone:scope,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(iso)).map(p=>[p.type,p.value]));
    return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour+":"+parts.minute;}
  function eventOptions(){return Object.fromEntries(catalog.map(e=>[e.event_id,e.event_name]));}
  async function manager(id=null,eventName=null,focusId=null) {
    const body=modal(eventName?"Automatizações · "+eventName:"Centro de automatizações");
    const filters=el("div",undefined,"v5a-grid");body.append(filters);
    const ev=field(filters,"Evento",select({"":"Todos",...eventOptions()},id||""));
    if(id&&!ev.value){ev.add(new Option(eventName||"Evento selecionado",id));ev.value=id;}
    const kind=field(filters,"Operação",select({"":"Todas",...kinds})),state=field(filters,"Estado",select({"":"Todos",...states}));
    const sort=field(filters,"Ordenar",select({next:"Próxima execução",recent:"Recentes",fail:"Falhas primeiro"}));
    const from=field(filters,"De",input("date")),to=field(filters,"Até",input("date"));const list=el("div");body.append(list);
    let page=0,serial=0;
    async function paint(){const seq=++serial;list.replaceChildren();message(list,"A carregar…");
      const d=await view(ev.value||null,{kind:kind.value,state:state.value,from:from.value,to:to.value,sort:sort.value,page});
      if(!body.isConnected||seq!==serial)return;list.replaceChildren();
      if(ev.value){list.append(button("Agendar operação",()=>schedule(ev.value)),button(d.paused?"Retomar automatizações":"Pausar automatizações",async()=>{
        if(!confirm(d.paused?"Retomar? As operações vencidas ficam para revisão.":"Pausar as automatizações deste evento?"))return;
        await mutate(ev.value,d.paused?"resume":"pause",{});await paint();void refresh();}));}
      if(d.first_start)message(list,"Início do evento · "+stamp(d.first_start));
      if(!d.items.length)message(list,"Sem operações para os filtros selecionados.");
      for(const op of d.items)row(list,op,()=>operation(op));
      if(page>0)list.append(button("Anterior",()=>{page--;return paint();}));if((page+1)*40<d.total)list.append(button("Seguinte",()=>{page++;return paint();}));
      if(focusId){const op=d.items.find(o=>o.id===focusId);focusId=null;if(op)await operation(op);}
    }
    for(const f of [ev,kind,state,sort,from,to])f.onchange=()=>{page=0;void paint().catch(issue);};await paint();
  }
  async function operation(o){
    const body=modal(titleOf(o));message(body,o.event_name+" · "+stamp(o.due_at)+" · "+asState(o));
    if(o.reason)message(body,reason[o.reason]||o.reason);
    if(o.affected!=null)message(body,"Alterações efetuadas: "+o.affected);
    if(["draft","scheduled","review","failed"].includes(o.state)){
      body.append(button(o.state==="draft"?"Rever e ativar":"Editar programação",()=>schedule(o.event_id,o)));
      for(const [action,label] of [["cancel","Cancelar programação"],...(o.state==="scheduled"?[["now","Executar agora"]]:["failed","review"].includes(o.state)?[["retry","Tentar novamente"]]:[])]){
        body.append(button(label,async()=>{if(!confirm(label+"? "+o.event_name+" · "+titleOf(o)+" · "+stamp(o.due_at)+
          (o.kind==="release"&&action!=="cancel"?" · A conversão de vagas livres é irreversível.":"")))return;
          if(action==="now"||action==="retry")message(body,"Em execução…");
          const result=await mutate(o.event_id,action,{id:o.id,revision:o.revision});void refresh();await operation({...result,event_name:o.event_name});}));
      }
    }
    const hist=await view(o.event_id,{history:o.id});if(!body.isConnected)return;
    const actions={pause:"Pausa",resume:"Retoma",transient_retry:"Nova tentativa automática",create:"Agendada",edit:"Alterada",cancel:"Cancelada",now:"Execução antecipada",retry:"Nova tentativa",done:"Executada",review:"Enviada para revisão",failed:"Falhou",manual_execution:"Execução manual",scheduled_execution:"Execução agendada"};
    body.append(el("h3","Histórico"));for(const h of hist.history)message(body,stamp(h.at)+" · "+(actions[h.action]||h.action)+(h.actor_name?" · "+h.actor_name:"")+(h.reason?" · "+(reason[h.reason]||h.reason):"")+(h.details?.scheduled_at?" · Prevista para "+stamp(h.details.scheduled_at):""));
  }
  async function schedule(id,o=null){
    const body=modal(o?"Editar programação":"Agendar operação");const data=await view(id);if(!body.isConnected)return;
    const form=el("form");body.append(form);const kind=field(form,"Operação",select(kinds,o?.kind||"publish"));
    const category=field(form,"Categoria",select(cats));const when=field(form,"Data e hora de Brasília",input("datetime-local",o?localValue(o.due_at):""));when.required=true;
    if(o?.suggested_at){message(form,"Horário recalculado pela regra do template: "+stamp(o.suggested_at));form.append(button("Usar horário recalculado",()=>{when.value=localValue(o.suggested_at);when.dispatchEvent(new Event("input",{bubbles:true}));}));}
    const note=message(form,"");
    function options(){category.replaceChildren();for(const [k,v] of Object.entries(cats))if(kind.value==="publish"?k==="all":kind.value==="release"?["sponsor","tla"].includes(k):true)category.add(new Option(v,k));
      if(kind.value!=="publish")for(const m of data.sponsors||[])category.add(new Option("Sponsor · "+m.name,m.id));
      if(o&&[...category.options].some(x=>x.value===(o.sponsor_id||o.category)))category.value=o.sponsor_id||o.category;explain();}
    const member=()=>(data.sponsors||[]).find(m=>m.id===category.value);
    const target=()=>member()?{category:"sponsor",sponsor_id:member().id,sponsor_name:member().name}:{category:category.value};
    function explain(){note.textContent=kind.value==="release"?(member()?.free??data.release_counts?.[category.value]??0)+" vagas livres elegíveis agora. Público: "+(data.release_counts?.public??0)+" → "+((data.release_counts?.public??0)+(member()?.free??data.release_counts?.[category.value]??0))+" vagas livres estimadas. A quantidade é recalculada na execução. A libertação é irreversível e admite até 15 minutos de atraso.":"";}
    kind.onchange=options;category.onchange=explain;options();const timeline=el("div");form.append(timeline);
    const submit=el("button","Rever cronograma");submit.type="submit";form.append(submit);let revision=0,requestId=o?.id||crypto.randomUUID();
    form.oninput=()=>{revision++;timeline.replaceChildren();};
    form.onsubmit=e=>{e.preventDefault();const version=revision;timeline.replaceChildren();const entries=data.items.filter(x=>x.id!==o?.id&&["draft","scheduled"].includes(x.state)).map(x=>[localValue(x.due_at),titleOf(x)]);
      entries.push([when.value,titleOf({kind:kind.value,...target()})]);entries.sort((a,b)=>a[0].localeCompare(b[0]));
      timeline.append(el("h3","Cronograma em BRT"));for(const [d,t] of entries)message(timeline,d.replace("T"," ")+" · "+t);
      timeline.append(button("Confirmar programação",async()=>{if(version!==revision)return;
        await mutate(id,o?"edit":"create",{id:requestId,revision:o?.revision,kind:kind.value,...target(),local_at:when.value,preserve_rule:!!o?.suggested_at&&when.value===localValue(o.suggested_at)});
        void refresh();await manager(id);}));};
  }
  let countsLoaded=false,countsFailed=false;
  function summarize(summary,x=counts[summary.dataset.automationEvent]){
    const badge=summary.querySelector(".automation-count");
    if(!badge)return;
    if(countsFailed&&!x){badge.textContent="Estado indisponível";badge.dataset.status="error";return;}
    badge.textContent=x?.paused?"Pausadas":x?.failed?x.failed+" por resolver":x?.scheduled===1?"1 agendada":
      x?.scheduled?x.scheduled+" agendadas":countsLoaded||x?"Sem agendamentos":"A consultar…";
    badge.dataset.status=x?.paused||x?.failed?"attention":x?.scheduled?"info":"inactive";
  }
  const previewDate=new Intl.DateTimeFormat("pt-PT",{timeZone:scope,day:"2-digit",month:"2-digit",year:"2-digit"});
  const previewTime=new Intl.DateTimeFormat("pt-PT",{timeZone:scope,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  function paintEventSchedule(list,status,data){
    if(!Array.isArray(data?.items))throw Error("Cronograma indisponível. Tente novamente.");
    const scheduled=data.items.filter(o=>o.state==="scheduled").sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at)||String(a.id).localeCompare(String(b.id)));
    const total=Number.isSafeInteger(data.total)&&data.total>=scheduled.length?data.total:scheduled.length;
    list.replaceChildren();
    status.textContent=total?total+(total===1?" operação programada":" operações programadas"):"Nenhuma automatização agendada.";
    for(const o of scheduled.slice(0,5)){
      const line=el("li",undefined,"v5a-preview-row"),when=el("time",undefined,"v5a-preview-when");
      when.dateTime=o.due_at;
      const date=new Date(o.due_at);
      when.append(el("strong",previewDate.format(date)),el("small",previewTime.format(date)+" BRT"));
      const detail=el("div",undefined,"v5a-preview-detail");
      detail.append(el("strong",kinds[o.kind]||"Operação"),el("small",o.sponsor_name?"Sponsor · "+o.sponsor_name:(cats[o.category]||"Gerais")));
      const state=el("span",data.paused||o.paused?"Pausada":"Agendada","v5a-preview-state");
      state.dataset.state=data.paused||o.paused?"paused":"scheduled";
      line.append(when,detail,state);list.append(line);
    }
    list.hidden=!scheduled.length;
    if(total>Math.min(scheduled.length,5))status.textContent+=" · "+(total-Math.min(scheduled.length,5))+" adicionais em Ver cronograma";
  }
  function mount(card,event){const panel=el("details",undefined,"v5a-event");const summary=el("summary","Automatizações do evento");
    const badge=el("span","A consultar…","automation-count");summary.append(badge);panel.append(summary);
    window.TLAEventManagement?.section(panel,"zap","Automatizações do evento",badge);
    summary.dataset.automationEvent=event.event_id;summarize(summary);
    const area=el("div");panel.append(area);card.append(panel);
    area.append(button("Duplicar evento",()=>copyWizard("event",{event:event.event_id})));
    if(superUser)area.append(button("Guardar como template",()=>copyWizard("template",{event:event.event_id})));
    if(!event.archived){area.append(button("Ver cronograma",()=>manager(event.event_id,event.event_name)),button("Agendar operação",()=>schedule(event.event_id)));}
    const preview=el("div",undefined,"v5a-preview"),status=message(preview,""),list=el("ol",undefined,"v5a-preview-list");
    status.classList.add("v5a-preview-summary");list.setAttribute("aria-label","Operações programadas em BRT");list.hidden=true;preview.append(list);area.append(preview);
    let request=0;
    panel.addEventListener("toggle",async()=>{
      const serial=++request;if(!panel.open||!api)return;
      const currentGeneration=generation;status.textContent="A carregar cronograma…";list.replaceChildren();list.hidden=true;
      try{
        const d=await view(event.event_id,{state:"scheduled",sort:"next"});
        if(serial!==request||currentGeneration!==generation||!panel.open||!panel.isConnected)return;
        summarize(summary,d);paintEventSchedule(list,status,d);
      }catch(e){
        if(serial!==request||currentGeneration!==generation||!panel.open||!panel.isConnected)return;
        list.replaceChildren();list.hidden=true;badge.dataset.status="error";badge.textContent="Estado indisponível";status.textContent=e.message;
      }
    });}
  function configEditor(host,config){
    const base=field(host,"Nome base do evento",input("text",config.base||""));
    function area(label,key){const x=el("textarea");x.rows=2;x.value=config[key]||"";return field(host,label,x);}
    const desc=area("Descrição","description"),rules=area("Regulamento","rules"),prize=area("Prémios","prize");
    const fee=field(host,"Taxa pública em moedas",input("number",config.fee??""));fee.min=1000;fee.step=1000;
    const waiting=field(host,"Lista de espera configurada",input("checkbox"));waiting.checked=!!config.waiting;
    const groups=el("div"),rulesBox=el("div");const readers=[],automations=[];
    function numeric(parent,label,value,min,max){const x=field(parent,label,input("number",value));x.min=min;x.max=max;x.required=true;return x;}
    function group(v){const line=el("fieldset",undefined,"v5a-grid");line.append(el("legend","Grupo"));
      const day=numeric(line,"Dias após a data",v.day??0,0,2),time=field(line,"Hora BRT",input("time",v.time||"19:00"));
      const seats=["tla","sponsor","public"].map(k=>numeric(line,cats[k],v[k]??0,0,8));
      if(config.sponsor_mode==="multiple"){const quantities={};for(const id of v.sponsor_slots||[])quantities[id]=(quantities[id]||0)+1;window.TLASponsorAdmin.quantities(seats[1],config,quantities);}
      if(config.sponsor_mode==="none")seats[1].closest("label").hidden=true;
      line.append(button("Remover grupo",()=>line.remove()));groups.append(line);readers.push(()=>line.isConnected?{day:Number(day.value),time:time.value,tla:+seats[0].value,sponsor:+seats[1].value,public:+seats[2].value,...(config.sponsor_mode==="multiple"?{sponsor_slots:window.TLASponsorAdmin.seats(line)}:{})}:null);}
    function relative(v){const line=el("fieldset",undefined,"v5a-grid");line.append(el("legend","Regra relativa"));
      const k=field(line,"Operação",select(kinds,v.kind||"publish")),c=field(line,"Categoria",select({...cats,...Object.fromEntries((config.members||[]).map(m=>[m.id,"Sponsor · "+m.name]))},v.sponsor_id||v.category||"all"));
      const mode=field(line,"Referência",select({day:"Dias da data do evento",minutes:"Minutos do primeiro grupo"},v.mode||"day"));
      const offset=numeric(line,"Desvio (negativo para antes)",v.offset??-1,-525600,525600);const tm=field(line,"Hora BRT",input("time",v.time||"13:00"));
      mode.onchange=()=>{tm.parentElement.hidden=mode.value!=="day";};mode.onchange();
      line.append(button("Remover regra",()=>line.remove()));rulesBox.append(line);automations.push(()=>line.isConnected?{kind:k.value,...((config.members||[]).some(m=>m.id===c.value)?{category:"sponsor",sponsor_id:c.value}:{category:c.value}),mode:mode.value,offset:Number(offset.value),...(mode.value==="day"?{time:tm.value}:{})}:null);}
    host.append(groups,button("Adicionar grupo",()=>group({tla:1})),rulesBox,button("Adicionar regra relativa",()=>relative({})));
    for(const g of config.groups||[])group(g);for(const r of config.automations||[])relative(r);
    return ()=>({sponsor_mode:config.sponsor_mode||"single",members:config.members||[],base:base.value,description:desc.value,rules:rules.value,prize:prize.value,fee:fee.value?Number(fee.value):null,
      waiting:waiting.checked,groups:readers.map(f=>f()).filter(Boolean),automations:automations.map(f=>f()).filter(Boolean)});
  }
  async function copyWizard(mode,source={},edit=false){
    const body=modal(edit?"Editar template":mode==="template"?"Guardar template":source.template?"Utilizar template":"Duplicar evento");
    const c=source.event||source.template?await rpc("tla_v5_library",{p_action:"source",p_data:source}):{groups:[],automations:[]};
    if(!body.isConnected)return;
    const form=el("form");body.append(form);const name=field(form,mode==="template"?"Nome do template":"Nome do novo evento",input("text",edit?c.title:mode==="event"?c.base||"":""));
    name.required=true;name.minLength=3;name.maxLength=mode==="template"?100:150;
    const day=field(form,mode==="event"?"Nova data do evento":"Data de referência para pré-visualização",input("date",localValue(Date.now()).slice(0,10)));day.required=true;
    const first=field(form,"Ajustar hora inicial (opcional, BRT)",input("time"));const editable=el("details");
    editable.append(el("summary","Configuração de grupos, prémios e regras"));form.append(editable);
    const getSettings=configEditor(editable,c);const boxes={};
    {const set=el("fieldset",undefined,"v5a-checks");set.append(el("legend","Informações a copiar"));
      for(const [key,text] of Object.entries({description:"Descrição",rules:"Regulamento",prize:"Prémios",groups:"Grupos, horários, capacidade e categorias",fee:"Taxa",waiting:"Configuração da lista de espera",banner:"Banner independente",automations:"Regras de automatização inativas"})){
        const box=field(set,text,input("checkbox"));box.checked=key==="banner"?!!c.banner:true;if(key==="banner"&&!c.banner)box.disabled=true;boxes[key]=box;
      }form.append(set);}
    let upload;
    if(mode==="template"){upload=field(form,"Novo banner quadrado (opcional, até 15 MB)",input("file"));upload.accept="image/png,image/jpeg,image/webp";
      upload.onchange=()=>{boxes.banner.disabled=!c.banner&&!upload.files.length;boxes.banner.checked=!!upload.files.length||!!c.banner;};}
    const stage=el("div");const ok=el("button","Pré-visualizar");ok.type="submit";form.append(ok,stage);
    let intent=null;const reset=()=>{intent=null;stage.replaceChildren();};form.addEventListener("input",reset);
    form.onsubmit=async ev=>{ev.preventDefault();ok.disabled=true;try{
      const config=getSettings();
      const file=boxes.banner.checked?upload?.files[0]:null;let ext=null;
      if(file){ext=({"image/png":"png","image/jpeg":"jpg","image/webp":"webp"})[file.type];
        if(!ext||file.size<1||file.size>15728640)throw Error("Escolha um PNG, JPEG ou WebP até 15 MB.");
        const image=new Image(),url=URL.createObjectURL(file);try{image.src=url;await image.decode();if(image.naturalWidth!==image.naturalHeight)throw Error("O banner deve ser quadrado.");}finally{URL.revokeObjectURL(url);}}
      intent=crypto.randomUUID();const request=intent;const d=await rpc("tla_v5_copy",{p_action:"prepare",p_data:{...source,request,mode,title:name.value,editing:edit?source.template:null,version:edit?c.version:null,upload:ext,
        day:day.value,first_time:first.value||null,fields:Object.keys(boxes).filter(k=>boxes[k].checked),settings:config}});
      if(intent!==request||!body.isConnected)return;stage.replaceChildren();stage.append(el("h3",name.value+" · "+day.value));
      message(stage,"Confirme a distribuição estrutural das vagas. As categorias originais recuperáveis do histórico estão incluídas.");
      for(const [i,g] of d.preview.groups.entries())message(stage,"Grupo "+(i+1)+" · "+stamp(g.starts_at)+" · TLA "+g.tla+" / "+(d.config.sponsor_mode==="multiple"?(d.config.members||[]).map(m=>m.name+" "+(g.sponsor_slots||[]).filter(id=>id===m.id).length).join(" / "):"Sponsor "+g.sponsor)+" / Público "+g.public);
      for(const o of d.preview.operations)message(stage,stamp(o.due_at)+" · "+titleOf(o)+(Date.parse(o.due_at)<=Date.now()?" · Horário vencido, rever":" · Por confirmar"));
      message(stage,"Prémios: "+(d.config.prize||"—")+" · Taxa: "+(d.config.fee||0)+" · Lista de espera: "+(d.config.waiting?"Sim":"Não"));
      let assetCopied=false;
      stage.append(button(mode==="template"?"Confirmar e guardar template":"Confirmar e criar rascunho",async()=>{
        if(intent!==request)return;
        if(d.to&&!assetCopied){const bucket=api.storage.from("tla-event-banners");let blob=file;
          if(!blob){const sourceBlob=await bucket.download(d.from);if(sourceBlob.error)throw sourceBlob.error;blob=sourceBlob.data;}
          const saved=await bucket.upload(d.to,blob,{contentType:blob.type,upsert:false});
          if(saved.error&&String(saved.error.statusCode)!=="409"&&!/already exists/i.test(saved.error.message))throw saved.error;assetCopied=true;}
        const result=await rpc("tla_v5_copy",{p_action:"commit",p_data:{request,confirmed:true}});
        if(!result.complete)throw Error("Criação não confirmada");if(mode==="template"){await library();return;}
        const done=modal("Rascunho criado");message(done,name.value+" · inscrições fechadas");
        done.append(button("Abrir gestão do evento",async()=>{dialog.close();byId("v5-nav").querySelector('[data-view="management"]').click();await reloadEvents();
          const card=document.querySelector('[data-event-id="'+result.id+'"]');if(card){const outer=card.closest("details");if(outer)outer.open=true;
          if(card.dataset.v481Collapsed==="true")card.querySelector(".v481-event-toggle")?.click();card.scrollIntoView({block:"start"});}}));void refresh();}));
    }catch(e){issue(e);}finally{ok.disabled=false;}};
  }
  async function cleanUnusedBanners(){
    const paths=await rpc("tla_v5_asset_cleanup",{});if(!Array.isArray(paths)||!paths.length)return;
    const {error}=await api.storage.from("tla-event-banners").remove(paths);if(error)throw error;
  }
  async function library(){
    const body=modal("Templates de eventos");const data=await rpc("tla_v5_library",{p_action:"list",p_data:{}});if(!body.isConnected)return;
    if(superUser)void cleanUnusedBanners().catch(issue);
    if(superUser)body.append(button("Novo template",()=>copyWizard("template")));
    const search=field(body,"Pesquisar por nome",input("search")),sort=field(body,"Ordenar",select({name:"Nome",recent:"Atualização recente"}));
    const grid=el("div",undefined,"v5a-library");body.append(grid);
    function paint(){grid.replaceChildren();const filtered=data.filter(t=>t.title.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
      if(sort.value==="recent")filtered.sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated));
      if(!filtered.length)message(grid,"Sem templates para apresentar.");
      for(const t of filtered){const card=el("article",undefined,"v5a-template");card.append(el("h3",t.title));
        message(card,t.groups+" grupos · "+t.capacity+" vagas · "+t.rules+" regras");message(card,"Atualizado "+stamp(t.updated));
        card.append(button("Utilizar template",()=>copyWizard("event",{template:t.id})));
        if(superUser)card.append(button("Editar",()=>copyWizard("template",{template:t.id},true)),button("Eliminar",async()=>{
          if(!confirm("Eliminar o template “"+t.title+"”? Os eventos criados continuam disponíveis."))return;
          await rpc("tla_v5_library",{p_action:"delete",p_data:{template:t.id,version:t.version,confirmed:true}});await library();}));grid.append(card);}
    }
    search.oninput=paint;sort.onchange=paint;paint();
  }
  async function beforeManual(id){
    if(!counts[id]?.scheduled)return;
    const d=await view(id,{state:"scheduled"});if(!d.items.length)return;
    const body=modal("Programações associadas");message(body,"Uma alteração manual pode colocar estas operações em revisão. Pode gerir o cronograma antes de continuar.");
    for(const o of d.items)message(body,stamp(o.due_at)+" · "+titleOf(o));
    const activeDialog=dialog;const proceed=await new Promise(resolve=>{
      activeDialog.addEventListener("close",()=>resolve(false),{once:true});
      body.append(button("Continuar e rever conflitos",()=>{resolve(true);activeDialog.close();}),
        button("Gerir programações",()=>{resolve(false);return manager(id);}));
    });if(!proceed)throw Error("Alteração manual interrompida.");
  }
  function stop(){generation++;api=null;superUser=false;reloadEvents=null;catalog=[];counts={};countsLoaded=false;countsFailed=false;fetching=false;dialog?.close();
    for(const id of ["v5a-overview","v5a-engine","v5a-feedback","v5a-notices"])byId(id)?.replaceChildren();}
  function start(client,role,loader){stop();api=client;superUser=role;reloadEvents=loader;void refresh();}
  byId("v5a-all").onclick=()=>manager().catch(issue);byId("v5a-manage").onclick=()=>manager().catch(issue);
  byId("v5a-templates").onclick=()=>library().catch(issue);byId("v5a-update").onclick=()=>void refresh();
  window.addEventListener("online",()=>void refresh());document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
  window.setInterval(()=>{if(!document.hidden&&!byId("admin-panel").hidden)void refresh();},60000);
  window.TLA_AUTOMATION=Object.freeze({start,stop,mount,manager,beforeManual,readNotice:async id=>{const notes=await rpc("tla_v5_automation_notices",{p_read:id});window.TLA_V496_NOTIFICATIONS?.automations?.(notes);},snapshot:events=>{catalog=events;}});
})();
