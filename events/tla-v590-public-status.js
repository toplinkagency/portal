"use strict";
(()=>{
 const root=document.getElementById("v590-public-status"),main=document.querySelector("main");if(!root||!main)return;
 const title=document.getElementById("v590-public-title"),message=document.getElementById("v590-public-message"),until=document.getElementById("v590-public-until"),button=document.getElementById("v590-public-retry");
 let pending=false,generation=0,currentMode="unknown";
 const writeForms=new Set(["registration-form","v47-waitlist-form","v576-form"]);
 document.addEventListener("submit",event=>{if(currentMode!=="online"&&currentMode!=="notice"&&writeForms.has(event.target?.id)){event.preventDefault();event.stopImmediatePropagation();}},true);
 document.addEventListener("click",event=>{if(currentMode!=="online"&&currentMode!=="notice"&&event.target?.closest?.("#confirmation-submit,#fixed-registration,#v411-registration-open")){event.preventDefault();event.stopImmediatePropagation();}},true);
 function render(next,{initial=false}={}){
  currentMode=next.mode;
  // Initial checking is represented in HTML before the first paint. Only
  // a settled response (including a failure/offline) ends that initial state.
  document.body.toggleAttribute("data-tla-operational-checking",initial);
  const restricted=["maintenance","emergency","unknown"].includes(next.mode);
  document.body.toggleAttribute("data-tla-operational-readonly",next.mode==="read_only");
  root.hidden=next.mode==="online";main.toggleAttribute("data-tla-maintenance-hidden",restricted);main.inert=restricted;
  document.body.toggleAttribute("data-tla-operational-blocked",restricted);
  if(restricted){const dialog=document.getElementById("public-dialog");if(dialog?.open)dialog.close();}
  title.textContent=initial?"A verificar disponibilidade":next.mode==="unknown"?"Disponibilidade não confirmada":next.title||"Aviso da plataforma";
  message.textContent=next.message||"Tente novamente mais tarde.";
  until.textContent=next.ends_at&&Number.isFinite(Date.parse(next.ends_at))?"Previsão: "+new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(next.ends_at))+" (Brasília)":"";
  if(next.mode==="read_only")message.textContent+=" · Apenas consultas; alterações temporariamente suspensas.";
 }
 async function refresh(){
  if(pending)return;pending=true;const ticket=generation;button.disabled=true;
  try{const response=await fetch("https://zuhozwndujsnnxkrcopk.supabase.co/rest/v1/rpc/tla_operational_public_status",{method:"POST",headers:{apikey:"sb_publishable_HFYJVzuT0Dkti8zzWDU6mg_6B0aw9ow","Content-Type":"application/json"},body:"{}",cache:"no-store",signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw Error();const data=await response.json();if(!["online","notice","read_only","maintenance","emergency"].includes(data?.mode))throw Error();
   if(ticket===generation)render(data);
  }catch{if(ticket===generation)render({mode:"unknown",message:"Não foi possível verificar a disponibilidade. Utilize Verificar disponibilidade para tentar novamente."});}
  finally{if(ticket===generation){pending=false;button.disabled=false;}}
 }
 button.addEventListener("click",refresh);window.addEventListener("online",refresh);window.addEventListener("offline",()=>{generation++;pending=false;button.disabled=false;render({mode:"unknown",message:"Sem ligação à internet."});});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
 // Keep older cached HTML fail-closed too, without ending the initial state.
 render({mode:"unknown",message:"A verificar disponibilidade da plataforma."},{initial:true});
 setInterval(()=>{if(!document.hidden)void refresh();},60000);void refresh();
})();
