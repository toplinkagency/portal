import {createClient} from "npm:@supabase/supabase-js@2.95.0";

export function caller(authorization: string) {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: {headers: {Authorization: authorization}},
    auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}
  });
}

export async function sessionStatus(request: Request, onboarding = false): Promise<number> {
  const {data, error} = await caller(request.headers.get("authorization") || "").rpc("tla_session_allowed", {p_onboarding: onboarding});
  if (error) return error.code === "PT401" || error.code === "42501" ? 403 : 503;
  return data === true ? 200 : 403;
}

// Explicit gate for Edge operations that do not pass through the business Data API.
// Existing session and role checks in the caller remain mandatory.
export async function operationalStatus(request: Request, module: "admin_access" | "notes" | "financeiro", write: boolean): Promise<number> {
  const {data,error}=await caller(request.headers.get("authorization") || "").rpc("tla_operational_module_status",{p_module:module});
  if(error)return error.code==="PT401"||error.code==="42501"?403:503;
  if(!data||!["online","notice","read_only","maintenance","emergency"].includes(data.mode))return 503;
  if(data.mode==="maintenance"||data.mode==="emergency"||(write&&data.mode==="read_only"))return 503;
  return 200;
}
