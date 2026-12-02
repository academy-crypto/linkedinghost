// Edge Function: notify — fronteira server-side para email transacional (Brevo primário + Resend fallback).
//
// SEC-02: as chaves Brevo e Resend NUNCA vivem no renderer/bundle. O cliente (desktop)
// chama esta função com o JWT da sessão; só aqui, server-side, as chaves são lidas
// (Deno.env / Vault) e usadas para contactar a API do provedor.
//
// Invariantes (PLR §4 / SECURITY.md / governance.md §3):
//  1. Exige autenticação (Bearer JWT válido) antes de qualquer envio.
//  2. O destinatário é o email do utilizador autenticado — o cliente NÃO pode
//     enviar para endereços arbitrários (evita usar o endpoint como spam).
//  3. As chaves vivem só em secret (BREVO_API_KEY / RESEND_API_KEY / Vault) — nunca no bundle.
//  4. Ações administrativas (`email_health`, `admin_test_email`) exigem registo em `platform_admins`.
//
// Deploy: supabase functions deploy notify --no-verify-jwt
// (a verificação de JWT é feita aqui explicitamente para 401 claro).

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildEmail,
  checkBrevoAccountHealth,
  sendEmailWithFallback,
  type NotificationEvent,
} from "./mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const ENV_BREVO_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME");

const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM");
const BILLING_WEBHOOK_SECRET = Deno.env.get("BILLING_NOTIFY_WEBHOOK_SECRET");

// Client apenas para validação do token (auth.getUser não precisa de RLS).
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault + verificação de platform_admins).
const adminClient = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

async function resolveProviderKeys(): Promise<{ brevoKey?: string; resendKey?: string }> {
  let brevoKey = ENV_BREVO_KEY?.trim() || undefined;
  let resendKey = ENV_RESEND_KEY?.trim() || undefined;
  if ((!brevoKey || !resendKey) && adminClient) {
    if (!brevoKey) {
      try {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "BREVO_API_KEY" });
        if (typeof vKey === "string" && vKey.trim()) brevoKey = vKey.trim();
      } catch {
        // ignora se ausente
      }
    }
    if (!resendKey) {
      try {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "RESEND_API_KEY" });
        if (typeof vKey === "string" && vKey.trim()) resendKey = vKey.trim();
      } catch {
        // ignora se ausente
      }
    }
  }
  return { brevoKey, resendKey };
}

