/* Structured note editor: no HTML injection, plain-text clipboard, bounded block grammar. */
const clone=v=>JSON.parse(JSON.stringify(v));
const para=(text="")=>({type:"paragraph",...(text?{content:[{type:"text",text}]}:{})});
const make=(type)=>{
 if(type==="paragraph")return para();
 if(/^heading[123]$/.test(type))return {type:"heading",attrs:{level:Number(type.at(-1))},content:[]};
 if(type==="section")return {type,attrs:{title:"Novo subtópico"},content:[para()]};
 if(type==="taskList")return {type,content:[{type:"taskItem",attrs:{id:crypto.randomUUID(),checked:false},content:[para()]}]};
 if(type==="bulletList"||type==="orderedList")return {type,content:[{type:"listItem",content:[para()]}]};
 if(type==="blockquote")return {type,content:[para()]};
 if(type==="table")return {type,content:[0,1].map((_,r)=>({type:"tableRow",content:[0,1].map(()=>({type:r?"tableCell":"tableHeader",content:[para()]}))}))};
 throw Error("Unsupported block");
};
export function noteText(node){
 if(!node||typeof node!=="object")return "";
 if(node.type==="text")return node.text||"";
 if(node.type==="hardBreak")return "\n";
 if(node.type==="image")return node.attrs?.alt||"Imagem";
 return [node.type==="section"?node.attrs?.title||"":"",...(node.content||[]).map(noteText)].filter(Boolean).join(["paragraph","heading"].includes(node.type)?"":"\n");
}
export function imageRefs(node){if(!node||typeof node!=="object")return [];return node.type==="image"?[node.attrs?.attachmentId].filter(Boolean):(node.content||[]).flatMap(imageRefs);}
export function imagePlaceholders(node){if(!node||typeof node!=="object")return node;if(node.type==="image")return para("[Imagem: "+(node.attrs?.alt||"imagem")+"]");return {...node,...(Array.isArray(node.content)?{content:node.content.map(imagePlaceholders)}:{})};}
const imageTypes=new Set(["image/png","image/jpeg","image/gif","image/webp"]);
const imageId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const markTypes=new Set(["bold","italic","underline","strike","code","color","highlight","link"]);
function safeLink(value){try{const u=new URL(value);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password&&value.length<=2048&&!/[\s<>]/.test(value)?u.href:null;}catch{return null;}}
function validMark(m){if(!m||!markTypes.has(m.type))return null;if(["color","highlight"].includes(m.type))return /^#[0-9a-f]{6}$/i.test(m.attrs?.color||"")?{type:m.type,attrs:{color:m.attrs.color}}:null;if(m.type==="link"){const href=safeLink(m.attrs?.href);return href?{type:"link",attrs:{href}}:null;}return {type:m.type};}
function wrapMark(m){const tags={bold:"strong",italic:"em",underline:"u",strike:"s",code:"code",link:"span"};const e=document.createElement(tags[m.type]||"span");e.dataset.mark=m.type;if(m.type==="color"){e.dataset.color=m.attrs.color;e.style.color=m.attrs.color;}if(m.type==="highlight"){e.dataset.color=m.attrs.color;e.style.backgroundColor=m.attrs.color;e.style.color="#141126";}if(m.type==="link"){e.dataset.href=m.attrs.href;e.className="notes-inline-link";e.title=m.attrs.href;}return e;}
function renderInline(root,content){for(const node of content||[]){if(node.type==="hardBreak"){root.append(document.createElement("br"));continue;}if(node.type!=="text")continue;let n=document.createTextNode(node.text||"");for(const mark of (node.marks||[]).map(validMark).filter(Boolean)){const w=wrapMark(mark);w.append(n);n=w;}root.append(n);}if(content?.at(-1)?.type==="hardBreak"){const caret=document.createElement("br");caret.dataset.notesCaret="";root.append(caret);}}
function readInline(root){
 const out=[];const add=(text,marks)=>{if(!text)return;const last=out.at(-1);if(last?.type==="text"&&JSON.stringify(last.marks||[])===JSON.stringify(marks))last.text+=text;else out.push({type:"text",text,...(marks.length?{marks}: {})});};
 const br=()=>{out.push({type:"hardBreak"});};
 function walk(n,marks){
  if(n.nodeType===Node.TEXT_NODE){add(n.nodeValue,marks);return;}
  if(n.nodeType!==Node.ELEMENT_NODE)return;
  if(n.tagName==="BR"){if(!n.hasAttribute("data-notes-caret"))br();return;}
  const inferred={B:"bold",STRONG:"bold",I:"italic",EM:"italic",U:"underline",S:"strike",STRIKE:"strike",CODE:"code"}[n.tagName];
  const type=n.dataset.mark||inferred;
  const m=validMark({type,attrs:{color:n.dataset.color,href:n.dataset.href}});
  const next=m?[...marks.filter(x=>x.type!==m.type),m]:marks;
  const line=["DIV","P"].includes(n.tagName)&&n!==root;
  if(line&&out.length&&out.at(-1).type!=="hardBreak")br();
  for(const child of n.childNodes)walk(child,next);
 }
 for(const child of root.childNodes)walk(child,[]);
 if(out.length===1&&out[0].type==="hardBreak"&&root.childNodes.length===1&&root.firstChild?.nodeName==="BR")return [];
 return out;
}
export function createNotesEditor(onChange,onAttachment=()=>{},onImage=()=>{},onImageFile=()=>{}){
 const el=(tag,attrs={},text)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==="class")n.className=v;else n.setAttribute(k,String(v));}if(text!==undefined)n.textContent=text;return n;};
 const root=el("div",{class:"notes-rich"}),toolbar=el("div",{class:"notes-rich-tools",role:"group","aria-label":"Formatação da nota"}),blocks=el("div",{class:"notes-blocks"}),counter=el("p",{class:"notes-status","aria-live":"off"}),notice=el("p",{class:"notes-status",role:"status"});
 let model={type:"doc",content:[]},disabled=false,active=null,savedRange=null,undo=[],redo=[],last="",editableCount=0,fields=new Map(),slashState=null;
 const floating=el("div",{class:"notes-floating-toolbar",role:"group","aria-label":"Formatação contextual",hidden:""});
 const slashMenu=el("div",{class:"notes-slash-menu",role:"group","aria-label":"Comandos rápidos",hidden:""});
 const closeSlash=()=>{slashState=null;slashMenu.hidden=true;slashMenu.replaceChildren();};
 let imageCatalog=new Map(),imageCache=new Map(),imagePending=new Map(),imageReader=null,imageEpoch=0,imageReady=false,observer=null;
 function clearImages(){
  imageEpoch++;observer?.disconnect();observer=null;for(const url of imageCache.values())URL.revokeObjectURL(url);
  imageCatalog.clear();imageCache.clear();imagePending.clear();imageReader=null;imageReady=false;
  for(const fig of blocks.querySelectorAll(".notes-inline-image")){const img=fig.querySelector("img");img.removeAttribute("src");img.hidden=true;}
 }
 function renderImage(node){
  const fig=el("figure",{class:"notes-inline-image","data-attachment-ref":node.attrs?.attachmentId||""});
  const img=el("img",{alt:node.attrs?.alt||"Imagem privada",loading:"lazy",decoding:"async",hidden:""});
  const msg=el("p",{class:"notes-status"},"A carregar imagem…");
  const caption=el("figcaption",{},node.attrs?.alt||"Imagem privada");
  const retry=el("button",{type:"button","data-readonly-action":"","aria-label":"Carregar imagem",hidden:""},"Carregar imagem");retry.addEventListener("click",()=>void loadFigure(fig));
  const expand=el("button",{type:"button","data-readonly-action":"","aria-label":"Ampliar imagem","aria-pressed":"false",hidden:""},"Ampliar");expand.addEventListener("click",()=>{const expanded=fig.classList.toggle("notes-image-expanded");expand.setAttribute("aria-pressed",String(expanded));expand.textContent=expanded?"Reduzir":"Ampliar";});
  img.addEventListener("error",()=>{img.hidden=true;msg.hidden=false;msg.textContent="Não foi possível apresentar esta imagem.";retry.hidden=false;expand.hidden=true;});
  fig.append(img,msg,caption,retry,expand);return fig;
 }
 function paintFigure(fig,url){
  if(!fig.isConnected||!blocks.contains(fig))return;
  const img=fig.querySelector("img"),msg=fig.querySelector(".notes-status"),retry=fig.querySelector('[aria-label="Carregar imagem"]'),expand=fig.querySelector('[aria-label="Ampliar imagem"]');
  if(url){if(img.getAttribute("src")!==url)img.src=url;img.hidden=false;msg.hidden=true;retry.hidden=true;expand.hidden=false;}
  else{img.removeAttribute("src");img.hidden=true;msg.hidden=false;msg.textContent=imageReady?"Imagem indisponível. Consulte os anexos.":"A carregar imagem…";retry.hidden=!imageReady||!imageCatalog.has(fig.dataset.attachmentRef);expand.hidden=true;}
 }
 async function loadFigure(fig){
  if(!fig.isConnected||!blocks.contains(fig))return;const ref=fig.dataset.attachmentRef,item=imageCatalog.get(ref),epoch=imageEpoch;
  if(!item||!imageReader){paintFigure(fig,null);return;}
  if(imageCache.has(item.id)){paintFigure(fig,imageCache.get(item.id));return;}
  let pending=imagePending.get(item.id);
  if(!pending){
   pending=(async()=>{try{const blob=await imageReader(ref);if(epoch!==imageEpoch||imageCatalog.get(ref)?.id!==item.id||!(blob instanceof Blob)||blob.size!==Number(item.bytes))return null;
    const url=URL.createObjectURL(new Blob([blob],{type:item.mime}));imageCache.set(item.id,url);return url;
   }catch{return null;}finally{if(epoch===imageEpoch)imagePending.delete(item.id);}})();
   imagePending.set(item.id,pending);
  }
  const url=await pending;if(epoch!==imageEpoch||imageCatalog.get(ref)?.id!==item.id)return;
  paintFigure(fig,url);
  if(!url&&fig.isConnected&&blocks.contains(fig)){fig.querySelector(".notes-status").textContent="Não foi possível carregar a imagem.";fig.querySelector('[aria-label="Carregar imagem"]').hidden=false;}
 }
 function scheduleImages(){
  observer?.disconnect();observer=null;const figs=[...blocks.querySelectorAll(".notes-inline-image")];
  for(const fig of figs){const item=imageCatalog.get(fig.dataset.attachmentRef);paintFigure(fig,item?imageCache.get(item.id):null);}
  if(!imageReader||!figs.length)return;
  if("IntersectionObserver" in window){
   observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer?.unobserve(entry.target);void loadFigure(entry.target);}},{rootMargin:"160px"});
   for(const fig of figs)if(imageCatalog.has(fig.dataset.attachmentRef))observer.observe(fig);
  }else for(const fig of figs)if(imageCatalog.has(fig.dataset.attachmentRef))void loadFigure(fig);
 }
 function setImageSource(items,reader,ready=true){
  const next=new Map();for(const item of items||[]){const ref=item.source_attachment_id||item.id;if(imageId.test(ref||"")&&imageTypes.has(item.mime)&&item.status==="ready"&&!item.removed_at&&!item.cleanup_pending&&!next.has(ref))next.set(ref,item);}
  const keep=new Set([...next.values()].map(item=>item.id));for(const [id,url] of imageCache)if(!keep.has(id)){URL.revokeObjectURL(url);imageCache.delete(id);}
  imageCatalog=next;imageReader=reader;imageReady=ready;scheduleImages();
 }
 function insertionIndex(target=active){let block=target?.closest?.(".notes-block");while(block&&block.parentElement!==blocks)block=block.parentElement?.closest(".notes-block");const index=block?[...blocks.children].indexOf(block):-1;return index>=0?index+1:model.content.length;}
 function insertImage(ref,alt,index=insertionIndex()){
  if(disabled||!imageId.test(ref||"")||model.content.length>=1999)return false;
  const at=Math.max(0,Math.min(model.content.length,Number.isInteger(index)?index:model.content.length));
  model.content.splice(at,0,{type:"image",attrs:{attachmentId:ref,alt:String(alt||"Imagem privada").slice(0,180)}});
  if(at===model.content.length-1)model.content.push(para());update();return true;
 }
 function positionNear(element,rect,above=false){element.hidden=false;const width=element.offsetWidth,height=element.offsetHeight;const bounds=root.getBoundingClientRect();const toolbarBottom=toolbar.getBoundingClientRect().bottom;const left=Math.max(bounds.left+4,Math.min(rect.left,Math.min(window.innerWidth,bounds.right)-width-4));let top=above?rect.top-height-8:rect.bottom+8;if(top<Math.max(4,toolbarBottom))top=rect.bottom+8;if(top+height>window.innerHeight-4)top=Math.max(toolbarBottom+2,rect.top-height-8);element.style.left=left+"px";element.style.top=top+"px";}
 const snapshot=()=>JSON.stringify(model);
 function remember(){const now=snapshot();if(now===last)return;undo.push(last);if(undo.length>60)undo.shift();last=now;redo=[];updateCounter();onChange();}
 function updateCounter(){const text=noteText(model).trim();blocks.classList.toggle("notes-empty-document",model.content.length===1&&model.content[0]?.type==="paragraph"&&!model.content[0].content?.length);const count=text?text.split(/\s+/).length:0;counter.textContent=count+(count===1?" palavra":" palavras")+" · "+text.length+(text.length===1?" carácter":" caracteres");undoButton.disabled=disabled||!undo.length;redoButton.disabled=disabled||!redo.length;}
 function button(label,fn,attrs={}){const b=el("button",{type:"button",...attrs},label);b.addEventListener("mousedown",e=>{if(b.closest(".notes-rich-tools,.notes-floating-toolbar,.notes-slash-menu"))e.preventDefault();});b.addEventListener("click",()=>{if(!disabled)fn();});return b;}
 function update(){remember();render();}
 function focusNode(node,end=false){function first(n){return fields.get(n)||(n.content||[]).map(first).find(Boolean);}const field=first(node);if(!field)return;field.focus({preventScroll:true});field.scrollIntoView({block:"nearest",inline:"nearest"});const range=document.createRange();range.selectNodeContents(field);range.collapse(!end);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);capture();}
 function topLevelNode(){return [...fields].find(([,field])=>field===active)?.[0];}
 function capture(){const s=window.getSelection();floating.hidden=true;if(s?.rangeCount&&active?.isConnected){const r=s.getRangeAt(0);if(active.contains(r.commonAncestorContainer)){savedRange=r.cloneRange();if(!disabled&&!r.collapsed&&!slashState&&r.toString()&&window.matchMedia("(min-width:901px)").matches)positionNear(floating,r.getBoundingClientRect(),true);}}}
 function updateSlash(node,field){const text=field.textContent||"";if(node.type!=="paragraph"||!model.content.includes(node)||!/^\/[\p{L}\p{N}-]*$/u.test(text)){closeSlash();return;}
  const fold=value=>value.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"");const q=fold(text.slice(1));const options=[...types.map(([type,label])=>({type,label})),{type:"image",label:"Imagem"},{type:"attachment",label:"Ficheiro / anexo"}].filter(x=>fold(x.label+" "+x.type).includes(q));
  if(!options.length){closeSlash();return;}slashState={node,field,options,index:0};floating.hidden=true;slashMenu.replaceChildren();for(const [i,opt] of options.entries()){const b=button(opt.label,()=>chooseSlash(i));b.dataset.command=opt.type;slashMenu.append(b);}updateSlashHighlight();const selection=window.getSelection();const caret=selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():null;positionNear(slashMenu,caret&&(caret.width||caret.height)?caret:field.getBoundingClientRect());
 }
 function updateSlashHighlight(){[...slashMenu.children].forEach((b,i)=>b.setAttribute("aria-current",String(i===slashState?.index)));}
 function chooseSlash(index){if(!slashState)return;const {node,options}=slashState;const opt=options[index];if(!opt)return;const at=model.content.indexOf(node);closeSlash();if(at<0)return;if(opt.type==="attachment"||opt.type==="image"){node.content=[];update();focusNode(node);if(opt.type==="image")onImage(at);else void onAttachment();return;}const next=make(opt.type);model.content.splice(at,1,next);update();focusNode(next);}
 function slashKey(event,field){if(!slashState||slashState.field!==field)return false;if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closeSlash();return true;}if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();slashState.index=(slashState.index+(event.key==="ArrowDown"?1:-1)+slashState.options.length)%slashState.options.length;updateSlashHighlight();slashMenu.children[slashState.index]?.scrollIntoView({block:"nearest"});return true;}if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();chooseSlash(slashState.index);return true;}return false;}
 function insertPlain(field,text){const sel=window.getSelection();if(!sel?.rangeCount)return;const range=sel.getRangeAt(0);if(!field.contains(range.commonAncestorContainer))return;range.deleteContents();const n=document.createTextNode(text);range.insertNode(n);range.setStartAfter(n);range.collapse(true);sel.removeAllRanges();sel.addRange(range);field.dispatchEvent(new Event("input",{bubbles:true}));}
 function applyMark(mark){
  const field=active;if(!field?.isConnected||!savedRange||savedRange.collapsed||!field.contains(savedRange.commonAncestorContainer)){notice.textContent="Selecione texto para aplicar a formatação.";return;}
  const r=savedRange.cloneRange();const text=r.toString();if(!text)return;
  const fragment=r.extractContents();let result;
  if(mark){result=wrapMark(mark);result.append(fragment);}else result=document.createTextNode(text);
  r.insertNode(result);r.selectNodeContents(result);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);field.focus({preventScroll:true});savedRange=r.cloneRange();field.dispatchEvent(new Event("input",{bubbles:true}));notice.textContent="";
 }
 function inline(node){
  const field=el("div",{class:"notes-inline notes-inline-"+node.type,role:"textbox","aria-multiline":"true","aria-label":editableCount++===0?"Conteúdo da nota":"Bloco de texto "+editableCount,contenteditable:String(!disabled),tabindex:disabled?"-1":"0",spellcheck:"true",enterkeyhint:"enter"});
  if(node.type==="heading")field.dataset.level=node.attrs.level;
  renderInline(field,node.content);fields.set(node,field);
  function handleEditingKey(event){
   if(disabled||event.isComposing)return;
   if(slashKey(event,field))return;
   const index=model.content.indexOf(node);
   const sel=window.getSelection();if(!sel?.rangeCount)return;const range=sel.getRangeAt(0);if(!field.contains(range.commonAncestorContainer))return;
   if(index<0){if(event.key!=="Enter"||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return;const container=model.content.find(n=>["taskList","bulletList","orderedList"].includes(n.type)&&n.content.some(item=>item.content[0]===node));if(!container)return;const itemIndex=container.content.findIndex(item=>item.content[0]===node);const item=container.content[itemIndex];if(item.content.length!==1)return;event.preventDefault();range.deleteContents();const tail=range.cloneRange();tail.setEnd(field,field.childNodes.length);const holder=document.createElement("div");holder.append(tail.extractContents());node.content=readInline(field);const next=para();next.content=readInline(holder);const nextItem=container.type==="taskList"?{type:"taskItem",attrs:{id:crypto.randomUUID(),checked:false},content:[next]}:{type:"listItem",content:[next]};container.content.splice(itemIndex+1,0,nextItem);update();focusNode(next);return;}
   if(event.key==="Enter"&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();range.deleteContents();const br=document.createElement("br");range.insertNode(br);range.setStartAfter(br);range.collapse(true);if(!br.nextSibling){const caret=document.createElement("br");caret.dataset.notesCaret="";br.after(caret);}sel.removeAllRanges();sel.addRange(range);field.dispatchEvent(new Event("input",{bubbles:true}));return;}
   if(event.key==="Enter"&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
    event.preventDefault();range.deleteContents();const tail=range.cloneRange();tail.setEnd(field,field.childNodes.length);const holder=document.createElement("div");holder.append(tail.extractContents());
    node.content=readInline(field);const next=para();next.content=readInline(holder);model.content.splice(index+1,0,next);
    // Keep the focused editable and IME intact for ordinary top-level writing. Only the new paragraph is mounted.
    const host=field.closest(".notes-block");if(host?.parentElement===blocks&&node.type==="paragraph"){for(const caret of field.querySelectorAll("[data-notes-caret]"))caret.remove();if(node.content?.at(-1)?.type==="hardBreak"){const caret=document.createElement("br");caret.dataset.notesCaret="";field.append(caret);}const block=el("div",{class:"notes-block","data-type":"paragraph"});block.append(inline(next));host.after(block);relabelFields();remember();focusNode(next);return;}
    update();focusNode(next);return;
   }
   if(event.key==="Backspace"&&range.collapsed&&index>0){
    const prefix=range.cloneRange();prefix.setStart(field,0);if(prefix.toString()!==""||prefix.cloneContents().querySelector("br"))return;
    const previous=model.content[index-1];if(!["paragraph","heading"].includes(previous.type))return;
    event.preventDefault();const target=fields.get(previous);if(!target)return;const oldCount=target.childNodes.length;previous.content=[...(previous.content||[]),...(node.content||[])];model.content.splice(index,1);
    if(node.type==="paragraph"&&previous.type==="paragraph"){for(const placeholder of target.querySelectorAll("[data-notes-caret]"))placeholder.remove();const boundary=target.childNodes.length;renderInline(target,node.content);field.closest(".notes-block")?.remove();fields.delete(node);relabelFields();remember();target.focus({preventScroll:true});const cursor=document.createRange();cursor.setStart(target,Math.min(boundary,target.childNodes.length));cursor.collapse(true);sel.removeAllRanges();sel.addRange(cursor);capture();return;}
    update();const restored=fields.get(previous);if(!restored)return;restored.focus({preventScroll:true});const cursor=document.createRange();cursor.setStart(restored,Math.min(oldCount,restored.childNodes.length));cursor.collapse(true);sel.removeAllRanges();sel.addRange(cursor);capture();
   }
  }
  field.addEventListener("keydown",handleEditingKey);
  // Android IMEs may emit beforeinput without a matching keydown. A prevented keydown
  // suppresses its default beforeinput; this handler covers the native IME-only path.
  field.addEventListener("beforeinput",event=>{if(!event.cancelable||event.isComposing||disabled)return;const key=({insertParagraph:"Enter",deleteContentBackward:"Backspace"})[event.inputType];if(!key)return;handleEditingKey({key,isComposing:false,shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,preventDefault:()=>event.preventDefault(),stopPropagation:()=>event.stopPropagation()});});
  field.addEventListener("focus",()=>{active=field;capture();});
  for(const type of ["keyup","mouseup","select","touchend"])field.addEventListener(type,capture);
  field.addEventListener("input",()=>{if(disabled)return;node.content=readInline(field);remember();updateSlash(node,field);capture();});
  field.addEventListener("paste",e=>{e.preventDefault();if(disabled)return;const file=[...(e.clipboardData?.files||[])].find(f=>imageTypes.has(f.type));if(file){void onImageFile(file,insertionIndex(field));return;}insertPlain(field,e.clipboardData?.getData("text/plain")||"");});
  field.addEventListener("drop",e=>e.preventDefault());
  return field;
 }
 function choice(label,opts){const s=el("select",{"aria-label":label});for(const [v,t] of opts)s.append(el("option",{value:v},t));return s;}
 const types=[["paragraph","Parágrafo"],["heading1","Título 1"],["heading2","Título 2"],["heading3","Título 3"],["section","Subtópico expansível"],["taskList","Checklist"],["bulletList","Lista com marcadores"],["orderedList","Lista numerada"],["table","Tabela"],["blockquote","Citação"]];
 function addControls(parent,depth){
  const bar=el("div",{class:"notes-block-tools"}),select=choice("Tipo de bloco",types.filter(([v])=>v!=="section"||depth<5));
  bar.append(select,button("Adicionar bloco",()=>{parent.push(make(select.value));update();}));return bar;
 }
 function reorder(parent,i,delta){const j=i+delta;if(j<0||j>=parent.length)return;[parent[i],parent[j]]=[parent[j],parent[i]];update();}
 function renderList(node,depth){
  const box=el("div",{class:"notes-list-block"});const tasks=node.type==="taskList";
  const list=el(node.type==="orderedList"?"ol":"ul",{class:tasks?"notes-task-list":""});
  const progress=el("p",{class:"notes-status"});const setProgress=()=>{const done=node.content.filter(n=>n.attrs?.checked).length;progress.textContent=done+" de "+node.content.length+" concluídas · "+Math.round(done/node.content.length*100)+"%";};
  if(tasks){setProgress();box.append(progress);}
  for(const [i,item] of node.content.entries()){
   const li=el("li",{class:"notes-list-item"});
   if(tasks){const check=el("input",{type:"checkbox","aria-label":"Concluir tarefa "+(i+1)});check.checked=item.attrs.checked;check.addEventListener("change",()=>{if(disabled)return;item.attrs.checked=check.checked;setProgress();remember();});li.append(check);}
   const content=el("div",{class:"notes-stack"});for(const child of item.content){if(child.type==="paragraph")content.append(inline(child));else content.append(renderList(child,depth+1));}li.append(content);
   if(!tasks&&depth<4)li.append(button("Sublista",()=>{item.content.push({type:node.type,content:[{type:"listItem",content:[para()]}]});update();}));
   if(node.content.length>1)li.append(button("Remover item",()=>{node.content.splice(i,1);update();}));list.append(li);
  }
  box.append(list,button(tasks?"Adicionar tarefa":"Adicionar item",()=>{node.content.push(tasks?{type:"taskItem",attrs:{id:crypto.randomUUID(),checked:false},content:[para()]}:{type:"listItem",content:[para()]});update();}));return box;
 }
 function renderTable(node){
  const box=el("div",{class:"notes-table-block"}),scroll=el("div",{class:"notes-table-scroll"}),table=el("table"),tbody=el("tbody");
  for(const row of node.content){const tr=el("tr");for(const cell of row.content){const td=el(cell.type==="tableHeader"?"th":"td");for(const p of cell.content)td.append(inline(p));tr.append(td);}tbody.append(tr);}
  table.append(tbody);scroll.append(table);box.append(scroll);
  const columns=node.content[0].content.length,bar=el("div",{class:"notes-block-tools"});
  if(node.content.length<100)bar.append(button("+ Linha",()=>{node.content.push({type:"tableRow",content:Array.from({length:columns},()=>({type:"tableCell",content:[para()]}))});update();}));
  if(columns<20)bar.append(button("+ Coluna",()=>{for(const r of node.content)r.content.push({type:r.content[0].type,content:[para()]});update();}));
  if(node.content.length>1)bar.append(button("Remover última linha",()=>{if(confirm("Remover a última linha?")){node.content.pop();update();}}));
  if(columns>1)bar.append(button("Remover última coluna",()=>{if(confirm("Remover a última coluna?")){for(const r of node.content)r.content.pop();update();}}));
  box.append(bar);return box;
 }
 function relabelFields(){const ordered=[...blocks.querySelectorAll(".notes-inline")];editableCount=ordered.length;ordered.forEach((f,i)=>f.setAttribute("aria-label",i===0?"Conteúdo da nota":"Bloco de texto "+(i+1)));}
 function renderBlocks(parent,host,depth){
  for(const [i,node] of parent.entries()){
   const block=el("div",{class:"notes-block","data-type":node.type}),controls=el("div",{class:"notes-block-tools"});
   if(node.type==="paragraph"||node.type==="heading")block.append(inline(node));
   else if(node.type==="section"){
    const details=el("details",{open:""}),summary=el("summary",{},node.attrs.title||"Subtópico"),inner=el("div",{class:"notes-section"});
    const input=el("input",{"aria-label":"Título do subtópico",maxlength:"200",value:node.attrs.title});input.addEventListener("input",()=>{node.attrs.title=input.value;summary.textContent=input.value||"Subtópico";remember();});
    inner.append(input);renderBlocks(node.content,inner,depth+1);details.append(summary,inner);block.append(details);
   }else if(["bulletList","orderedList","taskList"].includes(node.type))block.append(renderList(node,0));
   else if(node.type==="table")block.append(renderTable(node));
   else if(node.type==="image")block.append(renderImage(node));
   else if(node.type==="blockquote"){const quote=el("blockquote");for(const p of node.content)quote.append(inline(p));block.append(quote);}
   else{block.append(el("p",{},"Bloco não suportado. Conteúdo preservado."));}
   if(node.type==="paragraph"){host.append(block);continue;}
   if(i>0)controls.append(button("Subir",()=>reorder(parent,i,-1),{"aria-label":"Subir bloco "+(i+1)}));
   if(i<parent.length-1)controls.append(button("Descer",()=>reorder(parent,i,1),{"aria-label":"Descer bloco "+(i+1)}));
   controls.append(button("Remover bloco",()=>{if(confirm("Remover este bloco?")){parent.splice(i,1);update();}},{"aria-label":"Remover bloco "+(i+1)}));const menu=el("details",{class:"notes-block-disclosure"});menu.append(el("summary",{"aria-label":"Opções do bloco "+(i+1)},"⋯"),controls);block.append(menu);host.append(block);
  }
  if(depth>0)host.append(addControls(parent,depth));
 }
 function applyDisabled(){if(disabled){closeSlash();floating.hidden=true;}for(const f of root.querySelectorAll("input,select,button"))if(!f.hasAttribute("data-readonly-action"))f.disabled=disabled;for(const f of root.querySelectorAll("[contenteditable]")){f.contentEditable=String(!disabled);f.tabIndex=disabled?-1:0;}updateCounter();}
 function render(){closeSlash();floating.hidden=true;active=null;savedRange=null;editableCount=0;fields=new Map();blocks.replaceChildren();if(!model.content.length)model.content.push(para());renderBlocks(model.content,blocks,0);relabelFields();applyDisabled();scheduleImages();}
 function setContent(content){model=clone(content||{type:"doc",content:[]});undo=[];redo=[];notice.textContent="";render();last=snapshot();}
 function moveHistory(from,to){if(!from.length)return;to.push(snapshot());model=JSON.parse(from.pop());render();last=snapshot();onChange();}
 function iconButton(label,symbol,fn){return button(symbol,fn,{"aria-label":label,title:label,class:"notes-compact-tool"});}
 const undoButton=iconButton("Desfazer","↶",()=>moveHistory(undo,redo)),redoButton=iconButton("Refazer","↷",()=>moveHistory(redo,undo));
 toolbar.append(undoButton,redoButton);
 for(const [label,type,symbol] of [["Negrito","bold","B"],["Itálico","italic","I"],["Sublinhado","underline","U"]])toolbar.append(iconButton(label,symbol,()=>applyMark({type})));
 const insert=el("details",{class:"notes-format-more"}),insertSummary=el("summary",{"aria-label":"Inserir conteúdo",title:"Inserir conteúdo"},"+"),insertMenu=el("div",{class:"notes-format-menu"});
 const insertBlock=type=>{const current=topLevelNode(),index=model.content.indexOf(current),next=make(type);if(index>=0&&current.type==="paragraph"&&!current.content?.length)model.content.splice(index,1,next);else model.content.splice(index<0?model.content.length:index+1,0,next);insert.open=false;update();focusNode(next);};
 for(const [type,label] of types)insertMenu.append(button(label,()=>insertBlock(type)));insertMenu.append(button("Imagem",()=>{insert.open=false;onImage(insertionIndex());}),button("Ficheiro / anexo",()=>{insert.open=false;void onAttachment();}));
 insert.append(insertSummary,insertMenu);toolbar.append(insert);
 const more=el("details",{class:"notes-format-more"}),moreMenu=el("div",{class:"notes-format-menu"});more.append(el("summary",{"aria-label":"Mais formatação",title:"Mais formatação"},"⋯"),moreMenu);toolbar.append(more);
 moreMenu.append(button("Riscado",()=>applyMark({type:"strike"})),button("Código",()=>applyMark({type:"code"})));
 const palette=el("div",{class:"notes-palette",role:"group","aria-label":"Cor do texto"});for(const [color,label] of [["#f0c767","Dourado"],["#70efb0","Verde"],["#ff9aaf","Rosa"],["#9ec5ff","Azul"],["#faf8ff","Branco"]]){const swatch=button("",()=>{more.open=false;applyMark({type:"color",attrs:{color}});},{"aria-label":"Cor: "+label,title:label,class:"notes-swatch"});swatch.style.setProperty("--swatch",color);palette.append(swatch);}moreMenu.append(el("span",{class:"notes-palette-label"},"Cor do texto"),palette);
 moreMenu.addEventListener("click",event=>{if(event.target.closest("button")&&!event.target.closest(".notes-menu-head"))more.open=false;});
 moreMenu.append(button("Realçar",()=>applyMark({type:"highlight",attrs:{color:"#f0c767"}})),button("Hiperligação",()=>{const value=prompt("Endereço HTTPS ou HTTP");if(value===null)return;const href=safeLink(value);if(!href){notice.textContent="Endereço inválido.";return;}applyMark({type:"link",attrs:{href}});}),button("Limpar formatação",()=>applyMark(null)));
 root.addEventListener("keydown",event=>{if(disabled||event.isComposing||!(event.ctrlKey||event.metaKey))return;const key=event.key.toLowerCase();if(["b","i","u"].includes(key)){event.preventDefault();capture();applyMark({type:{b:"bold",i:"italic",u:"underline"}[key]});}else if(key==="z"){event.preventDefault();moveHistory(event.shiftKey?redo:undo,event.shiftKey?undo:redo);}});
 for(const [label,type,symbol] of [["Negrito","bold","B"],["Itálico","italic","I"],["Sublinhado","underline","U"],["Riscado","strike","S"]])floating.append(iconButton("Formatação contextual: "+label,symbol,()=>applyMark({type})));
 floating.append(iconButton("Formatação contextual: Limpar","×",()=>applyMark(null)));
 root.addEventListener("focusout",event=>{if(event.relatedTarget&&!root.contains(event.relatedTarget)){floating.hidden=true;closeSlash();}});
 root.addEventListener("keydown",event=>{if(event.key==="Escape"&&!floating.hidden){event.preventDefault();event.stopPropagation();floating.hidden=true;}});
 root.append(toolbar,notice,blocks,counter,floating,slashMenu);
 setContent({type:"doc",content:[]});
 return Object.freeze({element:root,getContent:()=>clone(model),snapshot,setContent,setImageSource,clearImages,insertImage,insertionIndex,setDisabled:v=>{disabled=!!v;applyDisabled();},clear:()=>setContent({type:"doc",content:[]})});
}
