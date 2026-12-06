"use strict";
// Non-destructive smoke test for the ACTIVE Supabase Edge Function.
// Sends no real Poppo ID, no successful CAPTCHA, and reads no participant data.
const assert=require("node:assert/strict");
const endpoint="https://zuhozwndujsnnxkrcopk.supabase.co/functions/v1/tla-lookup-registration";
const ORIGIN="https://toplinkagency.github.io";
async function request(method,body,origin){
 const response=await fetch(endpoint,{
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
}
(async()=>{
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
})().catch(error=>{console.error(error);process.exitCode=1;});
