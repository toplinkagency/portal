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
