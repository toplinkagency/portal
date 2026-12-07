/* Participant actions operate on the public event already loaded by the page.
 * Personal fields and lookup results never enter URLs, storage or calendar files. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const {el,button,icon}=window.TLAPublicCatalog;
const slug=new URLSearchParams(location.search).get("slug");
const dialog=$("public-dialog"),dock=document.querySelector(".mobile-dock");
const motion=matchMedia("(prefers-reduced-motion: reduce)");
let active=null,available=false,panelVisible=false,fresh=navigator.onLine,prompt=null;
let returnFocus=null,feedbackTimer=0,prizeEvent=null,prizeExpanded=false;
const official=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
function publicUrl(name){const url=new URL("./",location.href);url.searchParams.set("slug",name);return url.href;}
function feedback(message){
  const area=$("public-feedback");area.textContent=message;
  clearTimeout(feedbackTimer);feedbackTimer=setTimeout(()=>{area.textContent="";},5500);
}
function openDialog(title){
  returnFocus=document.activeElement;$("public-dialog-title").textContent=title;
  const body=$("public-dialog-body");body.replaceChildren();if(!dialog.open)dialog.showModal();return body;
}
$("close-public-dialog").append(icon("x"));$("close-public-dialog").addEventListener("click",()=>dialog.close());
dialog.addEventListener("close",()=>{returnFocus?.focus?.({preventScroll:true});syncDock();});
function scrollToElement(node){node?.scrollIntoView({behavior:motion.matches?"instant":"smooth",block:"start"});}
let lookupRequested=location.hash==="#minha-inscricao";
function openLookup(){
  const item=$("v413-lookup-details");
  if(!active||!item||$("v413-lookup-section").hidden)return;
  lookupRequested=false;item.open=true;scrollToElement(item);item.querySelector("summary")?.focus({preventScroll:true});
  $("mobile-lookup").setAttribute("aria-current","location");
}
$("mobile-lookup").addEventListener("click",()=>{
  if(slug){lookupRequested=true;openLookup();return;}
  const body=openDialog("Consultar minha inscrição");
  const events=window.TLAPublicCatalog.events();
  if(!events.length){body.append(el("p","Nenhum evento disponível para consulta."));return;}
  for(const event of events){const a=el("a",event.name,"dialog-choice");a.href=publicUrl(event.slug)+"#minha-inscricao";a.append(icon("right"));body.append(a);}
});
function hasDraft(){return [...document.querySelectorAll("#content form input:not([type=hidden])")].some(input=>
  ["text","search","tel","number"].includes(input.type)&&input.value.trim()||input.type==="checkbox"&&input.checked);}
for(const anchor of [$("mobile-home"),$("mobile-agenda"),$("back-catalog")]){
  anchor.addEventListener("click",()=>{
    if(slug&&hasDraft()){anchor.target="_blank";anchor.rel="noopener";feedback("O formulário ficou aberto nesta aba.");}
    else anchor.removeAttribute("target");
  },true);
}
function protectUpdates(){
  if(!slug)return false;
  if(!$("registration-confirmation").hidden)return true;
  return [...document.querySelectorAll("#content form")].some(form=>{
    if(form.id==="registration-form"&&!$("registration-success").hidden)return false;
    return [...form.querySelectorAll('input:not([type=hidden]),textarea')].some(input=>
      input.type==="checkbox"?input.checked:Boolean(input.value.trim()));
  });
}
function syncDock(){
  const field=document.activeElement;
  const keyboard=Boolean(field?.matches('input:not([type=checkbox]),textarea,[contenteditable=true]')&&
    (!window.visualViewport||innerHeight-window.visualViewport.height>96||matchMedia("(pointer:coarse)").matches));
  const overlay=Boolean([...document.querySelectorAll('dialog[open], [role="dialog"]:not([hidden]):not([aria-hidden="true"])')].some(node=>node.getClientRects().length));
  const review=!$("registration-confirmation").hidden||!$("registration-success").hidden;
  dock.toggleAttribute("hidden",keyboard||overlay);
  $("fixed-registration").hidden=!slug||!active||!available||!fresh||keyboard||overlay||panelVisible||review||$("v411-registration-open").disabled;
  $("back-to-top").hidden=scrollY<Math.max(500,innerHeight*.85)||overlay||keyboard;
}
function network(ok){
  fresh=Boolean(ok&&navigator.onLine);document.body.classList.toggle("public-stale",!fresh);
  if(!fresh)$("catalog-skeleton").hidden=true;
  const msg=$("public-network");msg.hidden=fresh;
  msg.textContent=fresh?"":"Não foi possível atualizar as vagas. Verifique a conexão com a internet e tente novamente.";
  const filter=$("event-filters").querySelector('[data-filter="open"]');if(filter){if(!fresh&&filter.getAttribute("aria-pressed")==="true")$("event-filters").querySelector('[data-filter="all"]').click();filter.disabled=!fresh;}
  syncDock();
}
window.addEventListener("offline",()=>network(false));
window.addEventListener("online",()=>{if(slug){if(active)void refreshLiveAvailability({reconnect:true});else void loadEvent();}else void loadCatalog();});
document.addEventListener("submit",e=>{if(!fresh&&e.target.closest("#content")){e.preventDefault();e.stopImmediatePropagation();network(false);}},true);
$("confirmation-submit").addEventListener("click",e=>{if(!fresh){e.preventDefault();e.stopImmediatePropagation();network(false);}},true);
for(const [id,glyph] of [["mobile-home","home"],["mobile-agenda","calendar-days"],["mobile-lookup","ticket"],["install-app","download"],["event-ics","calendar-days"],["share-event","share"],["back-catalog","left"],["refresh","refresh-cw"],["fixed-registration","ticket"],["back-to-top","up"]]){
  $(id).prepend(icon(glyph));
}
$("fixed-registration").addEventListener("click",()=>{
  if(!available||!fresh)return;
  if($("v411-registration-body").hidden)$("v411-registration-open").click();
  scrollToElement($("registration-panel"));$("v411-registration-close")?.focus({preventScroll:true});
});
$("back-to-top").addEventListener("click",()=>window.scrollTo({top:0,behavior:motion.matches?"instant":"smooth"}));
const observer=new IntersectionObserver(entries=>{
  const box=entries[0].intersectionRect;panelVisible=box.height>=Math.min(120,entries[0].boundingClientRect.height*.55)&&box.width>0;syncDock();
},{threshold:[0,.1,.25,.5,.75,1]});observer.observe($("registration-panel"));
const watch=new MutationObserver(syncDock);
for(const node of [document.body,dialog,$("registration-confirmation"),$("registration-success"),$("v411-registration-open")]){
  watch.observe(node,{attributes:true,attributeFilter:["hidden","open","disabled","class"]});
}
document.addEventListener("toggle",syncDock,true);document.addEventListener("focusin",syncDock);
document.addEventListener("focusout",()=>requestAnimationFrame(syncDock));
window.addEventListener("scroll",syncDock,{passive:true});window.addEventListener("resize",syncDock);
window.visualViewport?.addEventListener("resize",syncDock);
function showEvent(event,allowed){
  active=event;available=allowed;network(true);
  if(lookupRequested)requestAnimationFrame(openLookup);
}
document.addEventListener("tla:lookup-ready",()=>{
  if(active)window.TLA_V413_LOOKUP.update(active);
  if(lookupRequested)requestAnimationFrame(openLookup);
});
const escapeText=text=>String(text).replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n").replace(/;/g,"\\;").replace(/,/g,"\\,");
function folded(line){
  const encoder=new TextEncoder();let current="",length=0;const lines=[];
  for(const character of line){
    const size=encoder.encode(character).length;
    if(length+size>75){lines.push(current);current=" ";length=1;}
    current+=character;length+=size;
  }
  lines.push(current);return lines.join("\r\n");
}
function stamp(instant){return new Date(instant).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");}
function saveCalendar(number,start,end){
  if(!active||!Number.isFinite(Date.parse(start)))return;
  const url=publicUrl(slug),name=active.name+(number!=null?" · Grupo "+number:"");
  const id=encodeURIComponent(slug)+"-"+encodeURIComponent(number??"evento")+"-"+stamp(start)+"@tla.events";
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Top Link Agency//TLA Events//PT","CALSCALE:GREGORIAN","BEGIN:VEVENT","UID:"+id,"DTSTAMP:"+stamp(Date.now()),"DTSTART:"+stamp(start)];
  if(end&&Date.parse(end)>Date.parse(start))lines.push("DTEND:"+stamp(end));
  lines.push("SUMMARY:"+escapeText(name),"URL:"+url,"END:VEVENT","END:VCALENDAR");
  const handle=URL.createObjectURL(new Blob([lines.map(folded).join("\r\n")+"\r\n"],{type:"text/calendar;charset=utf-8"}));
  const a=el("a");a.href=handle;a.download="tla-events.ics";document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(handle),30000);if(dialog.open)dialog.close();
}
function confirmedCalendar(wrapper,number,start){
  if(active&&Number.isFinite(Date.parse(start)))wrapper.append(button("Salvar horário confirmado",()=>saveCalendar(number,start),"calendar-days"));
}
$("event-ics").addEventListener("click",()=>{
  if(!active)return;
  const body=openDialog("Salvar no calendário"),rounds=(active.rounds||[]).filter(r=>Number.isFinite(Date.parse(r.start_time)));
  if(!rounds.length){if(Number.isFinite(Date.parse(active.start_time)))body.append(button("Salvar horário do evento",()=>saveCalendar(null,active.start_time,active.end_time)));else body.append(el("p","O organizador ainda não publicou um horário."));return;}
  body.append(el("p","Escolha o grupo que deseja salvar. Horários de Brasília."));
  for(const round of rounds)body.append(button("Grupo "+round.number+" · "+official.format(new Date(round.start_time)),()=>saveCalendar(round.number,round.start_time,round.end_time),"clock"));
});
async function copyEvent(url){
  try{await navigator.clipboard.writeText(url);feedback("Link do evento copiado.");}
  catch{const body=openDialog("Copiar link do evento"),input=el("input");input.readOnly=true;input.value=url;input.setAttribute("aria-label","Link público do evento");body.append(input);input.select();}
}
$("share-event").addEventListener("click",async()=>{
  if(!active)return;
  const url=publicUrl(slug);if(navigator.share){try{await navigator.share({title:active.name,url});return;}catch(e){if(e.name==="AbortError")return;}}
  await copyEvent(url);
});
if(!navigator.share)$("share-event").replaceChildren(icon("share"),document.createTextNode("Copiar link do evento"));
for(const [selector,glyph] of [[".v411-registration-icon","ticket"],[".v413-lookup-icon","search"],[".v414-lookup-chevron","chevron-down"]]){
  document.querySelector(selector)?.replaceChildren(icon(glyph));
}
function standalone(){return matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;}
const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1;
function installState(){$("install-app").hidden=standalone()||(!prompt&&!apple);}
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();prompt=event;installState();});
window.addEventListener("appinstalled",()=>{prompt=null;installState();});
$("install-app").addEventListener("click",async()=>{
  if(prompt){const next=prompt;prompt=null;try{await next.prompt();await next.userChoice;}finally{installState();}}
  else if(apple){const body=openDialog("Adicionar à Tela de Início");
    const steps=el("ol",undefined,"install-steps");
    for(const instruction of ["No Safari, toque em Compartilhar. Se o botão estiver oculto, abra o menu Mais e toque em Compartilhar.","Toque em Adicionar à Tela de Início. Se necessário, role a lista de ações.","Se aparecer a opção Abrir como App da Web, ative-a. Toque em Adicionar."]){
      steps.append(el("li",instruction));
    }
    body.append(steps);}
});
installState();network(navigator.onLine);
window.TLAPublicActions=Object.freeze({showEvent,network,protectUpdates,confirmedCalendar,prizesOpen:id=>prizeEvent===id&&prizeExpanded,savePrizes:(id,value)=>{prizeEvent=id;prizeExpanded=value;}});
})();
