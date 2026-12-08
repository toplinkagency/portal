
import { createClient } from "npm:@supabase/supabase-js@2";

// ========================================
// TLA EVENTS - REGISTER API V1.1
// TURNSTILE + HMAC + RATE LIMITING
// INSCRICOES CONTROLADAS POR EVENTO NO POSTGRES
// ========================================

const ALLOWED_ORIGIN =
  "https://toplinkagency.github.io";

const ALLOWED_HOSTNAME =
  "toplinkagency.github.io";

const MAX_BODY_BYTES = 4096;

function corsHeaders(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "content-type, apikey, authorization, x-client-info",
    "Vary": "Origin",
  };

  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] =
      ALLOWED_ORIGIN;
  }

  return headers;
}

function reply(
  data: Record<string, unknown>,
  status: number,
  origin: string | null,
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

// Ler chave privilegiada exclusivamente
// das variaveis do servidor.

function getSupabaseSecret(): string | null {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");

  if (keys) {
    const parsed = JSON.parse(keys);

    if (typeof parsed.default === "string") {
      return parsed.default;
    }
  }

  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
}

// Gerar HMAC-SHA256 do Poppo ID.
// A chave e privada e nunca sai do servidor.

async function poppoHmac(poppoId: string): Promise<string> {
  const secretHex =
    Deno.env.get("TLA_RATE_LIMIT_HMAC_KEY");

  if (!secretHex || !/^[a-fA-F0-9]{64}$/.test(secretHex)) {
    throw new Error("HMAC_SECRET_INVALID");
  }

  const keyBytes = Uint8Array.from(
    secretHex.match(/.{2}/g)!,
    (pair) => parseInt(pair, 16),
  );

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(poppoId),
  );

  return Array.from(
    new Uint8Array(signature),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Ler o corpo com limite real de bytes.

async function readLimitedBody(request: Request) {
  if (!request.body) {
    throw new Error("EMPTY_BODY");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  );
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(origin),
    });
  }

  if (request.method !== "POST") {
    return reply(
      { error: "Metodo nao permitido" },
      405,
      origin,
    );
  }

  // V4: os controlos de abertura vivem no Postgres por evento, ronda e categoria.

  try {
    const contentType =
      request.headers.get("content-type") || "";

    if (
      !contentType.toLowerCase().startsWith(
        "application/json"
      )
    ) {
      return reply(
        { error: "Formato de pedido invalido" },
        415,
        origin,
      );
    }

    const declaredSize = Number(
      request.headers.get("content-length") || 0
    );

    if (declaredSize > MAX_BODY_BYTES) {
      return reply(
        { error: "Pedido demasiado grande" },
        413,
        origin,
      );
    }

    let body;

    try {
      body = await readLimitedBody(request);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "BODY_TOO_LARGE"
      ) {
        return reply(
          { error: "Pedido demasiado grande" },
          413,
          origin,
        );
      }

      return reply(
        { error: "JSON invalido" },
        400,
        origin,
      );
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return reply(
        { error: "Dados invalidos" },
        400,
        origin,
      );
    }

    const {
      event_id,
      round_id,
      category,
      name,
      poppo_id,
      rules_accepted,
      turnstile_token,
      registration_type,
      preferred_round_id,
      sponsor_id,
      requirement_version,
      requirement_confirmed,
      whatsapp,
      whatsapp_consent,
    } = body;
    const isWaitlist = registration_type === "waitlist";

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    const valid =
      ((requirement_version === undefined && requirement_confirmed === undefined) ||
       (typeof requirement_version === "string" && uuidPattern.test(requirement_version) && requirement_confirmed === true)) &&
      (sponsor_id == null || (category === "sponsor" && typeof sponsor_id === "string" && uuidPattern.test(sponsor_id))) &&
      ((whatsapp == null && (whatsapp_consent === undefined || whatsapp_consent === false)) ||
        (isWaitlist && typeof whatsapp === "string" && /^\+[1-9][0-9]{6,14}$/.test(whatsapp) && whatsapp_consent === true)) &&
      typeof event_id === "string" &&
      uuidPattern.test(event_id) &&
      (isWaitlist
        ? (preferred_round_id == null ||
           (typeof preferred_round_id === "string" && uuidPattern.test(preferred_round_id)))
        : (typeof round_id === "string" && uuidPattern.test(round_id))) &&
      typeof category === "string" &&
      ["tla", "sponsor", "public"].includes(category) &&
      typeof name === "string" &&
      name.trim().length >= 2 &&
      name.trim().length <= 100 &&
      !/[\x00-\x1F\x7F]/.test(name) &&
      typeof poppo_id === "string" &&
      /^[0-9]{1,30}$/.test(poppo_id.trim()) &&
      rules_accepted === true &&
      typeof turnstile_token === "string" &&
      turnstile_token.length > 0 &&
      turnstile_token.length <= 2048;

    if (!valid) {
      return reply(
        { error: "Dados de inscricao invalidos" },
        400,
        origin,
      );
    }
    
    // V4: por evento, sem lista fixa de pilotos.

    const normalizedPoppo = poppo_id.trim();
    const normalizedEventId = event_id.toLowerCase();

    // ====================================
    // 1. VALIDAR CLOUDFLARE TURNSTILE
    // ====================================

    const turnstileSecret =
      Deno.env.get("TURNSTILE_SECRET_KEY");

    if (!turnstileSecret) {
      console.error("TURNSTILE_SECRET_MISSING");

      return reply(
        { error: "Servico indisponivel" },
        503,
        origin,
      );
    }

    const verificationResponse = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          secret: turnstileSecret,
          response: turnstile_token,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!verificationResponse.ok) {
      console.warn("TURNSTILE_SERVICE_UNAVAILABLE", verificationResponse.status);
      return reply(
        { error: "Verificacao de seguranca temporariamente indisponivel", code: "TURNSTILE_UNAVAILABLE" },
        503,
        origin,
      );
    }

    const verification =
      await verificationResponse.json();

    if (
      verification.success !== true ||
      verification.hostname !== ALLOWED_HOSTNAME ||
      verification.action !== "tla_register"
    ) {
      const cfErrors = Array.isArray(verification["error-codes"])
        ? verification["error-codes"].filter((value: unknown) => typeof value === "string")
        : [];
      const expired = cfErrors.includes("timeout-or-duplicate");
      // Log diagnostic reasons only, never the challenge response, IP,
      // email, Poppo ID, or visitor identity.
      console.warn("TURNSTILE_VERIFICATION_REJECTED", {
        expired_or_duplicate: expired,
        cloudflare_errors: cfErrors.slice(0, 5),
        hostname_match: verification.hostname === ALLOWED_HOSTNAME,
        action_match: verification.action === "tla_register",
      });
      return reply(
        {
          error: "Verificacao de seguranca invalida",
          code: expired ? "TURNSTILE_EXPIRED" : "TURNSTILE_FAILED",
        },
        403,
        origin,
      );
    }

    // ====================================
    // 2. CALCULAR HMAC DO POPPO ID
    // ====================================

    const digest = await poppoHmac(normalizedPoppo);

    // ====================================
    // 3. LIGAR AO SUPABASE
    // ====================================

    const supabaseUrl =
      Deno.env.get("SUPABASE_URL");

    const supabaseSecret = getSupabaseSecret();

    if (!supabaseUrl || !supabaseSecret) {
      throw new Error("SUPABASE_CONFIG_MISSING");
    }

    const admin = createClient(
      supabaseUrl,
      supabaseSecret,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // ====================================
    // 4. VERIFICAR LIMITES DE PEDIDOS
    // ====================================

    const { data: limit, error: limitError } =
      await admin.rpc(
        "tla_check_registration_rate_limit",
        {
          p_event_id: normalizedEventId,
          p_poppo_digest: digest,
        },
      );

    if (limitError) {
      console.error(
        "RATE_LIMIT_DATABASE_ERROR",
        limitError.code,
      );

      return reply(
        { error: "Servico temporariamente indisponivel" },
        503,
        origin,
      );
    }

    if (!limit || limit.allowed !== true) {
      return reply(
        {
          error: "Demasiadas tentativas. Tente novamente mais tarde.",
          code: "RATE_LIMITED",
        },
        429,
        origin,
      );
    }

    // ====================================
    // 5. EXECUTAR INSCRICAO PROTEGIDA
    // ====================================

    // A suspeita é sinalizada sem rejeição automática.
    const { data: suspicious, error: suspicionError } = await admin.rpc(
      "tla_v4_registration_suspicion",
      {
        p_event_id: normalizedEventId,
        p_name: name.trim(),
        p_poppo_id: normalizedPoppo,
      },
    );
    if (suspicionError) {
      console.error("SUSPICION_CHECK_FAILED", suspicionError.code);
      return reply({ error: "Servico temporariamente indisponivel" }, 503, origin);
    }
    // Same Turnstile and rate limiting on both public paths.
    // Waitlist joins never allocate a slot.
    const bookingRpc = sponsor_id ? (isWaitlist ? "tla_sponsor_waitlist_join" : "tla_sponsor_register") :
        isWaitlist ? "tla_waitlist_join_contact" : "tla_v42_register_with_consent";
    const bookingArgs = isWaitlist
        ? {
            p_event_id: normalizedEventId,
            ...(sponsor_id ? {p_sponsor_id:sponsor_id} : {}),
            p_name: name.trim(),
            p_poppo_id: normalizedPoppo,
            p_whatsapp: whatsapp ?? null,
            p_contact_consent: whatsapp_consent === true,
            p_preferred_round_id: preferred_round_id?.toLowerCase() ?? null,
            p_rules_accepted: rules_accepted,
            p_declared_category: category,
            p_flagged: suspicious === true,
          }
        : {
            p_event_id: normalizedEventId,
            p_round_id: round_id.toLowerCase(),
            p_category: category,
            ...(sponsor_id ? {p_sponsor_id:sponsor_id} : {}),
            p_name: name.trim(),
            p_poppo_id: normalizedPoppo,
            p_flagged: suspicious === true,
            p_rules_accepted: rules_accepted,
          };
    const { data, error } = requirement_version
      ? await admin.rpc("tla_submit_requirement",{p_request:bookingArgs,p_version:requirement_version,p_confirmed:requirement_confirmed})
      : await admin.rpc(bookingRpc,bookingArgs);

    if (error) {
      if (error.code === "P5501") {
        const {requirement} = JSON.parse(error.details);
        return reply({code:"REQUIREMENT_CHANGED",error:"O requisito de participação foi atualizado. Leia as novas condições e confirme para continuar.",requirement},409,origin);
      }
      if (
        error.message.includes("ID Poppo ja inscrito") ||
        error.code === "23505"
      ) {
        return reply(
          { error: "Este Poppo ID ja esta inscrito" },
          409,
          origin,
        );
      }

      if (isWaitlist && (
        error.message.includes("Lista de espera indisponivel") ||
        error.message.includes("Grupo de preferencia invalido")
      )) {
        return reply({ error: "Lista de espera indisponivel ou grupo invalido" },409,origin);
      }
      if (
        error.message.includes("Sem vagas disponiveis")
      ) {
        return reply(
          { error: "Nao existem vagas disponiveis" },
          409,
          origin,
        );
      }

      if (
        error.message.includes("Categoria fechada") ||
        error.message.includes("Ronda nao disponivel") ||
        error.message.includes("Evento nao disponivel")
      ) {
        return reply(
          { error: "Inscricoes indisponiveis" },
          409,
          origin,
        );
      }

      console.error(
        "REGISTRATION_DATABASE_ERROR",
        error.code,
      );

      return reply(
        { error: "Nao foi possivel concluir a inscricao" },
        500,
        origin,
      );
    }

    return reply(
      isWaitlist
        ? {
            success: true, registration_type: "waitlist",
            waitlist_id: data.waitlist_id,
            position: data.position,
            waiting_count: data.waiting_count,
            status: "waiting",
          }
        : {
            success: true,
            registration_id: data.registration_id,
            position: data.position,
            status: data.status,
          },
      201,
      origin,
    );

  } catch (error) {
    console.error(
      "REGISTER_API_ERROR",
      error instanceof Error ? error.message : "Unknown",
    );

    return reply(
      { error: "Servico temporariamente indisponivel" },
      503,
      origin,
    );
  }
});
