import { describe, expect, it } from "vitest";
import {
  BANNED_WORDS,
  BANNED_TRANSITIONS,
  BANNED_PUNCTUATION,
  isTitleCase,
} from "./rules.js";

describe("writingRules — catálogo de regras (RF-1.1)", () => {
  it("BANNED_WORDS contém as palavras/expressões banidas da lista", () => {
    for (const word of [
      "robusto",
      "holístico",
      "transformador",
      "ecossistema",
      "sinergias",
      "no cenário atual",
      "vale ressaltar",
      "com certeza",
    ]) {
      expect(BANNED_WORDS).toContain(word);
    }
  });

  it("BANNED_TRANSITIONS contém as transições proibidas da lista", () => {
    for (const t of [
      "não esperava o que aconteceu a seguir",
      "aprendi nesse momento algo que uso até hoje",
      "a verdade é que",
      "foi aí que percebi",
      "essa experiência me ensinou",
      "o que poucos percebem é",
      "isso mudou tudo",
      "exatamente isso",
      "é exactamente isso",
    ]) {
      expect(BANNED_TRANSITIONS).toContain(t);
    }
  });

  it("BANNED_PUNCTUATION cobre travessão —, travessão – e - no início de linha", () => {
    const patterns = BANNED_PUNCTUATION.map((p) => p.pattern);
    expect(patterns.some((r) => r.test("— travessão"))).toBe(true);
    expect(patterns.some((r) => r.test("– travessão curto"))).toBe(true);
    expect(patterns.some((r) => r.test("- lista no início"))).toBe(true);
  });

  it("isTitleCase sinaliza título com maiúscula em cada palavra", () => {
    expect(isTitleCase("Como Liderar Equipas Na Prática")).toBe(true);
  });

  it("isTitleCase não sinaliza texto em frase normal", () => {
    expect(isTitleCase("Como liderar equipas na prática")).toBe(false);
    expect(isTitleCase("Aprendi que liderar exige prática todos os dias.")).toBe(false);
  });
});
