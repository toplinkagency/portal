/* TLA Events V4.9: truthful capacity overview and secure Square / NEO media workflow. */
(() => {
  "use strict";
  const list=document.getElementById("admin-events");
  if(!list)return;
  const $=id=>document.getElementById(id);
  const api=()=>window.tlaV4Supabase;
  const mediaOrigin="https://zuhozwndujsnnxkrcopk.supabase.co"+
    "/storage/v1/object/public/";
  const categoryInfo=Object.freeze({
    tla:{name:"TLA",color:"#ab83fb"},
    sponsor:{name:"Sponsor",color:"#7299ff"},
    public:{name:"Público",color:"#40cdb4"}
  });
  // Kept only to preserve familiar filenames from the first approved ZIP.
  // New uploads are not limited to this historic list.
  const expectedPoses=new Map([
    ["NEO ROCKET.png","neo-rocket.png"],
    ["NEO HEART.png","neo-heart.png"],
    ["NEO DEITADO.png","neo-deitado.png"],
    ["NEO IPHONE.png","neo-iphone.png"],
    ["NEO POPCORN.png","neo-popcorn.png"],
    ["NEO BYE.png","neo-bye.png"],
    ["NEO YHAA.png","neo-yhaa.png"],
    ["NEO GRID.png","neo-grid.png"],
    ["NEO HI 2.png","neo-hi-2.png"],
    ["NEO FLOATING.png","neo-floating.png"],
    ["NEO FLOATING 2.png","neo-floating-2.png"],
    ["NEO HI.png","neo-hi.png"]
  ].map(([source,target])=>[source.toUpperCase(),target]));
  const allowedNeoName=/^neo-[a-z0-9][a-z0-9-]{0,80}\.png$/;
  function normalizePoseName(original){
    const base=String(original||"").replace(/\\/g,"/").split("/").pop();
    if(!base||!/\.png$/i.test(base))return null;
    const known=expectedPoses.get(base.toUpperCase());
    if(known)return known;
    const slug=base.slice(0,-4).normalize("NFKD")
      .replace(/[\u0300-\u036f]/g,"")
      .toLowerCase().replace(/[^a-z0-9]+/g,"-")
      .replace(/^-+|-+$/g,"").replace(/^neo-?/,"");
    const filename="neo-"+slug+".png";
    if(!slug||!allowedNeoName.test(filename))
      throw new Error("Nome PNG não permitido: "+base);
    return filename;
  }
  async function listNeoFiles(){
    const client=api();
    if(!client)throw new Error("Inicie sessão.");
    const names=[];
    for(let offset=0;;offset+=100){
      const {data,error}=await client.storage.from("tla-neo-poses")
        .list("",{limit:100,offset,sortBy:{column:"name",order:"asc"}});
      if(error)throw new Error(error.message);
      const rows=Array.isArray(data)?data:[];
      for(const row of rows){
        if(row.id!==null&&allowedNeoName.test(row.name||""))names.push(row.name);
      }
      if(rows.length<100)break;
    }
    return names;
  }
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!==undefined&&text!==null)node.textContent=String(text);
    if(cls)node.className=cls;
    return node;
  };
  const button=(label,cls="secondary")=>{
    const node=el("button",label,cls);
    node.type="button";
    return node;
  };
  const status=(text)=>{const node=el("p",text,"v49-media-message");node.setAttribute("role","status");node.setAttribute("aria-live","polite");return node;};
  async function rpc(name,params){
    const client=api();
    if(!client)throw new Error("É necessário iniciar sessão como administrador.");
    const {data,error}=await client.rpc(name,params);
    if(error||data?.success===false)throw new Error(error?.message||data?.error||"Operação não confirmada.");
    return data;
  }
  function publicUrl(bucket,path){
    return mediaOrigin+bucket+"/"+path;
  }
  function makeOverview(card,eventId,anchor){
    const overview=el("details",undefined,"v49-panel v49-overview-panel");
    overview.dataset.v49Overview="1";
    const title=el("summary",undefined,"v491-overview-summary");
    const summaryLabel=el("span","Overview lotação","v491-overview-summary-title");
    const summaryToggle=el("span","Mostrar detalhes ▾","v491-overview-summary-toggle");
    summaryToggle.setAttribute("aria-hidden","true");
    title.append(summaryLabel,summaryToggle);
    const area=el("div",undefined,"v49-overview-content");
    const note=status("Expanda para consultar a ocupação atual.");
    area.append(note);
    overview.append(title,area);
    anchor.after(overview);
    let requestId=0;
    const addInfo=(parent,txt)=>parent.append(el("p",txt,"v49-overview-note"));
    async function refresh(){
      const thisRequest=++requestId;
      note.textContent="A consultar lotação...";
      try{
        const result=await rpc("tla_v49_event_occupancy",{p_event_id:eventId});
        if(thisRequest!==requestId||!overview.isConnected)return;
        area.replaceChildren();
        const head=el("div",undefined,"v49-overview-head");
        head.append(el("div",
          Number(result.occupied||0)+" / "+Number(result.total||0)+" ocupadas · "+
          Number(result.percentage||0)+"%","v49-overview-total"));
        const refreshButton=button("Atualizar","secondary");
        refreshButton.addEventListener("click",refresh);
        head.append(refreshButton);
        area.append(head);
        // Category labels are shown beneath each single group bar.
        const groups=el("div",undefined,"v49-overview-list");
        for(const round of result.rounds||[]){
          const wrap=el("article",undefined,"v49-overview-group");
          const roundTotal=Number(round.total||0);
          const occupied=Number(round.occupied||0);
          const line=el("div",undefined,"v491-occupancy-row");
          line.append(el("strong","Grupo "+round.round_number,"v49-overview-group-title"));
          // Exactly one capacity bar per group, proportional to the slots
          // reserved for each category. Strong color = occupied seats.
          const bar=el("div",undefined,"v491-capacity-bar");
          bar.setAttribute("role","img");
          const captions=el("div",undefined,"v491-capacity-caption");
          const descriptions=[];
          for(const category of round.categories||[]){
            const info=categoryInfo[category.category];
            if(!info)continue;
            const total=Number(category.total||0);
            if(total<=0)continue;
            const occupiedCount=Math.max(0,Math.min(total,Number(category.occupied||0)));
            const free=Number(category.free||0);
            const blocked=Number(category.blocked||0);
            const section=el("span",undefined,"v491-capacity-segment");
            section.style.flexGrow=String(total);
            section.style.setProperty("--v491-color",info.color);
            section.style.setProperty("--v491-occupied",(100*occupiedCount/total)+"%");
            section.title=info.name+": "+occupiedCount+"/"+total+" ocupadas; "+
              free+" livres"+(blocked?"; "+blocked+" bloqueadas":"");
            bar.append(section);
            const caption=el("span",undefined,"v491-category-caption");
            const dot=el("i",undefined,"v49-dot");
            dot.style.setProperty("--shade",info.color);
            caption.append(dot,document.createTextNode(info.name+" "+occupiedCount+"/"+total));
            captions.append(caption);
            descriptions.push(section.title);
          }
          if(!bar.childElementCount){
            bar.append(el("span",undefined,"v491-capacity-segment v491-no-capacity"));
          }
          bar.setAttribute("aria-label","Grupo "+round.round_number+" · "+
            descriptions.join(" · "));
          line.append(bar,el("strong",occupied+"/"+roundTotal,"v491-total-count"));
          wrap.append(line,captions);
          if(Number(round.blocked||0)>0)addInfo(wrap,round.blocked+" vaga(s) bloqueada(s) não contam como ocupadas.");
          groups.append(wrap);
        }
        if(!(result.rounds||[]).length)addInfo(groups,"Ainda não existem grupos configurados.");
        area.append(groups);
        addInfo(area,"Percentagem calculada sobre vagas físicas. PENDENTE e CONFIRMADO ocupam vaga; bloqueios são separados.");
      }catch(error){
        note.textContent=error?.message||"Não foi possível consultar a lotação.";
        area.replaceChildren(note);
        const retry=button("Tentar novamente");
        retry.addEventListener("click",refresh);
        area.append(retry);
      }
    }
    overview.addEventListener("toggle",()=>{
      summaryToggle.textContent=overview.open?"Recolher detalhes ▴":"Mostrar detalhes ▾";
      if(overview.open)refresh();
    });
    card.addEventListener("tla-v471-participants-updated",()=>{if(overview.open)refresh();});
    return overview;
  }
  function makeEventBanner(card,eventId,anchor){
    const details=el("details",undefined,"v49-panel v49-admin-media");
    details.dataset.v49Banner="1";
    const heading=el("summary",undefined,"v492-banner-summary");
    heading.append(el("span","Upload banner evento"));
    const bannerBadge=el("span","A verificar...","v492-banner-state");
    bannerBadge.dataset.status="loading";
    bannerBadge.setAttribute("role","status");
    heading.append(bannerBadge);
    const setBadge=(present)=>{
      bannerBadge.dataset.status=present?"published":"optional";
      bannerBadge.textContent=present?"Publicado":"Por publicar · Opcional";
    };
    const body=el("div",undefined,"v49-media-form");
    const label=el("p","Opcional: pode publicar o banner mais tarde. Aparece apenas nos cartões da página principal Events. "+
      "PNG, JPG ou WebP quadrado, 600–4096 px, máximo 15 MB.","muted");
    const preview=el("img",undefined,"v49-media-preview");
    preview.alt="Pré-visualização do banner quadrado do evento";
    preview.hidden=true;
    const uploadInput=document.createElement("input");
    uploadInput.type="file";
    uploadInput.accept="image/png,image/jpeg,image/webp";
    uploadInput.setAttribute("aria-label","Escolher banner square");
    const actions=el("div",undefined,"v49-media-actions");
    const upload=button("Publicar banner","secondary");
    upload.disabled=true;
    const remove=button("Remover banner","secondary");
    remove.disabled=true;
    actions.append(upload,remove);
    const feedback=status("");
    body.append(label,preview,uploadInput,actions,feedback);
    details.append(heading,body);
    anchor.after(details);
    let remotePath=null;
    let pendingUrl=null;
    const showPreview=(src)=>{
      if(src){preview.src=src;preview.hidden=false;}
      else {preview.removeAttribute("src");preview.hidden=true;}
    };
    const cleanup=()=>{
      if(pendingUrl){URL.revokeObjectURL(pendingUrl);pendingUrl=null;}
    };
    async function current(){
      feedback.textContent="A consultar banner...";
      try{
        const result=await rpc("tla_v49_get_event_media",{p_event_id:eventId});
        remotePath=String(result?.banner_path||"")||null;
        setBadge(Boolean(remotePath));
        upload.textContent=remotePath?"Substituir banner":"Publicar banner";
        if(!uploadInput.files?.length)showPreview(remotePath?
          publicUrl("tla-event-banners",remotePath):null);
        remove.disabled=!remotePath||result.archived;
        uploadInput.disabled=Boolean(result.archived);
        feedback.textContent=result.archived?"Evento arquivado: banner apenas para consulta.":
          remotePath?"Banner publicado na página principal.":"Ainda não existe banner para este evento.";
      }catch(error){
        bannerBadge.dataset.status="error";
        bannerBadge.textContent="Estado indisponível";
        feedback.textContent=error?.message||"Erro ao consultar banner.";
      }
    }
    async function validateImage(file){
      if(!file||!["image/png","image/jpeg","image/webp"].includes(file.type))
        throw new Error("Escolha um PNG, JPG ou WebP válido.");
      if(file.size===0||file.size>15728640)
        throw new Error("O banner deve ter até 15 MB.");
      let bitmap;
      try{
        bitmap=await createImageBitmap(file);
        if(bitmap.width!==bitmap.height||bitmap.width<600||bitmap.width>4096)
          throw new Error("O banner deve ser quadrado (1:1), com 600–4096 px.");
      }finally{bitmap?.close();}
    }
    uploadInput.addEventListener("change",()=>{
      cleanup();
      const file=uploadInput.files?.[0];
      upload.disabled=!file;
      if(file){
        pendingUrl=URL.createObjectURL(file);
        showPreview(pendingUrl);
        feedback.textContent="Pré-visualização local; ainda não publicado.";
      }else{
        showPreview(remotePath?publicUrl("tla-event-banners",remotePath):null);
      }
    });
    upload.addEventListener("click",async()=>{
      const file=uploadInput.files?.[0];
      if(!file)return;
      upload.disabled=true;
      feedback.textContent="A validar imagem...";
      try{
        await validateImage(file);
        const ext=file.type==="image/png"?"png":file.type==="image/jpeg"?"jpg":"webp";
        const path=eventId+"/"+crypto.randomUUID()+"."+ext;
        feedback.textContent="A enviar banner...";
        const client=api();
        const {error}=await client.storage.from("tla-event-banners")
          .upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});
        if(error)throw new Error(error.message);
        try{
          const result=await rpc("tla_v49_set_event_banner",{p_event_id:eventId,p_path:path});
          // Use the row-locked previous path returned by the DB, not a stale
          // browser copy: another admin may have replaced this banner meanwhile.
          const old=result.previous_path;
          remotePath=result.banner_path;
          setBadge(true);
          upload.textContent="Substituir banner";
          uploadInput.value="";
          cleanup();
          showPreview(publicUrl("tla-event-banners",remotePath));
          remove.disabled=false;
          feedback.textContent=old&&old!==remotePath
            ?"Banner substituído e publicado. A eliminar o ficheiro antigo..."
            :"Banner publicado apenas no catálogo.";
          if(old&&old!==remotePath){
            const deletion=await client.storage.from("tla-event-banners").remove([old]);
            feedback.textContent=deletion.error
              ?"Banner substituído, mas falhou a eliminação do anterior: "+deletion.error.message
              :"Banner substituído. O ficheiro anterior foi eliminado do armazenamento.";
          }
        }catch(error){
          await client.storage.from("tla-event-banners").remove([path]);
          throw error;
        }
      }catch(error){feedback.textContent=error?.message||"Falha ao carregar o banner.";}
      finally{upload.disabled=!uploadInput.files?.length;}
    });
    remove.addEventListener("click",async()=>{
      if(!remotePath||!confirm("Remover o banner do catálogo público deste evento?"))return;
      remove.disabled=true;
      feedback.textContent="A remover banner...";
      try{
        const changed=await rpc("tla_v49_set_event_banner",{p_event_id:eventId,p_path:null});
        const old=changed.previous_path;
        remotePath=null;
        setBadge(false);
        upload.textContent="Publicar banner";
        cleanup();
        uploadInput.value="";
        showPreview(null);
        feedback.textContent="Banner removido do catálogo.";
        if(old){
          const result=await api().storage.from("tla-event-banners").remove([old]);
          if(result.error)feedback.textContent+=" O ficheiro anterior necessita de limpeza: "+result.error.message;
        }
      }catch(error){
        feedback.textContent=error?.message||"Erro ao remover o banner.";
        remove.disabled=false;
      }
    });
    details.addEventListener("toggle",()=>{if(details.open)current();});
    // Resolve the header badge at mount, even while the details stay collapsed.
    // Upload is optional; a missing banner is a valid state, not an error.
    void current();
    return details;
  }
  // Native ZIP parser: original PNG bytes are preserved, not re-encoded.
  // Reject encrypted, invalid or oversized archive entries.
  const crcTable=(()=>{
    const table=new Uint32Array(256);
    for(let i=0;i<256;i++){
      let c=i;
      for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;
      table[i]=c>>>0;
    }
    return table;
  })();
  function crc32(bytes){
    let crc=0xffffffff;
    for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);
    return (crc^0xffffffff)>>>0;
  }
  async function unpackZip(file){
    if(file.size>96000000)throw new Error("O ZIP excede 96 MB; selecione os PNGs diretamente.");
    const buffer=await file.arrayBuffer();
    const data=new DataView(buffer);
    const bytes=new Uint8Array(buffer);
    let end=-1;
    for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65558);i--){
      if(data.getUint32(i,true)===0x06054b50){end=i;break;}
    }
    if(end<0)throw new Error("O ficheiro não é um ZIP válido.");
    const entries=data.getUint16(end+10,true);
    const directory=data.getUint32(end+16,true);
    if(entries>512||directory>=buffer.byteLength)throw new Error("ZIP demasiado grande ou estrutura inválida.");
    const result=new Map();
    const decoder=new TextDecoder("utf-8");
    let offset=directory;
    for(let i=0;i<entries;i++){
      if(offset+46>buffer.byteLength||data.getUint32(offset,true)!==0x02014b50)
        throw new Error("Índice ZIP inválido.");
      const flags=data.getUint16(offset+8,true);
      const method=data.getUint16(offset+10,true);
      const checksum=data.getUint32(offset+16,true);
      const compressed=data.getUint32(offset+20,true);
      const uncompressed=data.getUint32(offset+24,true);
      const nameLength=data.getUint16(offset+28,true);
      const extraLength=data.getUint16(offset+30,true);
      const commentLength=data.getUint16(offset+32,true);
      const localOffset=data.getUint32(offset+42,true);
      if(offset+46+nameLength+extraLength+commentLength>buffer.byteLength)
        throw new Error("Cabeçalho ZIP truncado.");
      const original=decoder.decode(bytes.subarray(offset+46,offset+46+nameLength));
      offset+=46+nameLength+extraLength+commentLength;
      const canonical=normalizePoseName(original);
      if(!canonical)continue;
      if(result.has(canonical))throw new Error("Poses duplicadas no ZIP.");
      if((flags&1)!==0||![0,8].includes(method)||
         compressed>5242880||uncompressed>5242880)
        throw new Error("Pose inválida ou demasiado grande: "+original);
      if(localOffset+30>buffer.byteLength||data.getUint32(localOffset,true)!==0x04034b50)
        throw new Error("Entrada ZIP sem ficheiro local.");
      const start=localOffset+30+data.getUint16(localOffset+26,true)+
        data.getUint16(localOffset+28,true);
      if(start+compressed>buffer.byteLength)throw new Error("Conteúdo ZIP truncado.");
      let decoded;
      if(method===0)decoded=bytes.slice(start,start+compressed);
      else{
        if(typeof DecompressionStream!=="function")
          throw new Error("O navegador não suporta ZIP. Extraia e selecione os PNGs.");
        const stream=new Blob([bytes.slice(start,start+compressed)]).stream()
          .pipeThrough(new DecompressionStream("deflate-raw"));
        decoded=new Uint8Array(await new Response(stream).arrayBuffer());
      }
      if(decoded.length!==uncompressed||crc32(decoded)!==checksum)
        throw new Error("Integridade ZIP falhou: "+original);
      result.set(canonical,new Blob([decoded],{type:"image/png"}));
    }
    return result;
  }
  function verifyPNG(bytes){
    return bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  }
  async function validatePNG(blob,name){
    if(blob.size===0||blob.size>5242880)throw new Error(name+": limite de 5 MB.");
    if(!verifyPNG(new Uint8Array(await blob.slice(0,8).arrayBuffer())))
      throw new Error(name+" não contém um PNG válido.");
    let bmp;
    try{
      bmp=await createImageBitmap(blob);
      if(bmp.width<64||bmp.height<64||bmp.width>4096||bmp.height>4096)
        throw new Error(name+": dimensões inválidas.");
    }finally{bmp?.close();}
  }
  function mountNeoImporter(){
    const root=$("admin-panel");
    const accountRole=$("admin-role");
    if(!root||!accountRole||accountRole.textContent.trim()!=="Super Administrador")return;
    if(root.querySelector(".v49-neo-upload-panel"))return;

    // A reusable design/settings area rather than a one-time installer.
    // Same top-level panel as Gestão de Administradores / Gestão de eventos.
    const panel=el("details",undefined,"panel v47-top-section v49-neo-upload-panel v492-design-panel");
    panel.append(el("summary","Atualizar design"));
    const inner=el("div",undefined,"v47-section-inner");
    const mascot=el("details",undefined,"v492-mascot-panel");
    const mascotHeader=el("summary",undefined,"v492-mascot-header");
    mascotHeader.append(el("span","Mascote"));
    const state=el("span","A consultar...","v492-neo-state");
    state.dataset.status="loading";
    state.setAttribute("role","status");
    state.setAttribute("aria-live","polite");
    mascotHeader.append(state);
    mascot.append(mascotHeader);

    const intro=el("p","As poses NEO originais aparecem no portal e alternam entre visitas. "+
      "Pode acrescentar, substituir ou apagar poses. Cada PNG mantém o desenho e a transparência originais.",
      "v49-neo-file-info");
    const statusLine=status("");
    const refresh=button("Verificar poses publicadas","secondary");
    refresh.classList.add("v492-neo-refresh");
    async function refreshPoses(){
      const client=api();
      if(!client)return;
      state.dataset.status="loading";
      state.textContent="A verificar...";
      try{
        const names=await listNeoFiles();
        const count=names.length;
        state.dataset.status=count?"published":"pending";
        state.textContent=count+" pose"+(count===1?" publicada":"s publicadas");
        statusLine.textContent=count
          ?"Coleção ativa no portal. Pode carregar novos PNGs ou atualizar os existentes."
          :"Sem poses no armazenamento. O site mantém a imagem de reserva até publicar PNGs.";
        action.textContent=count?"Adicionar / atualizar poses":"Publicar poses NEO";
        deleteAll.disabled=count===0;
        deleteAll.dataset.count=String(count);
      }catch(error){
        state.dataset.status="error";
        state.textContent="Estado indisponível";
        statusLine.textContent=error?.message||"Falha ao consultar as poses.";
      }
    }
    refresh.addEventListener("click",refreshPoses);
    const zipLabel=el("label","ZIP de poses");
    const zip=document.createElement("input");zip.type="file";zip.accept=".zip,application/zip";
    zip.setAttribute("aria-label","Selecionar ZIP de poses");
    zipLabel.append(zip);
    const pngLabel=el("label","Ou selecionar os PNGs extraídos");
    const files=document.createElement("input");files.type="file";files.accept=".png,image/png";files.multiple=true;
    files.setAttribute("aria-label","Selecionar PNGs originais");
    pngLabel.append(files);
    zip.addEventListener("change",()=>{if(zip.files?.length)files.value="";});
    files.addEventListener("change",()=>{if(files.files?.length)zip.value="";});
    const action=button("Publicar poses NEO");
    const deleteAll=button("Apagar todas as poses","secondary v493-neo-delete-all");
    deleteAll.disabled=true;
    const actions=el("div",undefined,"v493-neo-actions");
    actions.append(action,deleteAll);
    const progress=status("");
    mascot.append(intro,statusLine,refresh,zipLabel,pngLabel,actions,progress);
    inner.append(mascot);
    panel.append(inner);
    const anchor=$("events-section");
    if(anchor)anchor.insertAdjacentElement("afterend",panel);
    else root.prepend(panel);
    mascot.addEventListener("toggle",()=>{if(mascot.open)refreshPoses();});
    panel.addEventListener("toggle",()=>{if(panel.open)refreshPoses();});
    deleteAll.addEventListener("click",async()=>{
      if(deleteAll.disabled)return;
      const all=await listNeoFiles().catch(error=>{
        progress.textContent=error?.message||"Não foi possível consultar os ficheiros.";
        return null;
      });
      if(!all||!all.length){await refreshPoses();return;}
      if(!confirm("Apagar DEFINITIVAMENTE "+all.length+" poses NEO do portal? "+
        "A mascote de reserva será apresentada até carregar novos PNGs."))return;
      action.disabled=true;
      deleteAll.disabled=true;
      try{
        let removed=0;
        for(let i=0;i<all.length;i+=100){
          const batch=all.slice(i,i+100);
          const {error}=await api().storage.from("tla-neo-poses").remove(batch);
          if(error)throw new Error(error.message);
          removed+=batch.length;
          progress.textContent=removed+" / "+all.length+" poses apagadas...";
        }
        progress.textContent="Coleção apagada. Pode publicar quaisquer novos PNGs NEO.";
      }catch(error){
        progress.textContent="Falha ao apagar todas as poses: "+(error?.message||"Erro.");
      }finally{
        action.disabled=false;
        await refreshPoses();
      }
    });
    action.addEventListener("click",async()=>{
      const client=api();
      if(!client){progress.textContent="Inicie sessão para carregar poses.";return;}
      if(!zip.files?.length&&!files.files?.length){
        progress.textContent="Selecione o ZIP ou os PNGs.";return;
      }
      action.disabled=true;
      progress.textContent="A analisar ficheiros originais...";
      try{
        let entries;
        if(zip.files?.length){
          entries=await unpackZip(zip.files[0]);
        }else{
          entries=new Map();
          for(const file of files.files){
            const canonical=normalizePoseName(file.name);
            if(canonical){
              if(entries.has(canonical))throw new Error("Nome de pose duplicado.");
              entries.set(canonical,file);
            }
          }
        }
        if(entries.size===0)throw new Error("Não foram encontrados PNGs válidos.");
        for(const [name,blob] of entries)await validatePNG(blob,name);
        if(!confirm("Publicar "+entries.size+" PNGs NEO originais no portal TLA? "+
          "Os nomes repetidos substituem as versões anteriores."))return;
        let done=0;
        for(const [name,blob] of entries){
          progress.textContent="A publicar pose "+(done+1)+"/"+entries.size+": "+name;
          const {error}=await client.storage.from("tla-neo-poses").upload(name,blob,{
            contentType:"image/png",cacheControl:"60",upsert:true
          });
          if(error)throw new Error(name+": "+error.message);
          done++;
        }
        zip.value="";files.value="";
        progress.textContent=done+" pose"+(done===1?" publicada":"s publicadas")+
          ". O portal passa a incluí-las nas próximas visitas.";
        await refreshPoses();
      }catch(error){progress.textContent=error?.message||"Falha ao publicar poses.";}
      finally{action.disabled=false;}
    });
  }
  function decorate(){
    for(const card of list.querySelectorAll(".event-card[data-event-id]")){
      const advanced=card.querySelector(":scope > .v49-advanced-groups");
      if(!advanced)continue;
      const eventId=card.dataset.eventId;
      let overview=card.querySelector(":scope > .v49-overview-panel");
      if(!overview)overview=makeOverview(card,eventId,advanced);
      else if(overview.previousElementSibling!==advanced)advanced.after(overview);
      let media=card.querySelector(":scope > .v49-admin-media");
      if(!media)media=makeEventBanner(card,eventId,overview);
      else if(media.previousElementSibling!==overview)overview.after(media);
    }
    mountNeoImporter();
  }
  let scheduled=false;
  const schedule=()=>{
    if(scheduled)return;
    scheduled=true;
    queueMicrotask(()=>{scheduled=false;decorate();});
  };
  new MutationObserver(schedule).observe(list,{childList:true,subtree:true});
  const role=$("admin-role");
  if(role)new MutationObserver(schedule).observe(role,{childList:true,characterData:true,subtree:true});
  schedule();
})();
