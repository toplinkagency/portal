"use strict";
(()=>{
 const $=id=>document.getElementById(id);
 const labels={global:"Emergência global",events_public:"Events · página pública",events_admin:"Gestão de eventos",financeiro:"Financeiro",notes:"Notas pessoais",automation:"Automatizações",admin_access:"Acesso administrativo"};
 const modes={online:"Online",notice:"Aviso",read_only:"Somente leitura",maintenance:"Manutenção",emergency:"Emergência"};
 const date=v=>v?new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Lisbon"}).format(new Date(v)):"Sem previsão";
 const local=v=>{if(!v)return "";const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const STATUS_TTL_MS=300000,READ_TIMEOUT_MS=10000;
 let db,owner,generation=0,busy=false,reading=null,checkedAt=null;
 const drafts=new Set();
 const fresh=()=>checkedAt!==null&&Date.now()>=checkedAt&&Date.now()-checkedAt<STATUS_TTL_MS;
 const checkTime=()=>{const n=$("v590-last-check");if(n)n.textContent=checkedAt===null?"Não confirmado":date(new Date(checkedAt).toISOString())+" (Portugal)";};
 function actionState(){
  const blocked=!allowed()||busy||!!reading||!fresh();
  const quick=$("v590-quick-emergency");if(quick)quick.disabled=blocked;
  const cards=$("v590-cards");if(cards)cards.inert=!!reading||busy;
  for(const button of cards?.querySelectorAll('button[type="submit"]')||[])button.disabled=blocked;
 }
 function invalidate(label="Informação desatualizada"){
  const summary=$("v590-quick-state");if(summary){summary.textContent=label;summary.dataset.level="warning";}
  actionState();
 }
 function checkFreshness(){
  if(!allowed()||reading||fresh())return;
  invalidate(checkedAt===null?"Não confirmado":"Informação desatualizada");
 }
 // Only the read operation has a deadline. Mutations are never retried.
 async function readStatus(client){
  let timer;
  try{
   return await Promise.race([
    Promise.resolve().then(()=>client.rpc("tla_operational_admin_status")),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Tempo limite da consulta. Atualize o estado para tentar novamente.")),READ_TIMEOUT_MS);})
   ]);
  }finally{clearTimeout(timer);}
 }
 const allowed=()=>!!db&&!!owner&&!$("admin-panel")?.hidden&&$("admin-role")?.textContent.trim()==="Super Administrador";
 const message=t=>{if($("v590-feedback"))$("v590-feedback").textContent=t;};
 function openControl(){const panel=$("v590-maintenance");document.querySelector('#v5-nav [data-view="management"]')?.click();panel.open=true;panel.scrollIntoView({block:"start"});return panel;}
 function stop(){generation++;db=null;owner=null;busy=false;reading=null;checkedAt=null;drafts.clear();checkTime();if($("v590-refresh"))$("v590-refresh").disabled=false;const panel=$("v590-maintenance"),summary=$("v590-quick-state");if(panel)panel.open=false;if(summary){summary.textContent="A verificar…";summary.dataset.level="neutral";}if($("v590-quick-emergency"))$("v590-quick-emergency").disabled=true;for(const id of ["v590-maintenance","v590-quick"]){const n=$(id);if(n)n.hidden=true;} if($("v590-cards")){$("v590-cards").inert=false;$("v590-cards").replaceChildren();}$("v590-history")?.replaceChildren();}
 function field(form,name,label,tag,value,options){const wrapper=el("label",label),node=el(tag);node.name=name;if(options){for(const [v,t] of options){const o=el("option",t);o.value=v;node.append(o);}}if(tag==="input"&&name==="auto_resume"){node.type="checkbox";node.checked=!!value;}else{if(tag==="input")node.type=name.endsWith("_at")?"datetime-local":"text";node.value=value??"";}wrapper.append(node);form.append(wrapper);return node;}
 function render(data){
  if(!Array.isArray(data?.states)||data.states.length!==Object.keys(labels).length||new Set(data.states.map(s=>s.module)).size!==Object.keys(labels).length||data.states.some(s=>!labels[s.module]||!modes[s.mode]||!modes[s.effective]||!Number.isSafeInteger(s.revision)))throw Error("Estado não verificável.");
  const root=$("v590-cards"),history=$("v590-history");root.replaceChildren();history.replaceChildren();drafts.clear();
  const global=data.states.find(s=>s.module==="global");const restrictions=data.states.filter(s=>s.module!=="global"&&s.effective!=="online").length;const summary=$("v590-quick-state");summary.textContent=global.effective==="emergency"?"Emergência ativa":restrictions?restrictions+" "+(restrictions===1?"módulo com restrições/avisos":"módulos com restrições/avisos"):"Operacional";summary.dataset.level=global.effective==="emergency"?"critical":restrictions?"warning":"normal";
  const quick=$("v590-quick-emergency");quick.disabled=true;quick.dataset.active=String(global.effective==="emergency");quick.textContent=global.effective==="emergency"?"Desativar emergência global":"Ativar emergência global";
  for(const module of Object.keys(labels)){
   const state=data.states.find(s=>s.module===module),form=el("form");form.className="v590-card";form.dataset.module=module;
   form.append(el("h3",labels[module]),el("p","Estado efetivo: "+modes[state.effective]+" · Fim previsto: "+date(state.ends_at)));
   const mode=field(form,"mode","Modo","select",state.mode,Object.entries(modes).filter(([key])=>module!=="global"||["online","emergency"].includes(key)));
   const title=field(form,"title","Título público","input",state.title);title.maxLength=100;title.required=true;
   const body=field(form,"message","Mensagem","textarea",state.message);body.maxLength=600;body.required=true;body.rows=3;
   const start=field(form,"starts_at","Início (hora local do dispositivo)","input",local(state.starts_at));
   const end=field(form,"ends_at","Fim previsto (hora local do dispositivo)","input",local(state.ends_at));
   const auto=field(form,"auto_resume","Reativação automática","input",state.auto_resume);
   const reason=field(form,"reason","Motivo interno obrigatório","textarea","");reason.maxLength=600;reason.required=true;reason.rows=2;
   const button=el("button","Aplicar alterações");button.type="submit";form.append(button);
   const sync=()=>{const emergency=mode.value==="emergency",online=mode.value==="online";start.disabled=emergency||online;end.disabled=online;auto.disabled=emergency||online;if(auto.disabled)auto.checked=false;};mode.addEventListener("change",sync);sync();
   form.addEventListener("input",()=>drafts.add(module));
   form.addEventListener("change",()=>drafts.add(module));
   form.addEventListener("submit",async e=>{
    e.preventDefault();if(!allowed()||busy||reading)return;
    if(!fresh()){checkFreshness();message("Estado desatualizado. Atualize antes de aplicar alterações.");return;}
    if([...drafts].some(key=>key!==module)&&!window.confirm("Existem alterações não guardadas noutros módulos. Ao confirmar esta operação, esses formulários serão atualizados. Continuar?"))return;
    const token=generation,args={p_module:module,p_mode:mode.value,p_title:title.value.trim(),p_message:body.value.trim(),p_starts_at:start.disabled||!start.value?null:new Date(start.value).toISOString(),p_ends_at:end.disabled||!end.value?null:new Date(end.value).toISOString(),p_auto_resume:!auto.disabled&&auto.checked,p_expected:state.revision,p_reason:reason.value.trim()};
    if(!args.p_title||!args.p_message||!args.p_reason){message("Preencha todos os campos obrigatórios.");return;}
    if(args.p_ends_at&&args.p_starts_at&&Date.parse(args.p_ends_at)<=Date.parse(args.p_starts_at)){message("O fim deve ser posterior ao início.");return;}
    if(args.p_auto_resume&&!args.p_ends_at){message("Defina um fim para reativação automática.");return;}
    if(!window.confirm("Aplicar "+modes[args.p_mode]+" a "+labels[module]+"? Confirme o impacto nos utilizadores."))return;
    busy=true;actionState();
    try{
     const proof=await window.TLASecurity.proof("maintenance_change",owner,"Confirmar alteração operacional",{requirePassword:true});
     if(!proof||token!==generation||!allowed())return;
     if(!fresh()){checkFreshness();message("Estado desatualizado durante a confirmação. Atualize antes de repetir.");return;}
     const result=await db.rpc("tla_operational_change",{...args,p_proof:proof});
     if(token!==generation||!allowed())return;
     if(result.error)throw Error(result.error.code==="40001"?"Estado alterado noutro dispositivo. Atualize e tente novamente.":"Alteração recusada ou não confirmada.");
     message("Alteração registada.");await refresh(true);
    }catch(error){if(token===generation&&allowed()){checkedAt=null;checkTime();invalidate("Não confirmado");message(error.message||"Não foi possível aplicar a alteração. Atualize o estado antes de repetir.");}}
    finally{if(token===generation){busy=false;actionState();}}
   });
   root.append(form);
  }
  for(const row of Array.isArray(data.history)?data.history.slice(0,50):[]){if(!labels[row.module]||!modes[row.after_state?.mode]||!Number.isFinite(Date.parse(row.created_at)))continue;history.append(el("li",date(row.created_at)+" · "+labels[row.module]+" · "+modes[row.after_state.mode]+" · "+String(row.reason||"")));}
  if(!history.childElementCount)history.append(el("li","Sem alterações registadas."));
 }
 async function refresh(force=false){
  if(!allowed()||busy&&!force||reading)return;
  if(!force&&drafts.size&&!window.confirm("Atualizar o estado substitui os formulários com alterações não guardadas. Continuar?"))return;
  const token=generation,client=db,button=$("v590-refresh"),previous=checkedAt;
  const request={};reading=request;button.disabled=true;invalidate("A verificar…");message("A consultar estado...");
  try{
   const {data,error}=await readStatus(client);
   if(token!==generation||!allowed()||reading!==request)return;
   if(error)throw Error("Controlo operacional indisponível; não é possível alterar o estado.");
   render(data);checkedAt=Date.now();checkTime();message("Estado de manutenção confirmado pelo servidor; não confirma a saúde de toda a plataforma.");
  }catch(error){
   if(token===generation&&allowed()&&reading===request){
    checkedAt=null;checkTime();invalidate("Não confirmado");
    message((previous!==null?"Último estado deixou de estar confirmado. ":"")+(error.message||"Não foi possível consultar o estado.")+" Os formulários existentes não foram eliminados.");
   }
  }finally{if(token===generation&&reading===request){reading=null;button.disabled=false;actionState();}}
 }
 function start(client,user,isSuper){stop();if(!isSuper)return;db=client;owner=user;for(const id of ["v590-maintenance","v590-quick"]){const n=$(id);n.hidden=false;}void refresh();}
 function init(){if(!$("v590-maintenance"))return;window.setInterval(checkFreshness,30000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkFreshness();});$("v590-refresh").onclick=()=>void refresh();$("v590-quick-emergency").onclick=()=>{if(!allowed()||busy||reading||!fresh()){checkFreshness();return;}const panel=openControl(),form=panel.querySelector('form[data-module="global"]');if(!form)return;const mode=form.elements.mode;mode.value=$("v590-quick-emergency").dataset.active==="true"?"online":"emergency";mode.dispatchEvent(new Event("change"));form.scrollIntoView({block:"start"});form.elements.reason.focus();};new MutationObserver(()=>{if($("admin-panel").hidden)stop();}).observe($("admin-panel"),{attributes:true,attributeFilter:["hidden"]});}
 window.TLA_MAINTENANCE=Object.freeze({start,stop});
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
