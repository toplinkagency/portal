/* Private templates and reminders. No persistent local data or external notifications. */
import {noteText} from "./tla-notes-editor.js";
const para=t=>({type:"paragraph",...(t?{content:[{type:"text",text:t}]}:{})});
const heading=t=>({type:"heading",attrs:{level:2},content:[{type:"text",text:t}]});
const taskList=items=>({type:"taskList",content:items.map(t=>({type:"taskItem",attrs:{id:crypto.randomUUID(),checked:false},content:[para(t)]}))});
const presets=[
 ["Reunião",()=>[heading("Agenda"),para(""),heading("Decisões"),para(""),heading("Próximas ações"),taskList(["Definir responsável e prazo"])]],
 ["Planeamento semanal",()=>[heading("Prioridades"),taskList(["Prioridade principal","Acompanhar pendências"]),heading("Resultados"),para("")]],
 ["Organização de evento",()=>[heading("Informações do evento"),para(""),heading("Preparação"),taskList(["Confirmar participantes","Validar horários","Confirmar premiação"]),heading("Pós-evento"),para("")]],
 ["Checklist",()=>[taskList(["Nova tarefa"])]],
 ["Ideias",()=>[heading("Ideia"),para(""),heading("Próximos passos"),para("")]],
 ["Nota livre",()=>[para("")]]
];
const copy=v=>JSON.parse(JSON.stringify(v));
function fresh(content){const d=copy(content);function visit(n){if(n.type==="taskItem")n.attrs={...n.attrs,id:crypto.randomUUID(),checked:false};for(const c of n.content||[])visit(c);}visit(d);return d;}
function tasks(content){const out=[];function visit(n){if(n.type==="taskItem"&&!n.attrs.checked)out.push([n.attrs.id,noteText(n)||"Tarefa sem título"]);for(const c of n.content||[])visit(c);}visit(content);return out;}
const timezone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
function localValue(date){const pad=n=>String(n).padStart(2,"0");return date.getFullYear()+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate())+"T"+pad(date.getHours())+":"+pad(date.getMinutes());}
function future(value){const d=new Date(value);return Number.isFinite(d.getTime())&&d.getTime()>Date.now()&&localValue(d)===value?d.toISOString():null;}
export function createPlanning({rpc,run,onDraft,onOpen,onCount}){
 const el=(tag,attrs={},text)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n;};
 const root=el("section",{class:"notes-planning",hidden:"","aria-label":"Modelos e lembretes"}),headingEl=el("h3"),feedback=el("p",{class:"notes-status",role:"status"}),form=el("div",{class:"notes-stack"}),list=el("div",{class:"notes-stack"});
 root.append(headingEl,feedback,form,list);
 let mode=null,seq=0,dead=false,offset=0;
 const show=(t,error=false)=>{feedback.textContent=t;feedback.dataset.state=error?"error":"";};
 const btn=(t,fn)=>{const b=el("button",{type:"button"},t);b.addEventListener("click",run(fn));return b;};
 const row=()=>el("div",{class:"notes-planning-row"});
 async function count(){if(dead)return;try{const data=await rpc("reminders",{p_limit:1});if(!dead)onCount(Number(data?.unread)||0);}catch{/* Existing auth guard handles revocation. No fabricated count. */}}
 function switchMode(next){seq++;mode=next;offset=0;root.hidden=!next;form.replaceChildren();list.replaceChildren();show("");headingEl.textContent=next==="templates"?"Modelos reutilizáveis":"Lembretes pessoais";}
 async function refresh(next=mode,append=false){
  if(dead||!next)return;if(next!==mode)switchMode(next);
  const g=++seq;show("A carregar…");
  try{
   if(next==="templates"){
    const rows=await rpc("templates",{p_limit:50,p_offset:offset});if(dead||g!==seq)return;
    if(!append){list.replaceChildren(el("h4",{},"Modelos predefinidos"));for(const [name,build] of presets)list.append(btn(name,()=>onDraft(name,{type:"doc",content:build()})));list.append(el("h4",{},"Meus modelos"));}
    list.querySelector(".notes-planning-more")?.remove();
    if(!rows.length&&!append)list.append(el("p",{class:"notes-status"},"Ainda não criou modelos personalizados."));
    for(const t of rows){const item=row();item.append(el("strong",{},t.name),btn("Usar modelo",async()=>{const r=await rpc("template",{p_action:"read",p_id:t.id});if(!dead)await onDraft(t.name,fresh(r.template.content));}),
     btn("Renomear",async()=>{const name=prompt("Nome do modelo",t.name);if(!name?.trim())return;const r=await rpc("template",{p_action:"read",p_id:t.id});const saved=await rpc("template",{p_action:"update",p_id:t.id,p_expected:t.revision,p_name:name.trim(),p_content:r.template.content});if(saved.status!=="saved")throw Error("conflict");await refresh();}),
     btn("Eliminar modelo",async()=>{if(!confirm("Eliminar este modelo? As notas existentes não serão alteradas."))return;const r=await rpc("template",{p_action:"delete",p_id:t.id,p_expected:t.revision});if(r.status!=="deleted")throw Error("conflict");offset=0;await refresh();}));list.append(item);}
    if(rows.length===50){const more=btn("Mais modelos",async()=>{offset+=50;await refresh(mode,true);});more.className="notes-planning-more";list.append(more);}
   }else{
    const data=await rpc("reminders",{p_limit:50,p_offset:offset});if(dead||g!==seq)return;onCount(Number(data.unread)||0);
    if(!append)list.replaceChildren();list.querySelector(".notes-planning-more")?.remove();
    if(!data.items.length&&!append)list.append(el("p",{class:"notes-status"},"Sem lembretes. Abra uma nota e escolha Adicionar lembrete."));
    for(const r of data.items){
     const item=row(),state=r.suspended?"Suspenso":{pending:"Agendado",due:r.read_at?"Pendente · lido":"Pendente · não lido",completed:"Concluído",cancelled:"Cancelado"}[r.status];
     item.append(el("strong",{},r.title||"Sem título"),el("small",{},r.task_id?(r.task_label||"Tarefa indisponível"):"Nota completa"),el("small",{},new Date(r.due_at).toLocaleString("pt-PT")+" · "+state),btn("Abrir nota",()=>onOpen(r.document_id)));
     const mutate=async(action,extra={})=>{const result=await rpc("reminder",{p_action:action,p_id:r.id,p_expected:r.revision,...extra});offset=0;await refresh();if(result.status!=="saved")show("O lembrete mudou noutro dispositivo. A lista foi atualizada.",true);};
     if(["pending","due"].includes(r.status)){
      if(r.status==="due"&&!r.read_at&&!r.suspended)item.append(btn("Marcar como lido",()=>mutate("read")));
      if(!r.suspended){
       for(const [label,mins] of [["Adiar 15 min",15],["Adiar 1 hora",60]])item.append(btn(label,()=>mutate("snooze",{p_due:new Date(Date.now()+mins*60000).toISOString(),p_timezone:timezone()})));
       item.append(btn("Adiar para amanhã",()=>{const d=new Date();d.setDate(d.getDate()+1);d.setHours(9,0,0,0);return mutate("snooze",{p_due:d.toISOString(),p_timezone:timezone()});}));
       const input=el("input",{type:"datetime-local","aria-label":"Adiar para data e hora"});item.append(input,btn("Adiar para data escolhida",()=>{const due=future(input.value);if(!due){show("Escolha uma data e hora futura válida.",true);return;}return mutate("snooze",{p_due:due,p_timezone:timezone()});}));
      }
      item.append(btn("Concluir",()=>mutate("complete")),btn("Cancelar lembrete",async()=>{if(confirm("Cancelar este lembrete?"))await mutate("cancel");}));
     }list.append(item);
    }
    if(data.items.length===50){const more=btn("Mais lembretes",async()=>{offset+=50;await refresh(mode,true);});more.className="notes-planning-more";list.append(more);}
   }
   show("");
  }catch{if(!dead&&g===seq)show("Não foi possível carregar. Tente novamente.",true);}
 }
 function reminderForm(document){
  if(dead||mode!=="reminders")return;form.replaceChildren(el("h4",{},"Novo lembrete"));
  const target=el("select",{"aria-label":"Associar lembrete a"});target.append(el("option",{value:""},"Nota completa"));for(const [id,title] of tasks(document.content))target.append(el("option",{value:id},title));
  const when=el("input",{type:"datetime-local","aria-label":"Data e hora do lembrete",required:""});when.value=localValue(new Date(Date.now()+3600000));
  const label=el("p",{class:"notes-status"},"Horário do dispositivo: "+timezone());
  let pendingId=crypto.randomUUID();
  form.append(target,when,label,btn("Guardar lembrete",async()=>{
   const due=future(when.value);if(!due){show("Escolha uma data e hora futura válida.",true);return;}
   const r=await rpc("reminder",{p_action:"create",p_id:pendingId,p_document:document.id,p_task:target.value||null,p_due:due,p_timezone:timezone()});
   if(r.status!=="saved")throw Error("reminder");form.replaceChildren();offset=0;await refresh();show("Lembrete guardado.");
  }),btn("Cancelar",()=>form.replaceChildren()));
 }
 async function saveTemplate(document){
  const name=prompt("Nome do modelo",document.title||"");if(!name?.trim())return false;
  const r=await rpc("template",{p_action:"create",p_id:crypto.randomUUID(),p_name:name.trim(),p_content:document.content});if(r.status!=="saved")throw Error("template");return true;
 }
 function hide(){switchMode(null);}
 function destroy(){dead=true;hide();root.remove();}
 return Object.freeze({element:root,refresh,count,hide,destroy,reminderForm,saveTemplate});
}
