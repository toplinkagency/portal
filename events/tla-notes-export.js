/* Private local export: no remote converters, HTML injection, or persistent browser cache. */
const enc=new TextEncoder();
const escape=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeUrl=s=>{try{const u=new URL(s);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}};
const mdEscape=s=>String(s??"").replace(/[\\`*_{}\[\]<>#|!~]/g,"\\$&");
const inlineImageMime=new Set(["image/png","image/jpeg","image/gif","image/webp"]);
const inlineImageData=/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
function html(n,images=null){
 const body=()=> (n.content||[]).map(child=>html(child,images)).join("");
 switch(n.type){
 case "doc":return body();
 case "text":{let t=escape(n.text);for(const m of n.marks||[]){const tag={bold:"strong",italic:"em",underline:"u",strike:"s",code:"code"}[m.type];if(tag)t="<"+tag+">"+t+"</"+tag+">";else if(m.type==="link"){const href=safeUrl(m.attrs?.href);if(href)t='<a href="'+escape(href)+'" rel="noopener noreferrer">'+t+'</a>';}else if(["color","highlight"].includes(m.type)&&/^#[0-9a-f]{6}$/i.test(m.attrs?.color||""))t='<span style="'+(m.type==="color"?"color":"background-color")+':'+m.attrs.color+'">'+t+'</span>';}return t;}
 case "hardBreak":return "<br>";
 case "image":{const alt=escape(n.attrs?.alt||"Imagem privada"),src=images?.get(n.attrs?.attachmentId);return typeof src==="string"&&inlineImageData.test(src)?'<figure><img src="'+src+'" alt="'+alt+'"><figcaption>'+alt+'</figcaption></figure>':"<p>[Imagem: "+alt+"]</p>";}
 case "heading":{const l=[1,2,3].includes(n.attrs?.level)?n.attrs.level:2;return "<h"+l+">"+body()+"</h"+l+">";}
 case "section":return "<section><h2>"+escape(n.attrs?.title)+"</h2>"+body()+"</section>";
 case "taskList":return '<ul class="tasks">'+body()+"</ul>";
 case "taskItem":return "<li>"+(n.attrs?.checked?"☑ ":"☐ ")+body()+"</li>";
 default:{const tag={paragraph:"p",bulletList:"ul",orderedList:"ol",listItem:"li",blockquote:"blockquote",table:"table",tableRow:"tr",tableCell:"td",tableHeader:"th"}[n.type];if(!tag)throw Error("Unknown note block");return "<"+tag+">"+body()+"</"+tag+">";}
 }
}
function markdown(n,depth=0,images=null){
 const body=sep=>(n.content||[]).map(c=>markdown(c,depth,images)).join(sep);
 switch(n.type){
 case "doc":return body("\n\n");
 case "text":{let t=mdEscape(n.text);for(const m of n.marks||[]){if(m.type==="bold")t="**"+t+"**";if(m.type==="italic")t="*"+t+"*";if(m.type==="strike")t="~~"+t+"~~";if(m.type==="code")t="`"+String(n.text).replace(/`/g,"\\`")+"`";if(m.type==="link"){const u=safeUrl(m.attrs?.href);if(u)t="["+t+"]("+u.replace(/[()]/g,c=>encodeURIComponent(c))+")";}}return t;}
 case "hardBreak":return "  \n";
 case "image":{const href=images?.get(n.attrs?.attachmentId);return href?"!["+mdEscape(n.attrs?.alt||"Imagem")+"]("+href+")":mdEscape("[Imagem: "+(n.attrs?.alt||"imagem")+"]");}
 case "heading":return "#".repeat([1,2,3].includes(n.attrs?.level)?n.attrs.level:2)+" "+body("");
 case "paragraph":return body("");
 case "section":return "## "+mdEscape(n.attrs?.title)+"\n\n"+body("\n\n");
 case "bulletList":case "orderedList":return (n.content||[]).map((c,i)=>"  ".repeat(depth)+(n.type==="orderedList"?(i+1)+". ":"- ")+markdown(c,depth+1,images)).join("\n");
 case "taskList":return body("\n");
 case "taskItem":return "- ["+(n.attrs?.checked?"x":" ")+"] "+body(" ");
 case "listItem":return (n.content||[]).map((c,i)=>(i?"\n":"")+markdown(c,depth,images)).join("");
 case "blockquote":return body("\n").split("\n").map(x=>"> "+x).join("\n");
 case "table":{const rows=(n.content||[]).map(r=>(r.content||[]).map(c=>markdown(c,0,images).replace(/\n/g," ")));if(!rows.length)return "";const line=r=>"| "+r.join(" | ")+" |";return [line(rows[0]),line(rows[0].map(()=> "---")),...rows.slice(1).map(line)].join("\n");}
 case "tableCell":case "tableHeader":return body(" ");
 default:throw Error("Unknown note block");
 }
}
function plain(n){
 if(n.type==="text")return String(n.text||"");
 if(n.type==="hardBreak")return "\n";
 if(n.type==="image")return "[Imagem: "+(n.attrs?.alt||"imagem")+"]";
 const inline=["paragraph","heading"].includes(n.type);
 const s=(n.content||[]).map(plain).join(inline?"":n.type==="tableRow"?"\t":"\n");
 return n.type==="section"?String(n.attrs?.title||"")+"\n"+s:n.type==="taskItem"?(n.attrs?.checked?"[x] ":"[ ] ")+s:s;
}
const css="body{font:16px/1.6 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#18181b;background:#fff;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:.4rem}section{margin:1rem 0}pre,code{white-space:pre-wrap}p{white-space:pre-wrap}figure{margin:1rem 0;break-inside:avoid}figure img{display:block;max-width:100%;max-height:650px;object-fit:contain}figcaption{font-size:.875em;color:#52525b}.tasks{list-style:none;padding-left:1rem}@media print{body{margin:0;padding:0}a{color:inherit}h1,h2,h3{break-after:avoid}tr{break-inside:avoid}}";
export function serializeNote(d,format,images=null){
 const title=d.title||"Sem título";
 if(format==="txt")return title+"\n\n"+plain(d.content)+"\n";
 if(format==="md")return "# "+mdEscape(title)+"\n\n"+markdown(d.content,0,images)+"\n";
 if(format==="html")return '<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>'+escape(title)+'</title><style>'+css+'</style></head><body><h1>'+escape(title)+'</h1>'+html(d.content,images)+'</body></html>';
 throw Error("Unsupported format");
}
export function safeName(s){const n=String(s||"Sem título").normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,"_").replace(/^[. ]+|[. ]+$/g,"").slice(0,80);return !n||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(n)?"nota_"+n:n;}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function createZip(entries){
 // ZIP STORE, UTF-8 filenames, CRC32, no Zip64. Bounds keep memory predictable and prevent offset overflow.
 if(entries.length>60000)throw Error("Archive entry limit");
 const chunks=[],central=[],names=new Set();let offset=0,centralSize=0;
 for(const {name,data} of entries){
  if(typeof name!=="string"||name.startsWith("/")||name.includes("\\")||name.split("/").some(x=>!x||x===".."||x===".")||names.has(name))throw Error("Unsafe archive path");
  names.add(name);const path=enc.encode(name),bytes=typeof data==="string"?enc.encode(data):data;
  if(!(bytes instanceof Uint8Array)||path.length>65535||offset+bytes.length>167772160)throw Error("Archive limit");
  const sum=crc32(bytes),h=new Uint8Array(30+path.length),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);v.setUint32(14,sum,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,path.length,true);h.set(path,30);
  const c=new Uint8Array(46+path.length),w=new DataView(c.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,0x21,true);w.setUint32(16,sum,true);w.setUint32(20,bytes.length,true);w.setUint32(24,bytes.length,true);w.setUint16(28,path.length,true);w.setUint32(42,offset,true);c.set(path,46);
  chunks.push(h,bytes);central.push(c);offset+=h.length+bytes.length;centralSize+=c.length;
 }
 const e=new Uint8Array(22),v=new DataView(e.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
 return new Blob([...chunks,...central,e],{type:"application/zip"});
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
// Standalone HTML/PDF embeds authenticated image bytes only; no external URLs or browser storage.
const individualImageLimit=32*1024*1024;
function exportError(code){return Object.assign(new Error(code),{code});}
function references(n,out=new Set()){
 if(n?.type==="image"){const id=n.attrs?.attachmentId;if(typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))out.add(id);else throw exportError("NOTES_EXPORT_IMAGE");}
 for(const child of n?.content||[])references(child,out);return out;
}
export async function collectExportImages(document,readImage,active=()=>true){
 const images=new Map();let total=0;
 for(const id of references(document.content)){
  if(!active())throw exportError("NOTES_EXPORT_CANCELLED");
  if(typeof readImage!=="function")throw exportError("NOTES_EXPORT_IMAGE");
  let blob;try{blob=await readImage(id);}catch{throw exportError("NOTES_EXPORT_IMAGE");}
  if(!active())throw exportError("NOTES_EXPORT_CANCELLED");
  if(!(blob instanceof Blob)||!inlineImageMime.has(blob.type)||!blob.size||blob.size>15728640)throw exportError("NOTES_EXPORT_IMAGE");
  total+=blob.size;if(total>individualImageLimit)throw exportError("NOTES_EXPORT_LIMIT");
  const bytes=new Uint8Array(await blob.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  if(!active())throw exportError("NOTES_EXPORT_CANCELLED");
  images.set(id,"data:"+blob.type+";base64,"+btoa(binary));
 }
 return images;
}
export async function exportOne(d,format,{readImage,active=()=>true}={}){
 const images=["html","pdf"].includes(format)?await collectExportImages(d,readImage,active):null;
 if(!active())throw exportError("NOTES_EXPORT_CANCELLED");
 if(format==="pdf"){
  // Local inert document; printing remains a browser-controlled user operation.
  const blob=new Blob([serializeNote(d,"html",images)],{type:"text/html;charset=utf-8"}),url=URL.createObjectURL(blob);
  const frame=document.createElement("iframe");frame.hidden=false;frame.style.cssText="position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0";frame.title="Pré-visualização para impressão";
  return new Promise((resolve,reject)=>{
   let timeout;const clean=()=>{clearTimeout(timeout);frame.remove();URL.revokeObjectURL(url);};
   timeout=setTimeout(()=>{clean();reject(exportError("NOTES_EXPORT_IMAGE"));},30000);
   frame.addEventListener("load",()=>{
    if(!active()){clean();reject(exportError("NOTES_EXPORT_CANCELLED"));return;}
    const embedded=[...frame.contentDocument.querySelectorAll("img")];
    if(embedded.some(img=>!img.complete||!img.naturalWidth)){clean();reject(exportError("NOTES_EXPORT_IMAGE"));return;}
    try{frame.contentWindow.focus();frame.contentWindow.print();clearTimeout(timeout);timeout=setTimeout(clean,60000);resolve();}catch{clean();reject(exportError("NOTES_EXPORT_IMAGE"));}
   },{once:true});
   frame.src=url;document.body.append(frame);
  });
 }
 const type={txt:"text/plain",md:"text/markdown",html:"text/html"}[format];if(!type)throw Error("Unsupported format");download(new Blob([serializeNote(d,format,images)],{type:type+";charset=utf-8"}),safeName(d.title)+"."+format);
}
export async function exportAll(client,rpc,active,report){
 if(!window.TLASecurity?.proof)throw Error("Sessão indisponível");
 const {data,error}=await client.auth.getUser();if(error||!data?.user?.id)throw Error("Sessão inválida");
 const proof=await window.TLASecurity.proof("notes_export",data.user.id,"Confirmar exportação de todas as suas notas privadas");
 if(!active())return;
 report("A preparar exportação…");
 const snapshot=await rpc("export",{p_proof:proof}),manifest=snapshot.manifest,ticket=snapshot.ticket;
 try{
  if(!active())return;
  const entries=[],folderById=new Map(manifest.notebooks.map(n=>[n.id,n]));
  const folderPath=id=>{const parts=[],seen=new Set();while(id){if(seen.has(id)||parts.length>=3)throw Error("Invalid notebook hierarchy");seen.add(id);const n=folderById.get(id);if(!n)throw Error("Missing notebook");parts.unshift(safeName(n.name)+"--"+n.id);id=n.parent_id;}return parts.length?"cadernos/"+parts.join("/"):"notas-rapidas";};
  const documentPaths=new Map();
  for(const d of manifest.documents){const base=(d.deleted_at?"lixeira/":d.archived_at?"arquivo/":"")+folderPath(d.notebook_id)+"/"+safeName(d.title)+"--"+d.id;documentPaths.set(d.id,base);}
  const attachments=manifest.attachments.filter(a=>a.status==="ready");
  let done=0;
  for(const a of attachments){
   if(!active())return;report("A verificar anexos: "+done+"/"+attachments.length);
   const result=await client.functions.invoke("tla-notes-attachments",{headers:{"x-tla-attachment-id":a.id,"x-tla-attachment-action":"export-download","x-tla-export-ticket":ticket},body:{}});
   if(result.error||!(result.data instanceof Blob)||result.data.size!==Number(a.bytes))throw Error("Attachment unavailable");
   const bytes=new Uint8Array(await result.data.arrayBuffer()),hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
   if(hash!==a.sha256)throw Error("Attachment integrity");
   const base=documentPaths.get(a.document_id);if(!base)throw Error("Missing document");
   const path=base+(a.removed_at?"/anexos-removidos/":"/anexos/")+a.id+"--"+safeName(a.filename);entries.push({name:path,data:bytes});a.export_path=path;done++;
  }
  for(const d of manifest.documents){
   const base=documentPaths.get(d.id),images=new Map();for(const a of attachments){if(a.document_id!==d.id||a.removed_at||!a.mime?.startsWith("image/")||!a.export_path)continue;const relative=a.export_path.slice(base.length+1);if(!relative.startsWith("anexos/"))continue;images.set(a.source_attachment_id||a.id,relative.split("/").map(part=>encodeURIComponent(part).replace(/[()]/g,ch=>"%"+ch.charCodeAt(0).toString(16))).join("/"));}
   entries.push({name:base+"/nota.md",data:serializeNote(d,"md",images)});
  }
  manifest.export_summary={ready_attachments:attachments.length,not_exported_attachments:manifest.attachments.filter(a=>a.status!=="ready").map(a=>({id:a.id,status:a.status})),note_paths:Object.fromEntries(documentPaths)};
  entries.unshift({name:"manifest.json",data:JSON.stringify(manifest)},{name:"LEIA-ME.txt",data:"Exportação privada TLA. O manifesto contém a estrutura, dados JSON, versões, modelos e lembretes. Os anexos disponíveis foram verificados por SHA-256. Reservas incompletas constam apenas como metadados. O ZIP não é cifrado. Guarde em local seguro.\n"});
  if(!active())return;report("A construir ZIP…");const blob=createZip(entries);if(!active())return;download(blob,"TLA-minhas-notas-"+new Date().toISOString().slice(0,10)+".zip");report("Exportação concluída.");
 }finally{if(active())try{await rpc("export_close",{p_ticket:ticket});}catch{/* Grant expires server-side. */}}
}
