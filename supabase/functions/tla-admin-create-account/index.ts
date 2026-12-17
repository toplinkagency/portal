
import { sessionStatus, operationalStatus } from "../_shared/admin-session.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = "https://toplinkagency.github.io";

const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: cors,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  if (req.method !== "POST") {
    return reply({ error: "Metodo nao permitido" }, 405);
  }

  const origin = req.headers.get("origin");
  if (origin && origin !== allowedOrigin) {
    return reply({ error: "Origem nao autorizada" }, 403);
  }

  const token = req.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");

  if (!token) {
    return reply({ error: "Autenticacao obrigatoria" }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !secret) {
    return reply({ error: "Configuracao indisponivel" }, 500);
  }

  const db = createClient(url, secret, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // Confirmar a identidade através do Supabase Auth
  const { data: authData, error: authError } =
    await db.auth.getUser(token);

  const actor = authData.user;

  if (authError || !actor) {
    return reply({ error: "Sessao invalida" }, 401);
  }

  const permission = await sessionStatus(req);
  if (permission !== 200) return reply({error:"Sessão indisponível."}, permission);

  // Verificar permissoes reais na base de dados
  const { data: profile, error: profileError } = await db
    .from("admin_users")
    .select(
      "role,is_active,account_status,must_change_password"
    )
    .eq("user_id", actor.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    profile.role !== "super_admin" ||
    profile.is_active !== true ||
    profile.account_status !== "active" ||
    profile.must_change_password !== false
  ) {
    return reply({
      error: "Acesso exclusivo ao Super Administrador",
    }, 403);
  }

  const operational=await operationalStatus(req,"admin_access",true);
  if(operational!==200)return reply({error:"Gestão de contas temporariamente indisponível."},operational);

  let body: Record<string, unknown>;

  try {
    body = await req.json();
  } catch {
    return reply({ error: "Pedido invalido" }, 400);
  }

  const displayName =
    typeof body.display_name === "string"
      ? body.display_name.trim()
      : "";

  const username =
    typeof body.username === "string"
      ? body.username.trim().toLowerCase()
      : "";

  const password =
    typeof body.password === "string"
      ? body.password
      : "";

  const usernamePattern =
    /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;

  if (
    displayName.length < 3 ||
    displayName.length > 80 ||
    username.length < 4 ||
    username.length > 24 ||
    !usernamePattern.test(username) ||
    password.length < 8 ||
    password.length > 72
  ) {
    return reply({
      error: "Nome, username ou password invalidos",
    }, 400);
  }

  // Utilizar aliases internos de Gmail.
  // Nenhum email e enviado pela criacao administrativa.
  const ownerEmail = actor.email?.toLowerCase() ?? "";

  if (!/^[a-z0-9.]+@gmail\.com$/.test(ownerEmail)) {
    return reply({
      error: "Conta Gmail oficial nao configurada",
    }, 422);
  }

  const gmailName = ownerEmail.split("@")[0];
  const technicalEmail =
    `${gmailName}+tla-${username}@gmail.com`;

  const { data: existing, error: lookupError } = await db
    .from("admin_users")
    .select("user_id")
    .eq("username", username)
    .maybeSingle();

  if (lookupError) {
    return reply({ error: "Erro de verificacao" }, 500);
  }

  if (existing) {
    return reply({ error: "Username ja utilizado" }, 409);
  }

  // Criar a identidade no Supabase Auth
  const { data: created, error: createError } =
    await db.auth.admin.createUser({
      email: technicalEmail,
      password,
      email_confirm: true,
    });

  if (createError || !created.user) {
    return reply({
      error: "Nao foi possivel criar a conta",
    }, 422);
  }

  const newUserId = created.user.id;

  // Criar perfil administrativo sem acesso operacional
  const { error: insertError } = await db
    .from("admin_users")
    .insert({
      user_id: newUserId,
      display_name: displayName,
      username,
      role: "organizer",
      is_active: false,
      account_status: "pending_password",
      must_change_password: true,
    });

  if (insertError) {
    await db.auth.admin.deleteUser(newUserId);

    return reply({
      error: "Erro ao criar perfil administrativo",
    }, 500);
  }

  // Auditoria: nunca guardar palavras-passe
  const { error: auditError } = await db
    .from("audit_logs")
    .insert({
      actor_user_id: actor.id,
      action: "admin_account_created",
      entity_type: "admin_user",
      entity_id: newUserId,
      details: {
        username,
        display_name: displayName,
        role: "organizer",
        account_status: "pending_password",
      },
    });

  if (auditError) {
    const { error: cleanupError } =
      await db.auth.admin.deleteUser(newUserId);

    if (cleanupError) {
      return reply({
        error: "Falha de auditoria e limpeza; requer revisao",
      }, 500);
    }

    return reply({
      error: "Falha de auditoria; criacao revertida",
    }, 500);
  }

  return reply({
    success: true,
    user_id: newUserId,
    display_name: displayName,
    username,
    role: "organizer",
    account_status: "pending_password",
  }, 201);
});
