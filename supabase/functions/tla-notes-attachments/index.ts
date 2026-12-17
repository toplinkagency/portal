import {createClient} from "npm:@supabase/supabase-js@2.95.0";
import {caller,operationalStatus} from "../_shared/admin-session.ts";
import {identifyFile} from "./file-validation.mjs";
const site="https://toplinkagency.github.io";
const headers={"Access-Control-Allow-Origin":site,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-tla-attachment-id, x-tla-attachment-action, x-tla-export-ticket","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...headers,"Content-Type":"application/json"}});
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
async function readBounded(req:Request,size:number):Promise<Uint8Array>{
 if(!Number.isSafeInteger(size)||size<1||size>15728640||!req.body)throw Error("size");
 const length=req.headers.get("content-length");if(length!==null&&Number(length)!==size)throw Error("size");
 const reader=req.body.getReader(),bytes=new Uint8Array(size);let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size)throw Error("size");bytes.set(value,offset);offset+=value.length;}if(offset!==size)throw Error("size");return bytes;}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Método inválido."},405);
 if(req.headers.get("origin")&&req.headers.get("origin")!==site)return reply({error:"Origem inválida."},403);
 const authorization=req.headers.get("authorization")||"",id=req.headers.get("x-tla-attachment-id")||"",action=req.headers.get("x-tla-attachment-action")||"";
 if(!/^Bearer [^\s]+$/i.test(authorization))return reply({error:"Sessão obrigatória."},401);
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!["upload","download","discard","export-download"].includes(action))return reply({error:"Pedido inválido."},400);
 try{
  const db=caller(authorization);
  const operational=await operationalStatus(req,"notes",action==="upload"||action==="discard");
  if(operational!==200)return reply({error:"Anexos temporariamente indisponíveis.",code:"TLA_MAINTENANCE"},operational);
  const exportMode=action==="export-download",ticket=req.headers.get("x-tla-export-ticket")||"";
  if(exportMode&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticket))return reply({error:"Pedido inválido."},400);
  const access=()=>exportMode?db.rpc("tla_notes_export_attachment",{p_ticket:ticket,p_id:id}):db.rpc("tla_notes_attachment_access",{p_id:id});
  const {data:record,error}=await access();
  if(error||!record)return reply({error:"Anexo indisponível."},403);
  const service=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,options),bucket=service.storage.from("tla-notes-private");
  if(action==="download"||exportMode){
   if(record.status!=="ready"||(!exportMode&&record.removed_at))return reply({error:"Anexo indisponível."},409);
   const result=await bucket.download(record.object_path);
   if(result.error||!result.data||result.data.size!==record.bytes)return reply({error:"Anexo indisponível."},503);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await result.data.arrayBuffer())),v=>v.toString(16).padStart(2,"0")).join("");
   if(hash!==record.sha256)return reply({error:"Não foi possível verificar a integridade do anexo."},503);
   if(await operationalStatus(req,"notes",false)!==200)return reply({error:"Anexos temporariamente indisponíveis.",code:"TLA_MAINTENANCE"},503);
   const fresh=await access();
   if(fresh.error||fresh.data?.status!=="ready"||(!exportMode&&fresh.data?.removed_at))return reply({error:"Anexo indisponível."},403);
   return new Response(result.data,{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment"}});
  }
  let bytes:Uint8Array|undefined,hash:string|null=null;
  if(action==="upload"){
   if(!["pending","failed"].includes(record.status))return reply({error:"Anexo indisponível."},409);
   try{bytes=await readBounded(req,record.bytes);if(!identifyFile(bytes,record.mime))return reply({error:"Formato ou conteúdo do ficheiro inválido."},422);
    hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
   }catch{return reply({error:"Tamanho ou conteúdo do ficheiro inválido."},422);}
  }
  // Recheck the caller after reading bytes; the service role must never authorize the request itself.
  const current=await db.rpc("tla_notes_attachment_access",{p_id:id});
  if(current.error||!current.data)return reply({error:"Anexo indisponível."},403);
  if(await operationalStatus(req,"notes",true)!==200)return reply({error:"Anexos temporariamente indisponíveis.",code:"TLA_MAINTENANCE"},503);
  const token=crypto.randomUUID(),args={p_owner:record.owner_id,p_id:id,p_token:token};
  const claim=await service.rpc("tla_notes_attachment_claim",{...args,p_action:action});
  if(claim.error||!claim.data)return reply({error:"Operação indisponível."},409);
  const finish=(p_result:string,p_sha256:string|null=null)=>service.rpc("tla_notes_attachment_finish",{...args,p_result,p_sha256});
  try{
   if(action==="discard"){
    const removed=await bucket.remove([claim.data.object_path]);if(removed.error)throw Error("storage");
    const result=await finish("discarded");if(result.error)throw Error("state");return reply(result.data);
   }
   // A previous failed upload may have left an object. Remove it only within this exclusive claim.
   if(record.status==="failed"){const removed=await bucket.remove([claim.data.object_path]);if(removed.error)throw Error("storage");}
   const stored=await bucket.upload(claim.data.object_path,bytes!,{contentType:"application/octet-stream",upsert:false,cacheControl:"0"});
   if(stored.error)throw Error("storage");
   const result=await finish("ready",hash);if(result.error)throw Error("state");return reply(result.data);
  }catch{await finish("failed");return reply({error:"Não foi possível concluir. Pode tentar novamente ou descartar a reserva."},503);}
 }catch{return reply({error:"Serviço temporariamente indisponível."},503);}
});
