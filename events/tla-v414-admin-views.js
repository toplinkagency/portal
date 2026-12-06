/* TLA Events V4.14 · individualized event list views.
 * Security: the authorized list RPC owns visibility, RLS owns preferences.
 * The client ONLY orders cards returned by tla_admin_list_events.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const SORTS=[
 ["upcoming","Próximos eventos"],
 ["event_asc","Data do evento — crescente"],
 ["event_desc","Data do evento — decrescente"],
 ["created_desc","Criação — mais recentes"],
 ["created_asc","Criação — mais antigos"],
 ["name_asc","Nome — A-Z"],
 ["name_desc","Nome — Z-A"]
];
const STATUS={
 "Todos os estados":"all",
 "Rascunho":"draft",
 "Aberto":"open",
 "Pausado":"paused",
 "Fechado":"closed",
 "Concluído":"completed"
};
const FROM_STATUS=Object.fromEntries(Object.entries(STATUS).map(([k,v])=>[v,k]));
const DEFAULT=Object.freeze({sort_key:"upcoming",status_filter:"all"});
const COLLATOR=new Intl.Collator("pt",{sensitivity:"base",numeric:true});
const validSort=value=>SORTS.some(([key])=>key===value);
const validState=value=>Object.hasOwn(FROM_STATUS,value);
const ms=value=>{const n=Date.parse(value||"");return Number.isFinite(n)?n:NaN;};
const safeDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||""))?value:"";
let userId=null,authEpoch=0,metaEpoch=0,snapshot=[],metadata=new Map();
let saved={...DEFAULT},loaded=false,busy=false,pending=false,initialized=false;
const api=()=>window.tlaV4Supabase;
const current=()=>({
 sort_key:$("v414-event-sort")?.value||DEFAULT.sort_key,
 status_filter:STATUS[$("v498-event-status")?.value]||"all"
});
const changed=()=>!loaded||current().sort_key!==saved.sort_key||
 current().status_filter!==saved.status_filter;
const message=(text,kind="")=>{
 const node=$("v414-view-feedback");
 if(node){node.textContent=text;node.dataset.state=kind;}
};
function paintState(){
 const unsaved=$("v414-view-dirty"),save=$("v414-view-save");
 if(unsaved)unsaved.textContent=loaded&&changed()?"● Alterações não guardadas":"";
 if(save)save.disabled=busy||!loaded||!userId;
 const reset=$("v414-view-reset");
 if(reset)reset.disabled=busy||!userId;
}
function makeField(id,text,node,auxiliary){
 const field=document.createElement("div");
 field.className="v414-filter-field";
 field.id=id;
 const label=document.createElement("label");
 label.textContent=text;
 label.htmlFor=node.id;
 field.append(label,node);
 if(auxiliary)field.append(auxiliary);
 return field;
}
function mount(){
 if(initialized)return;
 const filters=$("v498-event-filters");
 const list=$("admin-events");
 const search=$("v498-event-search"),state=$("v498-event-status");
 if(!filters||!list||!search||!state)return;
 initialized=true;
 filters.classList.add("v414-event-filters");
 const custom=state.nextElementSibling?.classList.contains("v410-filter-picker")
   ?state.nextElementSibling:null;
 const bySearch=makeField("v414-field-search","Pesquisar evento",search);
 const byStatus=makeField("v414-field-status","Filtrar por estado",state,custom);
 const sort=document.createElement("select");
 sort.id="v414-event-sort";
 sort.setAttribute("aria-label","Ordenar por");
 for(const [key,name] of SORTS)sort.add(new Option(name,key));
 const bySort=makeField("v414-field-sort","Ordenar por",sort);
 filters.replaceChildren(bySearch,byStatus,bySort);
 window.TLA_V410_FILTERS?.scan();
 const actions=document.createElement("div");
 actions.id="v414-view-actions";actions.className="v414-view-actions";
 const count=document.createElement("span");count.id="v414-event-result-count";
 count.setAttribute("role","status");count.setAttribute("aria-live","polite");
 const save=document.createElement("button");
 save.id="v414-view-save";save.type="button";save.textContent="🔖 Salvar minha vista";
 const reset=document.createElement("button");
 reset.id="v414-view-reset";reset.type="button";reset.textContent="Restaurar vista padrão";
 const dirty=document.createElement("span");dirty.id="v414-view-dirty";
 const feedback=document.createElement("p");
 feedback.id="v414-view-feedback";feedback.setAttribute("role","status");
 feedback.setAttribute("aria-live","polite");
 actions.append(count,dirty,save,reset,feedback);
 filters.after(actions);
 // Use native select events so the established mobile picker remains the only control.
 sort.addEventListener("change",()=>{message("");apply();});
 state.addEventListener("change",()=>{message("");apply();});
 search.addEventListener("input",apply);
 save.addEventListener("click",()=>void saveView());
 reset.addEventListener("click",()=>void restoreView());
 if(loaded)updateSelects(saved);
 paintState();
 schedule();
}
function updateSelects(value){
 const sort=$("v414-event-sort"),state=$("v498-event-status");
 if(!sort||!state)return;
 sort.value=validSort(value.sort_key)?value.sort_key:DEFAULT.sort_key;
 state.value=FROM_STATUS[value.status_filter]||"Todos os estados";
 sort.dispatchEvent(new Event("change",{bubbles:true}));
 state.dispatchEvent(new Event("change",{bubbles:true}));
}
function upcomingEvent(event,meta){
 if(["completed"].includes(event.event_status))return false;
 // A future group qualifies even if the opening group has already finished.
 const next=ms(meta?.upcoming_start);
 if(Number.isFinite(next)&&next>=Date.now())return true;
 const earliest=ms(meta?.effective_start);
 if(Number.isFinite(earliest)&&earliest>=Date.now())return true;
 // An event without configured groups can still be upcoming today.
 const hasRound=Number(event.rounds_count)>0;
 if(!hasRound){
   const date=safeDate(meta?.event_date||event.event_date);
   const parts=new Intl.DateTimeFormat("en-US",{
     timeZone:meta?.timezone||"America/Sao_Paulo",
     year:"numeric",month:"2-digit",day:"2-digit"
   }).formatToParts(new Date());
   const part=k=>parts.find(p=>p.type===k)?.value||"";
   const brazilToday=part("year")+"-"+part("month")+"-"+part("day");
   if(date&&date>=brazilToday)return true;
 }
 // Metadata may arrive after the card snapshot: show calendar-future
 // events provisionally, rather than flashing an empty list.
 if(!meta){
   const parts=new Intl.DateTimeFormat("en-US",{
     timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"
   }).formatToParts(new Date());
   const get=k=>parts.find(p=>p.type===k)?.value||"";
   return safeDate(event.event_date)>=get("year")+"-"+get("month")+"-"+get("day");
 }
 return false;
}
function startKey(event,meta,forUpcoming){
 if(forUpcoming){
   const next=ms(meta?.upcoming_start);
   if(Number.isFinite(next))return next;
 }
 const timestamp=ms(meta?.effective_start);
 if(Number.isFinite(timestamp))return timestamp;
 // Before metadata arrives use ISO dates only as a temporary stable ordering key.
 const date=safeDate(meta?.event_date||event.event_date);
 return date?Date.parse(date+"T00:00:00Z"):NaN;
}
function compare(a,b,mode){
 const am=metadata.get(a.event_id),bm=metadata.get(b.event_id);
 const withNulls=(x,y,direction)=>{
   const av=Number.isFinite(x),bv=Number.isFinite(y);
   if(av!==bv)return av?-1:1;
   if(!av)return 0;
   return (x-y)*direction;
 };
 let result=0;
 switch(mode){
  case "event_asc":result=withNulls(startKey(a,am,false),startKey(b,bm,false),1);break;
  case "event_desc":result=withNulls(startKey(a,am,false),startKey(b,bm,false),-1);break;
  case "created_asc":result=withNulls(ms(am?.created_at),ms(bm?.created_at),1);break;
  case "created_desc":result=withNulls(ms(am?.created_at),ms(bm?.created_at),-1);break;
  case "name_desc":result=COLLATOR.compare(b.event_name||"",a.event_name||"");break;
  case "name_asc":result=COLLATOR.compare(a.event_name||"",b.event_name||"");break;
  default:result=withNulls(startKey(a,am,true),startKey(b,bm,true),1);
 }
 if(result)return result;
 return COLLATOR.compare(a.event_name||"",b.event_name||"")||
   String(a.event_id).localeCompare(String(b.event_id));
}
function apply(){
 const container=$("admin-events");
 if(!container)return;
 const settings=current();
 const term=($("v498-event-search")?.value||"").trim().toLocaleLowerCase();
 const byId=new Map(snapshot.map(e=>[String(e.event_id),e]));
 const cards=[...container.querySelectorAll(":scope > .event-card[data-event-id]")];
 const filtered=[];
 for(const card of cards){
   const id=card.dataset.eventId;
   const event=byId.get(id);
   const match=!!event && !event.archived &&
     (settings.status_filter==="all"||event.event_status===settings.status_filter)&&
     String(event.event_name||"").toLocaleLowerCase().includes(term)&&
     (settings.sort_key!=="upcoming"||upcomingEvent(event,metadata.get(id)));
   card.hidden=!match;
   if(match)filtered.push(card);
 }
 filtered.sort((a,b)=>compare(byId.get(a.dataset.eventId),byId.get(b.dataset.eventId),settings.sort_key));
 // Move only out-of-order DOM nodes. Necessary to avoid infinite MutationObserver
 // loops in the existing responsive event controller.
 for(let i=0;i<filtered.length;i++){
   const all=[...container.querySelectorAll(":scope > .event-card[data-event-id]")];
   const expected=filtered[i];
   const current=all.filter(card=>!card.hidden)[i];
   if(expected!==current) {
     if(current)container.insertBefore(expected,current);
     else container.append(expected);
   }
 }
 const count=$("v414-event-result-count");
 const total=cards.length;
 if(count)count.textContent=filtered.length+" de "+total+" eventos";
 const heading=$("events-section")?.querySelector(":scope > summary");
 if(heading){
   const label=heading.querySelector(".tla-ds-title");
   if(label)label.textContent="Gestão de eventos ("+total+")";
   else heading.textContent="Gestão de eventos ("+total+")";
 }
 const empty=$("v414-event-empty");
 if(empty)empty.hidden=filtered.length!==0||total===0;
 paintState();
}
function schedule(){
 if(pending)return;
 pending=true;
 queueMicrotask(()=>{pending=false;apply();});
}
function snapshotEvents(events){
 snapshot=Array.isArray(events)?events.filter(e=>!e.archived):[];
 schedule();
 void refreshMetadata();
}
async function refreshMetadata(){
 const client=api(),epoch=++metaEpoch;
 if(!client)return;
 const {data,error}=await client.rpc("tla_admin_event_sort_metadata");
 if(epoch!==metaEpoch)return;
 if(error||!Array.isArray(data)){
   message("Não foi possível obter horários e datas de criação. A lista mantém-se disponível.","error");
   return;
 }
 const ids=new Set(snapshot.map(e=>String(e.event_id)));
 metadata=new Map(data.filter(e=>ids.has(String(e.event_id)))
   .map(e=>[String(e.event_id),e]));
 schedule();
}
async function initialize(user){
 const id=typeof user==="string"?user:user?.id;
 if(!id)return;
 if(userId===id && loaded)return;
 const epoch=++authEpoch;
 userId=id;loaded=false;saved={...DEFAULT};
 updateSelects(DEFAULT);
 paintState();message("A recuperar preferências...");
 const client=api();
 if(!client)return;
 try{
   const {data,error}=await client.from("tla_admin_event_view_prefs")
     .select("sort_key,status_filter").eq("user_id",id).maybeSingle();
   if(epoch!==authEpoch||userId!==id)return;
   if(error)throw error;
   saved=data&&validSort(data.sort_key)&&validState(data.status_filter)?
     {sort_key:data.sort_key,status_filter:data.status_filter}:{...DEFAULT};
   loaded=true;
   updateSelects(saved);
   message("");
 }catch{
   if(epoch!==authEpoch)return;
   loaded=true;message("Preferências indisponíveis. Vista padrão temporária.","error");
 }finally{if(epoch===authEpoch){schedule();paintState();}}
}
async function saveView(){
 if(busy||!loaded||!userId||!api())return;
 const value=current(),identity=userId,epoch=authEpoch;
 busy=true;paintState();message("A guardar preferências...");
 try{
   const {data,error}=await api().from("tla_admin_event_view_prefs").upsert({
     user_id:identity,sort_key:value.sort_key,status_filter:value.status_filter
   },{onConflict:"user_id"}).select("sort_key,status_filter").single();
   if(epoch!==authEpoch||identity!==userId)return;
   if(error||!data||data.sort_key!==value.sort_key||data.status_filter!==value.status_filter)
     throw error||new Error("Gravação não confirmada.");
   saved={...value};
   message("Preferências guardadas.","success");
 }catch{
   if(epoch===authEpoch)message("Não foi possível guardar. As alterações continuam apenas nesta sessão.","error");
 }finally{busy=false;paintState();}
}
async function restoreView(){
 if(busy||!userId||!api())return;
 busy=true;paintState();
 $("v498-event-search").value="";
 updateSelects(DEFAULT);schedule();
 message("A restaurar vista padrão...");
 const identity=userId,epoch=authEpoch;
 try{
   const {error}=await api().from("tla_admin_event_view_prefs")
     .delete().eq("user_id",identity);
   if(epoch!==authEpoch||identity!==userId)return;
   if(error)throw error;
   saved={...DEFAULT};loaded=true;
   message("Vista padrão restaurada.","success");
 }catch{
   if(epoch===authEpoch)
     message("Vista padrão aplicada neste dispositivo, mas não foi possível restaurar no servidor.","error");
 }finally{busy=false;paintState();}
}
function clearSession(){
 authEpoch++;metaEpoch++;
 userId=null;loaded=false;metadata.clear();snapshot=[];
 saved={...DEFAULT};
 if(initialized){$("v498-event-search").value="";updateSelects(DEFAULT);}
 message("");paintState();
}
function init(){
 mount();
 if(!initialized)return;
 const root=$("admin-events");
 const observer=new MutationObserver(records=>{
   if(records.some(r=>[...r.addedNodes].some(n=>
      n.nodeType===1&&n.matches?.(".event-card[data-event-id]"))))schedule();
 });
 observer.observe(root,{childList:true});
 window.TLA_V414_ADMIN_VIEWS=Object.freeze({
   apply,snapshot:snapshotEvents,initialize,clearSession,sortOptions:SORTS
 });
 // In a restored login session, the original showAdmin may have run earlier.
 if(!$("admin-panel")?.hidden){
   api()?.auth.getUser().then(({data})=>{
     if(data?.user?.id&&!userId)void initialize(data.user.id);
   }).catch(()=>{});
 }
}
window.TLA_V414_ADMIN_VIEWS=Object.freeze({
 apply,snapshot:snapshotEvents,initialize,clearSession,sortOptions:SORTS
});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
