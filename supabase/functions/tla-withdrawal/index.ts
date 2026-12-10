import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { ORIGIN, UUID, POPPO, cors, reply, getSecret, requestJSON, hmac, verifyCaptcha } from "../_shared/public-request.ts";

Deno.serve(async request => {
  const origin=request.headers.get("origin");
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors(origin)});
  if(request.method!=="POST")return reply({code:"METHOD_NOT_ALLOWED"},405,origin);
  if(origin!==ORIGIN)return reply({code:"FORBIDDEN"},403,origin);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))
    return reply({code:"INVALID_INPUT"},415,origin);
  let body: Record<string,unknown>;
  try {
    const parsed=await requestJSON(request);
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("INVALID_BODY");
    body=parsed as Record<string,unknown>;
  }catch{return reply({code:"INVALID_INPUT"},400,origin);}
  const eventId=body.event_id, poppoId=body.poppo_id, reason=body.reason, token=body.turnstile_token;
  if(typeof eventId!=="string"||!UUID.test(eventId)||
     typeof poppoId!=="string"||!POPPO.test(poppoId.trim())||
     typeof reason!=="string"||[...reason.trim()].length<5||[...reason.trim()].length>300||
     body.confirmed!==true||typeof token!=="string"||token.length<1||token.length>2048)
    return reply({code:"INVALID_INPUT"},400,origin);
  const challenge=await verifyCaptcha(token,"tla_withdrawal");
  if(challenge==="invalid")return reply({code:"CHALLENGE_FAILED"},403,origin);
  if(challenge!=="valid")return reply({code:"TEMPORARY_FAILURE"},503,origin);
  try{
    const base=Deno.env.get("SUPABASE_URL"), secret=getSecret();
    if(!base||!secret)throw new Error("BACKEND_UNAVAILABLE");
    const client=createClient(base,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const id=eventId.toLowerCase(), poppo=poppoId.trim();
    const visitor=request.headers.get("cf-connecting-ip")||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||
      request.headers.get("x-real-ip")||"unidentified";
    const [visitorDigest,poppoDigest]=await Promise.all([
      hmac("withdrawal-visitor:"+visitor),hmac("withdrawal-poppo:"+id+":"+poppo)
    ]);
    const {data:allowed,error:limitError}=await client.rpc("tla_v576_check_rate_limit",{
      p_event_id:id,p_visitor_digest:visitorDigest,p_poppo_digest:poppoDigest
    });
    if(limitError){console.error("WITHDRAWAL_RATE_FAILURE",limitError.code);return reply({code:"TEMPORARY_FAILURE"},503,origin);}
    if(allowed!==true)return reply({code:"RATE_LIMITED"},429,origin,600);
    const {data:submission,error}=await client.rpc("tla_v576_submit_withdrawal",{
      p_event_id:id,p_poppo_id:poppo,p_reason:reason.trim(),p_confirmed:true
    });
    if(error){console.error("WITHDRAWAL_DB_FAILURE",error.code);return reply({code:"TEMPORARY_FAILURE"},503,origin);}
    // The deadline is public event metadata; no participant identity is disclosed.
    if(submission==="DEADLINE_EXPIRED")return reply({code:"DEADLINE_EXPIRED"},409,origin);
    if(submission!=="RECEIVED")return reply({code:"TEMPORARY_FAILURE"},503,origin);
    // The response is deliberately identical for absent, duplicate, ineligible
    // and newly created requests. Do not expose a request or registration ID.
    return reply({code:"RECEIVED"},200,origin);
  }catch(error){
    console.error("WITHDRAWAL_UNEXPECTED_FAILURE",error instanceof Error?error.name:"unknown");
    return reply({code:"TEMPORARY_FAILURE"},503,origin);
  }
});
