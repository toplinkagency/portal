/* V5.7.6: one request renderer for event management and the existing notification centre. */
(()=>{
"use strict";
const states={pending:"Pendente",approved:"Confirmado",rejected:"Rejeitado",invalidated:"Invalidado"};
const categories={tla:"TLA",public:"Público",sponsor:"Sponsor"};
const mounts=new WeakMap();
let summaries=new Map();
const el=(tag,text,css)=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=String(text);if(css)n.className=css;return n;};
const btn=(text,action,css="secondary")=>{const n=el("button",text,css);n.type="button";n.addEventListener("click",action);return n;};
const format=value=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(value))+" BRT":"—";
const category=(item,ctx)=>{const key=ctx.category||item.category;return (categories[key]||"—")+(ctx.sponsor_name?" · "+ctx.sponsor_name:"");};
const paid=item=>((item.context||{}).payment_status??item.payment_status)==="paid";
const notifyRefresh=()=>window.TLA_V496_NOTIFICATIONS?.refresh();
const setStatus=(node,text,error=false)=>{node.textContent=text;node.dataset.kind=error?"error":"neutral";};
const safeError=error=>["42501","PGRST301","PGRST303","PT401"].includes(error?.code)?"Sessão expirada ou acesso não autorizado.":"Não foi possível concluir a operação. Tente novamente.";
function describe(item,history=false){
 const ctx=item.context||{};
 const current=history?{...ctx,category:item.category,sponsor_name:item.sponsor_name||ctx.sponsor_name,payment_status:item.payment_status,round_start:item.round_start}:ctx;
 const lines=[
   [ctx.participant_name||"Participante",item.poppo_id?"ID "+item.poppo_id:""],
   [item.waitlist_entry_id?"Lista de espera":"Inscrição",category(item,current)],
   [current.round_number?"Grupo "+current.round_number:"",format(current.round_start||item.round_start)],
   ["Pagamento",current.payment_status==="paid"?"PAGO":current.payment_status==="pending"?"PENDENTE":"Não aplicável"],
   ["Pedido",format(item.created_at)]
 ];
 return lines.map(parts=>parts.filter(x=>x&&x!=="—").join(" · ")).filter(Boolean);
}
function detailsFor(item,history=false){
 const fragment=document.createDocumentFragment();
 for(const [i,line] of describe(item,history).entries())fragment.append(el(i===0?"strong":"p",line));
 fragment.append(el("p","Motivo: "+(item.reason||"—")));
 if(history){
   fragment.append(el("p",(states[item.status]||item.status)+" · "+format(item.decided_at)));
   if(item.decided_by_name)fragment.append(el("p","Responsável: "+item.decided_by_name));
   else if(item.decided_by)fragment.append(el("p","Responsável: "+item.decided_by));
   if(item.rejection_reason)fragment.append(el("p","Motivo administrativo: "+item.rejection_reason));
   if(item.invalidation_reason)fragment.append(el("p","A participação deixou de ser elegível."));
   if(item.status==="approved")fragment.append(el("p","Vagas recuperadas: "+Number(item.recovered_seats||0)));
 }
 return fragment;
}
function confirmDecision(item,approve,client,onResult,opener){
 if(document.querySelector("dialog.v576-dialog[open]"))return;
 const dialog=el("dialog",undefined,"v576-dialog");
 const title=el("h3",approve?"Confirmar desistência?":"Rejeitar pedido de desistência?");
 title.id="v576-decision-title";dialog.setAttribute("aria-labelledby",title.id);
 const description=el("p",approve?(item.waitlist_entry_id?"Esta operação removerá a posição na lista de espera, sem libertar uma vaga.":"Esta operação cancelará a participação e libertará a respetiva vaga, quando aplicável."):"Esta ação manterá a participação ativa.");
 dialog.append(title,description,detailsFor(item));
 if(approve&&paid(item))dialog.append(el("p","Este participante possui um pagamento confirmado. A desistência não implica um reembolso automático.","v576-paid"));
 if(approve&&!item.waitlist_entry_id)dialog.append(el("p","Recuperação estimada: até 1 vaga. A capacidade atual será validada no servidor.","v576-muted"));
 let verified=null,reason=null;
 if(approve){
   const label=el("label",undefined,"v576-checkbox");verified=el("input");verified.type="checkbox";
   label.append(verified,el("span","Confirmo que verifiquei a identidade do participante e a intenção de desistência."));dialog.append(label);
 }else{
   const label=el("label","Motivo administrativo (opcional)");reason=el("textarea");reason.maxLength=300;reason.rows=3;label.append(reason);dialog.append(label);
 }
 const message=el("p",undefined,"v576-status");message.setAttribute("role","status");message.setAttribute("aria-live","polite");dialog.append(message);
 let busy=false;
 const actions=el("div",undefined,"v576-actions");
 const back=btn("Voltar",()=>dialog.close());
 const commit=btn(approve?(item.waitlist_entry_id?"Confirmar desistência":"Confirmar e libertar"):"Rejeitar pedido",async()=>{
   if(busy||(approve&&!verified.checked))return;
   busy=true;back.disabled=commit.disabled=true;if(verified)verified.disabled=true;
   setStatus(message,"A guardar decisão…");
   try{
     const {data,error}=await client.rpc("tla_v576_decide_withdrawal",{
       p_request_id:item.id,p_approve:approve,p_identity_verified:approve&&verified.checked,
       p_expected_context:item.context,p_rejection_reason:reason?.value.trim()||null
     });
     if(error)throw error;
     if(!["approved","rejected","invalidated","already_resolved","stale_context"].includes(data?.code))throw new Error("invalid response");
     dialog.close();
     await onResult(data);
   }catch(error){setStatus(message,safeError(error),true);}
   finally{busy=false;back.disabled=false;if(verified)verified.disabled=false;commit.disabled=approve&&!verified.checked;}
 });
 commit.disabled=approve;verified?.addEventListener("change",()=>{commit.disabled=busy||!verified.checked;});
 actions.append(back,commit);dialog.append(actions);
 dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
 dialog.addEventListener("close",()=>{dialog.remove();if(opener?.isConnected)opener.focus({preventScroll:true});},{once:true});
 document.body.append(dialog);dialog.showModal();back.focus();
}
function renderItem(item,client,onResult,history=false){
 const row=el("article",undefined,"v576-item");row.dataset.withdrawalId=item.id;row.append(detailsFor(item,history));
 if(!history){
   const actions=el("div",undefined,"v576-actions");
   const reject=btn("Rejeitar pedido",()=>confirmDecision(item,false,client,onResult,reject));
   const approve=btn("Confirmar desistência",()=>confirmDecision(item,true,client,onResult,approve),"secondary v497-destructive");
   actions.append(reject,approve);row.append(actions);
 }
 return row;
}
function messageFor(result){
 if(result.code==="approved")return result.recovered_seats===1?"Desistência confirmada. Uma vaga recuperada.":"Desistência confirmada. Nenhuma vaga de inscrição recuperada.";
 if(result.code==="rejected")return "Pedido rejeitado. A participação permanece ativa.";
 if(result.code==="stale_context")return "Os dados da participação mudaram. Reveja o pedido antes de confirmar novamente.";
 if(result.code==="invalidated")return "A participação deixou de estar elegível. O pedido foi invalidado.";
 return "Este pedido já foi resolvido. A lista foi atualizada.";
}
function mount(parent,card,event,client,after){
 if(mounts.has(card))return;
 const eventId=event.event_id;
 const box=el("div",undefined,"v576-admin");
 const pending=el("details"),history=el("details");pending.className="v576-pending";history.className="v576-history";
 const titles=[el("summary","Pedidos de desistência"),el("summary","Histórico de desistências")];
 const status=el("p",undefined,"v576-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const views=[el("div"),el("div")],more=[null,null],offset=[0,0],busy=[false,false],counts=[null,null];
 function updateTitles(){
   titles[0].textContent="Pedidos de desistência"+(counts[0]===null?"":" ("+counts[0]+")");
   titles[1].textContent="Histórico de desistências"+(counts[1]===null?"":" ("+counts[1]+")");
 }
 async function refresh(index,append=false){
   if(busy[index]||!card.isConnected)return;
   busy[index]=true;if(!append){offset[index]=0;views[index].replaceChildren(el("p","A carregar…","v576-muted"));}
   try{
     const {data,error}=await client.rpc("tla_v576_list_withdrawals",{p_event_id:eventId,p_history:index===1,p_limit:20,p_offset:offset[index]});
     if(error||!Array.isArray(data?.items))throw error||new Error("invalid response");
     if(!card.isConnected)return;
     counts[0]=Number(data.pending_count)||0;counts[1]=Number(data.history_count)||0;updateTitles();
     if(!append)views[index].replaceChildren();
     for(const item of data.items)views[index].append(renderItem(item,client,async result=>{
       setStatus(status,messageFor(result),result.code==="stale_context");
       await Promise.all([refresh(0),history.open?refresh(1):Promise.resolve()]);
       if(result.code==="approved")await after?.(result);
       notifyRefresh();
     },index===1));
     offset[index]+=data.items.length;
     more[index]?.remove();more[index]=null;
     if(offset[index]<counts[index]){more[index]=btn("Carregar mais",()=>void refresh(index,true));views[index].append(more[index]);}
     if(offset[index]===0)views[index].append(el("p",index===0?"Sem pedidos pendentes.":"Sem desistências registadas.","v576-muted"));
   }catch(error){views[index].replaceChildren(el("p",safeError(error)),btn("Tentar novamente",()=>void refresh(index)));}
   finally{busy[index]=false;}
 }
 [pending,history].forEach((section,index)=>{section.append(titles[index],views[index]);section.addEventListener("toggle",()=>{if(section.open)void refresh(index);});});
 box.append(pending,history,status);parent.append(box);
 const update=summary=>{if(!summary)return;counts[0]=Number(summary.pending_count)||0;counts[1]=Number(summary.history_count)||0;updateTitles();};
 mounts.set(card,{update,open(){pending.open=true;void refresh(0);},refresh(){if(pending.open)void refresh(0);if(history.open)void refresh(1);},async resolve(result){setStatus(status,messageFor(result),result.code==="stale_context");if(result.code==="approved")await after?.(result);if(pending.open)void refresh(0);if(history.open)void refresh(1);}});
 update(summaries.get(eventId));
}
function updateSummaries(rows){
 summaries=new Map((Array.isArray(rows)?rows:[]).map(x=>[x.event_id,x]));
 for(const card of document.querySelectorAll(".event-card[data-event-id]"))mounts.get(card)?.update(summaries.get(card.dataset.eventId)||{pending_count:0,history_count:0});
}
function open(card){mounts.get(card)?.open();}
function settings(parent,eventId,client){
 const section=el("div",undefined,"v576-admin");
 const label=el("label",undefined,"v576-checkbox"),input=el("input");input.type="checkbox";input.disabled=true;
 label.append(input,el("span","Permitir pedidos de desistência"));
 const description=el("p","Autoriza os participantes a solicitarem o cancelamento da sua inscrição ou posição na lista de espera.","v576-muted");
 const status=el("p",undefined,"v576-status");status.setAttribute("role","status");
 section.append(label,description,status);parent.append(section);
 let saved=null;
 async function load(){
   try{
     const {data,error}=await client.rpc("tla_v576_list_withdrawals",{p_event_id:eventId,p_history:false,p_limit:1,p_offset:0});
     if(error||typeof data?.enabled!=="boolean")throw error||new Error("invalid response");
     if(!section.isConnected)return;saved=data.enabled;input.checked=saved;input.disabled=false;
   }catch(error){setStatus(status,safeError(error),true);}
 }
 input.addEventListener("change",async()=>{
   const next=input.checked;input.disabled=true;
   try{
     const {data,error}=await client.rpc("tla_v576_set_withdrawal_enabled",{p_event_id:eventId,p_enabled:next});
     if(error||data!==next)throw error||new Error("invalid response");saved=data;setStatus(status,"Definição guardada.");
   }catch(error){input.checked=saved;setStatus(status,safeError(error),true);}
   finally{input.disabled=false;}
 });
 void load();
}
window.TLA_V576_ADMIN=Object.freeze({mount,updateSummaries,open,settings,renderItem,messageFor,async resolve(card,result){await mounts.get(card)?.resolve(result);},refresh(card){mounts.get(card)?.refresh();}});
})();
