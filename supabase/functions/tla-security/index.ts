import {createClient} from "npm:@supabase/supabase-js@2.95.0";
import {caller} from "../_shared/admin-session.ts";
import {organizerHistory} from "./organizer-history.mjs";
import {published} from "./published.ts";

const site = "https://toplinkagency.github.io";
const headers = {"Access-Control-Allow-Origin":site,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"private, no-store","Vary":"Origin"};
const reply = (value:unknown,status=200) => new Response(JSON.stringify(value),{status,headers});
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
Deno.serve(async(request:Request)=>{
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(request.method!=="POST")return reply({error:"Método inválido."},405);
  if(request.headers.get("origin") && request.headers.get("origin")!==site)return reply({error:"Origem inválida."},403);
  const authorization=request.headers.get("authorization")||"";
  if(!/^Bearer [^\s]+$/i.test(authorization))return reply({error:"Sessão obrigatória."},401);
  try{
    const db=caller(authorization);
    const raw=await request.text();if(raw.length>2048)return reply({error:"Pedido demasiado grande."},413);
    const body=JSON.parse(raw);
    if(body.action==="history" || body.action==="organizer-history"){
      const {data,error}=await db.rpc("tla_admin_login_state_v2");
      const profile=data?.length===1?data[0]:null;
      if(error||!profile?.is_active||profile.account_status!=="active"||profile.must_change_password)return reply({error:"Acesso indisponível."},403);
      if(body.action==="history"){
        if(profile.role!=="super_admin")return reply({error:"Acesso reservado ao Super Admin."},403);
        return reply(await published());
      }
      if(!["organizer","super_admin"].includes(profile.role))return reply({error:"Acesso indisponível."},403);
      return reply(organizerHistory(await published()));
    }
    if(body.action!=="verify" || typeof body.password!=="string" || !body.password.length || body.password.length>256)return reply({error:"Pedido inválido."},400);
    const {data:attempt,error}=await db.rpc("tla_security_begin",{p_operation:body.operation,p_target:body.target});
    if(error||!attempt)return reply({error:"Operação indisponível para esta sessão."},403);
    if(attempt.limited)return reply({error:"Demasiadas tentativas. Tente novamente dentro de 15 minutos."},429);
    const token=authorization.slice(7);
    const {data:{user}}=await db.auth.getUser(token);
    if(!user?.email || user.id!==attempt.owner)return reply({error:"Sessão inválida."},403);
    const url=Deno.env.get("SUPABASE_URL")!;
    const temp=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,options);
    const {data:verified,error:failed}=await temp.auth.signInWithPassword({email:user.email,password:body.password});
    const admin=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,options);
    if(failed||!verified.session){
      await admin.rpc("tla_security_verification_failed",{p_owner:user.id,p_session:attempt.session});
      return reply({error:"Não foi possível confirmar a palavra-passe."},403);
    }
    const {error:cleanup}=await temp.auth.signOut({scope:"local"});
    if(cleanup||verified.user.id!==user.id)return reply({error:"Não foi possível concluir a verificação."},503);
    const proof=await admin.rpc("tla_security_issue",{p_owner:user.id,p_session:attempt.session,p_operation:body.operation,p_target:body.target});
    if(proof.error)return reply({error:"Confirmação indisponível."},503);
    return reply({proof:proof.data});
  }catch{return reply({error:"Serviço temporariamente indisponível."},503);}
});
