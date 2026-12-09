
import { sessionStatus } from "../_shared/admin-session.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGIN = "https://toplinkagency.github.io";

const HEADERS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};

function reply(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: HEADERS,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: HEADERS,
    });
  }

  if (req.method !== "POST") {
    return reply({ error: "Metodo nao permitido" }, 405);
  }

  const origin = req.headers.get("origin");
  if (origin && origin !== ORIGIN) {
    return reply({ error: "Origem nao autorizada" }, 403);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY");

  if (!url || !secret || !publicKey) {
    return reply({ error: "Configuracao indisponivel" }, 500);
  }

  const token = req.headers.get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) {
    return reply({ error: "Autenticacao obrigatoria" }, 401);
  }

  const admin = createClient(url, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  // Validar a sessão no Supabase Auth.
  const { data: authData, error: authError } =
    await admin.auth.getUser(token);

  const user = authData.user;

  if (authError || !user) {
    return reply({ error: "Sessao invalida" }, 401);
  }

  const permission = await sessionStatus(req, true);
  if (permission !== 200) return reply({error:"Sessão indisponível."}, permission);

  // Primeiro acesso obrigatório OU troca voluntária por conta ativa.
  const { data: profile, error: profileError } =
    await admin.from("admin_users")
      .select(
        "role,is_active,account_status,must_change_password"
      )
      .eq("user_id", user.id)
      .maybeSingle();

  const firstLogin = profile?.role === "organizer" &&
    profile.is_active === false &&
    profile.account_status === "pending_password" &&
    profile.must_change_password === true;
  const activeAdmin = ["organizer","super_admin"].includes(profile?.role ?? "") &&
    profile?.is_active === true &&
    profile.account_status === "active" &&
    profile.must_change_password === false;

  if (profileError || !profile || (!firstLogin && !activeAdmin)) {
    return reply({ error: "Conta sem permissão para alterar password" }, 403);
  }

  let body: Record<string, unknown>;

  try {
    const raw = await req.text();
    if (raw.length > 2048) {
      return reply({ error: "Pedido demasiado grande" }, 413);
    }

    body = JSON.parse(raw);

    if (!body || typeof body !== "object"
      || Array.isArray(body)) {
      return reply({ error: "Pedido invalido" }, 400);
    }
  } catch {
    return reply({ error: "Pedido invalido" }, 400);
  }

  const currentPassword =
    typeof body.current_password === "string"
      ? body.current_password : "";

  const newPassword =
    typeof body.new_password === "string"
      ? body.new_password : "";

  const confirmation =
    typeof body.confirm_password === "string"
      ? body.confirm_password : "";

  if (
    newPassword.length < 8 ||
    newPassword.length > 72 ||
    newPassword !== confirmation ||
    newPassword === currentPassword
  ) {
    return reply({
      error: "Nova password invalida ou igual a anterior",
    }, 400);
  }

  if (!user.email || !currentPassword) {
    return reply({ error: "Credenciais invalidas" }, 401);
  }

  // Confirmar novamente a password temporária.
  const authClient = createClient(url, publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: verified, error: verifyError } =
    await authClient.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });

  if (
    verifyError ||
    !verified.user ||
    verified.user.id !== user.id
  ) {
    return reply({ error: "Credenciais invalidas" }, 401);
  }

  const cleanup = await authClient.auth.signOut({scope:"local"});
  if (cleanup.error) return reply({error:"Verificação indisponível."},503);

  // Ações ficam associadas à identidade e nunca expõem passwords.
  if (activeAdmin) {
    const { error: requestAuditError } = await admin.from("audit_logs").insert({
      actor_user_id: user.id,
      action: "admin_self_password_change_requested",
      entity_type: "admin_user",
      entity_id: user.id,
      details: { role: profile.role },
    });
    if (requestAuditError) {
      console.error("SELF_PASSWORD_AUDIT_FAILED", requestAuditError.code);
      return reply({ error: "Auditoria indisponivel" }, 503);
    }
  }

  // Atualizar a password no motor de autenticação.
  const { error: updateError } =
    await admin.auth.admin.updateUserById(
      user.id,
      { password: newPassword }
    );

  if (updateError) {
    return reply({
      error: "Nao foi possivel alterar a password",
    }, 500);
  }

  if (activeAdmin) {
    const { error: completionError } = await admin.from("audit_logs").insert({
      actor_user_id: user.id,
      action: "admin_self_password_changed",
      entity_type: "admin_user",
      entity_id: user.id,
      details: { role: profile.role },
    });
    if (completionError) console.error("SELF_PASSWORD_AUDIT_COMPLETION_FAILED", completionError.code);
    return reply({ success: true, must_change_password: false, account_status: "active" });
  }

  // Primeiro acesso: ativar o perfil e registar auditoria
  // numa transação SQL.
  const { data: result, error: activationError } =
    await admin.rpc(
      "tla_internal_complete_first_login",
      { p_user_id: user.id }
    );

  if (activationError) {
    // A password pode já ter sido alterada.
    // A conta permanece pendente e sem acesso
    // administrativo até regularização.
    return reply({
      error:
        "Password alterada, mas ativacao pendente. Contacte o Super Admin.",
    }, 500);
  }

  return reply({
    success: true,
    must_change_password: false,
    account_status: result.account_status,
  });
});
