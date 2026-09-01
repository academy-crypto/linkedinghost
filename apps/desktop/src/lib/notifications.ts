/**
 * Notificações — evento disparado pelo scheduler (publicação) e potencialmente
 * por outros ciclos. Em modo demo (sem Resend API key) loga para o console.
 * Com Resend configurado, envia email transacional.
 *
 * A chave Resend NUNCA está no bundle (só via Vault/env server-side). Em
 * desktop, o utilizador pode configurar na Settings para ativar o envio real.
 */

export type NotificationEvent =
  | { type: "publish_success"; entryId: string; topic: string; contentId: string }
  | { type: "publish_failure"; entryId: string; topic: string; error: string };

export interface NotificationResult {
  sent: boolean;
  channel: "console" | "resend" | "none";
  error?: string;
}

let _resendKey: string | null = null;

/** Configura a chave da API Resend (chamado das Settings quando o utilizador insere). */
export function setResendApiKey(key: string | null): void {
  _resendKey = key;
}

export function getResendApiKey(): string | null {
  return _resendKey;
}

/**
 * Dispara uma notificação com base no evento.
 * Em modo demo (sem Resend key) loga para o console.
 */
export async function sendNotification(event: NotificationEvent): Promise<NotificationResult> {
  if (!_resendKey) {
    // Demo mode: loga para o console e devolve sent=false.
    const log = `[notifications] ${event.type}: ${event.topic} (${event.entryId.slice(0, 8)})`;
    if (event.type === "publish_failure") {
      console.warn(log, event.error);
    } else {
      console.info(log, event.contentId);
    }
    return { sent: false, channel: "console" };
  }

  // Modo real: envia via Resend API.
  try {
    const subject =
      event.type === "publish_success"
        ? `✅ Publicado: ${event.topic}`
        : `❌ Falha na publicação: ${event.topic}`;

    const text =
      event.type === "publish_success"
        ? `O seu conteúdo "${event.topic}" foi publicado com sucesso no LinkedIn.\n\nID: ${event.contentId}`
        : `O conteúdo "${event.topic}" falhou ao publicar.\n\nErro: ${event.error}`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${_resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Ghost Profile <noreply@ghostprofile.app>", // ToDo: configurável
        to: [], // ToDo: email do utilizador (vem do auth)
        subject,
        text,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "sem corpo");
      return { sent: false, channel: "resend", error: `Resend API error ${res.status}: ${body}` };
    }

    return { sent: true, channel: "resend" };
  } catch (e) {
    return { sent: false, channel: "resend", error: (e as Error).message };
  }
}

/**
 * Notifica o resultado de um ciclo de publicação.
 * Chamado pelo scheduler após `runPublishCycle`.
 */
export function notifyPublishCycle(result: { published: number; errors: number }, events: NotificationEvent[]): void {
  for (const event of events) {
    void sendNotification(event);
  }
  if (events.length === 0) {
    console.debug("[notifications] ciclo sem eventos para notificar");
  }
}