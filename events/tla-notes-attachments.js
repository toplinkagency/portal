/* Private attachment panel: no URLs persisted, no inline PDF/office or HTML rendering. */
export function createAttachmentPanel(client,rpc,canEdit,ensureSaved,onChanged=async()=>{},onCatalog=()=>{},onInsertImage=()=>{}){
 const el=(tag,attrs={},text)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n;};
 const root=el("section",{class:"notes-attachments","aria-label":"Anexos privados",hidden:""});
 const status=el("p",{class:"notes-status",role:"status"}),usage=el("p",{class:"notes-status"}),list=el("div",{class:"notes-stack"}),preview=el("div",{class:"notes-attachment-preview"});
 const upload=el("input",{type:"file",accept:".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx","aria-label":"Adicionar anexo",class:"notes-native-file",tabindex:"-1"}),label=el("div",{class:"notes-upload-target"});
 const choose=el("button",{type:"button"},"Adicionar ficheiro");choose.addEventListener("click",()=>upload.click());
 label.append(upload,choose,el("span",{class:"notes-status"},"ou arraste um ficheiro para aqui"));root.append(usage,label,status,list,preview);
 let current=null,gen=0,active=false,objectURL=null,fileMax=15728640,catalog=[];
 const imageTypes=new Set(["image/png","image/jpeg","image/gif","image/webp"]);
 const mb=n=>(Number(n)/1048576).toFixed(2)+" MB";
 function clearPreview(){if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null;}preview.replaceChildren();}
 function disable(){upload.disabled=choose.disabled=active||!current||!canEdit();}
 function feedback(text,error=false){status.textContent=text;status.dataset.state=error?"error":"";}
 function button(text,fn){const b=el("button",{type:"button"},text);b.disabled=active;b.addEventListener("click",()=>void execute(fn));return b;}
 async function invoke(id,action,body={}){const headers={"x-tla-attachment-id":id,"x-tla-attachment-action":action};if(action==="upload")headers["Content-Type"]="application/octet-stream";const {data,error}=await client.functions.invoke("tla-notes-attachments",{headers,body});if(error)throw error;return data;}
 async function execute(fn){if(active||!current)return;const g=gen;active=true;disable();try{await fn(g);}catch{if(g===gen)feedback("Não foi possível concluir. Verifique a ligação e tente novamente.",true);}finally{active=false;disable();if(g===gen){try{await onChanged(current);}catch{/* Existing save/refresh paths surface unavailable sessions. */}if(g===gen)await refresh();}}}
 async function refresh(){if(!current)return;const g=gen,id=current;try{
  const r=await rpc("attachments",{p_document:id});if(g!==gen)return;catalog=r.items;onCatalog(catalog,true);
  fileMax=r.file_max_bytes;const pct=r.max_bytes>0?Math.floor(r.used_bytes*100/r.max_bytes):0;usage.textContent=mb(r.used_bytes)+" de "+mb(r.max_bytes)+" utilizados · "+pct+"% · máximo "+mb(fileMax)+" por ficheiro"+(pct>=100?" · Limite atingido":pct>=90?" · Capacidade crítica":pct>=80?" · Limite próximo":"");list.replaceChildren();
  if(!r.items.length)list.append(el("p",{class:"notes-status"},"Sem anexos."));
  for(const a of r.items){
   const row=el("div",{class:"notes-attachment-row"}),info=el("div",{class:"notes-stack"}),controls=el("div",{class:"notes-tools"});
   info.append(el("strong",{},a.filename),el("small",{},mb(a.bytes)+" · "+(a.cleanup_pending?"Eliminação física em curso":a.removed_at?"Removido — recuperável":{ready:"Disponível",pending:"Por enviar",failed:"Envio interrompido",uploading:"Envio em curso",deleting:"A remover"}[a.status]||a.status)));
   if(a.cleanup_pending){controls.append(el("small",{},"Ficheiro protegido durante limpeza."));}
   else if(a.status==="ready"&&!a.removed_at){
    controls.append(button("Descarregar",async(g)=>{const blob=await invoke(a.id,"download");if(g!==gen||!(blob instanceof Blob))return;const url=URL.createObjectURL(new Blob([blob],{type:"application/octet-stream"}));const link=el("a",{href:url,download:a.filename});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}));
    if(a.mime.startsWith("image/"))controls.append(button("Pré-visualizar",async(g)=>{const blob=await invoke(a.id,"download");if(g!==gen||!(blob instanceof Blob))return;clearPreview();objectURL=URL.createObjectURL(new Blob([blob],{type:a.mime}));const img=el("img",{src:objectURL,alt:a.filename,loading:"lazy"});img.addEventListener("error",()=>{clearPreview();feedback("Não foi possível apresentar esta imagem.",true);});preview.append(img,button("Fechar pré-visualização",async()=>clearPreview()));}));
    if(canEdit()&&imageTypes.has(a.mime)){const insert=el("button",{type:"button"},"Inserir na nota");insert.addEventListener("click",()=>{if(current===id&&g===gen&&canEdit())onInsertImage(a.source_attachment_id||a.id,a.filename);});controls.append(insert);}
    if(canEdit())controls.append(button("Remover",async(g)=>{if(!confirm("Remover este anexo? Pode recuperá-lo posteriormente."))return;await rpc("attachment_state",{p_id:a.id,p_action:"remove"});if(g===gen)clearPreview();}));
   }else if(a.removed_at&&canEdit())controls.append(button("Recuperar",async()=>{await rpc("attachment_state",{p_id:a.id,p_action:"restore"});}));
   else if(["pending","failed"].includes(a.status)&&canEdit())controls.append(button("Descartar reserva",async()=>{if(confirm("Descartar este envio incompleto?"))await invoke(a.id,"discard");}));
   row.append(info,controls);list.append(row);
  }
  disable();
 }catch{if(g===gen)feedback("Não foi possível carregar os anexos.",true);}}
 async function uploadFile(f){if(!f||!current||!canEdit()||active)return null;const target=current,generation=gen;let uploaded=null;await execute(async(g)=>{
  if(f.size<1||f.size>fileMax){feedback("O ficheiro excede o limite ou está vazio.",true);return;}
  const bytes=await f.arrayBuffer();if(bytes.byteLength!==f.size)throw Error("file read incomplete");
  if(!(await ensureSaved())||g!==gen)return;
  feedback("A reservar espaço…");
  const a=await rpc("attachment_reserve",{p_id:crypto.randomUUID(),p_document:current,p_filename:f.name,p_bytes:f.size});if(g!==gen)return;
  feedback("A enviar e verificar o ficheiro…");
  const result=await invoke(a.id,"upload",bytes);if(g!==gen)return;
  if(result?.status!=="ready")throw Error("upload");uploaded={id:a.id,mime:a.mime,filename:a.filename};feedback("Anexo guardado.");
 });return current===target&&gen===generation?uploaded:null;}
 upload.addEventListener("change",()=>{const f=upload.files?.[0];void uploadFile(f).finally(()=>{upload.value="";});});
 label.addEventListener("dragover",e=>{if(Array.from(e.dataTransfer?.types||[]).includes("Files")){e.preventDefault();label.dataset.drag="true";}});
 label.addEventListener("dragleave",()=>delete label.dataset.drag);
 label.addEventListener("drop",e=>{e.preventDefault();delete label.dataset.drag;const files=Array.from(e.dataTransfer?.files||[]);if(files.length!==1){feedback("Adicione um ficheiro de cada vez.",true);return;}void uploadFile(files[0]);});
 async function readImage(ref){const g=gen,id=current,item=catalog.find(a=>(a.source_attachment_id||a.id)===ref&&imageTypes.has(a.mime)&&a.status==="ready"&&!a.removed_at&&!a.cleanup_pending);if(!id||!item)throw Error("Image unavailable");const blob=await invoke(item.id,"download");if(g!==gen||id!==current||!catalog.some(a=>a.id===item.id&&!a.removed_at&&!a.cleanup_pending&&a.status==="ready")||!(blob instanceof Blob)||blob.size!==Number(item.bytes))throw Error("Image unavailable");return new Blob([blob],{type:item.mime});}
 function setDocument(id){if(id===current){if(id)void refresh();return;}gen++;current=id;catalog=[];onCatalog([],false);clearPreview();list.replaceChildren();usage.textContent="";status.textContent="";upload.value="";root.hidden=!id;disable();if(id)void refresh();}
 return Object.freeze({element:root,setDocument,refresh,uploadFile,readImage,clear:()=>setDocument(null),setDisabled:disable,hasPending:()=>active});
}
