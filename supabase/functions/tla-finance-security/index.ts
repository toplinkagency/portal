import {createClient} from "npm:@supabase/supabase-js@2.95.0";
import {caller} from "../_shared/admin-session.ts";
const site="https://toplinkagency.github.io";
const headers={"Access-Control-Allow-Origin":site,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"private, no-store","Vary":"Origin"};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
Deno.serve(async(request:Request)=>{
 if(request.method==="OPTIONS"){if(request.headers.get("origin")!==site)return reply({error:"Origem inválida."},403);return new Response(null,{status:204,headers})}
 if(request.method!=="POST")return reply({error:"Método inválido."},405);
 const origin=request.headers.get("origin");if(origin&&origin!==site)return reply({error:"Origem inválida."},403);
 const authorization=request.headers.get("authorization")||"";if(!/^Bearer [^\s]+$/i.test(authorization))return reply({error:"Sessão obrigatória."},401);
 try{
  const reader=request.body?.getReader();if(!reader)return reply({error:"Pedido inválido."},400);const decoder=new TextDecoder();let raw="",bytes=0;
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>70000){await reader.cancel();return reply({error:"Pedido demasiado grande."},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
  let body;try{body=JSON.parse(raw)}catch{return reply({error:"Pedido inválido."},400)}
  if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"Pedido inválido."},400);
  if(typeof body.password!=="string"||!body.password.length||body.password.length>256||typeof body.operation!=="string"||typeof body.target!=="string"||!body.values||Array.isArray(body.values)||typeof body.values!=="object")return reply({error:"Pedido inválido."},400);
  const db=caller(authorization);
  const {data:attempt,error}=await db.rpc("tla_finance_confirmation_begin",{p_operation:body.operation,p_target:body.target,p_values:body.values});
  if(error||!attempt)return reply({error:"Operação indisponível."},403);
  if(attempt.limited)return reply({error:"Limite de tentativas. Tente novamente dentro de 15 minutos."},429);
  const {data:{user}}=await db.auth.getUser(authorization.slice(7));
  if(!user?.email||user.id!==attempt.actor)return reply({error:"Sessão inválida."},403);
  const url=Deno.env.get("SUPABASE_URL")!;
  const temp=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,options);
  const {data:verified,error:failed}=await temp.auth.signInWithPassword({email:user.email,password:body.password});
  if(failed||!verified.session)return reply({error:"Palavra-passe incorreta ou verificação indisponível."},403);
  const {error:cleanup}=await temp.auth.signOut({scope:"local"});
  if(cleanup||verified.user.id!==user.id)return reply({error:"Não foi possível concluir a verificação."},503);
  const admin=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,options);
  const proof=await admin.rpc("tla_finance_confirmation_issue",{p_attempt:attempt.attempt,p_actor:user.id});
  if(proof.error||!proof.data)return reply({error:"Confirmação indisponível."},503);
  return reply({proof:proof.data});
 }catch{return reply({error:"Serviço temporariamente indisponível."},503)}
});
