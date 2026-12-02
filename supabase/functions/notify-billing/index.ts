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
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405 });
  }

  // Rejeitar qualquer JWT de utilizador: esta função é estritamente webhook interno.
  if (req.headers.get("authorization")) {
    return new Response("unauthorized", { status: 401 });
  }

  // 0) Falha fechado: sem segredo (ou com um segredo curto demais para o ser),
  //    o webhook recusa tudo — nunca compara contra "" nem contra undefined.
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET.length < 32) {
    console.error(
      "notify-billing: BILLING_NOTIFY_WEBHOOK_SECRET ausente ou com menos de 32 caracteres — a função recusa correr",
    );
    return new Response("webhook não configurado", { status: 503 });
  }

  // 1) Autenticação do webhook via comparação SHA-256 em tempo constante.
  const secret = req.headers.get("x-webhook-secret") ?? "";
  if (!(await timingSafeEqualSha256(secret, WEBHOOK_SECRET))) {
    return new Response("unauthorized", { status: 401 });
  }

  // deno-lint-ignore no-explicit-any
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response("payload inválido", { status: 400 });
  }
  const payloadRecord = payload?.record;
  const old = payload?.old_record;
  const recordId = typeof payloadRecord?.id === "string" ? payloadRecord.id : "";
  if (!recordId) {
    return new Response("record id em falta", { status: 400 });
  }

  // 2) Re-ler a linha canónica da BD em vez de confiar no JSON do payload.
  const { data: canonicalRow, error: rowErr } = await admin
    .from("billing_requests")
    .select("*")
    .eq("id", recordId)
    .maybeSingle();
  if (rowErr || !canonicalRow) {
    return new Response("ignored", { status: 200 });
  }
  const record = canonicalRow as Record<string, unknown>;

  let workspaceName: string | undefined;
  let ownerId: string | null = null;
  if (typeof record.workspace_id === "string" && record.workspace_id) {
    try {
      const { data: wsRow } = await admin
        .from("workspaces")
        .select("name, owner_id")
        .eq("id", record.workspace_id)
        .maybeSingle();
      if (wsRow && typeof wsRow.name === "string" && wsRow.name.trim()) {
        workspaceName = wsRow.name.trim();
      }
      if (wsRow && typeof wsRow.owner_id === "string") {
        ownerId = wsRow.owner_id;
      }
    } catch {
      // fallback seguro abaixo
    }
  }

  const emailConfig = await resolveEmailConfig();
  const hasReceipt = Boolean(
    (typeof record.receipt_url === "string" && record.receipt_url.trim()) ||
    (typeof record.receipt_storage_path === "string" && record.receipt_storage_path.trim()),
  );

  const requestedBy = typeof record.requested_by === "string" ? record.requested_by : null;
  let requesterEmail: string | undefined;
  if (requestedBy) {
    try {
      const { data: reqUser } = await admin.auth.admin.getUserById(requestedBy);
      if (reqUser.user?.email) requesterEmail = reqUser.user.email;
    } catch {
      // fallback seguro
    }
  }

  const baseEmailInput = {
    requestType: typeof record.request_type === "string" ? record.request_type : undefined,
    plan: String(record.plan ?? ""),
    amountKz: Number(record.amount_kz ?? 0),
    paymentRef: typeof record.payment_ref === "string" ? record.payment_ref : "",
    billingCycle: typeof record.billing_cycle === "string" ? record.billing_cycle : undefined,
    boosterId: typeof record.booster_id === "string" ? record.booster_id : null,
    paymentMethod: typeof record.payment_method === "string" ? record.payment_method : undefined,
    notes: typeof record.notes === "string" ? record.notes : null,
    workspaceName,
    requesterEmail,
    approved: record.status === "approved",
    rejectionReason: typeof record.rejection_reason === "string" ? record.rejection_reason : null,
    hasReceipt,
  };

  const sendToUserIds = async (
    ids: string[],
    emailData: ReturnType<typeof buildBillingNotificationEmail>,
    tag: string,
  ) => {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    for (const id of uniqueIds) {
      const { data } = await admin.auth.admin.getUserById(id);
      const to = data.user?.email;
      if (!to) continue;
      try {
        const result = await sendEmailWithFallback({ to, ...emailData }, emailConfig);
        if (!result.sent) {
          console.error("notify-billing: email não enviado", tag, result.brevoError ?? result.error);
        }
      } catch (e) {
        console.error("notify-billing: envio falhou", tag, e);
      }
    }
  };

  if (payload?.type === "INSERT" && record.status === "pending") {
    const { data: adminRows } = await admin.from("platform_admins").select("user_id");
    const adminIds = (adminRows ?? []).map((r: { user_id: string }) => r.user_id);
    await sendToUserIds(
      adminIds,
      buildBillingNotificationEmail("billing_request_submitted", baseEmailInput),
      "billing_request_submitted",
    );

    const customerIds = [requestedBy ?? "", ownerId ?? ""].filter(Boolean);
    if (customerIds.length > 0) {
      await sendToUserIds(
        customerIds,
        buildBillingNotificationEmail("billing_request_confirmation", baseEmailInput),
        "billing_request_confirmation",
      );
    }
    return new Response("ok", { status: 200 });
  }

  if (
    payload?.type === "UPDATE" &&
    old?.status === "pending" &&
    ["approved", "rejected"].includes(String(record.status ?? ""))
  ) {
    const recipientIds = [requestedBy ?? "", ownerId ?? ""].filter(Boolean);
    if (recipientIds.length > 0) {
      await sendToUserIds(
        recipientIds,
        buildBillingNotificationEmail("billing_request_decided", baseEmailInput),
        "billing_request_decided",
      );
    }
    return new Response("ok", { status: 200 });
  }

  return new Response("ignored", { status: 200 });
});

async function timingSafeEqualSha256(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i]! ^ bb[i]!;
  }
  return diff === 0;
}