async function isUserPlatformAdminAal2(userId: string, token: string): Promise<boolean> {
  if (!adminClient) return false;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const payloadJson = atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/"));
    const claims = JSON.parse(payloadJson) as { aal?: string };
    if (claims.aal !== "aal2") return false;

    const { data, error } = await adminClient
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", userId)
      .limit(1);
    if (error) return false;
    return Boolean(data && data.length > 0);
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // 1) Autenticação obrigatória.
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) {
    return json({ error: "autenticação exigida (RF-01)" }, 401, cors);
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "token inválido" }, 401, cors);
  }
  if (!user.email) {
    return json({ error: "sessão sem email — impossível notificar" }, 400, cors);
  }

  // 2) Corpo: `action: "email_health"` (admin), `action: "workspace_invitation"` (owner/admin) ou `event: NotificationEvent`.
  let body: { action?: string; invitationId?: string; appUrl?: string; event?: NotificationEvent };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }

  const { brevoKey, resendKey } = await resolveProviderKeys();

  // 2b) Envio de e-mail de convite para membro de workspace (exclusivo owner/admin).
  // O destinatário é lido diretamente de `workspace_invitations` — o cliente não escolhe o endereço.
  if (body.action === "workspace_invitation") {
    const invitationId = typeof body.invitationId === "string" ? body.invitationId.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invitationId)) {
      return json({ error: "invitationId inválido" }, 400, cors);
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: inv, error: invErr } = await userClient
      .from("workspace_invitations")
      .select("id, workspace_id, email, role, status")
      .eq("id", invitationId)
      .maybeSingle();
    if (invErr || !inv) {
      return json({ error: "convite não encontrado" }, 404, cors);
    }
    if (inv.status !== "pending") {
      return json({ error: "convite já não está pendente" }, 400, cors);
    }

    const { data: canInvite } = await userClient.rpc("is_workspace_owner_or_admin", {
      ws: inv.workspace_id,
    });
    if (!canInvite) {
      return json({ error: "sem permissão para notificar este convite" }, 403, cors);
    }

    const { data: wsRow } = await userClient
      .from("workspaces")
      .select("name")
      .eq("id", inv.workspace_id)
      .maybeSingle();

    const safeAppUrl =
      typeof body.appUrl === "string" && /^https?:\/\//i.test(body.appUrl.trim())
        ? body.appUrl.trim()
        : undefined;

    const emailData = buildEmail({
      type: "workspace_invitation",
      workspaceName: typeof wsRow?.name === "string" && wsRow.name.trim() ? wsRow.name.trim() : "Ghost Profile",
      role: inv.role === "admin" ? "admin" : "member",
      inviterEmail: user.email,
      appUrl: safeAppUrl,
    });

    const result = await sendEmailWithFallback(
      { to: String(inv.email), ...emailData },
      {
        brevoKey,
        brevoFromEmail: BREVO_FROM_EMAIL,
        brevoFromName: BREVO_FROM_NAME,
        resendKey,
        resendFrom: RESEND_FROM,
      },
    );

    return json(result, 200, cors);
  }

  // 2a) Diagnóstico de saúde do serviço de email (exclusivo para platform_admins com MFA AAL2).
  if (body.action === "email_health") {
    const isAdmin = await isUserPlatformAdminAal2(user.id, token);
    if (!isAdmin) {
      return json({ error: "acesso reservado a administradores com 2FA (AAL2) ativo" }, 403, cors);
    }

    const brevoHealth = await checkBrevoAccountHealth(brevoKey);
    let billingWebhookConfigured = Boolean(
      BILLING_WEBHOOK_SECRET && BILLING_WEBHOOK_SECRET.length >= 32,
    );
    if (billingWebhookConfigured && adminClient) {
      try {
        const { data: vaultSecret } = await adminClient.rpc("get_vault_secret", {
          secret_name: "billing_notify_webhook_secret",
        });
        if (typeof vaultSecret !== "string" || vaultSecret.length < 32) {
          billingWebhookConfigured = false;
        }
      } catch {
        // mantém check da edge env se Vault RPC não existir em ambiente antigo
      }
    }

    return json(
      {
        brevoConfigured: brevoHealth.configured,
        brevoValid: brevoHealth.valid,
        brevoAccountEmail: brevoHealth.accountEmail ?? null,
        brevoPlanType: brevoHealth.planType ?? null,
        brevoError: brevoHealth.error ?? null,
        brevoFromEmail: BREVO_FROM_EMAIL?.trim() || null,
        brevoFromName: BREVO_FROM_NAME?.trim() || "Ghost Profile",
        resendConfigured: Boolean(resendKey),
        resendFrom: RESEND_FROM?.trim() || null,
        billingWebhookConfigured,
        checkedAt: new Date().toISOString(),
      },
      200,
      cors,
    );
  }

  const event = body.event;
  if (!event || !isValidEvent(event)) {
    return json({ error: "evento inválido" }, 400, cors);
  }

  if (event.type === "admin_test_email") {
    const isAdmin = await isUserPlatformAdminAal2(user.id, token);
    if (!isAdmin) {
      return json({ error: "acesso reservado a administradores com 2FA (AAL2) ativo" }, 403, cors);
    }
  }

  // 3) Enviar com fallback (Brevo primário -> Resend fallback), SEMPRE para `user.email`.
  const emailData = buildEmail(event);
  const result = await sendEmailWithFallback(
    { to: user.email, ...emailData },
    {
      brevoKey,
      brevoFromEmail: BREVO_FROM_EMAIL,
      brevoFromName: BREVO_FROM_NAME,
      resendKey,
      resendFrom: RESEND_FROM,
    },
  );

  return json(result, 200, cors);
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function isValidEvent(event: unknown): event is NotificationEvent {
  if (typeof event !== "object" || event === null) return false;
  const e = event as Record<string, unknown>;
  switch (e.type) {
    case "publish_success":
      return typeof e.topic === "string" && typeof e.entryId === "string" && typeof e.contentId === "string";
    case "publish_failure":
      return typeof e.topic === "string" && typeof e.entryId === "string" && typeof e.error === "string";
    case "billing_request_submitted":
      return typeof e.plan === "string" && typeof e.amountKz === "number" && typeof e.paymentRef === "string";
    case "billing_request_decided":
      return typeof e.plan === "string" && typeof e.amountKz === "number" && typeof e.approved === "boolean";
    case "admin_test_email":
      return e.note === undefined || typeof e.note === "string";
    case "linkedin_token_expiring":
      return (
        typeof e.workspaceName === "string" &&
        e.workspaceName.trim().length > 0 &&
        typeof e.daysRemaining === "number" &&
        Number.isFinite(e.daysRemaining) &&
        typeof e.expiresAt === "string" &&
        e.expiresAt.trim().length > 0
      );
    default:
      return false;
  }
}
