/**
 * Sugestões de ação de networking (Fase B) — adaptador puro sobre as regras
 * determinísticas do domínio (approachGuard, RF-4.2). Sem IA configurada,
 * as sugestões são geradas offline a partir da fase/tier do contacto.
 */
import {
  canRequestConnection,
  APPROACH_MIN_COMMENT_DAYS,
  type ApproachGuardInput,
} from "@ghost/domain";
import type { Contact } from "@ghost/domain";

export interface NetworkingSuggestion {
  contactId: string;
  name: string;
  phase: Contact["connectionPhase"];
  tier: Contact["tier"];
  action: string;
  /** Gerado offline (sem provedor de IA) — marcado na UI como tal. */
  source: "offline";
  allowed: boolean;
  reason?: string;
}

/** Próxima ação sugerida para um contacto, com base na fase e no approachGuard. */
export function suggestNextAction(
  contact: Contact,
  now?: string,
): NetworkingSuggestion {
  const guard: ApproachGuardInput = {
    contact: {
      tier: contact.tier,
      connectionPhase: contact.connectionPhase,
      commentActivityStartedAt: contact.commentActivityStartedAt,
    },
    now,
  };

  // Já conectado → relação em curso.
  if (contact.connectionPhase === "connected" || contact.connectionPhase === "relationship") {
    return {
      contactId: contact.id,
      name: contact.name,
      phase: contact.connectionPhase,
      tier: contact.tier,
      action: "Manter relação: comenta e interage nos próximos posts.",
      source: "offline",
      allowed: true,
    };
  }

  // Fase de convite: respeitar a regra da parasitagem ética.
  const decision = canRequestConnection(guard);
  if (contact.connectionPhase === "connect_requested") {
    return {
      contactId: contact.id,
      name: contact.name,
      phase: contact.connectionPhase,
      tier: contact.tier,
      action: "Convite enviado — espera aceitação e prepara a primeira mensagem pós-conexão.",
      source: "offline",
      allowed: false,
      reason: "convite já enviado",
    };
  }

  if (contact.connectionPhase === "commenting" || contact.connectionPhase === "observing") {
    if (decision.allowed) {
      // CRM-11: a frase "mínimo de 14 dias cumprido" é falsa para Tier 3,
      // que o guard dispensa do ciclo de comentários por ser relação quente.
      const action =
        contact.tier === 3
          ? "Relação quente (Tier 3) — podes pedir conexão agora, sem ciclo de comentários."
          : "Pode enviar convite de conexão (mínimo de 14 dias de comentário cumprido).";
      return {
        contactId: contact.id,
        name: contact.name,
        phase: contact.connectionPhase,
        tier: contact.tier,
        action,
        source: "offline",
        allowed: true,
      };
    }
    const reason =
      contact.commentActivityStartedAt === null
        ? `sem atividade de comentário registada (mínimo ${APPROACH_MIN_COMMENT_DAYS} dias)`
        : `atividade de comentário ainda inferior a ${APPROACH_MIN_COMMENT_DAYS} dias`;
    return {
      contactId: contact.id,
      name: contact.name,
      phase: contact.connectionPhase,
      tier: contact.tier,
      action: `Continuar a comentar estrategicamente — ${reason}.`,
      source: "offline",
      allowed: false,
      reason,
    };
  }

  return {
    contactId: contact.id,
    name: contact.name,
    phase: contact.connectionPhase,
    tier: contact.tier,
    action: "Definir próximo passo para este contacto.",
    source: "offline",
    allowed: true,
  };
}
