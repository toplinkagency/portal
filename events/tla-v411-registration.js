/* TLA Events V4.10.1 — public registration disclosure.
 * Presentation only. The original form, confirmation, Turnstile, payment, and
 * server-side availability/permissions remain the source of truth.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
let expanded=false,shownEventId=null,previousAvailable=null;
const reducedMotion=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function availability(event){
 const rounds=Array.isArray(event?.rounds)?event.rounds:[];
 const slots=rounds.flatMap(round=>(event?.sponsor_mode==='multiple'?round.categories.flatMap(c=>c.category==='sponsor'?round.sponsor_breakdown||[]:[c]):round.categories||[]).map(category=>({round,category})));
 const eligible=slots.some(({round,category})=>
   round.status==="open" && category.registration_open===true &&
   Number(category.available)>0);
 const totalOpen=slots.reduce((count,{category})=>count+Math.max(0,Number(category.available)||0),0);
 const allowed=event?.status==="open"&&event.registration_enabled===true&&eligible;
 if(allowed)return {allowed:true,label:"Inscrições abertas",message:"Escolha o grupo e confirme sua participação.",tone:"open"};
 if(event?.status==="paused")return {allowed:false,label:"Inscrições suspensas",message:"O evento está temporariamente suspenso. Não é possível fazer novas inscrições.",tone:"closed"};
 if(event?.status==="closed"||event?.status==="completed")return {allowed:false,label:"Inscrições encerradas",message:"Este evento não aceita novas inscrições.",tone:"closed"};
 if(event?.status!=="open"||event.registration_enabled!==true)
   return {allowed:false,label:"Inscrições em breve",message:"As inscrições ainda não estão disponíveis.",tone:"closed"};
 if(totalOpen===0)
   return {allowed:false,label:"Evento lotado",
     message:event.waitlist_enabled===true?"Todas as vagas estão ocupadas. A lista de espera está disponível acima.":"Todas as vagas estão ocupadas.",tone:"full"};
 return {allowed:false,label:"Grupos indisponíveis",message:"As vagas existem, mas as categorias ou os grupos ainda não estão abertos.",tone:"closed"};
}
function capture(event){
 const category=$("registration-category"),round=$("registration-round");
 return {
   eventId:shownEventId,
   category:category?.value||"",
   round:round?.value||"",
   allowed:previousAvailable,
   hadSelection:Boolean(round?.value),
   id:event?.id||null
 };
}
function restore(event,snapshot){
 if(!snapshot||snapshot.eventId!==event.id)return false;
 const category=$("registration-category"),round=$("registration-round");
 if(!category||!round)return false;
 const validCategory=[...category.options].some(o=>o.value===snapshot.category&&!o.disabled);
 if(validCategory&&snapshot.category&&category.value!==snapshot.category){
   category.value=snapshot.category;
   // Reuse the pre-existing form controller: do not duplicate availability rules.
   category.dispatchEvent(new Event("change",{bubbles:true}));
 }
 if(!snapshot.round)return false;
 const validRound=[...round.options].some(o=>o.value===snapshot.round&&!o.disabled);
 if(validRound){
   round.value=snapshot.round;
   round.dispatchEvent(new Event("change",{bubbles:true}));
 }
 return !validRound;
}
function render(event,snapshot){
 const panel=$("registration-panel"),body=$("v411-registration-body");
 const opener=$("v411-registration-open"),closer=$("v411-registration-close");
 const status=$("v411-registration-status"),description=$("v411-registration-description");
 const change=$("v411-registration-change");
 const form=$("registration-form"),confirmation=$("registration-confirmation"),receipt=$("registration-success");
 if(!panel||!body||!opener||!closer||!status||!description||!form||!event?.id)return;
 if(shownEventId&&shownEventId!==event.id)expanded=false;
 const current=availability(event);
 const firstRender=shownEventId!==event.id;
 shownEventId=event.id;
 const invalidSelection=restore(event,snapshot);
 panel.hidden=false;
 // The old standalone notice duplicates this card's availability message.
 const redundantNotice=document.querySelector("#content aside.notice");
 if(redundantNotice)redundantNotice.hidden=true;
 panel.dataset.registrationState=current.tone;
 panel.classList.toggle("v411-expanded",expanded);
 body.hidden=!expanded;
 status.textContent=current.label;
 status.dataset.state=current.tone;
 description.textContent=current.message;
 const done=Boolean(receipt&&!receipt.hidden);
 const confirming=Boolean(confirmation&&!confirmation.hidden);
 const protectedStep=done||confirming;
 opener.hidden=expanded||protectedStep;
 opener.disabled=!current.allowed;
 opener.textContent=current.allowed?"Quero me inscrever":current.label;
 opener.setAttribute("aria-expanded",String(expanded||protectedStep));
 closer.hidden=!expanded||protectedStep;
 closer.setAttribute("aria-expanded",String(expanded));
 // The original controller can hide the form when availability closes.
 // Keep it visible for a participant who was already editing; disable submit.
 if(expanded&&!protectedStep)form.hidden=false;
 if(!current.allowed)$("registration-submit").disabled=true;
 const justClosed=expanded&&snapshot?.eventId===event.id&&snapshot.allowed===true&&!current.allowed;
 change.hidden=!(justClosed||invalidSelection);
 if(!change.hidden)
   change.textContent=justClosed?
     "A disponibilidade mudou durante sua inscrição. Os dados foram mantidos, mas não é possível prosseguir enquanto as inscrições estiverem indisponíveis.":
     "O grupo escolhido ficou indisponível. Seus dados foram mantidos. Selecione outro grupo.";
 if(firstRender)change.hidden=true;
 previousAvailable=current.allowed;
 // A receipt must remain visible after its last remaining slot is occupied.
 if(protectedStep){expanded=true;body.hidden=false;panel.classList.add("v411-expanded");}
}
function setExpanded(value){
 const body=$("v411-registration-body"),opener=$("v411-registration-open"),closer=$("v411-registration-close");
 if(!body||!opener||!closer)return;
 if(value && opener.disabled)return;
 if(!value && (!$("registration-confirmation")?.hidden||!$("registration-success")?.hidden))return;
 expanded=value;
 body.hidden=!value;
 $("registration-panel")?.classList.toggle("v411-expanded",value);
 opener.hidden=value;
 opener.setAttribute("aria-expanded",String(value));
 closer.hidden=!value;
 closer.setAttribute("aria-expanded",String(value));
 // Opening the disclosure is not a request to type. In particular Android
 // Chrome opens the virtual keyboard if a text field receives programmatic focus.
 // Keep focus on the activating button (it becomes hidden); only focus the
 // visible close button for keyboard-only navigation, never an input.
 if(!value)opener.focus({preventScroll:true});
}
function init(){
 const opener=$("v411-registration-open"),closer=$("v411-registration-close");
 if(!opener||!closer)return;
 opener.addEventListener("click",()=>setExpanded(true));
 closer.addEventListener("click",()=>setExpanded(false));
 // Review, security verification and receipt must remain visible after the
 // original form controller changes their hidden/display state.
 const confirmation=$("registration-confirmation");
 const receipt=$("registration-success");
 const syncWorkflow=()=>{
   const protectedStep=Boolean((confirmation&&!confirmation.hidden)||
     (receipt&&!receipt.hidden));
   if(protectedStep){
     expanded=true;
     const body=$("v411-registration-body");
     if(body)body.hidden=false;
     $("registration-panel")?.classList.add("v411-expanded");
     opener.hidden=true;
     closer.hidden=true;
   }else if(expanded){
     closer.hidden=false;
   }
 };
 const observer=new MutationObserver(syncWorkflow);
 for(const target of [confirmation,receipt]){
   if(target)observer.observe(target,{attributes:true,attributeFilter:["hidden","style"]});
 }
 syncWorkflow();
}
window.TLA_V411_REGISTRATION=Object.freeze({capture,update:render,isOpen:()=>expanded});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
