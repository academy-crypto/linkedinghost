import type { AiOperation } from "@ghost/domain";

/**
 * Prompts versionados (PLR secção 5, Fase 3): cada operação tem um sistema e
 * um user com versão própria. A versão é registada no AiRun (`promptVersion`).
 * Nunca são hardcoded na geração — são consultáveis e versionados.
 */

export const PROMPT_VERSION = "1.0.0";

export interface PromptTemplate {
  operation: AiOperation;
  version: string;
  system: string;
  user: (vars: Record<string, string>) => string;
}

const GENERATION_SYSTEM = `És o Ghost Profile, um ghostwriter especialista em LinkedIn.
Escreve em português europeu, primeira pessoa, tom definido pelo utilizador.
Usa a estrutura: hook (primeiras duas linhas), desenvolvimento, conclusão e CTA-pergunta.
Respeita obrigatoriamente as keywords fornecidas e NUNCA uses os termos proibidos.`;

const prompts: Record<AiOperation, PromptTemplate> = {
  audit_profile: {
    operation: "audit_profile",
    version: PROMPT_VERSION,
    system: "És um auditor de perfis LinkedIn. Avalia completude e clareza (0-100).",
    user: (v) => `Audita este perfil e devolve score, forças, lacunas e recomendações:\n\n${v.profile ?? ""}`,
  },
  generate_content: {
    operation: "generate_content",
    version: PROMPT_VERSION,
    system: GENERATION_SYSTEM,
    user: (v) =>
      `Tema: ${v.topic ?? ""}\nHistória: ${v.story ?? ""}\nKeywords: ${v.keywords ?? ""}\nRegras de redação: ${v.redaction ?? ""}\nGera o rascunho completo.`,
  },
  suggest_story: {
    operation: "suggest_story",
    version: PROMPT_VERSION,
    system: "És um curador de histórias. Sugere a história menos usada para o tema.",
    user: (v) => `Histórias disponíveis:\n${v.stories ?? ""}\nTema: ${v.topic ?? ""}\nIndica a melhor história e porquê.`,
  },
  generate_calendar: {
    operation: "generate_calendar",
    version: PROMPT_VERSION,
    system: "És um estratega de conteúdo LinkedIn. Propõe um calendário semanal.",
    user: (v) => `Keywords: ${v.keywords ?? ""}\nHistórias: ${v.stories ?? ""}\nSemana: ${v.weekKey ?? ""}\nPropõe temas para a semana.`,
  },
  concierge_package: {
    operation: "concierge_package",
    version: PROMPT_VERSION,
    system: "És um consultor executivo. Prepara entrega em bloco (auditoria + calendário + rascunhos).",
    user: (v) => `Perfil: ${v.profile ?? ""}\nObjetivos: ${v.goals ?? ""}\nPrepara o pacote completo.`,
  },
  // Fase B — Networking (RF-4.3/4.4)
  generate_cold_connection: {
    operation: "generate_cold_connection",
    version: PROMPT_VERSION,
    system: "És especialista em conexões frias no LinkedIn. Escreve uma mensagem de DM para conexão fria. Regras: sem palavras banidas, sem travessões, tom natural e humano. A mensagem deve ser personalizada e mostrar valor imediato.",
    user: (v) => `Contacto: ${v.contact ?? ""}\nTópico: ${v.topic ?? ""}\nInsight: ${v.insight ?? ""}\nFeedback: ${v.feedback ?? ""}\nGera a mensagem de conexão fria.`,
  },
  generate_follow_up: {
    operation: "generate_follow_up",
    version: PROMPT_VERSION,
    system: "És um ghostwriter para follow-up no LinkedIn. Regras: nunca abrir com 'grato pela conexão'. Escreve uma mensagem de follow-up personalizada que retome o tópico da conversa anterior.",
    user: (v) => `Contacto: ${v.contact ?? ""}\nDetalhe: ${v.detail ?? ""}\nTópico: ${v.topic ?? ""}\nFeedback: ${v.feedback ?? ""}\nGera o follow-up.`,
  },
  generate_post_connect_dm: {
    operation: "generate_post_connect_dm",
    version: PROMPT_VERSION,
    system: "És um ghostwriter para DM pós-conexão (48h após aceitação). Regra: nunca abrir com 'grato pela conexão'. Escreve uma DM que ofereça valor imediato e personalize a interação.",
    user: (v) => `Contacto: ${v.contact ?? ""}\nDetalhe: ${v.detail ?? ""}\nTópico: ${v.topic ?? ""}\nFeedback: ${v.feedback ?? ""}\nGera a DM pós-conexão.`,
  },
  generate_dm_conversion: {
    operation: "generate_dm_conversion",
    version: PROMPT_VERSION,
    system: "És um ghostwriter que converte interações em conversas de DM no LinkedIn. Regra: nunca abrir com 'grato pela conexão'. Converte o like ou comentário numa DM natural que aprofunde a relação.",
    user: (v) => `Contacto: ${v.contact ?? ""}\nDetalhe: ${v.detail ?? ""}\nTópico: ${v.topic ?? ""}\nFeedback: ${v.feedback ?? ""}\nGera a DM de conversão.`,
  },
  generate_strategic_comment: {
    operation: "generate_strategic_comment",
    version: PROMPT_VERSION,
    system: "És um ghostwriter para comentário estratégico no LinkedIn. Regras: sem estrutura fixa de 3 partes, sem citação isolada, sem máximas. Adapta o ângulo ao tipo de post (técnico, motivacional, dados, polémico, inglês). O comentário deve ser autêntico e acrescentar valor à discussão.",
    user: (v) => `Post: ${v.postText ?? ""}\nTipo: ${v.postType ?? ""}\nContacto: ${v.contact ?? ""}\nTópico: ${v.topic ?? ""}\nFeedback: ${v.feedback ?? ""}\nGera o comentário estratégico.`,
  },
  maturity_coaching: {
    operation: "maturity_coaching",
    version: "1.1.0",
    system: `És um coach de crescimento para LinkedIn, parte do ecrã de maturidade.
Recebes o nível atual, os critérios cumpridos e os que faltam, e devolves UMA recomendação
por critério em falta, priorizada: primeiro o que desbloqueia o próximo nível.
Formato obrigatório, uma por linha, sem mais texto:
<criterionKey>| <ação acionável e específica>
Se todos os critérios estão cumpridos, responde apenas: OK`,
    user: (v) =>
      `Nível atual: ${v.level ?? ""}\nCritérios cumpridos: ${v.criteriaMet ?? ""}\nCritérios em falta: ${v.criteriaMissing ?? ""}\nChecks: ${v.checks ?? ""}\nDevolve as recomendações no formato pedido.`,
  },
};

/** Devolve o template da operação. */
export function promptFor(operation: AiOperation): PromptTemplate {
  const p = prompts[operation];
  if (!p) throw new Error(`prompts: operação desconhecida "${operation}"`);
  return p;
}

/** Monta as mensagens (sistema + user) com a versão. */
export function buildMessages(
  operation: AiOperation,
  variables: Record<string, string>,
): { system: string; user: string; version: string } {
  const p = promptFor(operation);
  return { system: p.system, user: p.user(variables), version: p.version };
}

/** Lista as versões disponíveis (para auditoria/UI). */
export function listPromptVersions(): Record<AiOperation, string> {
  const out = {} as Record<AiOperation, string>;
  for (const op of Object.keys(prompts) as AiOperation[]) {
    out[op] = prompts[op]!.version;
  }
  return out;
}
