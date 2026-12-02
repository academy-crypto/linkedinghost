/**
 * Notificações — evento disparado pelo ciclo de publicação.
 *
 * SEC-02 (fronteira server-side): o renderer NUNCA guarda nem usa a chave Resend.
 * - Sem `VITE_SUPABASE_URL` ou sem token de sessão → modo demo (log no console).
 * - Com sessão → chama a Edge Function `notify` com o JWT do utilizador; é a
 *   função, server-side, que lê a chave (env/Vault) e contacta o Resend.
 *
 * O padrão é idêntico ao `aiBridge` (IA): nenhum segredo no bundle; o token de
 * sessão autoriza a chamada. Ver supabase/functions/notify/index.ts.
 */

export type NotificationEvent =
  | { type: "publish_success"; entryId: string; topic: string; contentId: string }
  | { type: "publish_failure"; entryId: string; topic: string; error: string }
  /**
   * Fase 0.3: a entrada não foi publicada porque o lock pertence a outro processo
   * (ou não houve como obter lock). Não é uma falha — não deve gerar alerta de
   * erro nem contar como tal, senão um ciclo normal com dois workers parece avariado.
   */
  | { type: "publish_skipped"; entryId: string; topic: string; reason: string }
  | {
      type: "linkedin_token_expiring";
      workspaceName: string;
      daysRemaining: number;
      expiresAt: string;
    };

export interface NotificationResult {
  sent: boolean;
  /** "console" = demo local; "email" = enviado pela Edge Function; "none" = não configurado/erro. */
  channel: "console" | "email" | "none";
  error?: string;
}

function supabaseUrl(): string | undefined {
  return import.meta.env?.VITE_SUPABASE_URL as string | undefined;
}

/** Loga o evento no console (modo demo, sem cloud/token). */
function logToConsole(event: NotificationEvent): void {
  if (event.type === "linkedin_token_expiring") {
    console.warn(`[notifications] linkedin_token_expiring: ${event.workspaceName} (${event.daysRemaining}d)`);
    return;
  }
  const log = `[notifications] ${event.type}: ${event.topic} (${event.entryId.slice(0, 8)})`;
  if (event.type === "publish_failure") {
    console.warn(log, event.error);
  } else if (event.type === "publish_skipped") {
    // Informativo: outro worker tem o lock. Não é avaria.
    console.debug(log, event.reason);
  } else {
    console.info(log, event.contentId);
  }
}

/**
 * Dispara uma notificação.
 * @param event evento de publicação.
 * @param accessToken JWT da sessão Supabase. Ausente/sem env → modo demo (console).
 */
export async function sendNotification(
  event: NotificationEvent,
  accessToken?: string,
): Promise<NotificationResult> {
  const url = supabaseUrl();
  if (!url || !accessToken) {
    logToConsole(event);
    return { sent: false, channel: "console" };
  }

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/notify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ event }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "sem corpo");
      return { sent: false, channel: "none", error: `notify ${res.status}: ${body}` };
    }

    const data = (await res.json()) as Partial<NotificationResult>;
    return {
      sent: data.sent === true,
      channel: data.channel === "email" ? "email" : "none",
      error: data.error,
    };
  } catch (e) {
    return { sent: false, channel: "none", error: (e as Error).message };
  }
}

/**
 * Notifica o resultado de um ciclo de publicação.
 *
 * Nota da Fase 1: este caminho perdeu o chamador em produção quando o ciclo de
 * publicação saiu do renderer — corre server-side em `publish-scheduled`, que
 * notifica por outra via. Mantém-se testado para o caso de a app voltar a
 * publicar localmente.
 */
export function notifyPublishCycle(
  result: { published: number; errors: number },
  events: NotificationEvent[],
  accessToken?: string,
): void {
  for (const event of events) {
    void sendNotification(event, accessToken);
  }
  if (events.length === 0) {
    console.debug("[notifications] ciclo sem eventos para notificar");
  }
}

export interface EmailServiceHealth {
  brevoConfigured: boolean;
  brevoValid: boolean;
  brevoAccountEmail: string | null;
  brevoPlanType: string | null;
  brevoError: string | null;
  brevoFromEmail: string | null;
  brevoFromName: string;
  resendConfigured: boolean;
  resendFrom: string | null;
  billingWebhookConfigured: boolean;
  checkedAt: string;
}

export interface AdminTestEmailResult {
  sent: boolean;
  channel: "email" | "none";
  provider?: "brevo" | "resend";
  error?: string;
  brevoError?: string;
  resendError?: string;
}

/**
 * Consulta o estado real da integração de e-mail transacional (Brevo + Webhook de Faturação)
 * na Edge Function `notify`. Requer sessão de administrador da plataforma.
 */
export async function checkEmailServiceHealth(
  accessToken?: string,
): Promise<EmailServiceHealth | null> {
  const url = supabaseUrl();
  if (!url || !accessToken) return null;

  const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/notify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ action: "email_health" }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`Falha ao verificar serviço de e-mail (${res.status}): ${bodyText || "sem detalhe"}`);
  }

  return (await res.json()) as EmailServiceHealth;
}

/**
 * Envia um e-mail real de teste para o próprio e-mail do administrador autenticado,
 * devolvendo o provedor utilizado (`brevo` ou `resend`) e eventuais erros do servidor.
 */
export async function sendAdminTestEmail(
  accessToken?: string,
  note?: string,
): Promise<AdminTestEmailResult> {
  const url = supabaseUrl();
  if (!url || !accessToken) {
    return {
      sent: false,
      channel: "none",
      error: "Sessão cloud necessária para testar o envio de e-mail.",
    };
  }

  const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/notify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      event: {
        type: "admin_test_email",
        ...(note?.trim() ? { note: note.trim() } : {}),
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    return {
      sent: false,
      channel: "none",
      error: `Erro HTTP ${res.status}: ${bodyText || "falha no endpoint de notificação"}`,
    };
  }

  return (await res.json()) as AdminTestEmailResult;
}

/**
 * Envia (ou reenvia) por e-mail um convite pendente para o endereço gravado em `workspace_invitations`.
 */
export async function sendWorkspaceInvitationEmail(
  invitationId: string,
  accessToken?: string,
  appUrl?: string,
): Promise<NotificationResult> {
  const url = supabaseUrl();
  if (!url || !accessToken) {
    return { sent: false, channel: "console" };
  }

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/notify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: "workspace_invitation",
        invitationId,
        ...(appUrl ? { appUrl } : {}),
      }),
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => "sem detalhe");
      return { sent: false, channel: "none", error: `notify ${res.status}: ${bodyText}` };
    }

    const data = (await res.json()) as Partial<NotificationResult>;
    return {
      sent: data.sent === true,
      channel: data.channel === "email" ? "email" : "none",
      error: data.error,
    };
  } catch (e) {
    return { sent: false, channel: "none", error: (e as Error).message };
  }
}

/**
 * Envia um alerta proativo por e-mail sobre expiração próxima/vencida da ligação LinkedIn.
 */
export async function sendLinkedInExpiryAlertEmail(
  input: {
    workspaceName: string;
    daysRemaining: number;
    expiresAt: string;
  },
  accessToken?: string,
): Promise<NotificationResult> {
  return sendNotification(
    {
      type: "linkedin_token_expiring",
      workspaceName: input.workspaceName,
      daysRemaining: input.daysRemaining,
      expiresAt: input.expiresAt,
    },
    accessToken,
  );
}
