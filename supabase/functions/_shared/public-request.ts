// Shared public request, bounded parsing, HMAC and Turnstile verification.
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
async function verifyCaptcha(token: string, action: string): Promise<"valid"|"invalid"|"unavailable"> {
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
      payload.action === action ? "valid" : "invalid";
  } catch { return "unavailable"; }
}

export { ORIGIN, UUID, POPPO, cors, reply, getSecret, requestJSON, hmac, verifyCaptcha };
