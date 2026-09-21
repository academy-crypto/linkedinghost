// mailer.ts — lógica de envio de email com fallback (Brevo primário -> Resend fallback).

export type NotificationEvent =
  | { type: "publish_success"; entryId: string; topic: string; contentId: string }
  | { type: "publish_failure"; entryId: string; topic: string; error: string }
  | { type: "billing_request_submitted"; plan: string; amountKz: number; paymentRef: string }
  | { type: "billing_request_decided"; plan: string; amountKz: number; approved: boolean };

export interface EmailData {
  subject: string;
  text: string;
  html?: string;
}

export function buildEmail(event: NotificationEvent): EmailData {
  if (event.type === "publish_success") {
    return {
      subject: `✅ Publicado: ${event.topic}`,
      text: `O seu conteúdo "${event.topic}" foi publicado com sucesso no LinkedIn.\n\nID: ${event.contentId}`,
      html: `<p>O seu conteúdo <strong>"${escapeHtml(event.topic)}"</strong> foi publicado com sucesso no LinkedIn.</p><p>ID: <code>${escapeHtml(event.contentId)}</code></p>`,
    };
  }
  if (event.type === "publish_failure") {
    return {
      subject: `❌ Falha na publicação: ${event.topic}`,
      text: `O conteúdo "${event.topic}" falhou ao publicar.\n\nErro: ${event.error}`,
      html: `<p>O conteúdo <strong>"${escapeHtml(event.topic)}"</strong> falhou ao publicar.</p><p>Erro: <code>${escapeHtml(event.error)}</code></p>`,
    };
  }
  if (event.type === "billing_request_submitted") {
    return {
      subject: `Novo pedido de pagamento pendente`,
      text: `Um pedido de pagamento foi submetido.\n\nPlano: ${event.plan}\nValor: ${event.amountKz} Kz\nReferência: ${event.paymentRef}`,
      html: `<p>Um pedido de pagamento foi submetido.</p>
             <ul>
               <li>Plano: <strong>${escapeHtml(event.plan)}</strong></li>
               <li>Valor: <strong>${event.amountKz} Kz</strong></li>
               <li>Referência: <strong>${escapeHtml(event.paymentRef)}</strong></li>
             </ul>`,
    };
  }
  if (event.type === "billing_request_decided") {
    const approved = event.approved;
    return {
      subject: `Pedido de pagamento ${approved ? "aprovado" : "rejeitado"}`,
      text: `O teu pedido de pagamento foi ${approved ? "aprovado" : "rejeitado"}.\n\nPlano: ${event.plan}\nValor: ${event.amountKz} Kz`,
      html: `<p>O teu pedido de pagamento foi <strong>${approved ? "aprovado" : "rejeitado"}</strong>.</p>
             <ul>
               <li>Plano: <strong>${escapeHtml(event.plan)}</strong></li>
               <li>Valor: <strong>${event.amountKz} Kz</strong></li>
             </ul>`,
    };
  }
  throw new Error(`Unknown event type: ${(event as any).type}`);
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

export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProviderConfig {
  brevoKey?: string;
  brevoFromEmail?: string;
  brevoFromName?: string;
  resendKey?: string;
  resendFrom?: string;
}

export interface SendEmailResult {
  sent: boolean;
  channel: "email" | "none";
  provider?: "brevo" | "resend";
  error?: string;
}

export async function sendEmailWithFallback(
  payload: EmailPayload,
  config: EmailProviderConfig,
  fetchFn: typeof fetch = fetch,
): Promise<SendEmailResult> {
  const { to, subject, text, html } = payload;

  // 1. Provedor primário: Brevo
  if (config.brevoKey) {
    try {
      const fromEmail = config.brevoFromEmail || "noreply@ghostprofile.app";
      const fromName = config.brevoFromName || "Ghost Profile";

      const body: Record<string, unknown> = {
        sender: { name: fromName, email: fromEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
      };
      if (html) {
        body.htmlContent = html;
      }

      const res = await fetchFn("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": config.brevoKey,
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        return { sent: true, channel: "email", provider: "brevo" };
      }

      const errText = await res.text().catch(() => "sem corpo");
      console.error(`notify: erro Brevo HTTP ${res.status}:`, errText);
    } catch (err) {
      console.error("notify: exceção no envio via Brevo:", err);
    }
  }

  // 2. Fallback: Resend
  if (config.resendKey) {
    try {
      const from = config.resendFrom || "Ghost Profile <noreply@ghostprofile.app>";

      const body: Record<string, unknown> = {
        from,
        to: [to],
        subject,
        text,
      };
      if (html) {
        body.html = html;
      }

      const res = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        return { sent: true, channel: "email", provider: "resend" };
      }

      const errText = await res.text().catch(() => "sem corpo");
      console.error(`notify: erro Resend HTTP ${res.status}:`, errText);
    } catch (err) {
      console.error("notify: exceção no envio via Resend:", err);
    }
  }

  // 3. Falha em ambos (ou nenhum configurado)
  const noKeysConfigured = !config.brevoKey && !config.resendKey;
  return {
    sent: false,
    channel: "none",
    error: noKeysConfigured
      ? "nenhum provedor de email configurado no servidor"
      : "falha ao enviar o email em todos os provedores",
  };
}
