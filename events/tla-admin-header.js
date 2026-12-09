/* Admin account and portal disclosures. Server-side actions keep their existing handlers. */
(()=>{
 "use strict";
 const bar=document.querySelector(".admin-bar");
 if(!bar)return;
 const by=id=>document.getElementById(id);
 const menus=Array.from(bar.querySelectorAll(".admin-menu"));
 const icon=window.TLA_V415_ADMIN_DESIGN?.icon;
 if(icon)for(const item of bar.querySelectorAll("[data-icon]")){
   item.prepend(icon(item.dataset.icon,"header-icon"));
   if(item.matches("#own-account-panel summary"))item.append(icon("chevron-down","header-chevron"));
 }
 const name=by("own-name"),password=by("own-password-form"),account=by("admin-profile-menu");
 function hasUnsaved(){
   return !account.hidden && (name.value!==name.defaultValue || Array.from(password.querySelectorAll("input")).some(input=>input.value!==""));
 }
 function beforeLeave(e){if(hasUnsaved()){e.preventDefault();e.returnValue="";}}
 function watchEdits(){
   window.removeEventListener("beforeunload",beforeLeave);
   if(hasUnsaved())window.addEventListener("beforeunload",beforeLeave);
 }
 bar.addEventListener("input",watchEdits);
 function clearAccount(){
   for(const menu of menus)menu.open=false;
   for(const section of account.querySelectorAll("details"))section.open=false;
   name.value=name.defaultValue="";password.reset();
   for(const id of ["admin-email","admin-role","own-name-feedback","own-password-feedback"])by(id).textContent="";
   watchEdits();
 }
 window.TLAAdminHeader=Object.freeze({hasUnsaved,clearAccount});
 const trigger=menu=>menu.querySelector(":scope > summary");
 function close(menu,restore){
   if(!menu?.open)return;
   menu.open=false;trigger(menu).setAttribute("aria-expanded","false");
   if(restore)trigger(menu).focus({preventScroll:true});
 }
 function position(menu){
   if(!menu.open)return;
   const panel=menu.querySelector(":scope > .admin-popover");
   const vp=window.visualViewport,left=vp?.offsetLeft||0,top=vp?.offsetTop||0;
   const width=vp?.width||document.documentElement.clientWidth,height=vp?.height||innerHeight;
   const style=getComputedStyle(bar),pad=k=>Math.max(8,parseFloat(style.getPropertyValue(k))||0);
   const l=pad("--safe-left"),r=pad("--safe-right"),t=pad("--safe-top"),b=pad("--safe-bottom");
   const scale=bar.offsetWidth?bar.getBoundingClientRect().width/bar.offsetWidth:1;
   const bounds=trigger(menu).getBoundingClientRect(),w=Math.max(0,Math.min(368*scale,width-l-r));
   const x=Math.max(left+l,Math.min(bounds.right-w,left+width-r-w));
   const below=Math.max(top+t,bounds.bottom+8),above=Math.min(top+height-b,bounds.top-8);
   const down=top+height-b-below,up=above-top-t;
   const placeBelow=down>=Math.min(panel.scrollHeight,280)||down>=up;
   const space=Math.max(0,placeBelow?down:up);
   Object.assign(panel.style,{width:w/scale+"px",maxHeight:space/scale+"px",left:x/scale+"px"});
   panel.style.top=(placeBelow?below:above-Math.min(space,panel.getBoundingClientRect().height))/scale+"px";
 }
 function display(menu){
   for(const other of menus)if(other!==menu)close(other,false);
   menu.open=true;trigger(menu).setAttribute("aria-expanded","true");position(menu);
 }
 for(const menu of menus){
   const button=trigger(menu);button.setAttribute("aria-expanded","false");
   button.addEventListener("click",e=>{e.preventDefault();if(menu.open)close(menu,true);else {display(menu);button.focus({preventScroll:true});}});
   menu.addEventListener("toggle",()=>{button.setAttribute("aria-expanded",String(menu.open));if(menu.open)display(menu);});
 }
 for(const section of account.querySelectorAll("details")){
   const summary=trigger(section);summary.setAttribute("aria-expanded",String(section.open));
   section.addEventListener("toggle",()=>{summary.setAttribute("aria-expanded",String(section.open));position(account);});
 }
 function outside(event){
   if(event.target.closest?.("dialog[open]"))return;
   for(const menu of menus)if(!menu.contains(event.target))close(menu,false);
 }
 document.addEventListener("pointerdown",outside);
 document.addEventListener("focusin",outside);
 document.addEventListener("keydown",event=>{
   if(event.key!=="Escape"||document.querySelector("dialog[open]"))return;
   const menu=menus.find(m=>m.open);if(menu){event.preventDefault();close(menu,true);}
 });
 by("logout-button").addEventListener("click",event=>{
   if(hasUnsaved()&&!window.confirm("As alterações da conta ainda não foram guardadas. Pretende terminar sessão e descartá-las?")){event.preventDefault();event.stopImmediatePropagation();}
 },true);
 let frame=0;
 function align(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;for(const menu of menus)position(menu);});}
 window.addEventListener("resize",align);window.addEventListener("scroll",align,{passive:true});
 window.visualViewport?.addEventListener("resize",align);window.visualViewport?.addEventListener("scroll",align);
})();
