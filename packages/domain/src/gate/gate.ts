import {
  buildGateResult,
  type ContentGateResult,
  type GateCheck,
} from "../entities/gate.js";
import type { ContentItem } from "../entities/content.js";
import type { KeywordProfile } from "../entities/redaction.js";
import type { RedactionRule } from "../entities/redaction.js";
import { hasValidHook } from "./hooks.js";
import { getForbiddenClichés } from "./cliches.js";
import { EVIDENCE_GATE_CHECK_KEY, findUnsupportedNumbers, unsupportedNumbersMessage } from "./evidence.js";
import { BANNED_TRANSITIONS, BANNED_PUNCTUATION, isTitleCase } from "../writing/rules.js";
import { buildRedactionRegExp } from "../writing/applyRedaction.js";
import type { PromptEvidence } from "../entities/evidence.js";

/** Versão desta implementação do gate. Persistida em cada ContentGateResult. */
export const GATE_VERSION = "0.4.0";

/**
 * Entrada para a validação. O gate é puro: recebe o ContentItem gerado, o
 * perfil de keywords e as regras de redação ativas e devolve o resultado.
 */
export interface GateInput {
  /** O ContentItem gerado (lê-se body, structure, cta, hashtags e id). */
  content: ContentItem;
  keywordProfile: Pick<KeywordProfile, "priorityKeywords">;
  redactionRules: Pick<RedactionRule, "forbiddenTerm" | "isActive">[];
  /** Idioma do conteúdo — escolhe a lista de clichês. */
  language?: string;
  /**
   * Nível de referência ao empregador permitido (RF-5.1):
   * 0 = sem menção ("em contexto operacional angolano"),
   * 1 = setor ("no setor hoteleiro de luxo em Angola"),
   * 2 = escopo ("numa operação crítica com exposição pública em Luanda").
   * Nível 0 bloqueia qualquer nome da lista `blockedEmployerNames`.
   */
  employerReferenceLevel?: 0 | 1 | 2;
  /** Nomes de empregadores proibidos em conteúdo público (RF-5.1). */
  blockedEmployerNames?: string[];
  /**
   * Banco de evidências do workspace (Fase 2). Quando presente, o gate verifica
   * que nenhum número citado no texto está fora dele — é a defesa contra
   * métrica inventada pelo modelo. Omitido (`undefined`) = verificação não se
   * aplica (chamadores que ainda não têm evidências carregadas); lista vazia =
   * verificação ativa e nenhum número é autorizado.
   */
  evidence?: PromptEvidence[];
}

/** Mínimo de keywords do KeywordProfile exigidas no texto (PLR secção 3). */
export const MIN_KEYWORDS = 2;
/** Máximo de hashtags permitido (PLR secção 3). */
export const MAX_HASHTAGS = 5;

/** Número mínimo de parágrafos para considerar a narrativa em três atos. */
const MIN_ACT_PARAGRAPHS = 3;
/** Comprimento mínimo de cada ato derivado do corpo (caracteres). */
const MIN_ACT_LENGTH = 30;

/** Divide o corpo em parágrafos não vazios. */
export function splitParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n|\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Deriva uma estrutura de três atos a partir do corpo (para conteúdo sem estrutura explícita). */
function deriveActs(
  paragraphs: string[],
): { hook: string; development: string; conclusion: string } | null {
  if (paragraphs.length < MIN_ACT_PARAGRAPHS) return null;
  const hook = paragraphs[0] ?? "";
  const development = paragraphs.slice(1, -1).join("\n");
  const conclusion = paragraphs[paragraphs.length - 1] ?? "";
  if (
    hook.length < MIN_ACT_LENGTH ||
    development.length < MIN_ACT_LENGTH ||
    conclusion.length < MIN_ACT_LENGTH
  ) {
    return null;
  }
  return { hook, development, conclusion };
}

/** Conta palavras-chave (case-insensitive, substring) presentes no texto. */
export function countKeywordHits(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (const kw of keywords) {
    if (kw.trim().length === 0) continue;
    if (lower.includes(kw.trim().toLowerCase())) found.add(kw.trim().toLowerCase());
  }
  return found.size;
}

