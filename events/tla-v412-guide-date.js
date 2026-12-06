/* TLA Events V4.10.2 — accessible Poppo ID help and stable locale date display.
 * The native date input, original form controls and server data remain unchanged.
 */
(()=>{
"use strict";
const DOC=document;
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const formatDate=value=>{
 const m=DATE.exec(String(value||""));
 if(!m)return "Selecionar data";
 const yy=Number(m[1]),mm=Number(m[2]),dd=Number(m[3]);
 if(mm<1||mm>12||dd<1||dd>31||
   new Date(Date.UTC(yy,mm-1,dd)).toISOString().slice(0,10)!==value)
   return "Selecionar data";
 return m[3]+"/"+m[2]+"/"+m[1].slice(2);
};
function enhanceDate(input){
 if(!(input instanceof HTMLInputElement)||input.type!=="date"||
   input.closest(".v412-date-control"))return;
 const control=DOC.createElement("span");
 control.className="v412-date-control";
 const date=DOC.createElement("span");
 date.className="v412-date-readout";
 date.setAttribute("aria-hidden","true");
 const icon=DOC.createElement("span");
 icon.className="v412-date-icon";
 icon.setAttribute("aria-hidden","true");
 icon.textContent="▦";
 input.before(control);
 control.append(input,date,icon);
 input.setAttribute("aria-label","Data do evento — selecionar dia, mês e ano");
 const update=()=>{date.textContent=formatDate(input.value)};
 input.addEventListener("input",update);
 input.addEventListener("change",update);
 input.addEventListener("click",()=>{
   try{input.showPicker?.()}catch{/* native picker remains available */}
 });
 update();
}
function enhanceAll(){
 for(const input of DOC.querySelectorAll(
   '#ev-date[type="date"],input[id^="v481-event-date-"][type="date"]'
 ))enhanceDate(input);
}
let modal=null,returnFocus=null;
function makeModal(){
 if(modal)return modal;
 modal=DOC.createElement("dialog");
 modal.id="v412-poppo-help-dialog";
 modal.className="v412-poppo-dialog";
 modal.setAttribute("aria-labelledby","v412-poppo-help-title");
 modal.setAttribute("aria-describedby","v412-poppo-help-note");
 modal.innerHTML=[
  '<div class="v412-help-modal-inner">',
   '<div class="v412-help-modal-header">',
    '<h2 id="v412-poppo-help-title">Como encontrar o seu Nome e ID Poppo</h2>',
    '<button type="button" class="v412-help-close" aria-label="Fechar ajuda">✕</button>',
   '</div>',
   '<div class="v412-help-modal-scroll">',
    '<div class="v412-help-image-scroll">',
     '<img class="v412-help-image" src="./GuiaID.webp" alt="Guia do perfil Poppo. A seta superior indica o nome do perfil, LunaStar. A seta inferior indica o número ID Poppo 86473291." width="1634" height="962" loading="eager">',
    '</div>',
    '<button type="button" class="v412-help-zoom" aria-pressed="false">Ampliar imagem</button>',
    '<p>No seu perfil da Poppo, copie:</p>',
    '<ul>',
     '<li><strong>Nome Poppo</strong> — o nome visível no perfil.</li>',
     '<li><strong>ID Poppo</strong> — o número apresentado junto ao texto «ID».</li>',
    '</ul>',
    '<p id="v412-poppo-help-note">Preencha estes dados exatamente como aparecem na aplicação Poppo.</p>',
   '</div>',
  '</div>'
 ].join("");
 DOC.body.append(modal);
 modal.querySelector(".v412-help-close").addEventListener("click",()=>modal.close());
 modal.querySelector(".v412-help-zoom").addEventListener("click",e=>{
   const active=modal.classList.toggle("v412-help-zoomed");
   e.currentTarget.setAttribute("aria-pressed",String(active));
   e.currentTarget.textContent=active?"Ajustar ao ecrã":"Ampliar imagem";
 });
 modal.addEventListener("click",e=>{
   if(e.target!==modal)return;
   const box=modal.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>box.right||
      e.clientY<box.top||e.clientY>box.bottom)modal.close();
 });
 modal.addEventListener("close",()=>{
   DOC.documentElement.classList.remove("v412-help-open");
   modal.classList.remove("v412-help-zoomed");
   const zoom=modal.querySelector(".v412-help-zoom");
   zoom.setAttribute("aria-pressed","false");
   zoom.textContent="Ampliar imagem";
   if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
   returnFocus=null;
 });
 return modal;
}
function onHelpClick(event){
 const trigger=event.target instanceof Element?
   event.target.closest("[data-poppo-help]"):null;
 if(!trigger)return;
 event.preventDefault();
 returnFocus=trigger;
 const dialog=makeModal();
 DOC.documentElement.classList.add("v412-help-open");
 try{dialog.showModal()}catch{
   DOC.documentElement.classList.remove("v412-help-open");return;
 }
 dialog.querySelector(".v412-help-close").focus({preventScroll:true});
}
function install(){
 enhanceAll();
 new MutationObserver(enhanceAll).observe(DOC.body,{childList:true,subtree:true});
 DOC.addEventListener("click",onHelpClick);
}
window.TLA_V412_HELP=Object.freeze({formatDate,enhanceDate});
if(DOC.readyState==="loading")DOC.addEventListener("DOMContentLoaded",install,{once:true});
else install();
})();
