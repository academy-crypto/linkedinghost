// mailer.ts — lógica de envio de email com fallback (Brevo primário -> Resend fallback)
// e formatação personalizada por operação de faturação/notificação.

export type NotificationEvent =
  | { type: "publish_success"; entryId: string; topic: string; contentId: string }
  | { type: "publish_failure"; entryId: string; topic: string; error: string }
  | {
      type: "billing_request_submitted";
      plan: string;
      amountKz: number;
      paymentRef: string;
      billingCycle?: string;
      paymentMethod?: string;
      notes?: string | null;
      workspaceName?: string;
      requesterEmail?: string;
    }
  | {
      type: "billing_request_decided";
      plan: string;
      amountKz: number;
      approved: boolean;
      paymentRef?: string;
      billingCycle?: string;
      paymentMethod?: string;
      notes?: string | null;
      workspaceName?: string;
      rejectionReason?: string | null;
    }
  | {
      type: "admin_test_email";
      adminEmail?: string;
      note?: string;
    }
  | {
      type: "workspace_invitation";
      workspaceName: string;
      role: "admin" | "member";
      inviterEmail?: string;
      appUrl?: string;
    }
  | {
      type: "linkedin_token_expiring";
      workspaceName: string;
      daysRemaining: number;
      expiresAt: string;
    };

export interface EmailData {
  subject: string;
  text: string;
  html?: string;
}

const PLAN_LABELS: Record<string, string> = {
  free: "Gratuito",
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  transferencia: "Transferência Bancária (IBAN)",
  multicaixa_express: "Multicaixa Express",
  unitel_money: "UNITEL Money",
  referencia: "Pagamento por Referência",
};

