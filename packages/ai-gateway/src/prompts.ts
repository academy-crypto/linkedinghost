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
