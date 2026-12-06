/* TLA Events V4.10.0 — account dropdown geometry and compact state filters.
 * Presentation only: original select values and change events remain canonical.
 */
(() => {
 "use strict";
 const $=id=>document.getElementById(id);
 function positionProfile(){
   const details=$("admin-profile-menu");
   if(!details?.open)return;
   const panel=details.querySelector(".v47-profile-dropdown");
   const button=details.querySelector(":scope > summary");
   if(!panel||!button)return;
   const vw=document.documentElement.clientWidth;
   const vh=window.visualViewport?.height||window.innerHeight;
   const w=Math.min(370,vw-24);
   const rect=button.getBoundingClientRect();
   const x=Math.max(12,Math.min(vw-w-12,rect.right-w));
   const y=Math.max(8,Math.min(vh-120,rect.bottom+8));
   panel.style.setProperty("--v410-profile-x",Math.round(x)+"px");
   panel.style.setProperty("--v410-profile-y",Math.round(y)+"px");
   panel.style.setProperty("--v410-profile-w",Math.round(w)+"px");
 }
 let openMenu=null;
 function dismiss(){
   if(!openMenu)return;
   openMenu.root.hidden=true;
   openMenu.trigger.setAttribute("aria-expanded","false");
   openMenu=null;
 }
 function positionFilter(instance){
   const rect=instance.trigger.getBoundingClientRect();
   const menu=instance.root;
   const vw=document.documentElement.clientWidth;
   const vh=window.visualViewport?.height||window.innerHeight;
   const width=Math.min(240,vw-20);
   const estimated=Math.min(menu.scrollHeight,Math.round(vh*.5),350);
   menu.style.width=width+"px";
   menu.style.left=Math.max(10,Math.min(vw-width-10,rect.right-width))+"px";
   menu.style.top=(vh-rect.bottom>estimated+8
     ?rect.bottom+4
     :Math.max(8,rect.top-estimated-4))+"px";
 }
 function mountFilter(select){
   if(select.dataset.v410Picker||!select.isConnected)return;
   select.dataset.v410Picker="true";
   select.classList.add("v410-filter-native");
   select.setAttribute("aria-hidden","true");
   select.tabIndex=-1;
   const wrap=document.createElement("div");
   wrap.className="v410-filter-picker";
   const trigger=document.createElement("button");
   trigger.type="button";trigger.className="v410-filter-button";
   trigger.setAttribute("aria-haspopup","menu");
   trigger.setAttribute("aria-expanded","false");
   trigger.setAttribute("aria-label",select.getAttribute("aria-label")||"Filtrar por estado");
   const label=document.createElement("span");
   label.className="v410-filter-button-label";
   const caret=document.createElement("span");
   caret.textContent="⌄";caret.setAttribute("aria-hidden","true");
   trigger.append(label,caret);
   const menu=document.createElement("div");
   menu.className="v410-filter-menu";menu.hidden=true;
   menu.setAttribute("role","menu");
   menu.setAttribute("aria-label",select.getAttribute("aria-label")||"Estados");
   const instance={trigger,root:menu,select};
   function update(){
     const option=select.options[select.selectedIndex];
     label.textContent=option?(option.value==="all"?"Todos os estados":option.textContent):"Estado";
     trigger.title=label.textContent;
     for(const button of menu.querySelectorAll(".v410-filter-option"))
       button.setAttribute("aria-checked",String(button.dataset.value===select.value));
   }
   function choose(value){
     select.value=value;
     select.dispatchEvent(new Event("change",{bubbles:true}));
     update();
     dismiss();
     trigger.focus({preventScroll:true});
   }
   for(const option of select.options){
     const control=document.createElement("button");
     control.type="button";
     control.className="v410-filter-option";
     control.setAttribute("role","menuitemradio");
     control.dataset.value=option.value;
     control.textContent=option.textContent;
     control.addEventListener("click",()=>choose(option.value));
     menu.append(control);
   }
   trigger.addEventListener("click",()=>{
     if(openMenu===instance){dismiss();return;}
     dismiss();
     menu.hidden=false;
     trigger.setAttribute("aria-expanded","true");
     openMenu=instance;
     requestAnimationFrame(()=>positionFilter(instance));
   });
   menu.addEventListener("keydown",event=>{
     const buttons=[...menu.querySelectorAll(".v410-filter-option")];
     const current=buttons.indexOf(document.activeElement);
     if(event.key==="Escape"){
       event.preventDefault();dismiss();trigger.focus();
     }else if(event.key==="ArrowDown"||event.key==="ArrowUp"){
       event.preventDefault();
       const diff=event.key==="ArrowDown"?1:-1;
       buttons[(current+diff+buttons.length)%buttons.length]?.focus();
     }else if(event.key==="Home"){
       event.preventDefault();buttons[0]?.focus();
     }else if(event.key==="End"){
       event.preventDefault();buttons.at(-1)?.focus();
     }
   });
   trigger.addEventListener("keydown",event=>{
     if(event.key==="ArrowDown"||event.key==="Enter"||event.key===" "){
       event.preventDefault();
       if(openMenu!==instance)trigger.click();
       menu.querySelector('[aria-checked="true"]')?.focus();
     }
   });
   select.addEventListener("change",update);
   wrap.append(trigger,menu);
   select.after(wrap);
   update();
 }
 function scan(){
   for(const id of ["v498-event-status","v498-account-status","v414-event-sort"]){
     const select=$(id);
     if(select)mountFilter(select);
   }
 }
 function init(){
   const profile=$("admin-profile-menu");
   if(profile){
     profile.addEventListener("toggle",()=>{
       if(profile.open)requestAnimationFrame(positionProfile);
     });
   }
   document.addEventListener("pointerdown",event=>{
     if(openMenu&&!event.target.closest(".v410-filter-picker"))dismiss();
   });
   document.addEventListener("keydown",event=>{
     if(event.key==="Escape"&&openMenu){
       const trigger=openMenu.trigger;
       dismiss();trigger.focus({preventScroll:true});
     }
   });
   window.addEventListener("resize",()=>{
     positionProfile();
     if(openMenu)positionFilter(openMenu);
   });
   window.visualViewport?.addEventListener("resize",()=>{
     positionProfile();
     if(openMenu)positionFilter(openMenu);
   });
   window.addEventListener("scroll",()=>{
     if(openMenu)positionFilter(openMenu);
     positionProfile();
   },true);
   const events=$("admin-events");
   if(events){
     let queued=false;
     new MutationObserver(records=>{
       if(queued||!records.some(r=>[...r.addedNodes].some(n=>
         n.nodeType===1&&(n.matches?.("#v498-event-filters")||n.querySelector?.("#v498-event-status"))
       )))return;
       queued=true;
       queueMicrotask(()=>{queued=false;scan()});
     }).observe(document.body,{childList:true,subtree:true});
   }
   scan();
   window.TLA_V410_FILTERS=Object.freeze({scan});
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
 else init();
})();
