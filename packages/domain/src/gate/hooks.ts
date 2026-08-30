/**
 * As cinco estruturas de hook que o gate reconhece (PRD secção 7.2:
 * contradição chocante, número + promessa, afirmação polarizante, pergunta
 * que corta, abertura de história). O motor de geração deve produzir hooks
 * que encaixem numa destas formas; o gate valida com heurísticas textuais
 * simples (MVP determinístico).
 */
export const HOOK_STRUCTURES = [
  "contradiction", // contrário ao esperado: "Achava que X? Na verdade..."
  "number_result", // número + resultado: "Este número mudou a minha semana: ..."
  "story_open", // abre no meio da história: "Há três meses estava numa sala..."
  "question_challenge", // pergunta que desafia uma crença
  "polarizing_statement", // afirmação polarizante: "A maioria ainda acha que..."
] as const;

export type HookStructure = (typeof HOOK_STRUCTURES)[number];

/** Marcadores de contraste — estrutura "contradiction". */
const CONTRADICTION_MARKERS = [
  "achava que",
  "pensava que",
  "achava",
  "pensava",
  "mas na verdade",
  "mas a verdade",
  "engano",
  "ao contrário do que",
  "spoiler",
  "não é o que",
  "errado",
  "acontece que",
  "surpresa",
];

/** Marcadores de número + resultado — estrutura "number_result". */
const NUMBER_PATTERN = /(\d+([.,]\d+)?\s*(%|x|×|k|m|€|euros|milhões|mil|pessoas|clientes|anos|meses|dias|semanas)?)/i;
const RESULT_WORDS = [
  "resultado",
  "conversão",
  "crescimento",
  "retorno",
  "aumentou",
  "aumentei",
  "reduziu",
  "reduzi",
  "mudou",
  "mudaram",
  "triplicou",
  "duplicou",
  "batemos",
  "atingimos",
  "alcançámos",
  "fechámos",
  "vendas",
  "receita",
];

/** Marcadores de abertura no meio da história — estrutura "story_open". */
const STORY_OPEN_MARKERS = [
  "há três meses",
  "há dois meses",
  "há um mês",
  "há semanas",
  "no meu primeiro",
  "no meu último",
  "estava",
  "estávamos",
  "estava eu",
  "lembro-me",
  "naquele dia",
  "naquela reunião",
  "quando comecei",
  "quando entrei",
  "uma manhã",
  "um dia",
  "sentado",
  "perante",
];

/** Palavras de pergunta — estrutura "question_challenge". */
const QUESTION_WORDS = [
  "porque",
  "por que",
  "o que",
  "como",
  "será que",
  "quantas",
  "quantos",
  "qual",
  "quem",
  "onde",
];

/** Marcadores de afirmação polarizante — estrutura "polarizing_statement". */
const POLARIZING_MARKERS = [
  "a maioria ainda",
  "muitos acreditam",
  "a maioria dos",
  "não é sobre",
  "pensam que",
  "acham que",
];

/** Parte um texto no máximo em duas linhas (para avaliar só o hook). */
export function firstTwoLines(text: string): string {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.slice(0, 2).join(" ").trim();
}

export function detectHookStructure(text: string): HookStructure | null {
  const hook = firstTwoLines(text).toLowerCase();

  // 1. question_challenge — termina em pergunta e usa palavra de pergunta.
  if (
    hook.trim().endsWith("?") &&
    QUESTION_WORDS.some((w) => hook.includes(w))
  ) {
    return "question_challenge";
  }

  // 2. contradiction — marcadores de contraste.
  if (CONTRADICTION_MARKERS.some((m) => hook.includes(m))) {
    return "contradiction";
  }

  // 3. number_result — número + palavra de resultado.
  if (NUMBER_PATTERN.test(hook) && RESULT_WORDS.some((w) => hook.includes(w))) {
    return "number_result";
  }

  // 4. story_open — marcadores de narrativa.
  if (STORY_OPEN_MARKERS.some((m) => hook.includes(m))) {
    return "story_open";
  }

  // 5. polarizing_statement — afirmação polarizante.
  if (POLARIZING_MARKERS.some((m) => hook.includes(m))) {
    return "polarizing_statement";
  }

  return null;
}

/** Verifica se o hook (2 primeiras linhas) está numa das quatro estruturas. */
export function hasValidHook(text: string): boolean {
  return detectHookStructure(text) !== null;
}
