import { createClient } from "npm:@supabase/supabase-js@2";

// TLA Events V4.13 — public read-only lookup, guarded by managed Turnstile.
// It is NEVER permissible to forward service-role credentials to the client.
const ORIGIN = "https://toplinkagency.github.io";
const HOSTNAME = "toplinkagency.github.io";
const MAX_BODY_BYTES = 4096;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POPPO = /^[0-9]{1,30}$/;

const cors = (origin: string | null): Record<string,string> => ({
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Vary": "Origin",
  ...(origin === ORIGIN ? { "Access-Control-Allow-Origin": ORIGIN } : {}),
});
function reply(body: Record<string,unknown>, status: number, origin: string | null,
  retryAfter?: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store, no-cache, max-age=0",
      "Pragma": "no-cache",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
  });
}
function getSecret(): string | null {
  try {
    const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (keys) {
      const parsed = JSON.parse(keys);
      if (typeof parsed.default === "string" && parsed.default.length > 10)
        return parsed.default;
    }
  } catch {
    // Older projects continue to support the standard secret environment.
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || null;
}
async function requestJSON(req: Request): Promise<unknown> {
  const sizeHeader = Number(req.headers.get("content-length") || 0);
  if (!Number.isFinite(sizeHeader) || sizeHeader > MAX_BODY_BYTES)
    throw new Error("INVALID_BODY");
  if (!req.body) throw new Error("INVALID_BODY");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("INVALID_BODY");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let index = 0;
  for (const chunk of chunks) { bytes.set(chunk,index); index += chunk.byteLength; }
  try {
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  } catch { throw new Error("INVALID_BODY"); }
}
async function hmac(value: string): Promise<string> {
  const secret = Deno.env.get("TLA_RATE_LIMIT_HMAC_KEY");
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret))
    throw new Error("RATE_HMAC_UNAVAILABLE");
  const bytes = Uint8Array.from(secret.match(/.{2}/g)!, item=>parseInt(item,16));
  const key = await crypto.subtle.importKey("raw",bytes,
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signed = await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value));
  return [...new Uint8Array(signed)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function verifyCaptcha(token: string): Promise<"valid"|"invalid"|"unavailable"> {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return "unavailable";
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
      method:"POST",
      headers:{"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({secret,response:token}),
      signal:AbortSignal.timeout(8_000),
    });
    if (!response.ok) return "unavailable";
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return "unavailable";
    const payload = data as Record<string,unknown>;
    return payload.success === true && payload.hostname === HOSTNAME &&
      payload.action === "tla_lookup" ? "valid" : "invalid";
  } catch { return "unavailable"; }
}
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
  const challenge=await verifyCaptcha(token);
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
    return reply(result,200,origin);
  } catch (error) {
    console.error("LOOKUP_UNEXPECTED_FAILURE",
      error instanceof Error ? error.name : "unknown");
    return reply({code:"TEMPORARY_FAILURE"},503,origin);
  }
});
