/* TLA Events V4.9.3 — Dynamic NEO collection. Never modifies the original PNG.
 * Every visit discovers the actual public Storage inventory via a read-only RPC.
 * A 12-pose fallback is used ONLY if the public manifest request fails.
 */
(() => {
  "use strict";
  const api="https://zuhozwndujsnnxkrcopk.supabase.co";
  // A publishable key is intentionally safe for client-side use; never use service_role.
  const key="sb_publishable_HFYJVzuT0Dkti8zzWDU6mg_6B0aw9ow";
  const storageBase=api+"/storage/v1/object/public/tla-neo-poses/";
  const poses=Object.freeze({
    catalog:["neo-popcorn.png","neo-floating.png","neo-heart.png","neo-hi.png"],
    event:["neo-rocket.png","neo-hi-2.png","neo-yhaa.png","neo-floating-2.png"],
    admin:["neo-iphone.png","neo-grid.png","neo-deitado.png","neo-bye.png"]
  });
  const permitted=/^neo-[a-z0-9][a-z0-9-]{0,80}\.png$/;
  let liveManifest=null;
  let promise=null;
  const choose=(context,files)=>{
    if(!files.length)return null;
    const cacheKey="tla-neo-v493-"+context;
    try{
      const cached=sessionStorage.getItem(cacheKey);
      if(cached && files.includes(cached))return cached;
      const bytes=new Uint32Array(1);
      crypto.getRandomValues(bytes);
      const selected=files[bytes[0]%files.length];
      sessionStorage.setItem(cacheKey,selected);
      return selected;
    }catch{
      const bytes=new Uint32Array(1);
      crypto.getRandomValues(bytes);
      return files[bytes[0]%files.length];
    }
  };
  async function fetchManifest(){
    if(liveManifest)return liveManifest;
    if(promise)return promise;
    promise=(async()=>{
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),7000);
      try{
        const response=await fetch(api+"/rest/v1/rpc/tla_v493_list_poses",{
          method:"POST",
          headers:{"apikey":key,"Content-Type":"application/json","Accept":"application/json"},
          body:"{}",cache:"no-store",signal:controller.signal
        });
        if(!response.ok)throw new Error("NEO manifest HTTP "+response.status);
        const data=await response.json();
        if(!Array.isArray(data))throw new Error("Invalid NEO manifest");
        liveManifest=[...new Set(data.filter(n=>
          typeof n==="string" && permitted.test(n)))];
        return liveManifest;
      }catch{
        // During temporary connection failures retain the previous branded image.
        return Object.values(poses).flat().filter((v,i,a)=>a.indexOf(v)===i);
      }finally{clearTimeout(timer);promise=null;}
    })();
    return promise;
  }
  async function display(wrapper,context,files){
    if(!wrapper||wrapper.dataset.v49Mascot==="1")return;
    const img=wrapper.querySelector("img");
    if(!img)return;
    wrapper.dataset.v49Mascot="1";
    const fallback=img.getAttribute("src")||"./tla-neo-grid.png";
    const selected=choose(context,files);
    if(!selected)return;
    const url=storageBase+encodeURIComponent(selected);
    const loader=new Image();
    loader.decoding="async";
    loader.onload=()=>{
      if(!wrapper.isConnected)return;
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
  }
  const context=document.body.classList.contains("admin-page")
    ? "admin"
    : new URLSearchParams(location.search).has("slug") ? "event" : "catalog";
  const render=async()=>{
    const files=await fetchManifest();
    document.querySelectorAll(".tla-neo-crop").forEach(wrapper=>
      display(wrapper,context,files));
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",render,{once:true});
  else render();
  window.TLA_V49_NEO=Object.freeze({
    poses,render,getInventory:()=>fetchManifest()
  });
})();
