/**
 * TLA Events V3 — Super Admin accounts: list and password reset.
 *
 * Deploy as Supabase Edge Function "tla-admin-manage-accounts".
 * Gateway JWT verification is disabled for compatibility with new
 * sb_publishable_ keys; this handler verifies the user's JWT with
 * supabase.auth.getUser(jwt) AND checks the Super Admin DB role.
 * SUPABASE_SERVICE_ROLE_KEY is an Edge Function secret, NEVER exposed in HTML.
 *
 * Reuses existing public.admin_users and public.audit_logs tables.
 */
import { caller, sessionStatus, operationalStatus } from "../_shared/admin-session.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

// Only the published TLA portal and local dev origins may read responses.
// This is an extra browser safeguard; JWT + DB checks enforce authorization.
const allowedOrigins = new Set([
  "https://toplinkagency.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const adminClient = SUPABASE_URL && SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

function corsHeaders(origin) {
  const headers = {
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function reply(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function randomIndex(max) {
  // Rejection sampling avoids modulo bias, including in the shuffle.
  const range = 0x100000000;
  const limit = range - (range % max);
  const bytes = new Uint32Array(1);
  let value;
  do {
    crypto.getRandomValues(bytes);
    value = bytes[0];
  } while (value >= limit);
  return value % max;
}

function temporaryPassword() {
  const groups = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghjkmnpqrstuvwxyz",
    "23456789",
    "!@#%_-",
  ];
  const all = groups.join("");
  const result = groups.map((group) => group[randomIndex(group.length)]);
  while (result.length < 8) result.push(all[randomIndex(all.length)]);
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join("");
}

async function audit(actorUserId, targetUserId, action, details) {
  if (!adminClient) return false;
  const { error } = await adminClient.from("audit_logs").insert({
    actor_user_id: actorUserId,
    action,
    entity_type: "admin_user",
    entity_id: targetUserId,
    details,
  });
  if (error) {
    // Never log a password or a token.
    console.error("TLA audit insert failed:", action, error.code);
  }
  return !error;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: origin && !allowedOrigins.has(origin) ? 403 : 204,
      headers: corsHeaders(origin),
    });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return reply({ success: false, error: "Origem não autorizada." }, 403, origin);
  }
  if (req.method !== "POST") {
    return reply({ success: false, error: "Método não permitido." }, 405, origin);
  }
  if (!adminClient) {
    // Diagnostic only: booleans, NEVER log URL or secret values.
    console.error("TLA_MANAGE_ACCOUNTS_DIAGNOSTIC: client_init_failed", {
      supabase_url_present: Boolean(SUPABASE_URL),
      service_role_key_present: Boolean(SERVICE_ROLE_KEY),
    });
    return reply({ success: false, error: "Serviço indisponível." }, 503, origin);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const tokenMatch = /^Bearer\s+([^\s]+)$/i.exec(authHeader);
  if (!tokenMatch) {
    return reply({ success: false, error: "Sessão obrigatória." }, 401, origin);
  }

  // Validate JWT against Supabase Auth server, not just decoded client claims.
  const { data: userData, error: authError } =
    await adminClient.auth.getUser(tokenMatch[1]);
  if (authError || !userData.user) {
    return reply({ success: false, error: "Sessão inválida." }, 401, origin);
  }

  const permission = await sessionStatus(req);
  if (permission !== 200) return reply({error:"Sessão indisponível."},permission,origin);
  const operational=await operationalStatus(req,"admin_access",true);
  if(operational!==200)return reply({error:"Gestão de contas temporariamente indisponível."},operational,origin);
  const { data: actor, error: actorError } = await adminClient
    .from("admin_users")
    .select("user_id, role, is_active, account_status, must_change_password")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (actorError) {
    // Diagnostic only: code and status are not credentials.
    console.error("TLA_MANAGE_ACCOUNTS_DIAGNOSTIC: admin_users_lookup_failed", {
      error_code: actorError.code ?? "unknown",
      http_status: actorError.status ?? "unknown",
    });
    return reply({ success: false, error: "Serviço indisponível." }, 503, origin);
  }
  if (
    !actor || actor.role !== "super_admin" ||
    actor.is_active !== true || actor.account_status !== "active" ||
    actor.must_change_password !== false
  ) {
    return reply({ success: false, error: "Acesso reservado ao Super Admin." }, 403, origin);
  }

  let payload;
  try {
    payload = await req.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Invalid request body");
    }
  } catch {
    return reply({ success: false, error: "Pedido inválido." }, 400, origin);
  }

  if (payload.action === "list") {
    const { data: accounts, error } = await adminClient
      .from("admin_users")
      .select("user_id, display_name, username, role, is_active, account_status, must_change_password")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      return reply({ success: false, error: "Erro ao consultar administradores." }, 503, origin);
    }
    return reply({ success: true, accounts: accounts ?? [] }, 200, origin);
  }

  if (!["reset_password","delete_account"].includes(payload.action)) {
    return reply({ success: false, error: "Ação desconhecida." }, 400, origin);
  }

  const targetUserId = payload.target_user_id;
  const validUuid = typeof targetUserId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetUserId);
  if (!validUuid) {
    return reply({ success: false, error: "Administrador inválido." }, 400, origin);
  }

  const { data: target, error: targetError } = await adminClient
    .from("admin_users")
    .select("user_id, display_name, username, role, is_active, account_status, must_change_password")
    .eq("user_id", targetUserId)
    .maybeSingle();
  if (targetError) {
    return reply({ success: false, error: "Serviço indisponível." }, 503, origin);
  }
  if (!target || target.role !== "organizer" || !target.username) {
    // Never reset the Super Admin account via this endpoint.
    return reply({ success: false, error: "Administrador não elegível." }, 404, origin);
  }
  const {error:proofError}=await caller(authHeader).rpc("tla_security_consume",{p_proof:payload.proof||null,p_operation:payload.action,p_target:targetUserId});
  if(proofError)return reply({error:"Confirmação de palavra-passe necessária."},403,origin);
  if (payload.action === "delete_account") {
    // Deletion is explicit and permanent. Never allow Super Admin, self,
    // or a username mismatch (confirming the account in the UI is not enough).
    if (target.user_id === actor.user_id ||
        target.role !== "organizer" ||
        payload.confirmation_username !== target.username ||
        typeof payload.reason !== "string" ||
        payload.reason.trim().length < 5 ||
        payload.reason.trim().length > 500) {
      return reply({success:false,error:"Confirmação inválida ou conta protegida."},400,origin);
    }

    const details = {
      deleted_user_id: target.user_id,
      username: target.username,
      display_name: target.display_name,
      status_before: target.account_status,
      reason: payload.reason.trim(),
      historical_events_preserved: true,
    };
    // Persist a durable audit record *before* deleting the identity.
    if (!(await audit(actor.user_id,target.user_id,
      "admin_account_deletion_requested",details))) {
      return reply({success:false,error:"Não foi possível registar a auditoria."},503,origin);
    }

    // Auth user deletion cascades to admin_users + event_permissions only.
    // events.created_by and audit_logs.actor_user_id use ON DELETE SET NULL.
    const { error: deleteError } =
      await adminClient.auth.admin.deleteUser(target.user_id);
    if (deleteError) {
      console.error("TLA_ADMIN_DELETE_FAILED",deleteError.code ?? "unknown");
      await audit(actor.user_id,target.user_id,"admin_account_deletion_failed",{
        deleted_user_id:target.user_id,username:target.username,reason:"auth_delete_failed",
      });
      return reply({success:false,error:"A conta não foi eliminada. Verifique as dependências."},503,origin);
    }

    const auditComplete = await audit(actor.user_id,target.user_id,
      "admin_account_deleted",details);
    if (!auditComplete) console.warn("TLA_ADMIN_DELETE_AUDIT_COMPLETION_FAILED");
    return reply({success:true,deleted_user_id:target.user_id},200,origin);
  }

  if (!["active", "pending_password"].includes(target.account_status)) {
    // A suspended/blocked account must be reactivated through its own flow.
    return reply({ success: false, error: "Conta suspensa ou bloqueada." }, 409, origin);
  }

  const auditDetails = {
    username: target.username,
    display_name: target.display_name,
    previous_status: target.account_status,
    next_status: "pending_password",
  };

  if (!(await audit(actor.user_id, target.user_id, "admin_password_reset_requested", auditDetails))) {
    return reply({ success: false, error: "Não foi possível registar a auditoria." }, 503, origin);
  }

  // Fail-closed: immediately revoke application permission BEFORE changing
  // the password. Existing JWTs must not grant admin access while pending.
  const { data: updated, error: updateError } = await adminClient
    .from("admin_users")
    .update({
      is_active: false,
      account_status: "pending_password",
      must_change_password: true,
    })
    .eq("user_id", target.user_id)
    .eq("role", "organizer")
    .in("account_status", ["active", "pending_password"])
    .select("user_id")
    .maybeSingle();

  if (updateError || !updated) {
    await audit(actor.user_id, target.user_id, "admin_password_reset_failed", {
      username: target.username,
      reason: "state_update_failed",
    });
    return reply({ success: false, error: "Não foi possível preparar a conta." }, 409, origin);
  }

  const password = temporaryPassword();
  const { error: passwordError } = await adminClient.auth.admin.updateUserById(
    target.user_id,
    { password },
  );
  if (passwordError) {
    // Do not automatically reactivate the account after a failed auth change.
    // The Super Admin may retry; the account remains pending (fail-closed).
    await audit(actor.user_id, target.user_id, "admin_password_reset_failed", {
      username: target.username,
      reason: "auth_update_failed",
    });
    return reply({ success: false, error: "Falha ao redefinir. Tente novamente." }, 503, origin);
  }

  await audit(actor.user_id, target.user_id, "admin_password_reset_completed", {
    username: target.username,
    next_status: "pending_password",
    must_change_password: true,
  });

  // The plaintext temporary password is returned ONCE in a no-store response.
  // It is never persisted in admin_users or audit_logs.
  return reply({
    success: true,
    username: target.username,
    temporary_password: password,
    account_status: "pending_password",
  }, 200, origin);
});
