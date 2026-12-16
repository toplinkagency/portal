"use strict";
/* TLA Disaster Recovery: Storage restore is deliberately STAGING-ONLY.
 * Never call this file from browser code or point it at production.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { safeRelative } = require("./archive.cjs");

const PROD = "zuhozwndujsnnxkrcopk";

function guardTarget({ url, ref, approval }) {
  if (!/^[a-z0-9]{20,}$/.test(ref || "") || ref === PROD ||
      approval !== "I_CONFIRM_STAGING_ONLY") {
    throw new Error("Restauro permitido apenas num novo projeto de staging explicitamente autorizado.");
  }
  const parsed = new URL(url || "");
  if (parsed.protocol !== "https:" || parsed.hostname !== ref + ".supabase.co" ||
      parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("URL de staging não corresponde ao projeto de destino.");
  }
  return parsed.origin;
}

async function restoreStorage(root) {
  const base=guardTarget({
    url:process.env.TLA_RESTORE_TARGET_URL,
    ref:process.env.TLA_RESTORE_TARGET_REF,
    approval:process.env.TLA_RESTORE_APPROVAL,
  });
  const secret=process.env.TLA_RESTORE_TARGET_SERVICE_KEY;
  if (!secret || secret.length < 20) throw new Error("Credencial de staging em falta.");
  const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
  if (manifest.format!=="TLA-EVENTS-RECOVERY" || manifest.format_version!==1) {
    throw new Error("Manifesto de backup incompatível.");
  }
  const objectList=manifest.storage_objects;
  if (!Array.isArray(objectList)||!Array.isArray(manifest.storage_buckets)) {
    throw new Error("Metadados de Storage incompletos.");
  }
  async function api(endpoint, options={}) {
    const response=await fetch(base+endpoint,{
      ...options,
      headers:{
        apikey:secret,Authorization:"Bearer "+secret,
        ...(options.headers||{}),
      },
      signal:AbortSignal.timeout(90_000),
    });
    return response;
  }
  const currentResponse=await api("/storage/v1/bucket");
  if (!currentResponse.ok) throw new Error("Sem acesso aos buckets de staging.");
  const currentData=await currentResponse.json();
  const current=Array.isArray(currentData)?currentData:currentData.data;
  if (!Array.isArray(current)) throw new Error("Resposta de buckets inesperada.");
  const existing=new Set(current.map(b=>b.id));
  const notesBucket=manifest.storage_buckets.find(b=>b.id==="tla-notes-private");
  if(notesBucket){if(notesBucket.public!==false)throw Error("Backup notes bucket must be private");const target=current.find(b=>b.id==="tla-notes-private");if(target&&target.public!==false)throw Error("Destination notes bucket must be private");}
  for (const bucket of manifest.storage_buckets) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(bucket.id))throw new Error("ID de bucket inválido.");
    if (existing.has(bucket.id)) continue;
    const response=await api("/storage/v1/bucket",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({
        id:bucket.id,name:bucket.name||bucket.id,public:bucket.public===true,
        file_size_limit:bucket.file_size_limit||null,
        allowed_mime_types:bucket.allowed_mime_types||null,
      }),
    });
    if (!response.ok)throw new Error("Falha ao criar bucket de staging: "+response.status);
  }
  let restored=0;
  let skipped=0;
  for (const obj of objectList) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(obj.bucket) ||
        typeof obj.key!=="string" || !obj.key ||
        !safeRelative(obj.file) || !/^storage\/files\/\d{8}\.bin$/.test(obj.file)) {
      throw new Error("Objeto Storage inválido no manifesto.");
    }
    const filename=path.join(root,obj.file);
    if (!fs.statSync(filename,{throwIfNoEntry:false})?.isFile())throw new Error("Ficheiro em falta.");
    const body=fs.readFileSync(filename);
    const digest=crypto.createHash("sha256").update(body).digest("hex");
    if (digest!==obj.sha256||body.length!==obj.bytes)throw new Error("Integridade de Storage falhou.");
    const url="/storage/v1/object/"+encodeURIComponent(obj.bucket)+"/"+
      obj.key.split("/").map(encodeURIComponent).join("/");
    const found=await api(url);
    if (found.ok){
      const existingBytes=Buffer.from(await found.arrayBuffer());
      if (crypto.createHash("sha256").update(existingBytes).digest("hex")!==digest){
        throw new Error("Objeto diferente já existe no staging: operação interrompida.");
      }
      skipped++;
      continue;
    }
    let missing=found.status===404;
    if(found.status===400){const error=await found.json().catch(()=>null);missing=String(error?.statusCode)==="404"||error?.error==="not_found"||error?.code==="NoSuchKey";}
    if(!missing)throw new Error("Falha ao verificar objeto de recuperação: "+found.status);
    // SQL restore can recreate metadata without the actual bytes. Only allow
    // upsert after a confirmed missing object, on the guarded new target.
    const upload=await api(url,{
      method:"POST",
      headers:{"content-type":typeof obj.content_type==="string"&&/^[\w.+-]+\/[\w.+-]+$/.test(obj.content_type)?obj.content_type:"application/octet-stream","x-upsert":"true"},
      body,
    });
    if (!upload.ok)throw new Error("Upload para staging falhou: "+upload.status);
    const verified=await api(url);
    if(!verified.ok||crypto.createHash("sha256").update(Buffer.from(await verified.arrayBuffer())).digest("hex")!==digest)throw Error("Objeto restaurado não passou a verificação de integridade.");
    restored++;
  }
  console.log("STAGING_STORAGE_RESTORED "+JSON.stringify({restored,skipped,total:objectList.length}));
}
if (require.main===module)restoreStorage(process.argv[2]||"").catch(error=>{
  console.error("STAGING_RESTORE_ERROR: "+error.message);
  process.exitCode=1;
});
module.exports={guardTarget};
