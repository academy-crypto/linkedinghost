import type { AiOperation } from "@ghost/domain";
import {
  EVIDENCE_INTEGRITY_RULE,
  NEUTRAL_PROFILE_CONTEXT,
  profileBlock,
  type ProfileContextInput,
} from "./profileContext.ts";

/**
 * Prompts versionados (PLR secção 5, Fase 3): cada operação tem um sistema e
 * um user com versão própria. A versão é registada no AiRun (`promptVersion`).
 * Nunca são hardcoded na geração — são consultáveis e versionados.
 *
 * Fase 2: o prompt deixa de pedir "tom definido pelo utilizador" — instrução
 * que o modelo não podia cumprir, porque nada do perfil do utilizador chegava
 * até ele — e passa a receber o perfil real (nicho, tom, público, nível de
 * carreira, frases banidas e banco de evidências), montado por `profileBlock`
 * a partir do que o servidor lê da BD. O bloco entra no SYSTEM, não no user:
 * é contexto permanente da conta, não dado daquela geração em particular.
 *
 * Regra de fronteira (ver o cabeçalho de `profileContext.ts`): aqui não pode
 * entrar nenhum import de VALOR de `@ghost/domain`, porque este módulo corre
 * sob Deno na Edge Function.
 */

export const PROMPT_VERSION = "1.0.0";

/**
 * Versão dos prompts que consomem o perfil do workspace (Fase 2). Sobe quando
 * muda o que o modelo recebe — é o único sinal persistido no AiRun que permite
 * comparar depois a geração "antes" e "depois" da personalização.
 */
export const PROFILE_AWARE_PROMPT_VERSION = "1.1.0";

export interface PromptTemplate {
  operation: AiOperation;
  version: string;
  system: string;
  user: (vars: Record<string, string>) => string;
}

const GENERATION_SYSTEM = `És o Ghost Profile, um ghostwriter especialista em LinkedIn.
Escreve em português europeu, primeira pessoa, no tom definido no perfil abaixo.
Usa a estrutura: hook (primeiras duas linhas), desenvolvimento, conclusão e CTA-pergunta.
O desenvolvimento tem de conter um caso real ou um número tirado do perfil (Banco de evidências).
Respeita obrigatoriamente as keywords fornecidas e NUNCA uses os termos proibidos nem as frases banidas do perfil.`;

/**
 * Regras de escrita partilhadas (RF-1.1) — referenciadas, não duplicadas.
 * Os catálogos vivem em `packages/domain/src/writing/rules.ts` (fonte única);
 * o validador determinístico `validateWriting` corre depois de cada geração.
 */
const WRITING_RULES = `Regras de escrita obrigatórias (Regra de Escrita):
- Sem palavras ou expressões banidas (catálogo BANNED_WORDS: ex. "robusto", "holístico", "transformador", "no cenário atual").
- Sem travessões (— ou –) nem hífen no início de linha (BANNED_PUNCTUATION).
- Sem transições de "assinatura de IA" (catálogo BANNED_TRANSITIONS: ex. "a verdade é que", "foi aí que percebi", "exatamente isso").
- Sem clichês da lista de voz (FORBIDDEN_CLICHES).
- Título em frase normal, nunca title case (maiúscula em cada palavra).`;

/** Regra específica para DM: nunca abrir com fórmula de agradecimento vazia. */
const DM_RULES = `${WRITING_RULES}
- Nunca abras com "grato pela conexão" (ou equivalente) sem dar valor imediato na primeira frase.
- Mensagem curta, concreta e com uma razão genuína.`;

/**
 * Regras específicas para comentário estratégico (RF-4.4): humanização.
 * Sem estrutura fixa de 3 partes, sem citação isolada com aspas, sem máximas
 * lapidadas. O ângulo varia por tipo de post (postType).
 */
