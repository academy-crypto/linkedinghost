// supabase/functions/notify-billing/index.ts
// Chamada por Database Webhooks do Supabase (INSERT e UPDATE em billing_requests)
//
// SEC-02: chaves Brevo/Resend só aqui, nunca no bundle do cliente.
// Corre com service_role. Não aceita JWT de utilizador, só o segredo do webhook.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendEmailWithFallback, type EmailProviderConfig } from "../notify/mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("BILLING_NOTIFY_WEBHOOK_SECRET");

const emailConfig: EmailProviderConfig = {
  brevoKey: Deno.env.get("BREVO_API_KEY") ?? undefined,
  brevoFromEmail: Deno.env.get("BREVO_FROM_EMAIL") ?? undefined,
  brevoFromName: Deno.env.get("BREVO_FROM_NAME") ?? undefined,
  resendKey: Deno.env.get("RESEND_API_KEY") ?? undefined,
  resendFrom: Deno.env.get("RESEND_FROM") ?? undefined,
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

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

  // 3) Resolver emails (só possível com service_role) e enviar.
  //    Uma falha de envio a um destinatário não pode impedir os outros.
  for (const id of recipientIds) {
    const { data } = await admin.auth.admin.getUserById(id);
    const to = data.user?.email;
    if (!to) continue;
    try {
      // 2.º argumento obrigatório: sem `EmailProviderConfig` o mailer lê
      // `config.brevoKey` de `undefined` e rebenta (P2-2).
      const result = await sendEmailWithFallback(buildBillingEmail(kind, record, to), emailConfig);
      if (!result.sent) {
        console.error("notify-billing: email não enviado", kind, result.error);
      }
    } catch (e) {
      console.error("notify-billing: envio falhou", kind, e);
    }
  }

  return new Response("ok", { status: 200 });
});

function buildBillingEmail(
  kind: "billing_request_submitted" | "billing_request_decided",
  record: Record<string, unknown>,
  to: string,
) {
  const plan = record.plan as string;
  const amountKz = record.amount_kz as number;
  const paymentRef = record.payment_ref as string;

  if (kind === "billing_request_submitted") {
    return {
      to,
      subject: `Novo pedido de pagamento pendente`,
      text: `Um pedido de pagamento foi submetido.\n\nPlano: ${plan}\nValor: ${amountKz} Kz\nReferência: ${paymentRef}`,
      html: `<p>Um pedido de pagamento foi submetido.</p>
             <ul>
               <li>Plano: <strong>${escapeHtml(plan)}</strong></li>
               <li>Valor: <strong>${amountKz} Kz</strong></li>
               <li>Referência: <strong>${escapeHtml(paymentRef)}</strong></li>
             </ul>`,
    };
  }

  const isApproved = record.status === "approved";
  const rejectionReason =
    !isApproved && typeof record.rejection_reason === "string"
      ? record.rejection_reason.trim()
      : "";
  const reasonText = rejectionReason ? `\nMotivo: ${rejectionReason}` : "";
  const reasonHtml = rejectionReason
    ? `\n             <li>Motivo: <strong>${escapeHtml(rejectionReason)}</strong></li>`
    : "";
  return {
    to,
    subject: `Pedido de pagamento ${isApproved ? "aprovado" : "rejeitado"}`,
    text: `O teu pedido de pagamento foi ${isApproved ? "aprovado" : "rejeitado"}.\n\nPlano: ${plan}\nValor: ${amountKz} Kz${reasonText}`,
    html: `<p>O teu pedido de pagamento foi <strong>${isApproved ? "aprovado" : "rejeitado"}</strong>.</p>
           <ul>
             <li>Plano: <strong>${escapeHtml(plan)}</strong></li>
             <li>Valor: <strong>${amountKz} Kz</strong></li>${reasonHtml}
           </ul>`,
  };
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (m) => {
    switch (m) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      case "'": return "&#39;";
      default: return m;
    }
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}
