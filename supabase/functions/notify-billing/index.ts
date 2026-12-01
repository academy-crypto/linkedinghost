// supabase/functions/notify-billing/index.ts
// Chamada por Database Webhooks / trigger pg_net do Supabase (INSERT e UPDATE em billing_requests)
//
// SEC-02: chaves Brevo/Resend só aqui, nunca no bundle do cliente.
// Corre com service_role. Não aceita JWT de utilizador, só o segredo do webhook.

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildBillingNotificationEmail,
  sendEmailWithFallback,
  type EmailProviderConfig,
} from "../notify/mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("BILLING_NOTIFY_WEBHOOK_SECRET");

const ENV_BREVO_KEY = Deno.env.get("BREVO_API_KEY") ?? undefined;
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL") ?? undefined;
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME") ?? undefined;
const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? undefined;
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? undefined;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

async function resolveEmailConfig(): Promise<EmailProviderConfig> {
  let brevoKey = ENV_BREVO_KEY;
  let resendKey = ENV_RESEND_KEY;

  if (!brevoKey) {
    try {
      const { data } = await admin.rpc("get_vault_secret", { secret_name: "BREVO_API_KEY" });
      if (typeof data === "string" && data.trim()) brevoKey = data.trim();
    } catch {
      // ignora se Vault não tiver a chave
    }
  }
  if (!resendKey) {
    try {
      const { data } = await admin.rpc("get_vault_secret", { secret_name: "RESEND_API_KEY" });
      if (typeof data === "string" && data.trim()) resendKey = data.trim();
    } catch {
      // ignora se Vault não tiver a chave
    }
  }

  return {
    brevoKey,
    brevoFromEmail: BREVO_FROM_EMAIL,
    brevoFromName: BREVO_FROM_NAME,
    resendKey,
    resendFrom: RESEND_FROM,
  };
}

Deno.serve(async (req: Request) => {
  // 0) Falha fechado: sem segredo (ou com um segredo curto demais para o ser),
  //    o webhook recusa tudo — nunca compara contra "" nem contra undefined.
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET.length < 32) {
    console.error(
      "notify-billing: BILLING_NOTIFY_WEBHOOK_SECRET ausente ou com menos de 32 caracteres — a função recusa correr",
    );
    return new Response("webhook não configurado", { status: 503 });
  }

  // 1) Autenticação do webhook: segredo partilhado, não JWT de utilizador.
  const secret = req.headers.get("x-webhook-secret") ?? "";
  if (!timingSafeEqual(secret, WEBHOOK_SECRET)) {
    return new Response("unauthorized", { status: 401 });
  }

  // deno-lint-ignore no-explicit-any
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response("payload inválido", { status: 400 });
  }
  const record = payload?.record;
  const old = payload?.old_record;

  // 2) Decidir destinatários conforme o evento.
  let recipientIds: string[] = [];
  let kind: "billing_request_submitted" | "billing_request_decided" | null = null;

  if (payload?.type === "INSERT" && record?.status === "pending") {
    kind = "billing_request_submitted";
    const { data } = await admin.from("platform_admins").select("user_id");
    recipientIds = (data ?? []).map((r: { user_id: string }) => r.user_id);
  } else if (
    payload?.type === "UPDATE" &&
    old?.status === "pending" &&
    ["approved", "rejected"].includes(record?.status) &&
    record?.requested_by
  ) {
    kind = "billing_request_decided";
    recipientIds = [record.requested_by];
  }

  if (!kind) return new Response("ignored", { status: 200 });

  // 3) Enriquecer contexto operacional (workspace + email do solicitante).
  let workspaceName: string | undefined;
  if (typeof record?.workspace_id === "string" && record.workspace_id) {
    try {
      const { data: wsRow } = await admin
        .from("workspaces")
        .select("name")
        .eq("id", record.workspace_id)
        .maybeSingle();
      if (wsRow && typeof wsRow.name === "string" && wsRow.name.trim()) {
        workspaceName = wsRow.name.trim();
      }
    } catch {
      // fallback seguro abaixo
    }
  }

  let requesterEmail: string | undefined;
  if (kind === "billing_request_submitted" && typeof record?.requested_by === "string" && record.requested_by) {
    try {
      const { data: reqUser } = await admin.auth.admin.getUserById(record.requested_by);
      if (reqUser.user?.email) {
        requesterEmail = reqUser.user.email;
      }
    } catch {
      // fallback seguro
    }
  }

  const emailConfig = await resolveEmailConfig();
  const hasReceipt = Boolean(
    (typeof record?.receipt_url === "string" && record.receipt_url.trim()) ||
    (typeof record?.receipt_storage_path === "string" && record.receipt_storage_path.trim()),
  );

  const emailData = buildBillingNotificationEmail(kind, {
    plan: String(record?.plan ?? ""),
    amountKz: Number(record?.amount_kz ?? 0),
    paymentRef: typeof record?.payment_ref === "string" ? record.payment_ref : "",
    billingCycle: typeof record?.billing_cycle === "string" ? record.billing_cycle : undefined,
    paymentMethod: typeof record?.payment_method === "string" ? record.payment_method : undefined,
    notes: typeof record?.notes === "string" ? record.notes : null,
    workspaceName,
    requesterEmail,
    approved: record?.status === "approved",
    rejectionReason: typeof record?.rejection_reason === "string" ? record.rejection_reason : null,
    hasReceipt,
  });

  // 4) Resolver emails (só possível com service_role) e enviar.
  //    Uma falha de envio a um destinatário não pode impedir os outros.
  for (const id of recipientIds) {
    const { data } = await admin.auth.admin.getUserById(id);
    const to = data.user?.email;
    if (!to) continue;
    try {
      const result = await sendEmailWithFallback({ to, ...emailData }, emailConfig);
      if (!result.sent) {
        console.error("notify-billing: email não enviado", kind, result.brevoError ?? result.error);
      }
    } catch (e) {
      console.error("notify-billing: envio falhou", kind, e);
    }
  }

  return new Response("ok", { status: 200 });
});

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}
