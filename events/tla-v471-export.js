/* TLA Events V4.7.1 — offline-only exports, no external endpoints.
 * Public WhatsApp rosters include confirmed participants only; internal
 * CSV includes current UI filter and administrative payment status.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.TLA_V471_EXPORT=api;
})(typeof window!=="undefined"?window:typeof globalThis!=="undefined"?globalThis:null,function(){
  "use strict";
  const clean=value=>String(value??"").replace(/[\r\n\t]+/g," ")
    .replace(/[*_~\x60]/g,"").replace(/\s+/g," ").trim();
  const safeFile=value=>clean(value).toLowerCase().replace(/[^a-z0-9-]+/g,"-")
    .replace(/-+/g,"-").slice(0,75)||"evento";
  const category=value=>({tla:"TLA",sponsor:"Sponsor",public:"Público"})[value]||clean(value);
  const labeled=(type,name)=>name && type==="sponsor" ? "Sponsor · "+clean(name) : category(type);
  const csvCell=value=>{
    let s=String(value??"").replace(/[\r\n]+/g," ");
    if(/^\s*[=+\-@\t\r]/.test(s))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  function hasPublicFee(row){
    return (row?.category==="public" || (row?.payment_status && row?.public_fee_coins_at_registration!=null)) &&
      ["pending","confirmed"].includes(row.status) &&
      (row.public_fee_coins_at_registration!=null ||
       row.current_public_fee_coins!=null);
  }
  function markedName(row){
    const name=clean(row.participant_name);
    if(!hasPublicFee(row))return name;
    return (row.payment_status==="paid"?"🟢 ":"🔴 ")+name;
  }
  function formatParticipants(rows,eventName){
    const confirmed=(Array.isArray(rows)?rows:[])
      .filter(r=>r.status==="confirmed")
      .sort((a,b)=>Number(a.round_number)-Number(b.round_number)||
        Number(a.position)-Number(b.position));
    if(!confirmed.length)return "";
    const lines=["📋 *PARTICIPANTES — "+clean(eventName)+"*"];
    let current=null;
    for(const entry of confirmed){
      const group=Number(entry.round_number)||0;
      if(group!==current){
        current=group;
        const time=entry.round_start_time
          ? " · "+formatTime(entry.round_start_time)
          : " · Horário não disponível";
        lines.push("","*GRUPO "+group+time+"*");
      }
      const place=String(Number(entry.position)||0).padStart(2,"0");
      lines.push(place+". "+markedName(entry)+" | ID "+
        clean(entry.poppo_id)+" ("+labeled(entry.category,entry.sponsor_name)+")");
    }
    lines.push("","*Total confirmado: "+confirmed.length+"*");
    return lines.join("\n");
  }
  function formatWaitlist(rows,eventName){
    const people=(Array.isArray(rows)?rows:[]).slice()
      .sort((a,b)=>Number(a.queue_rank??a.position)-Number(b.queue_rank??b.position));
    if(!people.length)return "";
    const lines=["⏳ *ESPERA — "+clean(eventName)+"*"];
    for(const person of people){
      const place=String(Number(person.queue_rank??person.position)||0).padStart(2,"0");
      const preference=person.preferred_group
        ?" | Preferência: Grupo "+clean(person.preferred_group)+
          (person.preferred_time?" ("+formatTime(person.preferred_time)+")":"")
        :"";
      lines.push(place+". "+clean(person.name)+" | ID "+
        clean(person.poppo_id)+" ("+labeled(person.declared_category||"public",person.sponsor_name)+")"+
        " [entrada #"+person.position+"]"+preference);
    }
    lines.push("","*Total em espera: "+people.length+"*");
    return lines.join("\n");
  }
  function formatTime(value){
    try {
      return new Intl.DateTimeFormat("pt-BR",{
        timeZone:"America/Sao_Paulo",hour:"2-digit",
        minute:"2-digit",hourCycle:"h23"
      }).format(new Date(value))+" BRT";
    } catch {return "Horário não disponível";}
  }
  function requirementCsv(rows,header) {
    if(!Array.isArray(rows) || !rows.some(r=>r.requirement))return ()=>[];
    header.push("Requisito de participação","Versão do requisito","Data da declaração");
    const states={participant:"Requisito confirmado",admin:"Inscrição administrativa",prior:"Anterior à ativação",exempt:"Não aplicável"};
    return row=>[states[row.requirement?.state]||"",row.requirement?.revision??"",row.requirement?.state==="participant"?row.requirement.at:""];
  }
  function participantsCsv(rows){
    const header=["Nome","Poppo ID","Categoria","Estado","Grupo",
      "Horário BRT","Posição","Pagamento","Taxa referência (k)","Base da taxa","Patrocinador"];
    const extra=requirementCsv(rows,header);
    const body=(Array.isArray(rows)?rows:[]).map(r=>{
      const snapshot=r.public_fee_coins_at_registration;
      const current=r.current_public_fee_coins;
      const value=snapshot!=null?snapshot:current;
      const hasFee=hasPublicFee(r);
      return [markedName(r),r.poppo_id,category(r.category),
        r.status,r.round_number,
        r.round_start_time?formatTime(r.round_start_time):"Horário não disponível",
        r.position,
        hasFee?(r.payment_status==="paid"?"PAGO":"PENDENTE"):"",
        hasFee?Number(value)/1000:"",
        !hasFee?"":snapshot!=null?"Taxa na inscrição":"Taxa atual do evento (histórico não registado)",r.sponsor_name||"",...extra(r)];
    });
    return [header,...body].map(row=>row.map(csvCell).join(";")).join("\r\n");
  }
  function waitlistCsv(rows){
    const header=["Posição atual","Posição original","Nome","Poppo ID","Categoria declarada",
      "Grupo preferido","Horário BRT","Inscrito em","Sinalizado","Patrocinador"];
    const extra=requirementCsv(rows,header);
    const body=(Array.isArray(rows)?rows:[]).slice()
      .sort((a,b)=>Number(a.queue_rank??a.position)-Number(b.queue_rank??b.position))
      .map(r=>[r.queue_rank??r.position,r.position,r.name,r.poppo_id,
        category(r.declared_category||"public"),r.preferred_group||"",
        r.preferred_time?formatTime(r.preferred_time):"",
        r.created_at||"",r.flagged?"Sim":"Não",r.sponsor_name||"",...extra(r)]);
    return [header,...body].map(row=>row.map(csvCell).join(";")).join("\r\n");
  }
  function downloadCsv(text,filename){
    if(typeof document==="undefined"||typeof URL==="undefined"||
       typeof Blob==="undefined")throw new Error("Exportação indisponível neste navegador.");
    const blob=new Blob(["\uFEFF"+text],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;link.download=safeFile(filename)+".csv";
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  async function copyText(text){
    if(!text)throw new Error("Não existem entradas válidas para copiar.");
    if(typeof navigator!=="undefined"&&navigator.clipboard?.writeText){
      try{await navigator.clipboard.writeText(text);return;}catch{}
    }
    if(typeof document==="undefined")throw new Error("Área de transferência indisponível.");
    const box=document.createElement("textarea");
    box.value=text;box.readOnly=true;
    box.style.cssText="position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.append(box);box.focus();box.select();
    const success=document.execCommand?.("copy");
    box.remove();
    if(!success)throw new Error("Não foi possível copiar. Utilize um navegador com acesso à área de transferência.");
  }
  return Object.freeze({formatParticipants,formatWaitlist,
    participantsCsv,waitlistCsv,downloadCsv,copyText,clean,safeFile,
    formatTime,hasPublicFee,markedName});
});