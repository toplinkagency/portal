/* TLA Events V4.10.0 — super-admin only capacity, direct authorized RPC.
 * Refresh on login, when returning to the panel, and at least once each 24h
 * while the dashboard remains open. Never expose a secret key to the browser.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const DB_LIMIT=500_000_000;
const STORAGE_LIMIT=1_000_000_000;
const DAY=24*60*60*1000;
let lastSuccess=0;
let fetching=null;
const readable=n=>new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(n/1e6)+" MB";
const level=p=>p>=95?"critical":p>=85?"critical":p>=70?"warning":"normal";
function allowed(){
 return !$("admin-panel")?.hidden&&$("admin-role")?.textContent.trim()==="Super Administrador"&&
   !$("v410-capacity-panel")?.hidden;
}
function renderMeter(key,bytes,limit){
 const percentage=Math.max(0,100*bytes/limit);
 const item=$("v410-"+key+"-meter");
 item.dataset.level=level(percentage);
 item.querySelector("strong").textContent=key==="database"?"Base de dados":"Storage · Imagens";
 item.querySelector("p").textContent=readable(bytes)+" / "+readable(limit)+" · "+
   new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(percentage)+"%";
 const bar=item.querySelector("progress");
 bar.value=Math.min(100,percentage);
 bar.setAttribute("aria-label",percentage.toFixed(1)+"% de "+(key==="database"?"base de dados":"Storage"));
 return percentage;
}
async function refresh(force=false){
 if(!allowed()||fetching)return fetching;
 if(!force&&lastSuccess&&Date.now()-lastSuccess<DAY)return;
 const client=window.tlaV4Supabase;
 if(!client)return;
 const status=$("v410-capacity-status");
 const button=$("v410-capacity-refresh");
 if(button)button.disabled=true;
 status.textContent="A consultar capacidade...";
 fetching=(async()=>{
   try{
     const {data,error}=await client.rpc("tla_super_admin_capacity");
     if(error)throw new Error(error.message||"Falha de ligação");
     const db=Number(data?.database_bytes),storage=Number(data?.storage_bytes);
     if(!Number.isFinite(db)||!Number.isFinite(storage)||db<0||storage<0)
       throw new Error("Resposta de capacidade inválida.");
     const p1=renderMeter("database",db,DB_LIMIT);
     const p2=renderMeter("storage",storage,STORAGE_LIMIT);
     const highest=Math.max(p1,p2);
     const when=new Date(data.measured_at||Date.now());
     const formatted=new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short"}).format(when);
     const warning=highest>=95?"Alerta crítico · acima de 95%.":
       highest>=85?"Aviso · acima de 85%.":highest>=70?"Atenção · acima de 70%.":"Dentro dos limites do plano Free.";
     status.textContent=warning+" · Atualizado: "+formatted+".";
     $("v410-capacity-content").hidden=false;
     $("v410-capacity-summary-state").textContent=highest>=85?"● Limite próximo":
       highest>=70?"● Atenção":"● Normal";
     $("v410-capacity-summary-state").dataset.level=level(highest);
     lastSuccess=Date.now();
   }catch(error){
     status.textContent="Não foi possível consultar a capacidade: "+(error?.message||"Erro de rede")+
       ". Pode tentar novamente.";
     $("v410-capacity-summary-state").textContent="● Indisponível";
   }finally{
     fetching=null;
     if(button)button.disabled=false;
   }
 })();
 return fetching;
}
function init(){
 const section=$("v410-capacity-panel");
 if(!section)return;
 $("v410-capacity-refresh")?.addEventListener("click",()=>void refresh(true));
 const check=()=>{if(allowed())void refresh(false);};
 new MutationObserver(check).observe($("admin-panel"),{attributes:true,attributeFilter:["hidden"]});
 new MutationObserver(check).observe(section,{attributes:true,attributeFilter:["hidden"]});
 window.addEventListener("online",check);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
 window.setInterval(()=>{if(!document.hidden)check()},60*60*1000);
 window.TLA_V410_CAPACITY=Object.freeze({refresh});
 check();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
