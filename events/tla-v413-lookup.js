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
let sequence=0,abort=null,busy=false,resultMode=false,lastEventFingerprint="";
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
function setResultMode(value){
 resultMode=value;
 const form=$("v413-lookup-form"),newQuery=$("v414-lookup-new");
 if(form)form.hidden=value;
 if(newQuery)newQuery.hidden=!value;
 const description=$("v413-lookup-section")?.querySelector(".v413-lookup-description");
 if(description)description.hidden=value;
 const heading=$("v413-lookup-trigger");
 if(heading)heading.setAttribute("aria-label",value?"Recolher consulta ou iniciar nova consulta":"Expandir ou recolher consulta de inscrição");
}
function captchaIssue(message){
 status(message,"error");
 const retry=$("v413-lookup-retry-captcha");
 if(retry)retry.hidden=false;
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
 if(widgetId!==null||resultMode)return;
 status("");
 const retry=$("v413-lookup-retry-captcha");
 if(retry)retry.hidden=true;
 try{
   const turnstile=await loadTurnstile();
   const details=$("v413-lookup-details");
   if(!details?.open || widgetId!==null)return;
   widgetId=turnstile.render($("v413-lookup-captcha"),{
     sitekey:SITE_KEY,action:"tla_lookup",theme:"dark",size:"flexible",
     appearance:"interaction-only",
     callback:value=>{
       token=typeof value==="string"?value:"";
       tokenAt=Date.now();
       // Challenge renewal must never mask the outcome of the last lookup.
       const kind=$("v413-lookup-message")?.dataset.kind;
       if(kind!=="error"&&kind!=="success"&&!resultMode)status("");
       updateSubmit();
     },
     "expired-callback":()=>{
       token="";tokenAt=0;updateSubmit();
       if(!resultMode)captchaIssue("A verificação expirou. Faça a verificação novamente.");
     },
     "error-callback":()=>{
       token="";tokenAt=0;updateSubmit();
       if(!resultMode)captchaIssue("Verificação indisponível. Tente novamente.");
       return true;
     },
     "timeout-callback":()=>{
       token="";tokenAt=0;updateSubmit();
       if(!resultMode)captchaIssue("Tempo da verificação esgotado. Tente novamente.");
     }
   });
 }catch{
   if(!resultMode)captchaIssue("Verificação de segurança indisponível. Verifique a conexão e tente novamente.");
 }
}
function item(tag,text,className){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined&&text!==null)node.textContent=String(text);
 return node;
}
function appendTimePair(wrapper,instant,timezone){
 const format=clock();
 const region=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
 const officialZone=timezone||"America/Sao_Paulo";
 const officialDate=format?.formatDateOnlyInZone(instant,officialZone)||"—";
 const regionDate=format?.formatDateOnlyInZone(instant,region)||"—";
 const timeGrid=item("div",undefined,"v413-time-grid");
 for(const [label,zone,isRegional] of [
   ["Brasília (BRT)",officialZone,false],
   ["Na sua região",region,true]
 ]){
   const cell=item("div",undefined,"v413-time-cell");
   cell.append(
     item("span",label,"v413-time-label"),
     item("strong",format?.formatTimeInZone(instant,zone)||"—",
       "v413-time-value"+(isRegional?" v414-regional-time":""))
   );
   if(isRegional&&regionDate!==officialDate)
     cell.append(item("small",regionDate,"v413-time-date"));
   timeGrid.append(cell);
 }
 wrapper.append(timeGrid);
 return officialDate;
}
function displayResult(data){
 const output=$("v413-lookup-result");
 if(!output)return;
 const state=data.state;
 const withdrawal=data.withdrawal_status;
 const cancelled=state==="not_found"&&withdrawal==="approved";
 const tone=state==="confirmed"?"confirmed":
   state==="pending"?"pending":state==="waitlist"?"waitlist":"not-found";
 const heading=cancelled?"Desistência confirmada":state==="confirmed"?"Inscrição confirmada!":
   state==="pending"?"Aguardando aprovação":
   state==="waitlist"?"Você está na lista de espera":"Inscrição não encontrada";
 const symbol=state==="confirmed"?"✓":state==="not_found"?"⌕":"◷";
 const wrapper=item("div",undefined,"v413-result v413-result-"+tone);
 const h=item("h3",undefined,"v413-result-title");
 h.append(item("span",symbol,"v413-result-symbol"),document.createTextNode(" "+heading));
 wrapper.append(h);
 if(state==="confirmed"||state==="pending"){
   wrapper.append(item("p","Grupo "+data.group_number,"v413-group"));
   const format=clock();
   const officialDate=format?.formatDateOnlyInZone(data.start_time,data.timezone||"America/Sao_Paulo")||"—";
   wrapper.append(item("p",officialDate+" · "+(data.sponsor_name ? "Sponsor · "+data.sponsor_name : CATEGORIES[data.category]||"—"),"v414-meta"));
   appendTimePair(wrapper,data.start_time,data.timezone);
   if(state==="confirmed"){
     const inTime=data.event_status==="open" && data.round_status==="open" &&
       Number.isFinite(Date.parse(data.start_time))&&Date.parse(data.start_time)>Date.now();
     if(inTime)wrapper.append(item("p","🏆 Não se atrase. Boa sorte!","v413-result-description v414-wish"));
   }else wrapper.append(item("p","Aguarde a aprovação do organizador.","v413-result-description"));
   if(data.round_status!=="open")
     wrapper.append(item("p","O grupo está atualmente "+(data.round_status==="paused"?"pausado":"fechado")+".","v413-event-note"));
 }else if(state==="waitlist"){
   wrapper.append(item("p","Aguarde a atribuição de uma vaga.","v413-result-description"));
   if(Number.isSafeInteger(data.queue_rank)&&data.queue_rank>0)wrapper.append(item("p","Posição atual na lista de espera: "+data.queue_rank,"v414-meta"));
   if(data.sponsor_name)wrapper.append(item("p","Sponsor · "+data.sponsor_name,"v414-meta"));
   if(data.preferred_group_number!==null&&data.preferred_group_number!==undefined){
     wrapper.append(item("p","Preferência · Grupo "+data.preferred_group_number+" (não atribuído)","v413-group v413-group-preference"));
     if(data.preferred_start_time){
       const date=clock()?.formatDateOnlyInZone(data.preferred_start_time,data.timezone||"America/Sao_Paulo")||"—";
       wrapper.append(item("p",date+" · Horário preferido","v414-meta"));
       appendTimePair(wrapper,data.preferred_start_time,data.timezone);
     }
   }
 }else if(!cancelled&&withdrawal!=="invalidated"){
   wrapper.append(item("p","Verifique seu Poppo ID e tente novamente.","v413-result-description"));
 }
 const withdrawalMessages={pending:"Você possui uma solicitação de desistência em análise. Sua participação permanece ativa.",approved:"Sua desistência foi confirmada pela organização. Sua participação foi cancelada.",rejected:"Sua solicitação de desistência não foi aprovada. Sua participação permanece ativa.",invalidated:"Sua solicitação de desistência não está mais disponível para processamento. Consulte o estado atual da sua participação."};
 if(withdrawalMessages[withdrawal]){
   let notice=withdrawalMessages[withdrawal];
   if(data.withdrawal_kind==="waitlist"&&withdrawal==="approved")notice="Sua desistência foi confirmada pela organização. Sua posição na lista de espera foi cancelada.";
   if(data.withdrawal_kind==="waitlist"&&withdrawal==="pending")notice="Você possui uma solicitação de desistência em análise. Sua posição na lista de espera permanece válida.";
   wrapper.append(item("p",notice,"v413-event-note"));
 }
 if(EVENTS[data.event_status])
   wrapper.append(item("p",EVENTS[data.event_status],"v413-event-note"));
 if(state==="confirmed"&&data.start_time)window.TLAPublicActions?.confirmedCalendar(wrapper,data.group_number,data.start_time);
 output.replaceChildren(wrapper);
 output.hidden=false;
}
function displayRequestError(title,message){
 const output=$("v413-lookup-result");
 const box=item("div",undefined,"v413-result v413-result-not-found");
 box.append(item("h3",title,"v413-result-title"),
   item("p",message,"v413-result-description"));
 output.replaceChildren(box);
 output.hidden=false;
}
async function submit(event){
 event.preventDefault();
 if(busy||!eventData?.id)return;
 const input=$("v413-lookup-poppo");
 const poppoId=input.value.trim();
 if(!ID_PATTERN.test(poppoId)){
   clearResult();status("Digite um ID Poppo válido (1 a 30 dígitos).","error");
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
 status("Consultando sua inscrição...","loading");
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
   // A negative lookup retains the form for correction; valid assignments use
   // a separate, focused result with an explicit "Nova consulta" action.
   setResultMode(result.state!=="not_found"||["approved","invalidated"].includes(result.withdrawal_status));
   status("");
   if(resultMode)removeWidget();
 }catch(error){
   if(requestId!==sequence || abort?.signal.aborted)return;
   clearResult();
   const type=error?.message;
   if(type==="TEMPORARY_FAILURE" || !type || type==="TypeError")
     displayRequestError("Não foi possível consultar","Tente novamente em instantes.");
   status(type==="RATE_LIMITED"
     ?"Limite de consultas atingido. Aguarde alguns minutos antes de tentar novamente."
     :type==="EVENT_UNAVAILABLE"
      ?"Este evento não está mais disponível para consulta pública."
     :type==="CHALLENGE_FAILED"
      ?"Verificação de segurança rejeitada. Faça uma nova verificação e tente novamente."
     :type==="TEMPORARY_FAILURE"
      ?"Não foi possível consultar a inscrição neste momento. Tente novamente mais tarde."
      :"Não foi possível acessar o serviço. Verifique sua conexão e tente novamente.",
     "error");
 }finally{
   if(requestId===sequence){
     busy=false;abort=null;
     if(!resultMode)resetToken();
     updateSubmit();
   }
 }
}
function update(event){
 const section=$("v413-lookup-section");
 if(!section)return;
 const fingerprint=event?.id?JSON.stringify([event.id,event.status,event.event_date,
   (event.rounds||[]).map(r=>[r.id,r.start_time,r.status])]):"";
 if(lastEventFingerprint&&lastEventFingerprint!==fingerprint){
   invalidateQuery();setResultMode(false);
   $("v413-lookup-details").open=false;
   if(eventData?.id!==event?.id)$("v413-lookup-form")?.reset();
   removeWidget();
 }
 lastEventFingerprint=fingerprint;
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
   // Rendering CAPTCHA must not autofocus the Poppo ID field:
   // on Android this summons the soft keyboard before any input is tapped.
   if(details.open){void initWidget();}
   else{
     invalidateQuery();
     removeWidget();
     setResultMode(false);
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
 $("v414-lookup-new").addEventListener("click",()=>{
   invalidateQuery();
   setResultMode(false);
   $("v413-lookup-form").reset();
   removeWidget();
   status("");
   void initWidget();
   // A new consultation only reveals the form; keyboard opens on field tap.
 });
 $("v413-lookup-retry-captcha").addEventListener("click",()=>{
   $("v413-lookup-retry-captcha").hidden=true;
   status("");
   if(widgetId!==null)resetToken();
   else void initWidget();
 });
 window.TLA_V413_LOOKUP=Object.freeze({update});
 document.dispatchEvent(new Event("tla:lookup-ready"));
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