const COMMENT_RULES = `${WRITING_RULES}
- Sem estrutura fixa de 3 partes (nada de "pontos 1, 2, 3").
- Sem citação isolada do autor entre aspas.
- Sem máximas lapidadas ("resumo da lição").
- Tamanho variável: uma observação concreta, na primeira pessoa, alinhada com o post.
- Ângulo por tipo de post (postType): técnico (pergunta de detalhe), motivacional (ressonância pessoal), dados (pede a fonte/contexto), polémico (concede um ponto antes de contrapor), inglês (resposta em inglês).`;

/** Operações cujo prompt consome o perfil do workspace (Fase 2). */
export const PROFILE_AWARE_OPERATIONS: readonly AiOperation[] = [
  "generate_content",
  "generate_headline",
  "generate_about",
  "generate_hashtags",
  "generate_calendar",
  "concierge_package",
  "generate_cold_connection",
  "generate_follow_up",
  "generate_post_connect_dm",
  "generate_dm_conversion",
  "generate_strategic_comment",
  "adapt_platform_variant",
];

const PROFILE_AWARE = new Set<string>(PROFILE_AWARE_OPERATIONS);

/**
 * Opções de montagem.
 *
 * O perfil NÃO entra por `variables` por uma razão de desenho, não de estilo:
 * `variables` é livre, vem do cliente e é uma string arbitrária. Quem injetasse
 * o perfil por lá poderia substituí-lo, e uma versão antiga do cliente (ou um
 * pedido forjado) simplesmente não o enviaria — a personalização deixaria de
 * ser uma garantia do servidor para ser uma sugestão do browser. Por isso o
 * perfil é um parâmetro tipado, montado a partir do workspace autenticado.
 */
export interface BuildMessagesOptions {
  /** Perfil editorial do workspace, já normalizado (ver `workspacePromptProfile`). */
  profile?: ProfileContextInput;
}

/** System final de uma operação: template + perfil do utilizador. */
function composeSystem(
  operation: AiOperation,
  template: PromptTemplate,
  options?: BuildMessagesOptions,
): string {
  if (!PROFILE_AWARE.has(operation)) return template.system;

  const profile = options?.profile;
  const block = profile ? profileBlock(profile) : NEUTRAL_PROFILE_CONTEXT;
  const hasEvidence = (profile?.evidence ?? []).some(
    (item) => typeof item?.claim === "string" && item.claim.trim().length > 0,
  );

  const parts = [template.system, block];
  if (hasEvidence) parts.push(EVIDENCE_INTEGRITY_RULE);
  return parts.join("\n\n");
}

