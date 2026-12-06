/* TLA Events V4.13 — read-only self-lookup. Poppo IDs remain strings.
 * State is memory-only, and every user query goes to the backend without cache.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const ENDPOINT="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/tla-lookup-registration";
const TURNSTILE_SRC="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SITE_KEY="0x4AAAAAAFryZbTtLGzNVwh4";
const ID_PATTERN=/^[0-9]{1,30}$/;
const CAPTCHA_MAX_AGE=4*60*1000;
const CATEGORIES={tla:"TLA",sponsor:"Sponsor",public:"Público"};
const EVENTS={paused:"Evento temporariamente pausado.",closed:"Evento encerrado para novas inscrições.",completed:"Evento concluído."};
let eventData=null,widgetId=null,widgetTask=null,token="",tokenAt=0;
let sequence=0,abort=null,busy=false;
const validId=()=>ID_PATTERN.test($("v413-lookup-poppo")?.value.trim()||"");
const clock=()=>window.TLA_V413_TIME||null;
const status=(text,kind="neutral")=>{
 const node=$("v413-lookup-message");
 if(node){node.textContent=text;node.dataset.kind=kind;}
};
function clearResult(){
 const node=$("v413-lookup-result");
 if(node){node.replaceChildren();node.hidden=true;}
}
function updateSubmit(){
 const submit=$("v413-lookup-submit");
 if(submit)submit.disabled=busy||!eventData?.id||!validId()||
   !token||Date.now()-tokenAt>CAPTCHA_MAX_AGE;
}
function invalidateQuery(){
 ++sequence;
 abort?.abort();
 abort=null;
 busy=false;
 clearResult();
 updateSubmit();
}
function resetToken(){
 token="";tokenAt=0;
 if(widgetId!==null){
   try{window.turnstile?.reset(widgetId);}catch{widgetId=null;}
 }
 updateSubmit();
}
function removeWidget(){
 if(widgetId!==null){try{window.turnstile?.remove(widgetId);}catch{}widgetId=null;}
 $("v413-lookup-captcha")?.replaceChildren();
 token="";tokenAt=0;
 updateSubmit();
}
async function loadTurnstile(){
 if(window.turnstile?.render)return window.turnstile;
 if(widgetTask)return widgetTask;
 widgetTask=new Promise((resolve,reject)=>{
   let elapsed=0;
   const existing=[...document.querySelectorAll("script[src]")].some(script=>
     script.src.startsWith("https://challenges.cloudflare.com/turnstile/v0/api.js"));
   if(!existing){
     const script=document.createElement("script");
     script.src=TURNSTILE_SRC;script.async=true;script.referrerPolicy="no-referrer";
     script.onerror=()=>{script.remove();reject(new Error("Falha ao carregar o Turnstile."));};
     document.head.append(script);
   }
   const poll=()=>{
     if(window.turnstile?.render){resolve(window.turnstile);return;}
     if((elapsed+=150)>15000){reject(new Error("Tempo de espera da verificação excedido."));return;}
     setTimeout(poll,150);
   };
   poll();
 }).catch(error=>{widgetTask=null;throw error;});
 return widgetTask;
}
async function initWidget(){
 if(widgetId!==null)return;
 status("A preparar a verificação de segurança...");
 try{
   const turnstile=await loadTurnstile();
   const details=$("v413-lookup-details");
   if(!details?.open || widgetId!==null)return;
   widgetId=turnstile.render($("v413-lookup-captcha"),{
     sitekey:SITE_KEY,action:"tla_lookup",theme:"dark",size:"flexible",
     callback:value=>{
       token=typeof value==="string"?value:"";
       tokenAt=Date.now();
       // Challenge renewal must never mask the outcome of the last lookup.
       const kind=$("v413-lookup-message")?.dataset.kind;
       if(kind!=="error"&&kind!=="success")
         status(token?"Verificação concluída. Introduza o ID e consulte.":"Verificação inválida.");
       updateSubmit();
     },
     "expired-callback":()=>{
       token="";tokenAt=0;updateSubmit();status("Verificação expirada. Tente novamente.","warning");
     },
     "error-callback":()=>{
       token="";tokenAt=0;updateSubmit();
       status("Não foi possível concluir a verificação. Tente novamente.","error");
       return true;
     },
     "timeout-callback":()=>{
       token="";tokenAt=0;updateSubmit();
       status("Tempo da verificação esgotado. Tente novamente.","warning");
     }
   });
 }catch{
   status("Não foi possível carregar a verificação de segurança. Verifique a ligação ou bloqueadores e volte a abrir a consulta.","error");
 }
}
function item(tag,text,className){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined&&text!==null)node.textContent=String(text);
 return node;
}
function appendTimePair(wrapper,instant,timezone,preference=false){
 const format=clock();
 const region=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
 const officialZone=timezone||"America/Sao_Paulo";
 const officialDate=format?.formatDateOnlyInZone(instant,officialZone)||"—";
 const regionDate=format?.formatDateOnlyInZone(instant,region)||"—";
 const cols=item("div",undefined,"v413-time-grid");
 for(const [label,zone,date] of [
   ["Brasília (BRT)",officialZone,officialDate],
   ["Na sua região",region,regionDate],
 ]){
   const col=item("div",undefined,"v413-time-cell");
   col.append(
     item("span",label,"v413-time-label"),
     item("strong",format?.formatTimeInZone(instant,zone)||"—","v413-time-value"),
     item("span",date,"v413-time-date"),
   );
   cols.append(col);
 }
 if(preference)wrapper.append(item("p","Horário de preferência · não é uma vaga atribuída.","v413-preference"));
 wrapper.append(cols);
}
function displayResult(data){
 const output=$("v413-lookup-result");
 if(!output)return;
 const state=data.state;
 const tone=state==="confirmed"?"confirmed":
   state==="pending"?"pending":state==="waitlist"?"waitlist":"not-found";
 const heading=state==="confirmed"?"Inscrição confirmada!":
   state==="pending"?"Aguardando aprovação":
   state==="waitlist"?"Você está na lista de espera":"Inscrição não encontrada";
 const symbol=state==="confirmed"?"✓":state==="not_found"?"⌕":"◷";
 const wrapper=item("div",undefined,"v413-result v413-result-"+tone);
 const h=item("h3",undefined,"v413-result-title");
 h.append(item("span",symbol,"v413-result-symbol"),document.createTextNode(" "+heading));
 wrapper.append(h);
 if(state==="confirmed"||state==="pending"){
   wrapper.append(item("p","Grupo "+data.group_number,"v413-group"));
   appendTimePair(wrapper,data.start_time,data.timezone);
   wrapper.append(item("p","Categoria: "+(CATEGORIES[data.category]||"—"),"v413-category"));
   wrapper.append(item("p",state==="confirmed"
     ?"Sua participação está confirmada. Não se atrase! Boa sorte no evento!"
     :"Sua inscrição está reservada provisoriamente e aguarda aprovação do organizador. Consulte novamente mais tarde.",
   "v413-result-description"));
   if(data.round_status!=="open")
     wrapper.append(item("p","O grupo está atualmente "+(data.round_status==="paused"?"pausado":"fechado")+".","v413-event-note"));
 }else if(state==="waitlist"){
   wrapper.append(item("p",
     "Sua participação ainda não está confirmada. Aguarde a atribuição de uma vaga pelo organizador.",
     "v413-result-description"));
   if(data.preferred_group_number!==null&&data.preferred_group_number!==undefined){
     wrapper.append(item("p","Preferência: Grupo "+data.preferred_group_number+" (não atribuído)","v413-group v413-group-preference"));
     if(data.preferred_start_time)appendTimePair(wrapper,data.preferred_start_time,data.timezone,true);
   }
 }else{
   wrapper.append(item("p",
     "Não encontramos uma inscrição ativa neste evento para o ID informado. Verifique o número e tente novamente.",
     "v413-result-description"));
 }
 if(EVENTS[data.event_status])
   wrapper.append(item("p",EVENTS[data.event_status],"v413-event-note"));
 output.replaceChildren(wrapper);
 output.hidden=false;
}
async function submit(event){
 event.preventDefault();
 if(busy||!eventData?.id)return;
 const input=$("v413-lookup-poppo");
 const poppoId=input.value.trim();
 if(!ID_PATTERN.test(poppoId)){
   clearResult();status("Introduza um Poppo ID válido (1 a 30 dígitos).","error");
   input.focus();return;
 }
 if(!token || Date.now()-tokenAt>CAPTCHA_MAX_AGE){
   clearResult();status("Conclua novamente a verificação de segurança.","warning");
   resetToken();return;
 }
 const currentEventId=eventData.id;
 const requestId=++sequence;
 abort?.abort();
 abort=new AbortController();
 busy=true;updateSubmit();clearResult();
 status("A consultar a sua inscrição...","loading");
 const sentToken=token;
 token="";tokenAt=0;
 try{
   const response=await fetch(ENDPOINT,{
     method:"POST",
     mode:"cors",
     cache:"no-store",
     credentials:"omit",
     referrerPolicy:"no-referrer",
     headers:{"Content-Type":"application/json"},
     body:JSON.stringify({event_id:currentEventId,poppo_id:poppoId,turnstile_token:sentToken}),
     signal:abort.signal,
   });
   const result=await response.json().catch(()=>null);
   if(requestId!==sequence||currentEventId!==eventData?.id||input.value.trim()!==poppoId)return;
   if(response.status===429)throw new Error("RATE_LIMITED");
   if(response.status===404)throw new Error("EVENT_UNAVAILABLE");
   if(response.status===403)throw new Error("CHALLENGE_FAILED");
   if(!response.ok||!result||!["confirmed","pending","waitlist","not_found"].includes(result.state))
     throw new Error("TEMPORARY_FAILURE");
   displayResult(result);
   status("Consulta atualizada. Se os dados forem alterados, realize nova consulta.","success");
 }catch(error){
   if(requestId!==sequence || abort?.signal.aborted)return;
   clearResult();
   const type=error?.message;
   status(type==="RATE_LIMITED"
     ?"Limite de consultas atingido. Aguarde alguns minutos antes de tentar novamente."
     :type==="EVENT_UNAVAILABLE"
      ?"Este evento já não está disponível para consulta pública."
     :type==="CHALLENGE_FAILED"
      ?"Verificação de segurança rejeitada. Faça uma nova verificação e tente novamente."
     :type==="TEMPORARY_FAILURE"
      ?"Não foi possível consultar a inscrição neste momento. Tente novamente mais tarde."
      :"Falha de comunicação com o backend. Verifique a sua ligação e tente novamente.",
     "error");
 }finally{
   if(requestId===sequence){
     busy=false;abort=null;resetToken();updateSubmit();
   }
 }
}
function update(event){
 const section=$("v413-lookup-section");
 if(!section)return;
 if(eventData?.id && eventData.id!==event?.id){
   invalidateQuery();
   $("v413-lookup-details").open=false;
   $("v413-lookup-form")?.reset();
   removeWidget();
 }
 eventData=event?.id?event:null;
 section.hidden=!eventData;
 updateSubmit();
}
function init(){
 const section=$("v413-lookup-section");
 if(!section)return;
 const details=$("v413-lookup-details");
 const input=$("v413-lookup-poppo");
 details.addEventListener("toggle",()=>{
   if(details.open){void initWidget();input.focus({preventScroll:true});}
   else{
     invalidateQuery();
     removeWidget();
     $("v413-lookup-form").reset();
     status("");
   }
 });
 input.addEventListener("input",()=>{
   const wasConsulting=busy;
   invalidateQuery();
   // An interrupted query consumes its CAPTCHA token. Obtain a fresh one.
   if(wasConsulting)resetToken();
   if(input.value.trim()&&!validId())status("O Poppo ID deve conter apenas números.","warning");
   else status("");
 });
 $("v413-lookup-form").addEventListener("submit",submit);
 $("v413-lookup-close").addEventListener("click",()=>{
   details.open=false;
   $("v413-lookup-trigger").focus({preventScroll:true});
 });
 $("v413-lookup-retry-captcha").addEventListener("click",()=>{
   if(widgetId!==null)resetToken();
   else void initWidget();
 });
 window.TLA_V413_LOOKUP=Object.freeze({update});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
