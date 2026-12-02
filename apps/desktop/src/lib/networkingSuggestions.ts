/**
 * Sugestões de ação de networking (Fase B) — adaptador puro sobre as regras
 * determinísticas do domínio (approachGuard, RF-4.2). Sem IA configurada,
 * as sugestões são geradas offline a partir da fase/tier do contacto.
 */
import {
  applyRedactionRules,
  canRequestConnection,
  APPROACH_MIN_COMMENT_DAYS,
  type ApproachGuardInput,
  type Contact,
  type RedactionRule,
  type Workspace,
} from "@ghost/domain";
import { generateWithAiBridge } from "./aiBridge";

export type NetworkingMessageOperation =
  | "generate_cold_connection"
  | "generate_follow_up"
  | "generate_post_connect_dm"
  | "generate_dm_conversion"
  | "generate_strategic_comment";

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
      action: "Convite enviado — aguarda aceitação e prepara a primeira mensagem pós-ligação.",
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
          ? "Relação quente (Tier 3) — podes enviar convite de ligação agora, sem ciclo de comentários."
          : "Podes enviar convite de ligação (mínimo de 14 dias de comentário cumprido).";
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

/**
 * Gera uma mensagem de abordagem/networking usando os prompts do ai-gateway
 * quando autenticado online, com redação NDA pré-envio e fallback contextual
 * offline sem tópicos hardcoded.
 */
export async function generateNetworkingMessage(input: {
  workspace: Workspace;
  accessToken?: string;
  demo?: boolean;
  operation: NetworkingMessageOperation;
  contactName: string;
  company?: string;
  role?: string;
  detail?: string;
  topic?: string;
  redactionRules?: RedactionRule[];
}): Promise<{ text: string; source: "ai" | "offline"; redactedCount: number }> {
  const rules = input.redactionRules ?? [];
  const safeName = input.contactName.trim() || "Contacto";
  const firstName = safeName.split(/\s+/)[0] ?? "Olá";
  const niche =
    input.topic?.trim() ||
    input.workspace.profile?.niche?.trim() ||
    input.workspace.voice.audience?.trim() ||
    "estratégia e liderança";

  const sanitize = (raw: string): { text: string; changed: number } => {
    const out = applyRedactionRules(raw, rules);
    return { text: out, changed: out !== raw ? 1 : 0 };
  };
  const sContact = sanitize(
    [safeName, input.role, input.company].filter(Boolean).join(" — "),
  );
  const sTopic = sanitize(niche);
  const sDetail = sanitize(input.detail?.trim() ?? "");

  let totalRedacted = sContact.changed + sTopic.changed + sDetail.changed;

  if (!input.demo && input.accessToken) {
    const variables: Record<string, string> = {
      contact: sContact.text,
      topic: sTopic.text,
      detail: sDetail.text,
      insight: sDetail.text,
      postText: sDetail.text,
    };
    const res = await generateWithAiBridge({
      accessToken: input.accessToken,
      workspaceId: input.workspace.id,
      operation: input.operation,
      variables,
    });
    if (res.status === "ok" && res.text.trim()) {
      const checked = sanitize(res.text.trim());
      return {
        text: checked.text,
        source: "ai",
        redactedCount: totalRedacted + checked.changed,
      };
    }
  }

  const rolePart = input.role?.trim() ? ` como ${input.role.trim()}` : "";
  const companyPart = input.company?.trim() ? ` na ${input.company.trim()}` : "";
  let draft: string;
  switch (input.operation) {
    case "generate_cold_connection":
      draft = `Olá ${firstName}, tenho acompanhado o teu trabalho${rolePart}${companyPart}. Como também trabalho temas de ${sTopic.text}, fazia sentido ligarmo-nos por aqui.`;
      break;
    case "generate_follow_up":
      draft = `Olá ${firstName}, obrigado pela troca recente${sDetail.text ? ` sobre ${sDetail.text}` : ""}. Tenho explorado desafios em ${sTopic.text} e gostava de saber como estão a abordar isto${companyPart}.`;
      break;
    case "generate_post_connect_dm":
      draft = `Obrigado pela ligação, ${firstName}. Tenho partilhado notas práticas sobre ${sTopic.text} — que desafio tem ocupado mais a vossa equipa${companyPart} este trimestre?`;
      break;
    case "generate_strategic_comment":
      draft = `Excelente ponto${sDetail.text ? ` sobre ${sDetail.text}` : ""}. Na prática de ${sTopic.text}, a diferença costuma estar na consistência da execução semanal — o que mais mudou no vosso caso?`;
      break;
    case "generate_dm_conversion":
    default:
      draft = `Olá ${firstName}, reparei no teu percurso${rolePart}${companyPart}. Tenho aprofundado temas de ${sTopic.text} e partilhado casos práticos nesta área — faria sentido trocarmos 10 minutos de impressões na próxima semana?`;
      break;
  }

  const finalChecked = sanitize(draft);
  totalRedacted += finalChecked.changed;
  return {
    text: finalChecked.text,
    source: "offline",
    redactedCount: totalRedacted,
  };
}