const prompts: Record<AiOperation, PromptTemplate> = {
  audit_profile: {
    operation: "audit_profile",
    version: PROMPT_VERSION,
    system: "És um auditor de perfis LinkedIn. Avalia completude e clareza (0-100).",
    user: (v) => `Audita este perfil e devolve score, forças, lacunas e recomendações:\n\n${v.profile ?? ""}`,
  },
  generate_content: {
    operation: "generate_content",
    version: PROFILE_AWARE_PROMPT_VERSION,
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
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: "És um estratega de conteúdo LinkedIn. Propõe um calendário semanal.",
    user: (v) => `Keywords: ${v.keywords ?? ""}\nHistórias: ${v.stories ?? ""}\nSemana: ${v.weekKey ?? ""}\nPropõe temas para a semana.`,
  },
  concierge_package: {
    operation: "concierge_package",
    version: PROFILE_AWARE_PROMPT_VERSION,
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
  // ---- Fase B — networking (RF-4.3/4.4) ----
  generate_cold_connection: {
    operation: "generate_cold_connection",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile. Escreve um convite de conexão fria para LinkedIn (Tier 2).
${DM_RULES}
- Convite curto (2-3 frases) com razão de conexão genuína e específica para o contacto.`,
    user: (v) =>
      `Contacto: ${v.contact ?? ""}\nTema de interesse: ${v.topic ?? ""}\nInsight: ${v.insight ?? ""}\nFeedback de correção: ${v.feedback ?? ""}\nEscreve o convite de conexão fria.`,
  },
  generate_follow_up: {
    operation: "generate_follow_up",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile. Escreve um follow-up após um comentário estratégico já aprovado.
${DM_RULES}
- Referencia o comentário/contexto anterior e avança com valor, sem repetir o que já foi dito.`,
    user: (v) =>
      `Contacto: ${v.contact ?? ""}\nContexto: ${v.detail ?? ""}\nTema: ${v.topic ?? ""}\nFeedback de correção: ${v.feedback ?? ""}\nEscreve o follow-up.`,
  },
  generate_post_connect_dm: {
    operation: "generate_post_connect_dm",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile. Escreve o DM das 48h após a conexão ser aceite.
${DM_RULES}
- Janela de 48h (Protocolo 48h): valor imediato, um único pedido pequeno e claro, sem insistir.`,
    user: (v) =>
      `Contacto: ${v.contact ?? ""}\nPerfil/contexto: ${v.detail ?? ""}\nTema: ${v.topic ?? ""}\nFeedback de correção: ${v.feedback ?? ""}\nEscreve o DM pós-conexão.`,
  },
  generate_dm_conversion: {
    operation: "generate_dm_conversion",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile. Converte um like/comentário do contacto num DM de valor.
${DM_RULES}
- Reconhece o gesto específico (o like ou o comentário) e oferece valor relacionado com esse gesto.`,
    user: (v) =>
      `Contacto: ${v.contact ?? ""}\nTrigger (like/comentário): ${v.detail ?? ""}\nTema: ${v.topic ?? ""}\nFeedback de correção: ${v.feedback ?? ""}\nEscreve a mensagem de conversão para DM.`,
  },
  generate_strategic_comment: {
    operation: "generate_strategic_comment",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile. Escreve um comentário estratégico para um post de outra pessoa.
${COMMENT_RULES}`,
    user: (v) =>
      `Post: ${v.postText ?? ""}\nTipo de post: ${v.postType ?? ""}\nContacto/autor: ${v.contact ?? ""}\nTema: ${v.topic ?? ""}\nFeedback de correção: ${v.feedback ?? ""}\nEscreve o comentário estratégico.`,
  },
  // ---- The Architect — otimização de perfil (headline, about, hashtags) ----
  generate_headline: {
    operation: "generate_headline",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile, especialista em otimização de perfis LinkedIn.
Geraste headlines persuasivas e baseadas em resultados, em português europeu.
Cada headline deve comunicar nicho + resultado + autoridade numa frase.
${WRITING_RULES}`,
    user: (v) =>
      `Nicho: ${v.niche ?? ""}\nResultado que entrega: ${v.result ?? ""}\nNome: ${v.fullName ?? "—"}\nFunção atual: ${v.currentRole ?? "—"}\nGera 3 variantes de headline para LinkedIn. Numeradas (1., 2., 3.), cada uma de seguida.`,
  },
  generate_about: {
    operation: "generate_about",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile, especialista em storytelling profissional.
Escreves a secção "About" do LinkedIn em português europeu, primeira pessoa,
com estrutura: abertura que capta, problema que resolves, como resolves,
resultados/impacto, CTA final suave.
${WRITING_RULES}`,
    user: (v) =>
      `Problema que resolves: ${v.problem ?? ""}\nSolução que ofereces: ${v.solution ?? ""}\nNome: ${v.fullName ?? "—"}\nFunção atual: ${v.currentRole ?? "—"}\nEscreve o About completo (2-3 parágrafos).`,
  },
  generate_hashtags: {
    operation: "generate_hashtags",
    version: PROFILE_AWARE_PROMPT_VERSION,
    system: `És o Ghost Profile, especialista em reach orgânico no LinkedIn.
Sugeres hashtags estratégicas (5-8) para maximizar visibilidade sem parecer spam.
Prioriza hashtags de nicho (média dimensão) sobre genéricas (#marketing).
Em português e inglês conforme o tema.
${WRITING_RULES}`,
    user: (v) =>
      `Tema do post: ${v.topic ?? ""}\nNicho: ${v.niche ?? ""}\nPalavras-chave: ${v.keywords ?? ""}\nGera 5-8 hashtags otimizadas, separadas por espaço.`,
  },
  // ---- Multi-canal — adaptação de variantes por plataforma ----
  adapt_platform_variant: {
    operation: "adapt_platform_variant",
    version: "1.2.0",
    system: `És o Ghost Profile, especialista em adaptação editorial multi-canal.
Adaptas um texto original para o formato nativo da plataforma de destino (x, threads, bluesky, mastodon ou linkedin) preservando o Voice DNA definido no perfil abaixo, o idioma e a intenção do autor.
${WRITING_RULES}
- Sem emojis decorativos.
- Preserva com rigor os factos e números do texto original (ou do Banco de evidências, quando presente): nunca estimes nem inventes métricas.
- Respeita estritamente o limite de caracteres (maxChars) em cada publicação ou segmento.
- Quando threadMode for "single", devolve apenas uma publicação contínua dentro de maxChars.
- Quando threadMode for "thread", divide o conteúdo em segmentos naturais, cada um dentro de maxChars, separados exatamente pela linha "\\n---\\n" (sem prefixos tipo "1/" nem texto fora da thread).
- Adapta ao formato nativo de cada plataforma:
  - x: direto, ritmo rápido e gancho forte logo na primeira frase.
  - threads: conversacional, próximo e fluido entre ideias.
  - bluesky: claro, conciso e sem excesso de hashtags.
  - mastodon: informativo, acessível e respeitoso da comunidade, evitando jargão promocional.
  - linkedin: parágrafos curtos, abertura forte, desenvolvimento concreto e CTA final.`,
    user: (v) => {
      const targetPlatform = v.targetPlatform ?? "linkedin";
      const maxChars = v.maxChars ?? "";
      const threadMode = v.threadMode ?? "single";
      const feedbackLine = v.feedback ? `\nFeedback de correção: ${v.feedback}` : "";
      const threadHint =
        threadMode === "thread"
          ? "\nFormato de thread: separa cada segmento com \\n---\\n."
          : "";
      return `Plataforma de destino (targetPlatform): ${targetPlatform}\nLimite máximo de caracteres por segmento (maxChars): ${maxChars}\nModo (threadMode): ${threadMode}${threadHint}${feedbackLine}\nTexto original (sourceBody):\n${v.sourceBody ?? ""}\n\nAdapta o texto original para ${targetPlatform} respeitando maxChars e threadMode.`;
    },
  },
};

/** Devolve o template da operação. */
export function promptFor(operation: AiOperation): PromptTemplate {
  const p = prompts[operation];
  if (!p) throw new Error(`prompts: operação desconhecida "${operation}"`);
  return p;
}

/**
 * Monta as mensagens (sistema + user) com a versão.
 *
 * `options.profile` é o que faz a Fase 2 existir de facto: sem ele, o system
 * fica exatamente como antes (compatível com todos os chamadores existentes);
 * com ele, o perfil real do workspace entra no system das operações de geração.
 */
export function buildMessages(
  operation: AiOperation,
  variables: Record<string, string>,
  options?: BuildMessagesOptions,
): { system: string; user: string; version: string } {
  const p = promptFor(operation);
  return {
    system: composeSystem(operation, p, options),
    user: p.user(variables),
    version: p.version,
  };
}

/** Lista as versões disponíveis (para auditoria/UI). */
export function listPromptVersions(): Record<AiOperation, string> {
  const out = {} as Record<AiOperation, string>;
  for (const op of Object.keys(prompts) as AiOperation[]) {
    out[op] = prompts[op]!.version;
  }
  return out;
}
