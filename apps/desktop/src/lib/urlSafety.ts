import type { Contact, Lead } from "@ghost/domain";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Valida e normaliza URLs externos apenas para http/https.
 * Bloqueia `javascript:`, `data:`, `vbscript:` e outros esquemas inseguros.
 */
export function sanitizeHttpUrl(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed);
  const candidate =
    !hasScheme && (/^(www\.|linkedin\.com\/)/i.test(trimmed) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed))
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidEmail(raw: string | undefined | null): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 320 && EMAIL_RE.test(trimmed);
}

export const LEAD_STATUS_LABELS_PT: Record<Lead["status"], string> = {
  new: "Descoberta",
  contacted: "Abordagem realizada",
  qualified: "Qualificado / Reunião",
  nurturing: "Em aquecimento",
  converted: "Convertido",
  lost: "Perdido",
};

export const LEAD_SOURCE_LABELS_PT: Record<Lead["source"], string> = {
  post_comment: "Comentário em post",
  dm_inbound: "DM recebida",
  connection_request: "Pedido de ligação",
  manual: "Manual",
  campaign: "Campanha",
};

export const CONTACT_PHASE_LABELS_PT: Record<Contact["connectionPhase"], string> = {
  observing: "A observar",
  commenting: "Em aquecimento",
  connect_requested: "Ligação pedida",
  connected: "Ligado",
  relationship: "Relação ativa",
};
