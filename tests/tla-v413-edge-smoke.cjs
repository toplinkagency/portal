"use strict";
// Non-destructive smoke test for the ACTIVE Supabase Edge Function.
// Sends no real Poppo ID, no successful CAPTCHA, and reads no participant data.
const assert=require("node:assert/strict");
const endpoint="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/tla-lookup-registration";
const ORIGIN="https://toplinkagency.github.io";
const transientCodes=new Set(["ETIMEDOUT","ECONNRESET","EAI_AGAIN","UND_ERR_CONNECT_TIMEOUT","UND_ERR_HEADERS_TIMEOUT","UND_ERR_BODY_TIMEOUT","UND_ERR_SOCKET"]);
function isTransientTransport(error){
 return error?.name==="TimeoutError"||transientCodes.has(error?.cause?.code)||transientCodes.has(error?.code);
}
// Retry only a known transport failure, never an HTTP response or assertion.
// The POST bodies are deliberately invalid and cannot perform a lookup/write.
async function request(method,body,origin,{fetcher=fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 for(let attempt=1;attempt<=2;attempt++){
   try{
     const response=await fetcher(endpoint,{
       method,
       headers:{
         ...(origin?{Origin:origin}:{}),
         ...(body?{"Content-Type":"application/json"}:{}),
       },
       body:body?JSON.stringify(body):undefined,
       signal:AbortSignal.timeout(12000),
     });
     const text=await response.text();
     return {response,text};
   }catch(error){
     if(attempt===2||!isTransientTransport(error))throw error;
     console.warn("Edge smoke "+method+": transient transport failure; retry 2/2");
     await sleep(2000);
   }
 }
}
async function main(){
 const options=await request("OPTIONS",null,ORIGIN);
 assert.equal(options.response.status,204,"CORS preflight");
 assert.equal(options.response.headers.get("access-control-allow-origin"),ORIGIN);
 const invalid=await request("POST",{event_id:"bad",poppo_id:"0001",turnstile_token:"invalid"},ORIGIN);
 assert.equal(invalid.response.status,400,"Malformed event ID must be rejected before DB access");
 assert.equal(JSON.parse(invalid.text).code,"INVALID_INPUT");
 const denied=await request("POST",{event_id:"bad",poppo_id:"0001",turnstile_token:"invalid"},"https://attacker.example");
 assert.equal(denied.response.status,403,"Untrusted origin must be blocked");
 assert.equal(denied.response.headers.get("access-control-allow-origin"),null);
 const wrongMethod=await request("GET",null,ORIGIN);
 assert.equal(wrongMethod.response.status,405);
 for(const result of [invalid,denied,wrongMethod]){
   assert.doesNotMatch(result.text,/"(?:participant_name|payment_status|poppo_id|audit_logs)"/);
   assert.match(result.response.headers.get("cache-control")||"",/no-store/);
 }
 console.log("V4.13 Edge public runtime/CORS/validation smoke PASS");
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={request,isTransientTransport};
