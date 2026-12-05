/* TLA Events V4.9 — Rotate only original, approved NEO PNG assets.
 * One pose per browsing session/context; fallback to the current site image.
 * No generated, filtered, recolored or cropped mascot image is used.
 */
(() => {
  "use strict";
  const storageBase="https://zuhozwndujsnnxkrcopk.supabase.co"+
    "/storage/v1/object/public/tla-neo-poses/";
  const poses=Object.freeze({
    catalog:["neo-popcorn.png","neo-floating.png","neo-heart.png","neo-hi.png"],
    event:["neo-rocket.png","neo-hi-2.png","neo-yhaa.png","neo-floating-2.png"],
    admin:["neo-iphone.png","neo-grid.png","neo-deitado.png","neo-bye.png"]
  });
  const choose=(context)=>{
    const files=poses[context]||poses.catalog;
    const key="tla-neo-v49-"+context;
    try{
      const cached=sessionStorage.getItem(key);
      if(cached && files.includes(cached))return cached;
      const bytes=new Uint32Array(1);
      crypto.getRandomValues(bytes);
      const selected=files[bytes[0]%files.length];
      sessionStorage.setItem(key,selected);
      return selected;
    }catch{
      const bytes=new Uint32Array(1);
      crypto.getRandomValues(bytes);
      return files[bytes[0]%files.length];
    }
  };
  const display=(wrapper,context)=>{
    if(!wrapper||wrapper.dataset.v49Mascot==="1")return;
    const img=wrapper.querySelector("img");
    if(!img)return;
    wrapper.dataset.v49Mascot="1";
    const fallback=img.getAttribute("src")||"./tla-neo-grid.png";
    const selected=choose(context);
    const url=storageBase+selected+"?v="+Math.floor(Date.now()/3600000);
    const loader=new Image();
    loader.decoding="async";
    loader.onload=()=>{
      // Keep original transparency and complete silhouette.
      img.src=url;
      img.alt="";
      wrapper.classList.add("tla-v49-mascot");
      wrapper.dataset.v49Pose=selected;
    };
    loader.onerror=()=>{
      img.src=fallback;
      wrapper.classList.remove("tla-v49-mascot");
      delete wrapper.dataset.v49Pose;
    };
    loader.src=url;
  };
  const context=document.body.classList.contains("admin-page")
    ? "admin"
    : new URLSearchParams(location.search).has("slug") ? "event" : "catalog";
  const render=()=>{
    document.querySelectorAll(".tla-neo-crop").forEach(wrapper=>display(wrapper,context));
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",render,{once:true});
  else render();
  window.TLA_V49_NEO=Object.freeze({poses,render});
})();
