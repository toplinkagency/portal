/* TLA Events V4.9.3 — live banner showcase.
 * No external framework, no service key, no duplicate image files.
 * 120s refresh while visible; manual navigation and accessible pause control.
 */
(() => {
 "use strict";
 const gallery=document.getElementById("v493-showcase");
 if(!gallery)return;
 const hero=gallery.closest(".hero");
 const anchor=gallery.querySelector(".v493-showcase-link");
 const image=gallery.querySelector(".v493-showcase-image");
 const name=gallery.querySelector(".v493-showcase-title");
 const counter=gallery.querySelector(".v493-showcase-counter");
 const prev=gallery.querySelector(".v493-showcase-prev");
 const next=gallery.querySelector(".v493-showcase-next");
 const play=gallery.querySelector(".v493-showcase-play");
 const controls=gallery.querySelector(".v493-showcase-controls");
 const api="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/t-la-public-catalog";
 const base="https://zuhozwndujsnnxkrcopk.supabase.co/storage/v1/object/public/tla-event-banners/";
 const validPath=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpe?g|webp)$/i;
 const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
 const wide=window.matchMedia("(min-width: 760px)");
 let items=[];
 let index=0;
 let signature="";
 let paused=false;
 let lastInteraction=Date.now();
 let refreshing=false;
 const safe=(input)=>typeof input==="string"?input:"";
 function render(){
   const item=items[index];
   const shown=Boolean(item);
   gallery.hidden=!shown;
   hero.classList.toggle("v493-has-showcase",shown);
   if(!shown)return;
   const dest="./?slug="+encodeURIComponent(item.slug);
   anchor.href=dest;
   anchor.setAttribute("aria-label","Abrir evento: "+item.name);
   image.src=base+item.banner_path;
   image.alt="Cartaz de "+item.name;
   name.textContent=item.name;
   counter.textContent=(index+1)+" / "+items.length;
   const canSwitch=items.length>1;
   controls.hidden=!canSwitch;
   prev.disabled=!canSwitch;
   next.disabled=!canSwitch;
   play.disabled=!canSwitch;
   play.textContent=paused?"Reproduzir":"Pausar";
   play.setAttribute("aria-pressed",paused?"true":"false");
 }
 function show(position,manual=false){
   if(!items.length)return;
   index=(position+items.length)%items.length;
   if(manual)lastInteraction=Date.now();
   render();
 }
 function update(events){
   const nextItems=(Array.isArray(events)?events:[]).filter(event=>
     typeof event?.slug==="string" && event.slug.length<=120 &&
     validPath.test(safe(event.banner_path)))
     .map(event=>({slug:event.slug,name:safe(event.name)||"Evento TLA",banner_path:event.banner_path}));
   const nextSignature=JSON.stringify(nextItems);
   if(nextSignature===signature)return;
   const current=items[index]?.slug;
   items=nextItems;
   signature=nextSignature;
   index=Math.max(0,items.findIndex(e=>e.slug===current));
   render();
 }
 prev.addEventListener("click",()=>show(index-1,true));
 next.addEventListener("click",()=>show(index+1,true));
 play.addEventListener("click",()=>{
   paused=!paused;
   lastInteraction=Date.now();
   render();
 });
 image.addEventListener("error",()=>{
   // A previous banner may have been replaced in Storage. Skip stale entries.
   const bad=items[index]?.banner_path;
   if(!bad)return;
   items=items.filter(item=>item.banner_path!==bad);
   signature="";index=0;render();
 });
 window.setInterval(()=>{
   if(!items.length||items.length<2||document.hidden||paused||!wide.matches||
     reduced.matches||gallery.matches(":hover")||gallery.contains(document.activeElement)||
     Date.now()-lastInteraction<8000)return;
   show(index+1);
 },8000);
 async function refresh(){
   if(refreshing||document.hidden||new URLSearchParams(location.search).has("slug"))return;
   refreshing=true;
   try{
     const response=await fetch(api,{cache:"no-store"});
     if(!response.ok)throw new Error("Catalogue unavailable");
     const result=await response.json();
     update(result.events);
   }catch{
     // Keep the last successfully published slides on a temporary network error.
   }finally{refreshing=false;}
 }
 window.setInterval(refresh,120000);
 document.addEventListener("visibilitychange",()=>{
   if(!document.hidden){lastInteraction=Date.now();refresh();}
 });
 document.addEventListener("tla:v493-catalog",event=>update(event.detail?.events));
 if(Array.isArray(window.TLA_V493_CATALOG))update(window.TLA_V493_CATALOG);
 window.TLA_V493_SHOWCASE=Object.freeze({update,refresh});
})();
