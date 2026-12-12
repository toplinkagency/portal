/* Optional, owner-scoped encrypted recovery. No plaintext or key is persisted. */
const PREFIX="tla-notes-recovery-v1:";
const TTL=7*24*60*60*1000,MAX_RECORDS=8,MAX_BYTES=1048576,ROUNDS=600000;
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function b64(bytes){let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
function bytes(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
function validatePayload(p){return p&&uuid.test(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>=0&&typeof p.title==="string"&&p.title.length<=500&&p.content?.type==="doc"&&Array.isArray(p.content.content)&&(p.notebook_id===null||uuid.test(p.notebook_id));}
async function derive(phrase,salt){const material=await crypto.subtle.importKey("raw",enc.encode(phrase),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:ROUNDS,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);}
export function createDraftJournal(owner,storage=localStorage){
 if(!uuid.test(owner)||!crypto.subtle)throw Error("Recovery unavailable");
 const prefix=PREFIX+owner.toLowerCase()+":";
 let key=null,salt=null,queue=Promise.resolve(),closed=false;
 const full=slot=>{if(!uuid.test(slot))throw Error("Invalid recovery slot");return prefix+slot;};
 function records(){
  const found=[];const keys=Array.from({length:storage.length},(_,i)=>storage.key(i)).filter(k=>k?.startsWith(prefix));
  for(const name of keys){
   const slot=name.slice(prefix.length);if(!uuid.test(slot))continue;
   try{const raw=storage.getItem(name);if(!raw||raw.length>MAX_BYTES*2)continue;const r=JSON.parse(raw);
    if(r?.v!==1||!Number.isSafeInteger(r.at)||r.at>Date.now()+60000||typeof r.salt!=="string"||typeof r.iv!=="string"||typeof r.data!=="string")continue;
    if(Date.now()-r.at>TTL){storage.removeItem(name);continue;}
    if(bytes(r.salt).length!==16||bytes(r.iv).length!==12)continue;
    found.push({slot,v:r.v,at:r.at,salt:r.salt,iv:r.iv,data:r.data});
   }catch{/* Corrupt records are not overwritten or exposed. */}
  }
  return found.sort((a,b)=>b.at-a.at);
 }
 const aad=(slot,at)=>enc.encode(prefix+slot+":"+at+":1");
 async function enable(phrase){
  if(closed||typeof phrase!=="string"||phrase.length<12||phrase.length>256)throw Error("Use uma frase com 12 a 256 caracteres.");
  const existing=records(),recovered=[],keys=new Map();
  for(const r of existing){
   try{let k=keys.get(r.salt);if(!k){k=await derive(phrase,bytes(r.salt));keys.set(r.salt,k);}
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(r.iv),additionalData:aad(r.slot,r.at)},k,bytes(r.data));
    const payload=JSON.parse(dec.decode(plain));if(validatePayload(payload))recovered.push({slot:r.slot,at:r.at,payload});
   }catch{/* Incorrect phrase, tampered or incompatible record: never expose it. */}
  }
  if(existing.length&&!recovered.length)throw Error("Não foi possível desbloquear os rascunhos. Confirme a frase de recuperação.");
  const nextSalt=crypto.getRandomValues(new Uint8Array(16)),nextKey=await derive(phrase,nextSalt);
  if(closed)throw Error("Recovery closed");key=nextKey;salt=nextSalt;return recovered;
 }
 function enqueue(work){const result=queue.then(work);queue=result.catch(()=>{});return result;}
 function write(slot,payload){
  if(closed||!key||!validatePayload(payload))return Promise.resolve(false);
  const name=full(slot),k=key,s=salt,plain=enc.encode(JSON.stringify(payload));if(plain.length>MAX_BYTES){plain.fill(0);return Promise.resolve(false);}
  return enqueue(async()=>{try{
   if(!storage.getItem(name)&&records().length>=MAX_RECORDS)return false;
   const at=Date.now(),iv=crypto.getRandomValues(new Uint8Array(12));
   const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(slot,at)},k,plain);
   storage.setItem(name,JSON.stringify({v:1,at,salt:b64(s),iv:b64(iv),data:b64(new Uint8Array(cipher))}));return true;
  }catch{return false;}finally{plain.fill(0);}});
 }
 function remove(slot){if(!slot)return Promise.resolve();const name=full(slot);return enqueue(()=>{try{storage.removeItem(name);}catch{/* Saved server copy remains authoritative. */}});}
 function close(){closed=true;key=null;salt=null;}
 return Object.freeze({count:()=>records().length,enable,write,remove,close,enabled:()=>!closed&&!!key,flush:()=>queue});
}
