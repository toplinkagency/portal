/* TLA V4.16 | GitHub capacity panel — server-side metrics only.
 * Never call GitHub directly from the browser; backend validates Super Admin.
 */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const LEVELS={normal:"Normal",attention:"Atenção",elevated:"Elevada",
 critical:"Crítica",unavailable:"Indisponível",stale:"Desatualizada",informational:"Informativo"};
const METRICS=[
 ["repository","Repositório","Tamanho do repositório, referência recomendada 1 GB."],
 ["pagesSite","Website publicado","Ficheiros efetivamente publicados no GitHub Pages."],
 ["pagesTraffic","Tráfego GitHub Pages","Referência flexível: 100 GB por mês."],
 ["artifacts","Actions · Artifacts","Espaço do repositório; franquia depende da conta."],
 ["cache","Actions · Cache","Referência incluída de 10 GB por repositório."],
 ["billing","Actions · Faturação","Consumo faturável quando disponibilizado pelo GitHub."]
];
const fmtBytes=n=>{
 if(!Number.isFinite(n))return "Métrica indisponível";
 const divisor=n>=1e9?1e9:n>=1e6?1e6:n>=1e3?1e3:1;
 return new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(n/divisor)+
 (divisor===1e9?" GB":divisor===1e6?" MB":divisor===1e3?" kB":" B");
};
const fmtDate=iso=>{
 const t=Date.parse(iso||"");
 return Number.isFinite(t)?new Intl.DateTimeFormat("pt-PT",{
   dateStyle:"short",timeStyle:"short"
 }).format(t):"Indisponível";
};
const info=(tag,cls,text)=>{
 const el=document.createElement(tag);if(cls)el.className=cls;
 if(text!==undefined)el.textContent=text;return el;
};
const active=()=>{
 const panel=$("v416-github-panel");
 return Boolean(panel&&!panel.hidden&&!$("admin-panel")?.hidden&&
   $("admin-role")?.textContent?.trim()==="Super Administrador");
};
const panel=()=> $("v416-github-panel");
let pending=null,lastSnapshot=null,lastRefresh=0;
function card(key,title,description,m){
 const root=info("article","v416-github-card");
 const status=m?.status==="stale"?"stale":
   m?.status==="available"&&m?.percent===null?"informational":
   m?.level||"unavailable";
 root.dataset.level=status;
 const header=info("div","v416-github-card-header");
 header.append(info("h3","",title));
 const level=info("span","v416-github-level",LEVELS[status]||"Indisponível");
 level.dataset.level=status;header.append(level);root.append(header);
 let used=Number.isFinite(m?.used)?m.used:null;
 let value=used===null?"Métrica indisponível":fmtBytes(used);
 if(key==="billing")value="Métrica indisponível";
 const amount=info("strong","v416-github-value",value);
 root.append(amount);
 if(Number.isFinite(m?.percent)&&m.status==="available"){
  const p=Math.max(0,Number(m.percent));
  root.append(info("p","v416-github-details",
    new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(p)+"% de "+fmtBytes(m.limit)+
    (m.referenceType==="recommendation"?" (recomendado)":
     m.referenceType==="included"?" (incluído)":"")));
  const bar=document.createElement("progress");
  bar.value=Math.min(100,p);bar.max=100;
  bar.setAttribute("aria-label",title+" "+p.toFixed(1)+" por cento");
  root.append(bar);
 }else if(key==="artifacts"&&used!==null){
  root.append(info("p","v416-github-details",
    (Number.isSafeInteger(m.count)?m.count+" artifacts · ":"")+
    "Franquia da conta GitHub Free: 500 MB, quando aplicável."));
 }else if(key==="pagesTraffic"){
  root.append(info("p","v416-github-details","100 GB/mês · limite flexível"));
 }
 if(key==="cache"&&Number.isInteger(m?.count))
  root.append(info("p","v416-github-details",m.count+" entradas de cache."));
 if(key==="artifacts"&&Number.isInteger(m?.retentionDays))
  root.append(info("p","v416-github-details","Retenção do workflow de backup: "+m.retentionDays+" dias."));
 if(m?.status==="available"&&["attention","elevated","critical"].includes(m.level)){
  const recommendation=key==="repository"?"Rever ficheiros grandes e histórico Git.":
   key==="pagesSite"?"Otimizar imagens e outros recursos publicados.":
   key==="cache"?"Rever a cache e a capacidade configurada.":null;
  if(recommendation)root.append(info("p","v416-github-details",recommendation));
 }
 if(m?.note)root.append(info("p","v416-github-details",m.note));
 else if(used===null&&description)root.append(info("p","v416-github-details",description));
 return root;
}
function render(snapshot,stale){
 const head=$("v416-github-summary");
 const metrics=snapshot.metrics||{};
 const overview=snapshot.summary||{};
 const level=stale?"stale":overview.level||"unavailable";
 head.dataset.level=level;
 head.textContent=stale?"Desatualizada":
  overview.monitoring==="unavailable"?"Indisponível":
  (LEVELS[level]||"Parcial")+(overview.monitoring==="partial"?" · Parcial":"");
 $("v416-github-updated").textContent="Última recolha: "+fmtDate(snapshot.checkedAt);
 const root=$("v416-github-metrics");
 root.replaceChildren();
 for(const [key,title,description] of METRICS){
  root.append(card(key,title,description,metrics[key]));
 }
 const infoText=[];
 if(snapshot.repoVisibility)infoText.push("Repositório "+(snapshot.repoVisibility==="public"?"público":snapshot.repoVisibility==="private"?"privado":snapshot.repoVisibility)+".");
 if(snapshot.repoPlan)infoText.push("Plano: "+snapshot.repoPlan+".");
 else infoText.push("Plano GitHub: não confirmado pela API.");
 infoText.push("Pages: "+(snapshot.pagesStatus==="unavailable"?"estado indisponível":snapshot.pagesStatus)+".");
 if(snapshot.partial)infoText.push("Monitorização parcial; algumas métricas não estão acessíveis.");
 if(stale)infoText.push("Dados anteriores, atualização desatualizada.");
 $("v416-github-message").textContent=infoText.join(" ");
 const deployment=snapshot.deployment;
 const deployLabel=deployment?.conclusion==="success"?"Publicado":
   deployment?.conclusion==="failure"?"Falha na publicação":
   deployment?.status==="in_progress"?"A publicar":"Indisponível";
 const deployNode=$("v416-github-deployment");
 if(deployNode)deployNode.textContent="Último deployment: "+deployLabel+
   (deployment?.runAt?" · "+fmtDate(deployment.runAt):"");
 const list=$("v416-github-workflow-list");
 list.replaceChildren();
 const runs=Array.isArray(snapshot.workflowRuns)?snapshot.workflowRuns:[];
 if(!runs.length)list.append(info("p","v416-github-details","Execuções indisponíveis."));
 for(const run of runs){
  const item=info("div","v416-github-workflow");
  item.append(info("strong","",run.name||"Workflow"));
  const type=run.conclusion==="success"?"Concluído":
    run.conclusion==="failure"?"Falhou":
    run.status==="in_progress"?"Em execução":"Indisponível";
  item.append(info("span","",type+" · "+fmtDate(run.runAt)));
  list.append(item);
 }
}
async function refresh(force=false){
 if(!active()||pending)return pending;
 if(!force&&lastRefresh&&Date.now()-lastRefresh<60*60*1000)return;
 const client=window.tlaV4Supabase;
 if(!client)return;
 const button=$("v416-github-refresh");
 if(button)button.disabled=true;
 if(!lastSnapshot)$("v416-github-message").textContent="A recolher indicadores no servidor...";
 pending=(async()=>{
  try{
   const {data,error}=await client.functions.invoke("tla-github-capacity",{
    body:{action:force?"refresh":"get"}
   });
   if(error||data?.success!==true)throw new Error(data?.error||error?.message||"Falha temporária.");
   if(!active())return;
   lastSnapshot=data.snapshot;
   render(data.snapshot,Boolean(data.stale||data.lastError));
   lastRefresh=Date.now();
   if(data.updated)document.dispatchEvent(new CustomEvent("tla:github-capacity-updated"));
  }catch(error){
   if(!active())return;
   if(lastSnapshot){
    render(lastSnapshot,true);
    $("v416-github-message").textContent="Não foi possível atualizar. Mantidos os últimos dados válidos, agora desatualizados.";
   }else{
    $("v416-github-summary").textContent="Indisponível";
    $("v416-github-summary").dataset.level="unavailable";
    $("v416-github-message").textContent="Não foi possível atualizar os indicadores. Verifique a ligação, a autorização ou tente novamente.";
   }
  }finally{pending=null;if(button)button.disabled=false;}
 })();
 return pending;
}
function init(){
 if(!panel())return;
 $("v416-github-refresh")?.addEventListener("click",()=>void refresh(true));
 panel().addEventListener("toggle",()=>{if(panel().open)void refresh();});
 const check=()=>{if(active())void refresh();};
 new MutationObserver(check).observe($("admin-panel"),{attributes:true,attributeFilter:["hidden"]});
 new MutationObserver(check).observe(panel(),{attributes:true,attributeFilter:["hidden"]});
 window.addEventListener("online",check);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)check();});
 window.setInterval(()=>{if(!document.hidden)check();},60*60*1000);
 window.TLA_V416_GITHUB=Object.freeze({refresh});
 check();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();
