(() => {
  "use strict";
  const formatter=new Intl.DateTimeFormat("pt-PT",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  async function load(db){
    try{
      const {data,error}=await db.rpc("tla_admin_account_last_access");
      return !error&&Array.isArray(data)?new Map(data.map(row=>[row.account_id,row])):null;
    }catch{return null;}
  }
  function append(card,account,records){
    if(!account.is_active||account.account_status!=="active")return;
    const line=document.createElement("p"),row=records?.get(account.user_id);
    line.className="account-last-access";
    line.append("Último acesso · ");
    if(row?.access_source==="none"){line.append("Sem acesso registado");}
    else if(row&&["activity","login"].includes(row.access_source)&&typeof row.accessed_at==="string"&&Number.isFinite(Date.parse(row.accessed_at))){
      const time=document.createElement("time");time.dateTime=row.accessed_at;
      time.textContent=formatter.format(new Date(row.accessed_at))+" (Brasília)";
      line.append(time," · "+(row.access_source==="activity"?"Atividade administrativa":"Último início de sessão"));
    }else{line.append("Informação indisponível");}
    card.append(line);
  }
  window.TLAAccountAccess=Object.freeze({load,append});
})();