/** Extrai hashtags tanto do campo hashtags como as inline no corpo. */
export function collectHashtags(content: {
  hashtags: string[];
  body: string;
}): string[] {
  const inline = content.body.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const fromField = content.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`));
  return [...new Set([...inline, ...fromField])];
}

/** Verifica se algum termo proibido ativo aparece no texto. */
export function findRedactionHits(
  text: string,
  rules: Pick<RedactionRule, "forbiddenTerm" | "isActive">[],
): string[] {
  if (!text) return [];
  return rules
    .filter((r) => r.isActive)
    .map((r) => r.forbiddenTerm.trim())
    .filter((term) => {
      const re = buildRedactionRegExp(term, false);
      return re ? re.test(text) : false;
    });
}

/** Verifica se algum clichê proibido aparece no texto. */
export function findClichéHits(text: string, language: string): string[] {
  const lower = text.toLowerCase();
  return getForbiddenClichés(language).filter((c) => lower.includes(c));
}

/**
 * CTA específico = pergunta dirigida ao leitor (check `cta_specific`).
 * Requer CTA presente e suficientemente específico. «o que achas?» e
 * equivalentes genéricos são rejeitados mesmo terminando em «?» (RF-2.3).
 */
export function isCtaSpecific(cta: string | undefined): boolean {
  if (!cta) return false;
  const trimmed = cta.trim();
  if (trimmed.length < 15) return false;
  const lower = trimmed.toLowerCase();
  // Openers genéricos marcados nos docs — rejeitados mesmo com "?" (RF-2.3).
  const genericOpeners = ["o que achas", "o que acha"];
  if (genericOpeners.some((q) => lower.startsWith(q))) return false;
  if (trimmed.endsWith("?")) return true;
  const questionOpeners = [
    "o que você",
    "o que pensas",
    "o que pensa",
    "o que faria",
    "o que farias",
    "concordas",
    "concorda",
    "já pensaste",
    "já pensou",
    "será que",
    "que tal",
    "conta nos comentários",
    "diz nos comentários",
    "deixa nos comentários",
    "conta-me nos comentários",
    "partilha nos comentários",
    "compartilhe nos comentários",
  ];
  return questionOpeners.some((q) => lower.startsWith(q));
}

/**
 * O gate de validação (função separada do prompt de geração — PLR secção 3).
 * Corre a checklist completa e devolve um ContentGateResult.
 * Um ContentItem só pode ser `ready` com este resultado aprovado.
 */
export function runGate(input: GateInput): ContentGateResult {
  const { content, keywordProfile, redactionRules } = input;
  const language = input.language ?? "pt-PT";
  const employerReferenceLevel = input.employerReferenceLevel ?? 2;
  const blockedEmployerNames = input.blockedEmployerNames ?? [];
  const body = content.body ?? "";
  const paragraphs = splitParagraphs(body);
  const fullText = [
    body,
    content.cta ?? "",
    ...(content.structure ? [content.structure.hook, content.structure.development, content.structure.conclusion] : []),
  ].join("\n");

  const checks: GateCheck[] = [];

  // 1. Hook nas duas primeiras linhas, numa das cinco estruturas.
  const hookSource = content.structure?.hook ?? body;
  const hookPresent = hasValidHook(hookSource);
  checks.push({
    key: "hook_present",
    passed: hookPresent,
    message: hookPresent
      ? "Hook detetado nas primeiras linhas."
      : "Sem hook reconhecível nas duas primeiras linhas. Use uma das cinco estruturas: contradição, número+resultado, abertura de história, pergunta-desafio ou afirmação polarizante.",
  });

  // 2. Narrativa em três atos.
  const acts = content.structure ?? deriveActs(paragraphs);
  const threeActs =
    acts !== null &&
    acts.hook.trim().length >= 1 &&
    acts.development.trim().length >= 1 &&
    acts.conclusion.trim().length >= 1;
  checks.push({
    key: "three_acts",
    passed: threeActs,
    message: threeActs
      ? "Narrativa estruturada em três atos (hook, desenvolvimento, conclusão)."
      : "Conteúdo sem estrutura de três atos: faltam hook, desenvolvimento ou conclusão.",
  });

  // 3. Mínimo de 2 keywords do KeywordProfile.
  const priorityKeywords = keywordProfile.priorityKeywords ?? [];
  const keywordHits = countKeywordHits(fullText, priorityKeywords);
  const minKeywordsOk = keywordHits >= MIN_KEYWORDS;
  checks.push({
    key: "min_keywords",
    passed: minKeywordsOk,
    message: minKeywordsOk
      ? `${keywordHits} de ${MIN_KEYWORDS} keywords mínimas presentes.`
      : `Apenas ${keywordHits} keywords do perfil presentes (mínimo ${MIN_KEYWORDS}).`,
  });

  // 4. CTA como pergunta específica.
  const ctaSpecific = isCtaSpecific(content.cta);
  checks.push({
    key: "cta_specific",
    passed: ctaSpecific,
    message: ctaSpecific
      ? "CTA é uma pergunta específica ao leitor."
      : "CTA ausente ou genérico. Use uma pergunta específica (ex.: «Concordas? O que farias diferente?»).",
  });

  // 5. Máximo de 5 hashtags.
  const hashtagCount = collectHashtags(content).length;
  const hashtagsOk = hashtagCount <= MAX_HASHTAGS;
  checks.push({
    key: "max_hashtags",
    passed: hashtagsOk,
    message: hashtagsOk
      ? `${hashtagCount} hashtags (máximo ${MAX_HASHTAGS}).`
      : `${hashtagCount} hashtags excede o máximo de ${MAX_HASHTAGS}.`,
  });

  // 6. Ausência de termos de RedactionRule.
  const redactionHits = findRedactionHits(fullText, redactionRules);
  const redactionOk = redactionHits.length === 0;
  checks.push({
    key: "no_redaction_terms",
    passed: redactionOk,
    message: redactionOk
      ? "Nenhum termo proibido de redação presente."
      : `Termos proibidos encontrados: ${redactionHits.join(", ")}.`,
  });

  // 7. Ausência de clichês da lista de voz.
  const clichéHits = findClichéHits(fullText, language);
  const clichésOk = clichéHits.length === 0;
  checks.push({
    key: "no_forbidden_cliches",
    passed: clichésOk,
    message: clichésOk
      ? "Nenhum cliché proibido presente."
      : `Clichês proibidos encontrados: ${clichéHits.join("; ")}.`,
  });

  // 8. Ausência de referência ao empregador em conteúdo público (RF-5.1).
  //    Nível 0 = sem menção: qualquer nome proibido bloqueia a publicação.
  const employerHits =
    employerReferenceLevel === 0
      ? blockedEmployerNames.filter((name) => {
          const n = name.trim().toLowerCase();
          return n.length > 0 && fullText.toLowerCase().includes(n);
        })
      : [];
  const employerOk = employerHits.length === 0;
  checks.push({
    key: "no_employer_reference",
    passed: employerOk,
    message: employerOk
      ? "Nenhuma menção ao empregador proibida."
      : `Menção ao empregador proibida (nível 0): ${employerHits.join(", ")}.`,
  });

  // 9. Ausência de transições proibidas (RF-1.1) — reutiliza BANNED_TRANSITIONS.
  const transitionHits = BANNED_TRANSITIONS.filter((t) =>
    fullText.toLowerCase().includes(t),
  );
  const transitionsOk = transitionHits.length === 0;
  checks.push({
    key: "no_forbidden_transitions",
    passed: transitionsOk,
    message: transitionsOk
      ? "Nenhuma transição de «assinatura de IA» presente."
      : `Transições proibidas encontradas: ${transitionHits.join("; ")}.`,
  });

  // 10. Ausência de travessões (RF-1.1) — reutiliza BANNED_PUNCTUATION.
  //     Cria um RegExp novo por regra (sem a flag global) para não sofrer do
  //     avanço de lastIndex entre chamadas (mesmo padrão do validate.ts).
  const dashHits = BANNED_PUNCTUATION.filter((rule) => {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags.replace("g", ""));
    return re.test(fullText);
  });
  const dashesOk = dashHits.length === 0;
  checks.push({
    key: "no_dashes",
    passed: dashesOk,
    message: dashesOk
      ? "Nenhum travessão proibido presente."
      : `Travessões proibidos encontrados: ${dashHits.map((r) => r.message).join("; ")}.`,
  });

  // 11. Título em frase normal (RF-1.1) — aviso NÃO bloqueante.
  const titleCase = isTitleCase(hookSource);
  checks.push({
    key: "no_title_case",
    passed: !titleCase,
    blocking: false,
    message: titleCase
      ? "Título em title case (maiúscula em cada palavra) — usa frase normal."
      : "Título em frase normal.",
  });

  // 12. Números com evidência registada (Fase 2) — só corre quando o chamador
  //     forneceu o banco de evidências do workspace. Bloqueante: um número sem
  //     fonte é uma afirmação que o utilizador não pode defender em público, e
  //     o gate é o último ponto antes da publicação onde isso é verificável.
  if (input.evidence !== undefined) {
    const unsupported = findUnsupportedNumbers(fullText, input.evidence);
    const evidenceOk = unsupported.length === 0;
    checks.push({
      key: EVIDENCE_GATE_CHECK_KEY,
      passed: evidenceOk,
      message: evidenceOk
        ? "Todos os números citados têm evidência registada."
        : unsupportedNumbersMessage(unsupported),
    });
  }

  return buildGateResult(content.id, checks, GATE_VERSION);
}
