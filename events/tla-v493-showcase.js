/* TLA Events V4.9.4 — Lightweight banner spotlight.
 * Automatic every 5s on desktop/mobile, one banner at a time, continuous loop.
 * Motion is paused when hidden/focused/hovered or OS prefers reduced motion.
 * New published banners are discovered every 120s without flicker.
 */
(() => {
 "use strict";
 const gallery=document.getElementById("v493-showcase");
 if(!gallery)return;
 const hero=gallery.closest(".hero");
 const anchor=gallery.querySelector(".v493-showcase-link");
 const image=gallery.querySelector(".v493-showcase-image");
 const STORAGE="https://zuhozwndujsnnxkrcopk.supabase.co/storage/v1/object/public/tla-event-banners/";
 const VALID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpe?g|webp)$/i;
 const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
 const hoverCapable=window.matchMedia("(hover: hover)");
 const isDetail=new URLSearchParams(location.search).has("slug");
 const INTERVAL_MS=5000;
 let items=[];
 let index=0;
 let signature="";
 let loading=false;
 let paused=false;
 let pointerHeld=false;
 anchor.addEventListener("pointerdown",()=>{pointerHeld=true;});
 for(const name of ["pointerup","pointercancel"])window.addEventListener(name,()=>{pointerHeld=false;});
 const toggle=document.getElementById("motion-toggle");
 function paintMotion(){
   toggle.hidden=items.length<2||reduced.matches;
   toggle.setAttribute("aria-label",paused?"Retomar slideshow":"Pausar slideshow");
   toggle.setAttribute("aria-pressed",String(paused));
   toggle.replaceChildren(window.TLAPublicCatalog.icon(paused?"play":"pause"));
 }
 toggle.addEventListener("click",()=>{paused=!paused;paintMotion();});
 reduced.addEventListener("change",paintMotion);
 let generation=0;
 const source=(item)=>STORAGE+item.banner_path;
 function publish(item){
   const current=++generation;
   const candidate=new Image();
   candidate.decoding="async";
   candidate.onload=()=>{
     if(current!==generation)return;
     // Preloading the next file avoids flashing a blank image on transition.
     const finish=()=>{
       if(current!==generation)return;
       if(pointerHeld && image.hasAttribute("src")){image.classList.remove("v494-slide-fade");loading=false;return;}
       image.src=candidate.src;
       image.alt="Cartaz oficial de "+item.name;
       anchor.href="./?slug="+encodeURIComponent(item.slug);
       anchor.setAttribute("aria-label","Abrir evento: "+item.name);
       image.classList.remove("v494-slide-fade");
       loading=false;
     };
     if(!image.getAttribute("src")||reduced.matches){
       finish();
     }else{
       image.classList.add("v494-slide-fade");
       window.setTimeout(finish,180);
     }
   };
   candidate.onerror=()=>{
     if(current!==generation)return;
     loading=false;
     items=items.filter(entry=>entry.banner_path!==item.banner_path);
     signature="";
     index=Math.min(index,Math.max(0,items.length-1));
     if(items.length)publish(items[index]);
     else{
       gallery.hidden=true;
       hero.classList.remove("v493-has-showcase");
     }
   };
   loading=true;
   candidate.src=source(item);
 }
 function show(position){
   if(!items.length||loading)return;
   index=(position+items.length)%items.length;
   publish(items[index]);
 }
 function update(events){
   if(isDetail)return;
   const entries=(Array.isArray(events)?events:[]).filter(event=>
     typeof event?.slug==="string" && event.slug.length<=120 &&
     VALID.test(String(event.banner_path||""))
   ).map(event=>({
     slug:event.slug,name:String(event.name||"Evento TLA"),
     banner_path:event.banner_path
   }));
   const nextSignature=JSON.stringify(entries);
   if(nextSignature===signature)return;
   const previousSlug=items[index]?.slug;
   items=entries;
   paintMotion();
   signature=nextSignature;
   index=Math.max(0,items.findIndex(event=>event.slug===previousSlug));
   gallery.hidden=items.length===0;
   hero.classList.toggle("v493-has-showcase",items.length>0);
   if(items.length)publish(items[index]);
   else{
     generation++;
     image.removeAttribute("src");
     anchor.removeAttribute("href");
   }
 }
 // The first slide is selected on catalog load, without interaction.
 document.addEventListener("tla:v493-catalog",event=>update(event.detail?.events));
 if(Array.isArray(window.TLA_V493_CATALOG))update(window.TLA_V493_CATALOG);
 // One autoplay timer, independent of the catalog refresh cycle.
 window.setInterval(()=>{
   if(items.length<2||loading||paused||pointerHeld||document.hidden||reduced.matches||
      (hoverCapable.matches&&gallery.matches(":hover"))||
      gallery.contains(document.activeElement))return;
   show(index+1);
 },INTERVAL_MS);
 function refresh(){
   if(!isDetail && !document.hidden)return loadCatalog({silent:true});
 }
 window.TLA_V493_SHOWCASE=Object.freeze({update,refresh});
})();
