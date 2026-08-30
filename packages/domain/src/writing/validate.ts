import {
  BANNED_WORDS,
  BANNED_TRANSITIONS,
  BANNED_PUNCTUATION,
  isTitleCase,
  type WritingOutputType,
  type WritingViolation,
} from "./rules.js";

/**
 * Aberturas proibidas por tipo de output (RF-1.1).
 * dm: não abre com fórmula de agradecimento pela conexão.
 */
const DM_OPENERS: readonly string[] = [
  "grato pela conexão",
  "grata pela conexão",
  "obrigado por aceitares",
  "obrigada por aceitares",
];

/**
 * comment: não abre com fórmulas de agradecimento nem com as entradas
 * proibidas listadas nos documentos de networking.
 */
const COMMENT_OPENERS: readonly string[] = [
  "exatamente isso",
  "ótimo ponto",
  "óptimo ponto",
  "obrigado por partilhar",
  "obrigada por partilhar",
  "obrigado pela partilha",
  "obrigada pela partilha",
  "agradeço",
];

/** Procura a primeira ocorrência case-insensitive; devolve -1 se não existe. */
function firstIndex(haystack: string, needle: string): number {
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  const pos = h.indexOf(n);
  return pos;
}

/** Devolve a primeira posição de um travessão no texto, ou null. */
function firstPunctuationPosition(text: string, pattern: RegExp): number | null {
  const re = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  const match = text.match(re);
  return match ? (match.index ?? null) : null;
}

/**
 * Validação determinística de escrita (RF-1.2) — função pura em domain.
 * Corre depois de qualquer geração de texto e devolve as violações com
 * posição (para highlight na UI). Palavra banida, travessão ou transição
 * proibida são bloqueantes; title case é aviso não bloqueante.
 */
export function validateWriting(
  text: string,
  outputType: WritingOutputType,
): WritingViolation[] {
  const violations: WritingViolation[] = [];

  for (const word of BANNED_WORDS) {
    const pos = firstIndex(text, word);
    if (pos !== -1) {
      violations.push({
        position: pos,
        message: `Palavra banida: “${word}”`,
        blocking: true,
      });
    }
  }

  for (const transition of BANNED_TRANSITIONS) {
    const pos = firstIndex(text, transition);
    if (pos !== -1) {
      violations.push({
        position: pos,
        message: `Transição proibida: “${transition}”`,
        blocking: true,
      });
    }
  }

  for (const rule of BANNED_PUNCTUATION) {
    const pos = firstPunctuationPosition(text, rule.pattern);
    if (pos !== null) {
      violations.push({
        position: pos,
        message: rule.message,
        blocking: true,
      });
    }
  }

  // Regra de título: title case é aviso, não bloqueio.
  if (isTitleCase(text)) {
    violations.push({
      position: 0,
      message: "Título em title case (maiúscula em cada palavra) — usa frase normal.",
      blocking: false,
    });
  }

  // Regras por tipo de output.
  if (outputType === "dm") {
    for (const opener of DM_OPENERS) {
      const pos = firstIndex(text, opener);
      if (pos === 0) {
        violations.push({
          position: 0,
          message: `DM não abre com “${opener}”.`,
          blocking: true,
        });
      }
    }
  }

  if (outputType === "comment") {
    for (const opener of COMMENT_OPENERS) {
      const pos = firstIndex(text, opener);
      if (pos === 0) {
        violations.push({
          position: 0,
          message: `Comentário não abre com “${opener}”.`,
          blocking: true,
        });
      }
    }
  }

  return violations;
}
