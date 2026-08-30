import { FORBIDDEN_CLICHES } from "../gate/cliches.js";

/**
 * Regras de escrita (RF-1.1) — módulo partilhado em `packages/domain`,
 * consumido por todas as operações de geração e pelo validador
 * determinístico `validateWriting`. Os catálogos vivem aqui (não duplicados
 * em prompts); a lista de clichês é referenciada de `gate/cliches.ts`
 * (fonte única — nunca duplicar).
 */

/** Tipo de output de escrita (regras específicas por tipo). */
export type WritingOutputType = "post" | "comment" | "dm" | "article";

/**
 * Uma violação de escrita, com posição no texto (para highlight na UI).
 * `blocking: true` impede a publicação; `false` é apenas aviso.
 */
export interface WritingViolation {
  /** Índice no texto onde começa o problema. */
  position: number;
  /** Descrição legível da violação. */
  message: string;
  /** true = bloqueia; false = aviso não bloqueante. */
  blocking: boolean;
}

/** Palavras/expressões banidas (RF-1.1) — tom genérico de "post viral". */
export const BANNED_WORDS: readonly string[] = [
  "robusto",
  "holístico",
  "transformador",
  "ecossistema",
  "sinergias",
  "mergulhar em",
  "desvendar",
  "no cenário atual",
  "cada vez mais",
  "nos dias de hoje",
  "no mundo atual",
  "vale ressaltar",
  "é importante destacar",
  "sem dúvida",
  "certamente",
  "absolutamente",
  "com certeza",
];

/** Transições/ganchos proibidos (RF-1.1) — "assinatura de IA". */
export const BANNED_TRANSITIONS: readonly string[] = [
  "não esperava o que aconteceu a seguir",
  "aprendi nesse momento algo que uso até hoje",
  "a verdade é que",
  "foi aí que percebi",
  "essa experiência me ensinou",
  "o que poucos percebem é",
  "isso mudou tudo",
  "exatamente isso",
  "é exactamente isso",
];

/** Regra de pontuação: cada padrão é bloqueante quando detetado. */
export interface PunctuationRule {
  pattern: RegExp;
  message: string;
}

/** Travessões proibidos (RF-1.1): — (U+2014), – (U+2013), e "- " no início de linha. */
export const BANNED_PUNCTUATION: readonly PunctuationRule[] = [
  { pattern: /—/gu, message: "travessão — (U+2014) proibido" },
  { pattern: /–/gu, message: "travessão – (U+2013) proibido" },
  { pattern: /(^|\n)\s*-\s/gmu, message: "hífen no início de linha proibido" },
];

/**
 * Regra de título: nunca title case / maiúscula em cada palavra (RF-1.1).
 * Devolve true se todas as palavras significativas começam por maiúscula.
 */
export function isTitleCase(text: string): boolean {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.length >= 3 && words.every((w) => /^\p{Lu}/u.test(w));
}

/**
 * Referência única à lista de clichês — vive em `gate/cliches.ts`;
 * re-exportada aqui para uso único pelo módulo de escrita (não duplicar).
 */
export { FORBIDDEN_CLICHES };
