(() => {
  "use strict";
  const types={feature:"Novas funcionalidades",improvement:"Melhorias",fix:"Correções",security:"Segurança",design:"Design e UX",infra:"Infraestrutura",removed:"Funcionalidades removidas"};
  const iconNames={feature:"check-circle",improvement:"refresh-cw",fix:"alert-circle",security:"shield-check",design:"palette",infra:"database",removed:"archive"};
  const norm=s=>String(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
  const date=v=>new Intl.DateTimeFormat("pt-PT",{dateStyle:"medium",timeZone:"Europe/Lisbon"}).format(new Date(v));
  const panel=()=>document.getElementById("version-history-panel");
  let generation=0, client, data, running=false, detailed=false;
  function stop(){
    generation++;data=null;running=false;client=null;detailed=false;
    const p=panel();if(p){p.ontoggle=null;p.open=false;p.hidden=true;p.querySelector(".history-content").replaceChildren();}
  }
  function emphasize(node,text,query){
    const value=String(text);const pos=norm(value).indexOf(query);
    if(!query||pos<0){node.append(document.createTextNode(value));return;}
    node.append(document.createTextNode(value.slice(0,pos)),el("mark",value.slice(pos,pos+query.length)),document.createTextNode(value.slice(pos+query.length)));
  }
  function icon(name){return window.TLA_V415_ADMIN_DESIGN?.icon(name) || document.createTextNode("");}
  function reference(kind,id,label){
    if(!(kind==="pull"&&Number.isSafeInteger(id)&&id>0 || kind==="commit"&&/^[a-f0-9]{40}$/.test(id) || kind==="actions/runs"&&Number.isSafeInteger(id)&&id>0))return document.createTextNode("");
    const link=el("a");link.href="https://github.com/toplinkagency/portal/"+kind+"/"+id;
    link.target="_blank";link.rel="noopener noreferrer";link.append(icon("github"),document.createTextNode(label),icon("external-link"));return link;
  }
  function show(area,payload){
    const {version,sha,date:published,history}=payload;
    const heading=el("strong","Versão publicada · V"+version);
    const summary=el("p",published?"Publicada em "+date(published):"Data de publicação não confirmada");
    summary.append(" · ",reference("commit",sha,sha.slice(0,8)));
    const input=el("input");input.type="search";input.placeholder="Pesquisar versão ou funcionalidade…";input.setAttribute("aria-label","Pesquisar no histórico");
    const clear=el("button","Limpar pesquisa");clear.type="button";clear.className="secondary";
    const tools=el("div");tools.className="history-tools";tools.append(input,clear);
    const status=el("p");status.setAttribute("role","status");const tree=el("div");
    area.replaceChildren(heading,summary,tools,status,tree);
    const opened=new Set();
    function draw(){
      const query=norm(input.value.trim());let count=0;tree.replaceChildren();
      for(const major of Object.keys(history.series).reverse()){
        const group=el("details"),header=el("summary"),title="V"+major+" · "+history.series[major],all=history.releases.filter(r=>r.version.split(".")[0]===major);
        const versions=all.map(r=>r.publication?.date||r.integrated).filter(Boolean).sort();
        header.append(el("strong",title),el("small"," · "+all.length+" atualizações · "+all.reduce((a,r)=>a+r.changes.length,0)+" alterações"+(versions.length?" · "+date(versions[0])+(versions.length>1?" – "+date(versions.at(-1)):""):"")));
        group.append(header);
        for(const r of all){
          const fields=[title,"V"+r.version,r.title,...r.prs.map(n=>"#"+n),...r.commits,...r.changes.map(c=>c.text)];
          if(query&&!fields.some(f=>norm(f).includes(query)))continue;
          count++;
          const details=el("details"),label=el("summary");
          emphasize(label,"V"+r.version+" · "+r.title,query);label.append(el("small"," · "+r.changes.length+" alterações"));
          const when=r.version===version && published?published:r.publication?.date;
          details.append(label,el("p",when?"Publicada em "+date(when):r.integrated?"Integrada em "+date(r.integrated):"Data de publicação não confirmada"));
          for(const [key,name] of Object.entries(types)){
            const changes=r.changes.filter(c=>c.type===key);if(!changes.length)continue;
            const h=el("strong");h.append(icon(iconNames[key])," "+name);details.append(h);
            const list=el("ul");for(const c of changes){const item=el("li");emphasize(item,c.text,query);list.append(item);}details.append(list);
          }
          if(r.note)details.append(el("p",r.note));
          for(const n of r.prs)details.append(reference("pull",n,"PR #"+n));
          for(const c of r.commits)details.append(reference("commit",c,c.slice(0,8)));
          if(r.publication)details.append(reference("actions/runs",r.publication.run,"Publicação"));
          group.append(details);setOpen(details,"version-"+r.version,query);
        }
        if(group.childElementCount>1){tree.append(group);setOpen(group,"series-"+major,query);}
      }
      status.textContent=query?(count===1?"1 atualização encontrada":count+" atualizações encontradas"):"";
      if(!count)tree.append(el("p","Nenhuma atualização corresponde à pesquisa."));
    }
    function setOpen(n,id,q){n.open=!!q||opened.has(id);n.ontoggle=()=>{if(!q&&n.isConnected){if(n.open)opened.add(id);else opened.delete(id);}};}
    input.oninput=draw;clear.onclick=()=>{input.value="";draw();input.focus();};draw();
  }
  function showOrganizer(area,releases){
    area.replaceChildren();
    if(!releases.length){area.append(el("p","Ainda não há novidades para organizadores."));return;}
    const list=el("ul");list.className="organizer-history";
    const more=el("button","Ver versões anteriores");more.type="button";more.className="secondary";
    let offset=0;
    function next(){
      const batch=releases.slice(offset,offset+5);
      for(const entry of batch){
        const row=el("li");
        row.append(el("strong","V"+entry.version));
        if(entry.date)row.append(el("small"," · "+date(entry.date)));
        row.append(el("p",entry.summary));list.append(row);
      }
      offset+=batch.length;more.hidden=offset>=releases.length;
    }
    more.onclick=next;area.append(list,more);next();
  }
  async function load(){
    const p=panel(),area=p.querySelector(".history-content"),epoch=generation;
    if(!client||!p.open||running)return;running=true;
    area.textContent="A carregar o histórico…";
    try{
      const answer=await client.functions.invoke("tla-security",{body:{action:detailed?"history":"organizer-history"}});
      if(epoch!==generation||!p.open)return;
      if(answer.error||!(detailed?answer.data?.history:Array.isArray(answer.data?.releases))){
        if([401,403].includes(answer.error?.context?.status)){stop();return;}
        throw Error("Não foi possível carregar o histórico.");
      }
      data=answer.data;
      if(detailed)show(area,data);else showOrganizer(area,data.releases);
    }catch(e){if(epoch===generation&&p.open){const retry=el("button","Tentar novamente");retry.type="button";retry.onclick=load;area.replaceChildren(el("p",e.message),retry);}}
    finally{if(epoch===generation)running=false;}
  }
  function start(c,superAdmin){stop();client=c;detailed=superAdmin;const p=panel();p.hidden=false;
    const build=document.querySelector('meta[name="tla-build-id"]')?.content;
    const version=document.querySelector('meta[name="tla-app-version"]')?.content;
    const summary=p.querySelector("#history-version");
    if(summary)summary.textContent=version && /^[a-f0-9]{12}-\d+-\d+$/.test(build||"")?"V"+version+" · neste painel":"Publicação por confirmar";
    p.ontoggle=()=>{if(p.open)void load();else{generation++;running=false;data=null;p.querySelector(".history-content").replaceChildren();}};
  }
  window.TLAChangelog={start,stop};
})();