export function formatKzPt(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const formatted = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${formatted} Kz`;
}

export function formatPaymentMethodPt(method?: string | null): string {
  if (!method) return "Pagamento";
  return PAYMENT_METHOD_LABELS[method.trim().toLowerCase()] ?? method;
}

const STRUCTURED_BOOSTER_LABELS: Record<string, string> = {
  mini: "Pack Mini (+25 créditos IA)",
  pro: "Pack Pro (+75 créditos IA)",
  master: "Pack Master (+200 créditos IA)",
};

export function detectBoosterLabel(notes?: string | null, boosterId?: string | null): string | null {
  const bId = (boosterId ?? "").trim().toLowerCase();
  if (bId && STRUCTURED_BOOSTER_LABELS[bId]) {
    return STRUCTURED_BOOSTER_LABELS[bId]!;
  }
  const n = (notes ?? "").trim();
  if (!n) return null;
  if (/(\+200[.,]?000([^0-9]|$)|pack\s*master)/i.test(n)) {
    return STRUCTURED_BOOSTER_LABELS.master!;
  }
  if (/(\+75[.,]?000([^0-9]|$)|pack\s*pro)/i.test(n)) {
    return STRUCTURED_BOOSTER_LABELS.pro!;
  }
  if (/(\+25[.,]?000([^0-9]|$)|pack\s*mini)/i.test(n)) {
    return STRUCTURED_BOOSTER_LABELS.mini!;
  }
  if (/booster/i.test(n)) {
    return "Recarga de créditos IA";
  }
  return null;
}

export function describeBillingOperationPt(input: {
  requestType?: string | null;
  plan?: string | null;
  billingCycle?: string | null;
  boosterId?: string | null;
  notes?: string | null;
}): {
  title: string;
  planLabel: string;
  cycleLabel: string;
  boosterLabel: string | null;
  isBoosterOnly: boolean;
} {
  const reqType = (input.requestType ?? "").trim().toLowerCase();
  const planCode = (input.plan ?? "").trim().toLowerCase();
  const planLabel = PLAN_LABELS[planCode] ?? (input.plan ? input.plan.toUpperCase() : "Plano");
  const cycleLabel = (input.billingCycle ?? "").trim().toLowerCase() === "annual" ? "Anual" : "Mensal";
  const boosterLabel = reqType === "plan" ? null : detectBoosterLabel(input.notes, input.boosterId);
  const isBoosterOnly = reqType === "booster" || (planCode === "free" && boosterLabel !== null);

  if (isBoosterOnly) {
    const label = boosterLabel ?? "Recarga de créditos IA";
    return {
      title: `Recarga ${label}`,
      planLabel,
      cycleLabel: "Recarga avulsa",
      boosterLabel: label,
      isBoosterOnly: true,
    };
  }

  if (boosterLabel) {
    return {
      title: `Plano ${planLabel} (${cycleLabel}) + ${boosterLabel}`,
      planLabel,
      cycleLabel,
      boosterLabel,
      isBoosterOnly: false,
    };
  }

  return {
    title: `Plano ${planLabel} (${cycleLabel})`,
    planLabel,
    cycleLabel,
    boosterLabel: null,
    isBoosterOnly: false,
  };
}

export function buildBillingNotificationEmail(
  kind: "billing_request_submitted" | "billing_request_confirmation" | "billing_request_decided",
  input: {
    requestType?: string | null;
    plan: string;
    amountKz: number;
    paymentRef?: string;
    billingCycle?: string;
    boosterId?: string | null;
    paymentMethod?: string;
    notes?: string | null;
    workspaceName?: string;
    requesterEmail?: string;
    approved?: boolean;
    rejectionReason?: string | null;
    hasReceipt?: boolean;
  },
): EmailData {
  const op = describeBillingOperationPt({
    requestType: input.requestType,
    plan: input.plan,
    billingCycle: input.billingCycle,
    boosterId: input.boosterId,
    notes: input.notes,
  });
  const amountFormatted = formatKzPt(input.amountKz);
  const methodLabel = formatPaymentMethodPt(input.paymentMethod);
  const refLabel = (input.paymentRef ?? "").trim() || "—";
  const wsLabel = (input.workspaceName ?? "").trim() || "Workspace cliente";

  if (kind === "billing_request_confirmation") {
    return {
      subject: `Pedido recebido: ${op.title} · Ref. ${refLabel}`,
      text:
        `Recebemos o teu pedido de faturação e comprovativo no Ghost Profile.\n\n` +
        `Operação: ${op.title}\n` +
        `Workspace: ${wsLabel}\n` +
        `Valor: ${amountFormatted}\n` +
        `Método: ${methodLabel}\n` +
        `Referência: ${refLabel}\n\n` +
        `A nossa equipa valida transferências e comprovativos manualmente em até 24h úteis. Podes acompanhar o estado em Planos & Subscrição.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.55;">
        <h2 style="margin:0 0 12px;font-size:18px;">Pedido de pagamento recebido</h2>
        <p style="margin:0 0 14px;">Recebemos o teu pedido referente a <strong>${escapeHtml(op.title)}</strong> para o workspace <strong>${escapeHtml(wsLabel)}</strong>.</p>
        <ul style="padding-left:18px;margin:0 0 14px;">
          <li>Valor: <strong>${escapeHtml(amountFormatted)}</strong></li>
          <li>Método: <strong>${escapeHtml(methodLabel)}</strong></li>
          <li>Referência: <code>${escapeHtml(refLabel)}</code></li>
        </ul>
        <p style="margin:16px 0 0;color:#4b5563;font-size:13px;">A validação manual ocorre em até 24h úteis. Acompanha o estado em <strong>Planos &amp; Subscrição</strong>.</p>
      </div>`,
    };
  }

  if (kind === "billing_request_submitted") {
    const notesClean = (input.notes ?? "").trim();
    const receiptLine =
      input.hasReceipt === undefined
        ? ""
        : `\nComprovativo: ${input.hasReceipt ? "Anexado" : "Sem anexo"}`;
    const receiptHtml =
      input.hasReceipt === undefined
        ? ""
        : `<li>Comprovativo: <strong>${input.hasReceipt ? "Anexado" : "Sem anexo"}</strong></li>`;
    const requesterLine = input.requesterEmail ? `\nSolicitante: ${input.requesterEmail}` : "";
    const requesterHtml = input.requesterEmail
      ? `<li>Solicitante: <strong>${escapeHtml(input.requesterEmail)}</strong></li>`
      : "";
    const notesLine = notesClean ? `\nNotas: ${notesClean}` : "";
    const notesHtml = notesClean
      ? `<p><strong>Notas do cliente:</strong> ${escapeHtml(notesClean)}</p>`
      : "";

    return {
      subject: `Novo pagamento pendente: ${op.title} · ${wsLabel} (${refLabel})`,
      text:
        `Foi submetido um novo pedido de faturação para revisão na Consola Administrativa.\n\n` +
        `Operação: ${op.title}\n` +
        `Workspace: ${wsLabel}${requesterLine}\n` +
        `Valor: ${amountFormatted}\n` +
        `Método: ${methodLabel}\n` +
        `Referência: ${refLabel}${receiptLine}${notesLine}\n\n` +
        `Acede à Consola de Administração > Faturação para validar o comprovativo e decidir.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.55;">
        <h2 style="margin:0 0 12px;font-size:18px;">Novo pagamento pendente para revisão</h2>
        <p style="margin:0 0 14px;">Foi submetido um novo pedido de faturação na plataforma <strong>Ghost Profile</strong>.</p>
        <ul style="padding-left:18px;margin:0 0 14px;">
          <li>Operação: <strong>${escapeHtml(op.title)}</strong></li>
          <li>Workspace: <strong>${escapeHtml(wsLabel)}</strong></li>
          ${requesterHtml}
          <li>Valor: <strong>${escapeHtml(amountFormatted)}</strong></li>
          <li>Método: <strong>${escapeHtml(methodLabel)}</strong></li>
          <li>Referência: <code>${escapeHtml(refLabel)}</code></li>
          ${receiptHtml}
        </ul>
        ${notesHtml}
        <p style="margin:16px 0 0;color:#4b5563;font-size:13px;">Acede à Consola de Administração &gt; Faturação para validar o comprovativo e aprovar ou rejeitar o pedido.</p>
      </div>`,
    };
  }

  const isApproved = Boolean(input.approved);
  const reasonClean = (input.rejectionReason ?? "").trim();

  if (isApproved) {
    const activationCopy = op.isBoosterOnly
      ? `Os créditos de ${op.boosterLabel ?? "IA"} já foram adicionados ao saldo do workspace "${wsLabel}".`
      : op.boosterLabel
        ? `O ${op.title} foi ativado e os créditos extra já estão disponíveis no workspace "${wsLabel}".`
        : `O ${op.title} foi ativado e já está disponível no workspace "${wsLabel}".`;

    return {
      subject: `Pagamento aprovado: ${op.title} · Ref. ${refLabel}`,
      text:
        `O teu pagamento foi validado com sucesso.\n\n` +
        `${activationCopy}\n\n` +
        `Operação: ${op.title}\n` +
        `Workspace: ${wsLabel}\n` +
        `Valor confirmado: ${amountFormatted}\n` +
        `Método: ${methodLabel}\n` +
        `Referência: ${refLabel}\n\n` +
        `Podes consultar o detalhe e o novo saldo em Planos & Subscrição na tua conta Ghost Profile.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.55;">
        <h2 style="margin:0 0 12px;font-size:18px;color:#065f46;">Pagamento aprovado</h2>
        <p style="margin:0 0 14px;">${escapeHtml(activationCopy)}</p>
        <ul style="padding-left:18px;margin:0 0 14px;">
          <li>Operação: <strong>${escapeHtml(op.title)}</strong></li>
          <li>Workspace: <strong>${escapeHtml(wsLabel)}</strong></li>
          <li>Valor confirmado: <strong>${escapeHtml(amountFormatted)}</strong></li>
          <li>Método: <strong>${escapeHtml(methodLabel)}</strong></li>
          <li>Referência: <code>${escapeHtml(refLabel)}</code></li>
        </ul>
        <p style="margin:16px 0 0;color:#4b5563;font-size:13px;">Podes consultar o estado da subscrição em <strong>Planos &amp; Subscrição</strong> na tua conta Ghost Profile.</p>
      </div>`,
    };
  }

  const reasonDisplay = reasonClean || "Não especificado pela equipa de faturação.";
  return {
    subject: `Pedido não aprovado (${op.title}) · Ref. ${refLabel}`,
    text:
      `O teu pedido de pagamento (${op.title}) referente ao workspace "${wsLabel}" foi rejeitado durante a validação.\n\n` +
      `Motivo da rejeição: ${reasonDisplay}\n\n` +
      `Detalhes da operação:\n` +
      `- Operação: ${op.title}\n` +
      `- Workspace: ${wsLabel}\n` +
      `- Valor declarado: ${amountFormatted}\n` +
      `- Método: ${methodLabel}\n` +
      `- Referência: ${refLabel}\n\n` +
      `Próximo passo: revê o motivo acima e reenvia o comprovativo em Planos & Subscrição ou contacta o Suporte com a referência ${refLabel}.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.55;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#991b1b;">Pedido de pagamento rejeitado</h2>
      <p style="margin:0 0 14px;">O teu pedido de pagamento referente a <strong>${escapeHtml(op.title)}</strong> no workspace <strong>${escapeHtml(wsLabel)}</strong> foi rejeitado durante a validação.</p>
      <div style="margin:0 0 16px;padding:12px 14px;border-left:4px solid #dc2626;background:#fef2f2;color:#7f1d1d;">
        <strong>Motivo indicado pela equipa:</strong><br />
        ${escapeHtml(reasonDisplay)}
      </div>
      <ul style="padding-left:18px;margin:0 0 14px;">
        <li>Operação: <strong>${escapeHtml(op.title)}</strong></li>
        <li>Workspace: <strong>${escapeHtml(wsLabel)}</strong></li>
        <li>Valor declarado: <strong>${escapeHtml(amountFormatted)}</strong></li>
        <li>Método: <strong>${escapeHtml(methodLabel)}</strong></li>
        <li>Referência: <code>${escapeHtml(refLabel)}</code></li>
      </ul>
      <p style="margin:16px 0 0;color:#4b5563;font-size:13px;">Próximo passo: revê o motivo acima e reenvia o comprovativo em <strong>Planos &amp; Subscrição</strong>, ou contacta o suporte indicando a referência <code>${escapeHtml(refLabel)}</code>.</p>
    </div>`,
  };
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
    return buildBillingNotificationEmail("billing_request_submitted", {
      plan: event.plan,
      amountKz: event.amountKz,
      paymentRef: event.paymentRef,
      billingCycle: event.billingCycle,
      paymentMethod: event.paymentMethod,
      notes: event.notes,
      workspaceName: event.workspaceName,
      requesterEmail: event.requesterEmail,
    });
  }
  if (event.type === "billing_request_decided") {
    return buildBillingNotificationEmail("billing_request_decided", {
      plan: event.plan,
      amountKz: event.amountKz,
      approved: event.approved,
      paymentRef: event.paymentRef,
      billingCycle: event.billingCycle,
      paymentMethod: event.paymentMethod,
      notes: event.notes,
      workspaceName: event.workspaceName,
      rejectionReason: event.rejectionReason,
    });
  }
  if (event.type === "admin_test_email") {
    const timestamp = new Date().toISOString();
    const note = event.note?.trim();
    return {
      subject: "Teste de e-mail transacional — Ghost Profile (Brevo)",
      text:
        `Este é um e-mail de verificação enviado pela Consola de Administração do Ghost Profile.\n\n` +
        `Data/Hora (UTC): ${timestamp}\n` +
        (note ? `Nota: ${note}\n` : "") +
        `\nSe recebeste esta mensagem, o envio transacional está operacional.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.55;">
        <h2 style="margin:0 0 10px;font-size:18px;">Teste de e-mail transacional — Ghost Profile</h2>
        <p style="margin:0 0 12px;">Este é um e-mail de diagnóstico disparado pela <strong>Consola de Administração &amp; Governança</strong>.</p>
        <p style="margin:0 0 12px;font-size:13px;color:#4b5563;">Data/Hora (UTC): <code>${escapeHtml(timestamp)}</code></p>
        ${note ? `<p style="margin:0 0 12px;">Nota: ${escapeHtml(note)}</p>` : ""}
        <p style="margin:0;color:#065f46;font-weight:600;">Se recebeste esta mensagem, a integração de e-mail transacional está operacional.</p>
      </div>`,
    };
  }
  if (event.type === "workspace_invitation") {
    const roleLabel = event.role === "admin" ? "Administrador" : "Membro";
    const appUrl = event.appUrl?.trim() || "https://linkedinghost-desktop.vercel.app/";
    const inviterLine = event.inviterEmail ? ` por ${event.inviterEmail}` : "";
    return {
      subject: `Convite para o workspace "${event.workspaceName}" — Ghost Profile`,
      text:
        `Foste convidado${inviterLine} para colaborar no workspace "${event.workspaceName}" no Ghost Profile com a função de ${roleLabel}.\n\n` +
        `Para aceitar o convite:\n` +
        `1. Acede a ${appUrl}\n` +
        `2. Cria conta ou entra com este mesmo endereço de e-mail\n` +
        `3. Aceita o convite pendente apresentado ao entrar.\n`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.6;">
        <h2 style="margin:0 0 12px;font-size:18px;">Convite para colaborar no Ghost Profile</h2>
        <p style="margin:0 0 12px;">Foste convidado${escapeHtml(inviterLine)} para aceder ao workspace <strong>${escapeHtml(event.workspaceName)}</strong> com a função de <strong>${escapeHtml(roleLabel)}</strong>.</p>
        <p style="margin:0 0 14px;">Para aceitar, acede à plataforma com este mesmo endereço de e-mail e confirma o convite pendente:</p>
        <p style="margin:0 0 18px;"><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 18px;background:#1e3a5f;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Aceder ao Ghost Profile</a></p>
        <p style="margin:0;color:#4b5563;font-size:13px;">Se não esperavas este convite, podes ignorar este e-mail em segurança.</p>
      </div>`,
    };
  }
  if (event.type === "linkedin_token_expiring") {
    const expired = event.daysRemaining <= 0;
    const expiryDate = new Date(event.expiresAt).toLocaleDateString("pt-PT");
    const statusText = expired
      ? `A autorização do LinkedIn no workspace "${event.workspaceName}" expirou (${expiryDate}).`
      : `A autorização do LinkedIn no workspace "${event.workspaceName}" expira em ${event.daysRemaining} dia(s) (${expiryDate}).`;
    return {
      subject: expired
        ? `[Ação necessária] Ligação LinkedIn expirada — ${event.workspaceName}`
        : `Aviso: ligação LinkedIn expira em ${event.daysRemaining}d — ${event.workspaceName}`,
      text:
        `${statusText}\n\n` +
        `Os tokens OAuth do LinkedIn têm validade de 60 dias. Abre Definições > Canais de Publicação no Ghost Profile e clica em "Reconectar LinkedIn" para evitar interrupções nas publicações agendadas.\n`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#111827;line-height:1.6;">
        <h2 style="margin:0 0 10px;font-size:18px;">${expired ? "Ligação LinkedIn expirada" : "Autorização LinkedIn a expirar"}</h2>
        <p style="margin:0 0 12px;">${escapeHtml(statusText)}</p>
        <p style="margin:0 0 12px;">Os tokens OAuth do LinkedIn têm validade de 60 dias. Acede a <strong>Definições &gt; Canais de Publicação</strong> e clica em <strong>Reconectar LinkedIn</strong> para manter o calendário ativo sem interrupções.</p>
      </div>`,
    };
  }
  throw new Error(`Unknown event type: ${(event as { type?: string }).type}`);
}

export function escapeHtml(str: string): string {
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
  replyTo?: string;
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
  brevoError?: string;
  resendError?: string;
}

export interface BrevoAccountHealth {
  configured: boolean;
  valid: boolean;
  accountEmail?: string;
  planType?: string;
  error?: string;
}

function summarizeHttpError(status: number, rawBody: string): string {
  const cleaned = rawBody.replace(/\s+/g, " ").trim().slice(0, 180);
  return cleaned ? `HTTP ${status}: ${cleaned}` : `HTTP ${status}`;
}

export async function checkBrevoAccountHealth(
  brevoKey?: string,
  fetchFn: typeof fetch = fetch,
): Promise<BrevoAccountHealth> {
  if (!brevoKey || !brevoKey.trim()) {
    return { configured: false, valid: false, error: "BREVO_API_KEY ausente" };
  }
  try {
    const res = await fetchFn("https://api.brevo.com/v3/account", {
      method: "GET",
      headers: {
        "api-key": brevoKey.trim(),
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        configured: true,
        valid: false,
        error: summarizeHttpError(res.status, errText),
      };
    }
    const data = (await res.json().catch(() => ({}))) as {
      email?: string;
      plan?: Array<{ type?: string }>;
    };
    return {
      configured: true,
      valid: true,
      accountEmail: typeof data.email === "string" ? data.email : undefined,
      planType: Array.isArray(data.plan) && typeof data.plan[0]?.type === "string"
        ? data.plan[0].type
        : undefined,
    };
  } catch (err) {
    return {
      configured: true,
      valid: false,
      error: err instanceof Error ? err.message : "Erro de rede ao contactar Brevo",
    };
  }
}

export async function sendEmailWithFallback(
  payload: EmailPayload,
  config: EmailProviderConfig,
  fetchFn: typeof fetch = fetch,
): Promise<SendEmailResult> {
  const { to, subject, text, html, replyTo } = payload;
  let brevoError: string | undefined;
  let resendError: string | undefined;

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
      if (replyTo) {
        body.replyTo = { email: replyTo };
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
      brevoError = summarizeHttpError(res.status, errText);
      console.error(`notify: erro Brevo ${brevoError}`);
    } catch (err) {
      brevoError = err instanceof Error ? err.message : "Exceção no envio via Brevo";
      console.error("notify: exceção no envio via Brevo:", err);
    }
  } else {
    brevoError = "BREVO_API_KEY não configurada";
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
      if (replyTo) {
        body.reply_to = replyTo;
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
        return { sent: true, channel: "email", provider: "resend", brevoError };
      }

      const errText = await res.text().catch(() => "sem corpo");
      resendError = summarizeHttpError(res.status, errText);
      console.error(`notify: erro Resend ${resendError}`);
    } catch (err) {
      resendError = err instanceof Error ? err.message : "Exceção no envio via Resend";
      console.error("notify: exceção no envio via Resend:", err);
    }
  } else {
    resendError = "RESEND_API_KEY não configurada";
  }

  // 3. Falha em ambos (ou nenhum configurado)
  const noKeysConfigured = !config.brevoKey && !config.resendKey;
  return {
    sent: false,
    channel: "none",
    error: noKeysConfigured
      ? "nenhum provedor de email configurado no servidor"
      : "falha ao enviar o email em todos os provedores",
    brevoError,
    resendError,
  };
}
