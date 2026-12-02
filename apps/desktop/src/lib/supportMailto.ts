import type { SupportRequestType } from "./appState";

/**
 * Pedido de demonstração/suporte/faturação/privacidade feito por um visitante SEM sessão
 * ou como fallback offline quando o utilizador já está autenticado.
 *
 * A edge function `submit-support` exige autenticação (SEC-02: o e-mail vem da
 * sessão, nunca do cliente), por isso quem ainda não tem conta compõe o pedido aqui
 * e a app abre o cliente de e-mail ou oferece cópia para webmail.
 */
export const SUPPORT_CONTACT_EMAIL = "comercial@ghostprofile.app";
export const PRIVACY_CONTACT_EMAIL = "privacidade@ghostprofile.app";

const TYPE_LABELS: Record<SupportRequestType, string> = {
  suporte: "Suporte técnico",
  faturacao: "Faturação & Kwanzas",
  demo: "Demonstração ou Plano Platinum",
  privacidade: "Privacidade & Dados Pessoais",
};

const MAILTO_SUBJECTS: Record<SupportRequestType, string> = {
  demo: "Pedido de demonstração - Ghost Profile",
  suporte: "Pedido de suporte - Ghost Profile",
  faturacao: "Apoio em Faturação & Kwanzas - Ghost Profile",
  privacidade: "Pedido de Privacidade & Dados (Lei 22/11 / RGPD) - Ghost Profile",
};

export interface SupportMailtoInput {
  name: string;
  email: string;
  type: SupportRequestType;
  message: string;
  workspaceName?: string;
}

export function getSupportTargetEmail(type: SupportRequestType): string {
  return type === "privacidade" ? PRIVACY_CONTACT_EMAIL : SUPPORT_CONTACT_EMAIL;
}

export function getSupportTypeLabel(type: SupportRequestType): string {
  return TYPE_LABELS[type] ?? TYPE_LABELS.suporte;
}

export function buildSupportPlainText(input: SupportMailtoInput): string {
  const lines = [
    `Nome: ${input.name.trim()}`,
    `E-mail para resposta: ${input.email.trim()}`,
    `Tipo: ${getSupportTypeLabel(input.type)}`,
  ];
  if (input.workspaceName?.trim()) {
    lines.push(`Workspace: ${input.workspaceName.trim()}`);
  }
  lines.push("", input.message.trim());
  return lines.join("\n");
}

export function buildSupportMailto(input: SupportMailtoInput): string {
  const targetEmail = getSupportTargetEmail(input.type);
  const subject = MAILTO_SUBJECTS[input.type] ?? MAILTO_SUBJECTS.suporte;
  const fullBody = buildSupportPlainText(input);

  // Evita ultrapassar o limite ~2000 caracteres de URL mailto em Windows/macOS/browsers
  const maxBodyChars = 1400;
  const safeBody =
    fullBody.length > maxBodyChars
      ? `${fullBody.slice(0, maxBodyChars)}\n\n[Texto truncado pelo limite do link e-mail — usa "Copiar texto do pedido" na app para colar a mensagem completa.]`
      : fullBody;

  return `mailto:${targetEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(safeBody)}`;
}
