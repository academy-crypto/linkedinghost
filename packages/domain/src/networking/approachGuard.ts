import type { Contact } from "../entities/contact.js";

/**
 * ApproachGuardService (RF-4.2) — regra "Parasitagem Ética" como restrição de
 * sistema, não como sugestão: não se envia um convite de conexão a um contacto
 * Tier 1/2 antes de existirem pelo menos 14 dias de atividade de comentário
 * registada nesse contacto (`commentActivityStartedAt`).
 *
 * Decisão documentada: se `connectionPhase` já for `connect_requested`,
 * `connected` ou `relationship`, a função devolve `allowed: false` com reason
 * "já conectado" — o convite já foi pedido (ou a relação já existe), e repetir
 * seria duplicar. Nunca se "permite" duplicar um convite.
 */

/** Dias mínimos de atividade de comentário exigidos antes do convite (RF-4.2). */
export const APPROACH_MIN_COMMENT_DAYS = 14;

export interface ApproachGuardInput {
  contact: Pick<Contact, "tier" | "connectionPhase" | "commentActivityStartedAt">;
  /** Momento de referência (ISO); default = agora. Injetável para testes. */
  now?: string;
}

export interface ApproachDecision {
  allowed: boolean;
  reason?: string;
}

export function canRequestConnection(input: ApproachGuardInput): ApproachDecision {
  const { tier, connectionPhase, commentActivityStartedAt } = input.contact;
  const now = input.now ?? new Date().toISOString();

  // Fase de conexão já iniciada (ou relação já existente) → nunca duplicar.
  if (
    connectionPhase === "connect_requested" ||
    connectionPhase === "connected" ||
    connectionPhase === "relationship"
  ) {
    return { allowed: false, reason: "já conectado" };
  }

  // Tier 3 (relação forte) → permite sempre, mesmo sem atividade registada.
  if (tier === 3) {
    return { allowed: true };
  }

  // Tier 1/2 → exige ≥14 dias de atividade de comentário.
  if (!commentActivityStartedAt) {
    return {
      allowed: false,
      reason: `sem atividade de comentário registada (mínimo ${APPROACH_MIN_COMMENT_DAYS} dias)`,
    };
  }
  const started = new Date(commentActivityStartedAt).getTime();
  const nowMs = new Date(now).getTime();
  const days = (nowMs - started) / (24 * 60 * 60 * 1000);
  // DOMAIN-01: um timestamp corrompido (ou `now` inválido) produz NaN, e
  // `NaN < 14` é false — sem este filtro o guard autorizaria silenciosamente o
  // convite. Dado que o schema pode não ter sido parsed na write path, o
  // próprio guard tem de ser defensivo.
  if (!Number.isFinite(days)) {
    return {
      allowed: false,
      reason: `atividade de comentário com timestamp inválido (mínimo ${APPROACH_MIN_COMMENT_DAYS} dias)`,
    };
  }
  if (days < APPROACH_MIN_COMMENT_DAYS) {
    return {
      allowed: false,
      reason: `atividade de comentário inferior a ${APPROACH_MIN_COMMENT_DAYS} dias`,
    };
  }
  return { allowed: true };
}
