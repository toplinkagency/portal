import { createClient } from "npm:@supabase/supabase-js@2";

// TLA Events V4.13 — public read-only lookup, guarded by managed Turnstile.
// It is NEVER permissible to forward service-role credentials to the client.
import { ORIGIN, UUID, POPPO, cors, reply, getSecret, requestJSON, hmac, verifyCaptcha } from "../_shared/public-request.ts";

function sanitizedResult(value: unknown): Record<string,unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string,unknown>;
  const state = item.state;
  if (!["confirmed","pending","waitlist","not_found","event_unavailable"].includes(String(state)))return null;
  if (state === "event_unavailable")return {state};
  if (!["open","paused","closed","completed"].includes(String(item.event_status)))return null;
  const result: Record<string,unknown> = {state,event_status:item.event_status};
  if (state === "not_found")return result;
  if (typeof item.sponsor_name === "string" && item.sponsor_name.trim()) result.sponsor_name = item.sponsor_name;

  const timezone = item.timezone;
  const eventDate = item.event_date;
  if (typeof timezone !== "string" || timezone.length > 80 ||
      typeof eventDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate))return null;
  result.timezone = timezone;
  result.event_date = eventDate;
  if (state === "confirmed" || state === "pending") {
    if (!Number.isInteger(item.group_number) || Number(item.group_number) < 1 ||
        typeof item.start_time !== "string" || !Number.isFinite(Date.parse(item.start_time)) ||
        !["tla","sponsor","public"].includes(String(item.category)) ||
        !["open","closed","paused","completed"].includes(String(item.round_status)))return null;
    result.group_number = item.group_number;
    result.start_time = item.start_time;
    result.category = item.category;
    result.round_status = item.round_status;
  } else {
    if (item.preferred_group_number !== null && item.preferred_group_number !== undefined &&
        (!Number.isInteger(item.preferred_group_number) || Number(item.preferred_group_number) < 1))
      return null;
    if (item.preferred_start_time !== null && item.preferred_start_time !== undefined &&
        (typeof item.preferred_start_time !== "string" ||
          !Number.isFinite(Date.parse(item.preferred_start_time))))return null;
    result.preferred_group_number = item.preferred_group_number ?? null;
    if (Number.isSafeInteger(item.queue_rank) && Number(item.queue_rank) > 0) result.queue_rank = item.queue_rank;
    result.preferred_start_time = item.preferred_start_time ?? null;
  }
  return result;
}

Deno.serve(async request => {
  const origin=request.headers.get("origin");
  if (request.method === "OPTIONS") {
    return new Response(null, {status:204,headers:cors(origin)});
  }
  if (request.method !== "POST")return reply({code:"METHOD_NOT_ALLOWED"},405,origin);
  // Origin is a second layer, not authentication. Turnstile validates host/action.
  if (origin !== ORIGIN) return reply({code:"FORBIDDEN"},403,origin);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))
    return reply({code:"INVALID_INPUT"},415,origin);
  let body: Record<string,unknown>;
  try {
    const parsed=await requestJSON(request);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("INVALID_BODY");
    body=parsed as Record<string,unknown>;
  } catch {
    return reply({code:"INVALID_INPUT"},400,origin);
  }
  const eventId=body.event_id;
  const poppoId=body.poppo_id;
  const token=body.turnstile_token;
  if (typeof eventId!=="string" || !UUID.test(eventId) ||
      typeof poppoId!=="string" || !POPPO.test(poppoId.trim()) ||
      typeof token!=="string" || token.length<1 || token.length>2048) {
    return reply({code:"INVALID_INPUT"},400,origin);
  }
  const normalizedId=poppoId.trim(); // NEVER cast Poppo IDs to numeric values.
  const challenge=await verifyCaptcha(token, "tla_lookup");
  if (challenge==="invalid")return reply({code:"CHALLENGE_FAILED"},403,origin);
  if (challenge!=="valid")return reply({code:"TEMPORARY_FAILURE"},503,origin);

  try {
    const base=Deno.env.get("SUPABASE_URL");
    const secret=getSecret();
    if (!base || !secret)throw new Error("BACKEND_UNAVAILABLE");
    const client=createClient(base,secret,{
      auth:{persistSession:false,autoRefreshToken:false},
    });
    // Browser-provided forwarded headers are not identity credentials.
    // They are HMACed and never persisted raw. Global event cap and Turnstile
    // are effective even when a proxy conceals the source address.
    const visitor=request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") || "unidentified";
    const [visitorDigest,poppoDigest]=await Promise.all([
      hmac("lookup-visitor:"+visitor),
      hmac("lookup-poppo:"+eventId.toLowerCase()+":"+normalizedId),
    ]);
    const {data:allowed,error:limitError}=await client.rpc("tla_lookup_check_rate_limit",{
      p_event_id:eventId.toLowerCase(),
      p_visitor_digest:visitorDigest,
      p_poppo_digest:poppoDigest,
    });
    if (limitError) {
      console.error("LOOKUP_RATE_LIMIT_FAILURE",limitError.code);
      return reply({code:"TEMPORARY_FAILURE"},503,origin);
    }
    if (allowed !== true)return reply({code:"RATE_LIMITED"},429,origin,600);
    const {data,error}=await client.rpc("tla_lookup_registration_internal",{
      p_event_id:eventId.toLowerCase(),p_poppo_id:normalizedId,
    });
    if (error) {
      console.error("LOOKUP_DB_FAILURE",error.code);
      return reply({code:"TEMPORARY_FAILURE"},503,origin);
    }
    const result=sanitizedResult(data);
    if (!result)return reply({code:"TEMPORARY_FAILURE"},503,origin);
    if (result.state==="event_unavailable")
      return reply({code:"EVENT_UNAVAILABLE"},404,origin);
    // The existing lookup stays usable even if the additive status enrichment
    // is temporarily unavailable. Never return the reason or admin identity.
    const {data:withdrawal,error:withdrawalError}=await client.rpc("tla_v576_lookup_withdrawal",{
      p_event_id:eventId.toLowerCase(),p_poppo_id:normalizedId,
    });
    if (!withdrawalError && withdrawal && typeof withdrawal==="object" &&
        ["pending","approved","rejected","invalidated"].includes(withdrawal.status) &&
        ["registration","waitlist"].includes(withdrawal.kind)) {
      result.withdrawal_status=withdrawal.status;
      result.withdrawal_kind=withdrawal.kind;
    } else if (withdrawalError) {
      console.error("LOOKUP_WITHDRAWAL_STATUS_FAILURE",withdrawalError.code);
    }
    return reply(result,200,origin);
  } catch (error) {
    console.error("LOOKUP_UNEXPECTED_FAILURE",
      error instanceof Error ? error.name : "unknown");
    return reply({code:"TEMPORARY_FAILURE"},503,origin);
  }
});
