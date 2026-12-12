/* Personal notes workspace. Optional local recovery persists only encrypted records. */
import {createNotesEditor,noteText,imageRefs,imagePlaceholders} from "./tla-notes-editor.js";
import {createAttachmentPanel} from "./tla-notes-attachments.js";
import {createPlanning} from "./tla-notes-planning.js";
import {exportOne,exportAll} from "./tla-notes-export.js";
import {capacityText} from "./tla-notes-capacity.js";
import {createDraftJournal} from "./tla-notes-drafts.js";
export function createNotesWorkspace(client,onClosed=()=>{}) {
 const el=(tag,attrs={},text)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==="class")n.className=v;else n.setAttribute(k,String(v));}if(text!==undefined)n.textContent=text;return n;};
 const buttonIcons={"Todas as notas":"notebook","Notas rápidas":"zap","Fixadas":"pin","Favoritos":"star","Lembretes":"bell","Modelos":"layers","Arquivo":"archive","Lixeira":"trash","Nova nota":"plus","Novo caderno":"folder","Nova etiqueta":"tag","Editar caderno":"folder","Editar etiqueta":"tag","Eliminar caderno vazio":"trash","Eliminar etiqueta":"trash","Recuperar":"archive","Exportar nota":"external-link","Histórico":"clock","Duplicar":"layers","Arquivar":"archive","Eliminar definitivamente":"trash","Remover":"trash"};
 const button=(label,action,cls="")=>{const b=el("button",{type:"button",class:cls},label);const kind=buttonIcons[label];const icon=kind&&window.TLA_V415_ADMIN_DESIGN?.icon?.(kind);if(icon){b.prepend(icon);b.classList.add("notes-icon-button");}b.addEventListener("click",action);return b;};
 const select=(label,values)=>{const n=el("select",{"aria-label":label});for(const [value,title] of values)n.append(el("option",{value},title));return n;};
 const append=(parent,...children)=>(parent.append(...children),parent);
 const stylesheet=el("link",{rel:"stylesheet",href:"./tla-notes-workspace.css"});document.head.append(stylesheet);
 const dialog=el("dialog",{id:"tla-notes-workspace","aria-labelledby":"tla-notes-heading","data-page":"list"});
 const frame=el("div",{class:"notes-frame"}),header=el("header",{class:"notes-header"}),grid=el("div",{class:"notes-grid"});
 const nav=el("nav",{class:"notes-pane notes-nav","aria-label":"Organização"}),list=el("section",{class:"notes-pane notes-list","aria-label":"Notas"}),editor=el("section",{class:"notes-pane notes-editor","aria-label":"Editor"});
 const items=el("div",{class:"notes-items"}),navItems=el("div",{class:"notes-stack"}),folders=el("div",{class:"notes-stack"}),tags=el("div",{class:"notes-stack"});
 const search=el("input",{type:"search",placeholder:"Pesquisar notas…","aria-label":"Pesquisar notas",maxlength:"200",autocomplete:"off"});
 const sort=select("Ordenação",[["updated","Última edição"],["created","Criação"],["title_asc","Título A–Z"],["title_desc","Título Z–A"],["manual","Ordem personalizada"]]);
 const viewMode=select("Vista",[["list","Lista"],["cards","Cartões"]]);
 const listingStatus=el("p",{class:"notes-status",role:"status"}),status=el("p",{class:"notes-status notes-save-status",role:"status","aria-live":"polite"});
 const form=el("div",{class:"notes-document"}),title=el("input",{class:"notes-title","aria-label":"Título da nota",placeholder:"Sem título",maxlength:"500",autocomplete:"off"});
 const rich=createNotesEditor(()=>mark(),async()=>{if(!(await save())||!doc?.revision){show("Escreva um título ou texto antes de adicionar um anexo.","error");return;}attachmentsDisclosure.open=true;attachmentsDisclosure.scrollIntoView({block:"nearest"});},chooseImage,insertImageFile);
 const body=rich.element;
 const imageInput=el("input",{type:"file",accept:"image/png,image/jpeg,image/gif,image/webp","aria-label":"Inserir imagem privada",hidden:""});let imageSelection=null;
 const imageTypes=new Set(["image/png","image/jpeg","image/gif","image/webp"]);
 function chooseImage(index){
  if(!doc||busy||conflict||doc.archived_at||doc.deleted_at)return;
  imageInput.value="";imageSelection={id:doc.id,index};imageInput.click();
 }
 function selectedImage(){
  const file=imageInput.files?.[0],selection=imageSelection;
  if(!file||!selection||doc?.id!==selection.id)return;
  imageSelection=null; // input and change can both fire; consume exactly once.
  void insertImageFile(file,selection.index);
 }
 imageInput.addEventListener("input",selectedImage);
 imageInput.addEventListener("change",selectedImage);
 // A cancelled picker has no selected bytes. Preserve the same-note selection
 // until consumed, reopened or the document changes; Firefox automation can emit
 // cancel immediately before delivering the selected file. Never close the workspace.
 imageInput.addEventListener("cancel",event=>event.stopPropagation());
 async function insertImageFile(file,index){
  if(!doc||busy||conflict||doc.archived_at||doc.deleted_at||!file)return;const target=doc.id;
  if(!imageTypes.has(file.type)&&!(/\.(png|jpe?g|gif|webp)$/i.test(file.name))){show("Formato de imagem não suportado.","error");return;}
  if(!file.size||file.size>15728640){show("O ficheiro está vazio ou excede o limite de 15 MB.","error");return;}
  show("A preparar imagem…");
  let stableFile;
  try{
   // Own the selected bytes before asynchronous saves or picker changes.
   const bytes=await file.arrayBuffer();
   if(bytes.byteLength!==file.size)throw Error("Image read incomplete");
   stableFile=new File([bytes],file.name,{type:file.type,lastModified:file.lastModified});
  }catch{if(alive&&doc?.id===target)show("Não foi possível ler a imagem selecionada. Selecione novamente o ficheiro.","error");return;}
  if(!alive||doc?.id!==target)return;
  if(!(await save())||doc?.id!==target||!doc.revision){show("Escreva um título ou texto antes de inserir uma imagem.","error");return;}
  const uploaded=await attachmentPanel.uploadFile(stableFile);
  if(!alive||doc?.id!==target)return;
  if(!uploaded){attachmentsDisclosure.open=true;show("Não foi possível inserir a imagem. Consulte os anexos para verificar o envio ou tentar novamente.","error");return;}
  if(conflict||busy||!imageTypes.has(uploaded.mime)){show("Imagem anexada. Resolva a edição pendente antes de a inserir na nota.","error");return;}
  if(!rich.insertImage(uploaded.id,uploaded.filename,index))show("Imagem anexada. Utilize Gerir anexos para a inserir na nota.","error");
 }

 const actions=el("div",{class:"notes-note-actions"}),move=select("Mover nota",[["","Notas rápidas"]]),history=el("div",{class:"notes-stack"});
 const empty=el("p",{},"Selecione uma nota ou crie uma nova.");
 const exportStatus=el("p",{class:"notes-status",role:"status"}),myCapacity=el("p",{class:"notes-status",role:"status"});
 let reminderTimer=0,journal=null,journalOwner=null,draftSlot=null,recoveredSlot=null,recoveryWrite=0,draftTimer=0;
 let alive=true,opened=false,seq=0,selectionSeq=0,doc=null,dirty=false,saving=null,timer=0,searchTimer=0,view="active",folder=null,tag=null,organization={notebooks:[],tags:[]},pageOffset=0,conflict=false,expanded=new Set(),busy=false;
 const rpc=async(name,args={})=>{const {data,error}=await client.rpc("tla_notes_"+name,args);if(error){if(error.code==="PT401"||error.code==="42501")destroy();throw error;}return data;};
 const attachmentPanel=createAttachmentPanel(client,rpc,()=>!!doc?.revision&&!doc.archived_at&&!doc.deleted_at&&!conflict&&!busy,()=>save(),async id=>{if(!alive||doc?.id!==id)return;const gen=selectionSeq,d=await rpc("read",{p_id:id});if(!alive||gen!==selectionSeq||d.revision===doc.revision)return;if(dirty||saving||conflict){conflict=true;show("Os anexos ou a nota mudaram. Preserve a edição local ou recarregue.","error");renderActions();return;}const p=dialog.dataset.page;renderDoc(d);showPage(p);void loadList(true);void refreshCapacity();},(items,ready)=>rich.setImageSource(items,ref=>attachmentPanel.readImage(ref),ready),(ref,alt)=>{if(doc?.revision&&!doc.archived_at&&!doc.deleted_at&&!conflict&&!busy)rich.insertImage(ref,alt);});
 const show=(message,state="")=>{if(alive){status.textContent=message;status.dataset.state=state;if(state==="error"&&dirty&&!conflict){const retry=button("Tentar novamente",()=>void save(),"notes-retry");status.append(document.createTextNode(" "),retry);}}};
 const textOf=noteText;
 const disclosure=(label,cls="")=>{const d=el("details",{class:cls});d.append(el("summary",{},label));return d;};
 const attachmentsDisclosure=disclosure("Anexos privados","notes-disclosure notes-attachments-disclosure");attachmentsDisclosure.hidden=true;attachmentsDisclosure.append(attachmentPanel.element);
 const listHeading=el("h3",{class:"notes-list-heading"},"Todas as notas");
 const recoveryHint=button("Recuperar rascunhos",()=>{frame.classList.remove("notes-nav-collapsed");navToggle.setAttribute("aria-expanded","true");settings.open=true;recoverySettings.open=true;showPage("nav");recoverySettings.scrollIntoView({block:"nearest"});},"notes-recovery-hint");recoveryHint.hidden=true;
 const recoverySettings=disclosure("Recuperação de rascunhos","notes-disclosure notes-recovery-settings");
 const recoveryMessage=el("p",{class:"notes-status",role:"status"}),recoveryItems=el("div",{class:"notes-stack"});
 const phrase=el("input",{type:"password","aria-label":"Frase de recuperação",placeholder:"Frase de recuperação",minlength:"12",maxlength:"256",autocomplete:"new-password"});
 const activateRecovery=button("Ativar / desbloquear",()=>void run(unlockRecovery)());activateRecovery.disabled=true;
 recoverySettings.append(el("p",{class:"notes-status"},"Opcional: proteja rascunhos neste dispositivo durante 7 dias com uma frase de recuperação própria (mínimo 12 caracteres). A frase não é guardada. Terá de a introduzir novamente após fechar as notas."),phrase,activateRecovery,recoveryMessage,recoveryItems);
 function recoveryCount(){try{recoveryHint.hidden=!journal?.count();}catch{recoveryHint.hidden=true;}}
 async function initRecovery(){try{const result=await client.auth?.getUser?.();const owner=result?.data?.user?.id;if(!alive||result?.error||!owner)return;journal=createDraftJournal(owner);journalOwner=owner;activateRecovery.disabled=false;recoveryCount();}catch{if(alive)recoveryMessage.textContent="Recuperação cifrada indisponível neste dispositivo.";}}
 async function verifyRecoveryOwner(){try{const result=await client.auth?.getUser?.();if(!alive||result?.error||result?.data?.user?.id!==journalOwner)return false;await rpc("preferences");return alive;}catch{return false;}}
 async function unlockRecovery(){
  if(!journal||!(await verifyRecoveryOwner())){phrase.value="";recoveryMessage.textContent="Sessão indisponível.";return;}
  const value=phrase.value;phrase.value="";activateRecovery.disabled=true;recoveryItems.replaceChildren();
  try{const recovered=await journal.enable(value);if(!alive)return;
   phrase.disabled=true;activateRecovery.textContent="Recuperação ativa";recoveryMessage.textContent="Recuperação cifrada ativa nesta sessão.";
   for(const entry of recovered){
    if(entry.slot===draftSlot)continue;
    const row=el("div",{class:"notes-stack notes-recovery-row"});
    row.append(el("strong",{},entry.payload.title||"Sem título"),el("small",{},new Date(entry.at).toLocaleString("pt-PT")),button("Recuperar como nova nota",run(async()=>{
      if(!(await verifyRecoveryOwner())||!(await leave())||!alive)return;
      const p=entry.payload,name=(p.title||"Sem título").slice(0,480)+" (recuperada)";
      if(imageRefs(p.content).length){const result=await rpc("recover_image_copy",{p_source_id:p.id,p_new_id:crypto.randomUUID(),p_title:name,p_content:p.content});if(!alive)return;if(result.status==="saved"){await journal.remove(entry.slot);row.remove();renderDoc(result.document);await loadList(true);recoveryCount();return;}if(!confirm("Não foi possível recuperar todas as imagens privadas. Recuperar apenas o texto, com referências às imagens? O rascunho original será mantido."))return;renderDoc({id:crypto.randomUUID(),title:name,content:imagePlaceholders(p.content),revision:0,notebook_id:null});row.remove();mark();return;}renderDoc({id:crypto.randomUUID(),title:name,content:p.content,revision:0,notebook_id:null});recoveredSlot=entry.slot;row.remove();mark();
    })),button("Eliminar rascunho",run(async()=>{if(!(await verifyRecoveryOwner())||!confirm("Eliminar definitivamente este rascunho cifrado?"))return;await journal.remove(entry.slot);row.remove();recoveryCount();})));
    recoveryItems.append(row);
   }
   if(dirty)void persistDraft();
  }catch(error){if(alive)recoveryMessage.textContent=error?.message||"Não foi possível desbloquear a recuperação.";}
  finally{if(alive)activateRecovery.disabled=!!journal?.enabled();}
 }
 function persistDraft(){
  clearTimeout(draftTimer);
  if(!journal?.enabled()||!doc||!draftSlot||!dirty)return Promise.resolve(false);
  const slot=draftSlot,gen=selectionSeq,serial=++recoveryWrite;
  const payload={id:doc.id,revision:doc.revision||0,title:title.value,content:rich.getContent(),notebook_id:doc.notebook_id||null};
  if(!payload.title.trim()&&!noteText(payload.content).trim())return Promise.resolve(false);
  return journal.write(slot,payload).then(ok=>{if(alive&&gen===selectionSeq&&serial===recoveryWrite){recoveryMessage.textContent=ok?"Rascunho cifrado neste dispositivo.":"Não foi possível proteger o rascunho neste dispositivo.";recoveryCount();}return ok;});
 }
 function removeDraft(){clearTimeout(draftTimer);const slots=[draftSlot,recoveredSlot].filter(Boolean);recoveredSlot=null;recoveryWrite++;if(journal)for(const slot of slots)void journal.remove(slot).then(()=>{if(alive)recoveryCount();});}

 const compactSelect=(s,label)=>{const labelNode=el("label",{class:"notes-select-icon",title:label});labelNode.append(el("span",{"aria-hidden":"true"},label==="Ordenação"?"↕":"▦"),s);return labelNode;};
 const showPage=p=>{dialog.dataset.page=p;if(p!=="editor"){frame.classList.remove("notes-focus");focusButton.setAttribute("aria-pressed","false");}};
 const errorMessage=e=>e?.code==="PT401"||e?.code==="42501"?"Sessão sem acesso às notas.":e?.code==="23505"?"Já existe um elemento com esse nome.":"Não foi possível concluir. Tente novamente.";
 const fail=e=>{if(alive)show(errorMessage(e),"error");};
 const run=fn=>async()=>{if(!alive||busy)return;busy=true;setControls();try{await fn();}catch(e){fail(e);}finally{busy=false;if(alive)setControls();}};
 const remindersButton=button("Lembretes",run(()=>setView("reminders")));remindersButton.dataset.view="reminders";
 const planning=createPlanning({rpc,run,onDraft:async(name,content)=>{if(!(await leave())||!alive)return;renderDoc({id:crypto.randomUUID(),title:name,content,revision:0,notebook_id:null});mark();},onOpen:openNote,onCount:n=>{const icon=remindersButton.querySelector("svg");remindersButton.replaceChildren(...(icon?[icon]:[]),document.createTextNode(n?"Lembretes ("+n+")":"Lembretes"));}});
 const setControls=()=>{const disabled=busy||!!doc&&(!!doc.archived_at||!!doc.deleted_at);title.disabled=disabled;rich.setDisabled(disabled);move.disabled=disabled;attachmentPanel.setDisabled();};
 function mark(){if(!doc||!alive)return;dirty=true;show("Alterações por guardar");clearTimeout(draftTimer);if(journal?.enabled())draftTimer=setTimeout(()=>void persistDraft(),150);clearTimeout(timer);timer=setTimeout(()=>void save(),800);}
 async function save(){
  clearTimeout(timer);
  if(!alive||!doc||!dirty)return true;
  if(saving){await saving;if(!alive)return false;if(conflict)return false;if(dirty)return save();return true;}
  if(conflict)return false;
  const target=doc,gen=selectionSeq,snapshotTitle=title.value,snapshotBody=rich.snapshot(),content=rich.getContent();
  if(!target.revision&&!snapshotTitle.trim()&&!noteText(content).trim()){dirty=false;removeDraft();show("Nota vazia — não guardada");return true;}
  show("A guardar…");
  saving=(async()=>{try{
   const created=!target.revision;
   const result=created?await rpc("create_in_folder",{p_id:target.id,p_title:snapshotTitle,p_content:content,p_notebook:target.notebook_id||null}):await rpc("save",{p_id:target.id,p_expected:target.revision,p_title:snapshotTitle,p_content:content});
   if(!alive||gen!==selectionSeq)return false;
   if(!created&&result.status!=="saved"){conflict=true;show(result.status==="conflict"?"A nota foi alterada noutro dispositivo. Preserve uma cópia ou recarregue.":"A nota deixou de estar disponível para edição.","error");renderActions();return false;}
   doc={...target,...(created?result:{revision:result.revision,updated_at:result.updated_at}),title:snapshotTitle,content};
   dirty=title.value!==snapshotTitle||rich.snapshot()!==snapshotBody;
   if(!dirty)removeDraft();else void persistDraft();
   if(created){renderActions();attachmentPanel.setDocument(doc.id);attachmentsDisclosure.hidden=false;}
   show(dirty?"Alterações por guardar":"Guardado",dirty?"":"saved");
   void loadList(true);return !dirty;
  }catch(e){if(alive&&gen===selectionSeq)show(navigator.onLine?errorMessage(e):"Sem ligação. Alterações por guardar.","error");return false;}})();
  const ok=await saving;saving=null;if(alive&&dirty&&!conflict&&(title.value!==snapshotTitle||rich.snapshot()!==snapshotBody))timer=setTimeout(()=>void save(),800);return ok;
 }
 async function leave(){if(attachmentPanel.hasPending()){show("Aguarde a conclusão da operação do anexo.","error");return false;}if(!dirty&&!saving)return true;if(await save())return true;if(dirty&&!conflict&&navigator.onLine&&await save())return true;if(await persistDraft()){return window.confirm("As alterações não sincronizadas estão protegidas num rascunho cifrado. Pretende sair e recuperá-lo mais tarde?");}if(window.confirm("Existem alterações não sincronizadas. Pretende descartá-las? Se cancelar, poderá tentar guardar novamente com Ctrl/Cmd + S.")){removeDraft();dirty=false;return true;}return false;}
 function clearDoc(){clearTimeout(draftTimer);rich.clearImages();attachmentPanel.clear();imageSelection=null;attachmentsDisclosure.open=false;attachmentsDisclosure.hidden=true;selectionSeq++;clearTimeout(timer);doc=null;draftSlot=null;recoveredSlot=null;dirty=false;conflict=false;title.value="";rich.clear();history.replaceChildren();actions.replaceChildren();form.hidden=true;empty.hidden=false;show("");}
 function renderDoc(d){clearTimeout(draftTimer);if(doc?.id!==d.id){rich.clearImages();imageSelection=null;}const preserveAttachments=doc?.id===d.id&&attachmentsDisclosure.open;selectionSeq++;clearTimeout(timer);doc=d;draftSlot=crypto.randomUUID();recoveredSlot=null;dirty=false;conflict=false;title.value=d.title||"";rich.setContent(d.content);form.hidden=false;empty.hidden=true;history.replaceChildren();attachmentPanel.setDocument(d.revision?d.id:null);attachmentsDisclosure.hidden=!d.revision;attachmentsDisclosure.open=!!preserveAttachments;setControls();renderActions();show(d.revision?"Guardado":"Nova nota",d.revision?"saved":"");showPage("editor");}
 async function openNote(id){if(!(await leave())||!alive)return;const gen=++selectionSeq;show("A carregar…");try{const d=await rpc("read",{p_id:id});if(alive&&gen===selectionSeq)renderDoc(d);}catch(e){fail(e);}}
 async function newNote(){if(!(await leave())||!alive)return;const id=crypto.randomUUID();renderDoc({id,title:"",content:{type:"doc",content:[]},revision:0,notebook_id:folder||null});requestAnimationFrame(()=>{const active=document.activeElement;if(alive&&doc?.id===id&&!title.disabled&&!form.contains(active))title.focus({preventScroll:true});});}
 async function state(action){if(!(await save())||!doc?.revision)return;const gen=selectionSeq;const result=await rpc("state",{p_id:doc.id,p_expected:doc.revision,p_action:action});if(!alive||gen!==selectionSeq)return;if(result.status!=="saved"){show("A nota mudou noutro dispositivo. Reabra-a.","error");return;}renderDoc(result.document);await loadList(true);}
 async function changeFolder(){if(!(await save())||!doc?.revision)return;const gen=selectionSeq;const result=await rpc("move",{p_id:doc.id,p_expected:doc.revision,p_notebook:move.value||null});if(!alive||gen!==selectionSeq)return;if(result.status!=="saved"){show("A nota mudou. Reabra-a.","error");return;}renderDoc(result.document);await loadList(true);}
 async function duplicate(){if(!(await save())||!doc?.revision)return;const gen=selectionSeq;const result=await rpc("duplicate",{p_id:doc.id,p_expected:doc.revision,p_new_id:crypto.randomUUID()});if(!alive||gen!==selectionSeq)return;if(result.status!=="saved"){show("Não foi possível duplicar esta revisão.","error");return;}renderDoc(result.document);await loadList(true);}
 async function copyDraft(){if(!doc)return;const gen=selectionSeq,content=rich.getContent(),name=title.value||"Cópia recuperada",id=crypto.randomUUID();let result;
  if(imageRefs(content).length){const recovered=await rpc("recover_image_copy",{p_source_id:doc.id,p_new_id:id,p_title:name,p_content:content});if(!alive||gen!==selectionSeq)return;if(recovered.status!=="saved"){show("Não foi possível preservar as imagens nesta cópia. O conteúdo local foi mantido.","error");return;}result=recovered.document;}
  else result=await rpc("create",{p_id:id,p_title:name,p_content:content});
  if(!alive||gen!==selectionSeq)return;removeDraft();renderDoc(result);await loadList(true);
 }
 async function showHistory(){if(!(await save())||!doc?.revision)return;const id=doc.id,gen=selectionSeq;const versions=await rpc("history",{p_id:id});if(!alive||gen!==selectionSeq)return;history.replaceChildren(el("h3",{},"Histórico"));if(!versions.length)history.append(el("p",{},"Sem versões anteriores."));for(const v of versions){history.append(button("Revisão "+v.revision+" · "+new Date(v.created_at).toLocaleString("pt-PT"),run(async()=>{const preview=await rpc("version",{p_id:id,p_revision:v.revision});if(!alive||doc?.id!==id)return;const panel=el("div",{class:"notes-stack"});panel.append(el("p",{},preview.title),el("pre",{style:"white-space:pre-wrap;overflow-wrap:anywhere"},textOf(preview.content)),button("Restaurar esta versão",run(async()=>{if(!(await save())||doc?.id!==id||!window.confirm("Restaurar esta versão? A atual será preservada no histórico."))return;const revisionGen=selectionSeq;const r=await rpc("restore_version",{p_id:id,p_expected:doc.revision,p_revision:v.revision});if(!alive||revisionGen!==selectionSeq)return;if(r.status==="saved"){renderDoc(r.document);await loadList(true);}else show("Conflito de versões.","error");})));history.append(panel);})));}}
 async function assignTag(tagId,attach){
  if(!(await save())||!doc?.revision)return;
  const gen=selectionSeq;
  const result=await rpc("assign_tag",{p_id:doc.id,p_expected:doc.revision,p_tag:tagId,p_attach:attach});
  if(!alive||gen!==selectionSeq)return;
  if(result.status!=="saved"){show("A nota foi alterada. Reabra-a.","error");return;}
  doc.revision=result.revision;show("Guardado","saved");await loadList(true);
 }
 const orgForm=el("div",{class:"notes-stack"});orgForm.hidden=true;
 function editOrganization(kind,existing=null){
  orgForm.replaceChildren();orgForm.hidden=false;
  const name=el("input",{"aria-label":kind==="folder"?"Nome do caderno ou secção":"Nome da etiqueta",maxlength:kind==="folder"?"120":"80",placeholder:"Nome",autocomplete:"off"});
  name.value=existing?.name||"";
  const color=el("input",{type:"color","aria-label":"Cor"});color.value=existing?.color||"#B59445";
  const parent=select("Localização",[["","Caderno principal"]]);
  if(kind==="folder"){for(const n of organization.notebooks.filter(n=>!n.deleted_at&&!n.archived_at&&n.id!==existing?.id))parent.append(el("option",{value:n.id},n.name));parent.value=existing?.parent_id||folder||"";if(existing&&!existing.parent_id)parent.value="";}
  const feedback=el("p",{class:"notes-status",role:"status"});
  const form=el("form",{class:"notes-stack"});
  const submit=el("button",{type:"submit",class:"notes-primary"},"Guardar");
  form.append(name,color);if(kind==="folder")form.append(parent);
  form.append(submit,button("Cancelar",()=>{orgForm.hidden=true;orgForm.replaceChildren();}),feedback);
  form.addEventListener("submit",async e=>{
   e.preventDefault();if(!alive||submit.disabled)return;submit.disabled=true;
   try{const args={p_action:existing?"update":"create",p_id:existing?.id||crypto.randomUUID(),p_name:name.value.trim(),p_color:color.value};if(existing)args.p_expected=existing.revision;
    if(kind==="folder"){args.p_parent=parent.value||null;args.p_icon=existing?.icon||"folder";args.p_order=existing?.sort_order||0;}
    const r=await rpc(kind==="folder"?"notebook":"tag",args);
    if(!alive)return;
    if(r.status!=="saved"){feedback.textContent="O elemento foi alterado. Atualize e tente novamente.";return;}
    orgForm.hidden=true;orgForm.replaceChildren();if(kind==="folder"&&args.p_parent)expanded.add(args.p_parent);await loadOrganization();await loadList(true);
   }catch(e){if(alive)feedback.textContent=e?.code==="22023"?"Verifique o nome e os três níveis permitidos.":errorMessage(e);}
   finally{submit.disabled=false;}
  });
  orgForm.append(form);
 }
 async function removeOrganization(kind,existing){
  if(!window.confirm(kind==="folder"?"Mover este caderno vazio para a lixeira?":"Eliminar esta etiqueta das suas notas?"))return;
  const r=await rpc(kind==="folder"?"notebook":"tag",{p_action:kind==="folder"?"trash":"delete",p_id:existing.id,p_expected:existing.revision});
  if(!alive)return;
  if(r.status==="not_empty"){listingStatus.textContent="Mova primeiro as notas e secções deste caderno.";return;}
  if(!["saved","deleted"].includes(r.status)){listingStatus.textContent="O elemento foi alterado. Atualize e tente novamente.";return;}
  if(folder===existing.id||tag===existing.id){folder=null;tag=null;view="active";}
  if(doc?.revision&&!dirty&&!saving){const d=await rpc("read",{p_id:doc.id});if(alive)renderDoc(d);}
  await loadOrganization();await loadList(true);
 }
 function renderActions(){
  actions.replaceChildren();
  if(!doc)return;
  if(conflict){actions.append(button("Preservar como cópia",run(copyDraft)),button("Recarregar nota",run(async()=>{if(window.confirm("Descartar alterações locais?")){dirty=false;conflict=false;await openNote(doc.id);}})));return;}
  if(!doc.revision)return;
  if(!doc.deleted_at&&!doc.archived_at){
   const pin=button(doc.pinned?"Desafixar":"Fixar",run(()=>state(doc.pinned?"unpin":"pin")),"notes-quick-action");
   const fav=button(doc.favorite?"Remover favorito":"Favorito",run(()=>state(doc.favorite?"unfavorite":"favorite")),"notes-quick-action");
   for(const [b,symbol,active] of [[pin,"⌖",doc.pinned],[fav,"☆",doc.favorite]]){const label=b.textContent;b.setAttribute("aria-label",label);b.title=label;b.setAttribute("aria-pressed",String(!!active));if(!b.querySelector("svg"))b.textContent=symbol;else for(const node of [...b.childNodes])if(node.nodeType===3)node.remove();}
   actions.append(pin,fav);
  }
  const actionMenu=disclosure("Mais ações da nota","notes-action-menu");actionMenu.querySelector("summary").textContent="⋯";actionMenu.querySelector("summary").setAttribute("aria-label","Mais ações da nota");actionMenu.querySelector("summary").title="Mais ações da nota";
  const menu=el("div",{class:"notes-action-menu-content"});actionMenu.append(menu);actions.append(actionMenu);
  const format=select("Formato de exportação",[["txt","TXT"],["md","Markdown"],["html","HTML"],["pdf","Imprimir / Guardar PDF"]]);
  menu.append(format,button("Exportar nota",run(async()=>{if(!(await save())||!doc?.revision)return;const target=doc.id,gen=selectionSeq,selectedFormat=format.value;show("A preparar exportação…");try{await exportOne(doc,selectedFormat,{readImage:ref=>attachmentPanel.readImage(ref),active:()=>alive&&doc?.id===target&&selectionSeq===gen});if(alive&&doc?.id===target)show(selectedFormat==="pdf"?"Escolha Guardar como PDF na janela de impressão.":"Exportação solicitada.","saved");}catch(e){if(!alive||doc?.id!==target)return;show(e?.code==="NOTES_EXPORT_LIMIT"?"As imagens excedem 32 MB. Utilize a exportação ZIP nas Definições.":e?.code==="NOTES_EXPORT_IMAGE"?"Não foi possível verificar todas as imagens privadas. Nenhuma exportação incompleta foi gerada.":errorMessage(e),"error");}})));
  if(doc.deleted_at){
   menu.append(button("Recuperar",run(()=>state("restore"))),button("Eliminar definitivamente",run(async()=>{
    const id=doc.id,revision=doc.revision,gen=selectionSeq;
    const preview=await rpc("purge_preview",{p_id:id});if(!alive||gen!==selectionSeq)return;
    const messages={attachments_protected:"Esta nota tem anexos. A eliminação física ainda está protegida.",retention_paused:"A eliminação definitiva está temporariamente desativada por segurança.",export_active:"Existe uma exportação em curso. Tente novamente depois.",not_trashed:"A nota já não está na lixeira.",conflict:"A nota foi alterada noutro dispositivo. Reabra-a."};
    if(preview.revision!==revision){show(messages.conflict,"error");return;}
    if(preview.status!=="eligible"){show(messages[preview.status]||"Operação indisponível.","error");return;}
    if(!window.TLASecurity?.proof){show("Sessão indisponível.","error");return;}
    if(!confirm("Eliminar esta nota definitivamente, incluindo o histórico e os lembretes? Esta operação não pode ser desfeita no portal."))return;
    const proof=await window.TLASecurity.proof("notes_purge",id,"Confirmar eliminação definitiva da sua nota privada");
    if(!alive||gen!==selectionSeq)return;
    const result=await rpc("purge",{p_id:id,p_expected:revision,p_proof:proof});
    if(!alive||gen!==selectionSeq)return;
    if(result.status!=="purged"){show(messages[result.status]||"Não foi possível eliminar a nota.","error");return;}
    clearDoc();showPage("list");await loadList(true);if(alive)listingStatus.textContent="Nota eliminada definitivamente.";
   })));return;
  }
  if(doc.archived_at){menu.append(button("Retirar do arquivo",run(()=>state("unarchive"))),button("Mover para lixeira",run(()=>state("trash"))));return;}
  menu.append(button("Duplicar",run(duplicate)),button("Histórico",run(async()=>{actionMenu.open=false;await showHistory();history.scrollIntoView({block:"nearest"});})),button("Gerir anexos",()=>{actionMenu.open=false;attachmentsDisclosure.open=true;attachmentsDisclosure.scrollIntoView({block:"nearest"});}),button("Arquivar",run(()=>state("archive"))),button("Lixeira",run(async()=>{if(window.confirm("Mover esta nota para a lixeira?"))await state("trash");})));
  move.replaceChildren(el("option",{value:""},"Notas rápidas"));for(const n of organization.notebooks.filter(n=>!n.deleted_at&&!n.archived_at))move.append(el("option",{value:n.id},n.name));move.value=doc.notebook_id||"";
  menu.append(move,button("Mover",run(changeFolder)),button("Guardar como modelo",run(async()=>{if(!(await save())||!doc?.revision)return;let model=doc;if(imageRefs(doc.content).length){if(!confirm("Os modelos não incluem ficheiros privados. Guardar o texto com referências às imagens?"))return;model={...doc,content:imagePlaceholders(doc.content)};}if(await planning.saveTemplate(model))show("Modelo guardado.","saved");})),button("Adicionar lembrete",run(async()=>{if(!(await save())||!doc?.revision)return;await setView("reminders");if(alive)planning.reminderForm(doc);})));
  if(organization.tags.length){const tagChoice=select("Etiqueta",organization.tags.map(t=>[t.id,t.name]));menu.append(tagChoice,button("Adicionar etiqueta",run(()=>assignTag(tagChoice.value,true))),button("Remover etiqueta",run(()=>assignTag(tagChoice.value,false))));}
 }
 function activeNav(){for(const b of nav.querySelectorAll("button[data-view]"))b.setAttribute("aria-current",String(!folder&&!tag&&b.dataset.view===view));}
 async function setView(v,n=null,t=null){view=v;folder=n;tag=t;activeNav();renderNav();showPage("list");const special=["templates","reminders"].includes(v);search.hidden=items.hidden=listingStatus.hidden=sort.closest(".notes-list-controls").hidden=special;listHeading.textContent=folder?(organization.notebooks.find(x=>x.id===folder)?.name||"Caderno"):tag?(organization.tags.find(x=>x.id===tag)?.name||"Etiqueta"):({active:"Todas as notas",quick:"Notas rápidas",pinned:"Fixadas",favorites:"Favoritos",templates:"Modelos",archive:"Arquivo",trash:"Lixeira",reminders:"Lembretes"}[v]||"Notas");if(!special)planning.hide();await loadList(true);}
 async function loadOrganization(){const data=await rpc("organization");if(!alive)return;organization=data;renderNav();if(doc)renderActions();}
 function renderNav(){
  folders.replaceChildren();tags.replaceChildren();
  const children=parent=>organization.notebooks.filter(n=>n.parent_id===parent&&!n.archived_at&&!n.deleted_at);
  function tree(parent,depth){for(const n of children(parent)){const row=el("div",{style:"padding-left:"+depth*12+"px",class:"notes-stack"});const b=button(n.name,run(()=>setView("active",n.id)));b.setAttribute("aria-current",String(folder===n.id));row.append(b);
   if(children(n.id).length){const toggle=button(expanded.has(n.id)?"Recolher secções":"Expandir secções",()=>{expanded.has(n.id)?expanded.delete(n.id):expanded.add(n.id);renderNav();});toggle.setAttribute("aria-expanded",String(expanded.has(n.id)));row.append(toggle);}
   folders.append(row);if(expanded.has(n.id))tree(n.id,depth+1);
  }}tree(null,0);
  if(folder){const n=organization.notebooks.find(x=>x.id===folder);if(n){folders.append(button("Editar caderno",()=>editOrganization("folder",n)),button("Eliminar caderno vazio",run(()=>removeOrganization("folder",n))));}}
  for(const t of organization.tags){const b=button(t.name,run(()=>setView("active",null,t.id)));b.setAttribute("aria-current",String(tag===t.id));tags.append(b);}
  if(tag){const t=organization.tags.find(x=>x.id===tag);if(t){tags.append(button("Editar etiqueta",()=>editOrganization("tag",t)),button("Eliminar etiqueta",run(()=>removeOrganization("tag",t))));}}
 }
 async function loadList(reset=true){
  if(!alive)return;if(["templates","reminders"].includes(view)){++seq;await planning.refresh(view);return;}const gen=++seq;if(reset)pageOffset=0;listingStatus.textContent="A carregar…";
  try{const rows=await rpc("search",{p_query:search.value,p_view:view,p_notebook:folder,p_tags:tag?[tag]:null,p_sort:sort.value,p_limit:50,p_offset:pageOffset});
   if(!alive||gen!==seq)return;
   if(reset||pageOffset===0)items.replaceChildren();else items.querySelector(".notes-more")?.remove();
   items.classList.toggle("cards",viewMode.value==="cards");
   for(const d of rows){const group=d.pinned?"Fixadas":"Restantes notas";if(view!=="pinned"&&view!=="archive"&&view!=="trash"&&!items.querySelector(`[data-list-group="${d.pinned?"pinned":"other"}"]`)){const heading=el("h4",{class:"notes-list-group","data-list-group":d.pinned?"pinned":"other"},group);if(d.pinned)items.prepend(heading);else items.append(heading);}const b=button("",run(()=>openNote(d.id)),"notes-item");b.dataset.pinned=String(!!d.pinned);b.append(el("strong",{},(d.pinned?"Fixada · ":"")+(d.title||"Sem título")),el("small",{class:"notes-preview"},d.preview||""),el("small",{},new Date(d.updated_at).toLocaleString("pt-PT")));b.setAttribute("aria-current",String(d.id===doc?.id));const other=items.querySelector("[data-list-group=other]");if(d.pinned&&other)items.insertBefore(b,other);else items.append(b);}
   if(rows.length===50)items.append(button("Mais notas",run(async()=>{pageOffset+=50;await loadList(false);}),"notes-more"));
   listingStatus.textContent=rows.length?"Notas encontradas":pageOffset?"Sem mais resultados.":"Nenhuma nota encontrada.";
  }catch(e){if(alive&&gen===seq)listingStatus.textContent=errorMessage(e);}
 }
 async function preferences(){await rpc("preferences",{p_view:viewMode.value,p_sort:sort.value});if(alive)await loadList(true);}
 async function close(){if(await leave())destroy();}
 function destroy(){if(!alive)return;void persistDraft();journal?.close();phrase.value="";recoveryItems.replaceChildren();alive=false;clearInterval(reminderTimer);planning.destroy();seq++;selectionSeq++;clearTimeout(timer);clearTimeout(searchTimer);window.removeEventListener("pagehide",pageHide);window.removeEventListener("beforeunload",beforeUnload);window.removeEventListener("online",online);window.removeEventListener("offline",offline);document.removeEventListener("visibilitychange",visibility);clearDoc();search.value="";items.replaceChildren();folders.replaceChildren();tags.replaceChildren();orgForm.replaceChildren();if(dialog.open)dialog.close();dialog.remove();stylesheet.remove();onClosed();}
 async function refreshCapacity(){try{const data=await rpc("my_capacity");if(alive)myCapacity.textContent=capacityText(data);}catch{if(alive)myCapacity.textContent="Capacidade indisponível.";}}
 function pageHide(e){void persistDraft();if(e.persisted)destroy();}
 function beforeUnload(e){if(dirty||saving||attachmentPanel.hasPending()){e.preventDefault();e.returnValue="";}}
 function online(){if(dirty)void save();else if(opened)void loadList(true);}
 function offline(){if(dirty){void persistDraft();show("Sem ligação. Alterações por guardar.","error");}}
 function visibility(){if(!document.hidden&&opened&&alive){void loadList(true);if(doc?.revision&&!dirty&&!saving&&!conflict&&!busy){const id=doc.id,gen=selectionSeq;void rpc("read",{p_id:id}).then(d=>{if(alive&&gen===selectionSeq&&!dirty&&!saving&&!busy&&d.revision!==doc?.revision){const p=dialog.dataset.page;renderDoc(d);showPage(p);}}).catch(fail);}}}
 title.addEventListener("input",mark);
 body.addEventListener("dragover",event=>{if(!Array.from(event.dataTransfer?.types||[]).includes("Files"))return;event.preventDefault();});
 body.addEventListener("drop",event=>{const files=event.dataTransfer?.files;if(!files?.length)return;const dropped=Array.from(files);event.preventDefault();if(!doc||doc.archived_at||doc.deleted_at||conflict||busy)return;if(dropped.length===1&&(imageTypes.has(dropped[0].type)||/\.(png|jpe?g|gif|webp)$/i.test(dropped[0].name))){void insertImageFile(dropped[0],rich.insertionIndex(event.target));return;}const targetId=doc.id;void (async()=>{if(!(await save())||doc?.id!==targetId||!doc?.revision){show("Escreva um título ou texto antes de adicionar um anexo.","error");return;}attachmentsDisclosure.open=true;attachmentsDisclosure.scrollIntoView({block:"nearest"});if(dropped.length!==1){show("Adicione um ficheiro de cada vez.","error");return;}await attachmentPanel.uploadFile(dropped[0]);})();});
 search.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadList(true),250);});
 sort.addEventListener("change",run(preferences));viewMode.addEventListener("change",run(preferences));
 dialog.addEventListener("cancel",e=>{if(e.target!==dialog)return;e.preventDefault();const openMenu=actions.querySelector("details[open]");if(openMenu){openMenu.open=false;return;}if(frame.classList.contains("notes-focus")){frame.classList.remove("notes-focus");focusButton.setAttribute("aria-pressed","false");return;}void run(close)();});
 dialog.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"&&doc){e.preventDefault();void save();}});
 window.addEventListener("pagehide",pageHide);window.addEventListener("beforeunload",beforeUnload);window.addEventListener("online",online);window.addEventListener("offline",offline);document.addEventListener("visibilitychange",visibility);
 const moreNav=disclosure("Mais opções","notes-disclosure notes-secondary-nav"),moreItems=el("div",{class:"notes-stack"});moreNav.append(moreItems);
 for(const [v,label] of [["active","Todas as notas"],["quick","Notas rápidas"],["pinned","Fixadas"],["favorites","Favoritos"],["templates","Modelos"],["archive","Arquivo"],["trash","Lixeira"]]){const b=button(label,run(()=>setView(v)));b.dataset.view=v;(["templates","archive","trash"].includes(v)?moreItems:navItems).append(b);}
 navItems.append(remindersButton,moreNav);
 const navToggle=button("Biblioteca",()=>{frame.classList.toggle("notes-nav-collapsed");navToggle.setAttribute("aria-expanded",String(!frame.classList.contains("notes-nav-collapsed")));},"notes-desktop-toggle");navToggle.setAttribute("aria-expanded","true");
 const listToggle=button("Lista de notas",()=>{frame.classList.toggle("notes-list-collapsed");listToggle.setAttribute("aria-expanded",String(!frame.classList.contains("notes-list-collapsed")));},"notes-desktop-toggle");listToggle.setAttribute("aria-expanded","true");
 const focusButton=button("Concentração",()=>{if(!doc)return;showPage("editor");focusButton.setAttribute("aria-pressed",String(frame.classList.toggle("notes-focus")));});focusButton.setAttribute("aria-pressed","false");
 for(const [toggle,symbol] of [[navToggle,"☰"],[listToggle,"▤"]]){const label=toggle.textContent;toggle.setAttribute("aria-label",label);toggle.title=label;toggle.textContent=symbol;}
 append(header,navToggle,listToggle,el("h2",{id:"tla-notes-heading"},"Minhas notas"),focusButton,button("Fechar",run(close)));
 const tagDisclosure=disclosure("Etiquetas","notes-disclosure");tagDisclosure.append(button("+ Etiqueta",()=>editOrganization("tag")),tags);
 const settings=disclosure("Definições","notes-disclosure notes-settings");settings.append(myCapacity,button("Atualizar capacidade",run(refreshCapacity)),button("Exportar todas as notas (ZIP)",run(async()=>{exportStatus.textContent="";try{await exportAll(client,rpc,()=>alive,t=>{if(alive)exportStatus.textContent=t;});}catch{if(alive)exportStatus.textContent="Não foi possível exportar. Verifique a sessão, capacidade e ligação; nenhuma exportação parcial foi gerada.";}})),exportStatus,recoverySettings);
 append(nav,button("+ Nova nota",run(newNote),"notes-primary notes-create-in-library"),el("h3",{},"Biblioteca"),navItems,el("h3",{},"Meus cadernos"),button("+ Caderno ou secção",()=>editOrganization("folder")),folders,tagDisclosure,orgForm,settings);
 append(list,append(el("div",{class:"notes-list-header"}),button("Organização",()=>showPage("nav"),"notes-mobile"),listHeading,button("+ Nova nota",run(newNote),"notes-primary notes-create-in-list")),search,append(el("div",{class:"notes-tools notes-list-controls"}),compactSelect(sort,"Ordenação"),compactSelect(viewMode,"Vista")),recoveryHint,listingStatus,items,planning.element);
 append(form,actions,title,body,imageInput,status,attachmentsDisclosure,history);form.hidden=true;
 append(editor,button("Voltar às notas",()=>showPage("list"),"notes-mobile"),empty,form);
 append(grid,nav,list,editor);append(frame,header,grid);dialog.append(frame);document.body.append(dialog);
 async function open(initialView="active"){if(!alive||opened)return;opened=true;view=initialView==="reminders"?"reminders":"active";dialog.showModal();showPage("list");if(view==="reminders"){search.hidden=items.hidden=listingStatus.hidden=sort.closest(".notes-list-controls").hidden=true;listHeading.textContent="Lembretes";}activeNav();try{const prefs=await rpc("preferences");if(!alive)return;sort.value=prefs.sort_mode;viewMode.value=prefs.view_mode;await Promise.all([loadOrganization(),loadList(true),planning.count(),refreshCapacity(),initRecovery()]);if(alive)reminderTimer=setInterval(()=>{if(!document.hidden)void planning.count();},60000);}catch(e){if(alive)listingStatus.textContent=errorMessage(e);}}
 return Object.freeze({open,destroy,showReminders:run(()=>setView("reminders")),hasUnsaved:()=>dirty||!!saving||attachmentPanel.hasPending()});
}
