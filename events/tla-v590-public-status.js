"use strict";
(()=>{
 const root=document.getElementById("v590-public-status"),main=document.querySelector("main");if(!root||!main)return;
 const title=document.getElementById("v590-public-title"),message=document.getElementById("v590-public-message"),until=document.getElementById("v590-public-until"),button=document.getElementById("v590-public-retry");
 let pending=false,mode=null;
 function render(next){
  const restricted=["maintenance","emergency","unknown"].includes(next.mode);mode=next.mode;
  root.hidden=next.mode==="online";main.toggleAttribute("data-tla-maintenance-hidden",restricted);main.inert=restricted;
  title.textContent=next.mode==="unknown"?"Disponibilidade não confirmada":next.title||"Aviso da plataforma";
  message.textContent=next.message||"Tente novamente mais tarde.";
  until.textContent=next.ends_at&&Number.isFinite(Date.parse(next.ends_at))?"Previsão: "+new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(next.ends_at))+" (Brasília)":"";
  if(next.mode==="read_only")message.textContent+=" · Apenas consultas; alterações temporariamente suspensas.";
 }
 async function refresh(){
  if(pending)return;pending=true;button.disabled=true;
  try{const response=await fetch("https://zuhozwndujsnnxkrcopk.supabase.co/rest/v1/rpc/tla_operational_public_status",{method:"POST",headers:{apikey:"sb_publishable_HFYJVzuT0Dkti8zzWDU6mg_6B0aw9ow","Content-Type":"application/json"},body:"{}",cache:"no-store",signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw Error();const data=await response.json();if(!["online","notice","read_only","maintenance","emergency"].includes(data?.mode))throw Error();
   render(data);
  }catch{render({mode:"unknown",message:"Não foi possível verificar a disponibilidade. Utilize Verificar disponibilidade para tentar novamente."});}
  finally{pending=false;button.disabled=false;}
 }
 button.addEventListener("click",refresh);window.addEventListener("online",refresh);window.addEventListener("offline",()=>render({mode:"unknown",message:"Sem ligação à internet."}));
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
 setInterval(()=>{if(!document.hidden)void refresh();},60000);void refresh();
})();
