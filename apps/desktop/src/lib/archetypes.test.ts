/**
 * Testes do módulo de arquétipos (5 escolhas PT-PT 1:1 com P1–P5), ideias
 * iniciais por persona e regra de preenchimento assistido (`applySuggestion`).
 */
import { describe, expect, it } from "vitest";
import { getPersonaPreset, type PersonaType } from "@ghost/domain";
import {
  ARCHETYPES,
  INSTITUTIONAL_ARCHETYPE,
  PRIMARY_ARCHETYPES,
  STARTER_POST_IDEAS,
  applySuggestion,
  archetypeById,
  archetypeIdForPersona,
  archetypeVoiceSuggestion,
  isAuthored,
  type SuggestionState,
} from "./archetypes";

describe("ARCHETYPES — 5 escolhas PT-PT com cobertura 1:1 de P1–P5", () => {
  it("PRIMARY_ARCHETYPES tem exatamente 4 cartões P1–P4 e executive_founder é recomendado", () => {
    expect(PRIMARY_ARCHETYPES).toHaveLength(4);
    expect(PRIMARY_ARCHETYPES.map((a) => [a.id, a.persona])).toEqual([
      ["career_starter", "P1"],
      ["team_leader", "P2"],
      ["domain_authority", "P3"],
      ["executive_founder", "P4"],
    ]);
    for (const arch of PRIMARY_ARCHETYPES) {
      expect(arch.isSecondary).toBe(false);
    }
    const recommended = PRIMARY_ARCHETYPES.filter((a) => a.isRecommended);
    expect(recommended.map((a) => a.id)).toEqual(["executive_founder"]);
  });

  it("INSTITUTIONAL_ARCHETYPE é a escolha secundária P5", () => {
    expect(INSTITUTIONAL_ARCHETYPE.id).toBe("institutional_spokesperson");
    expect(INSTITUTIONAL_ARCHETYPE.persona).toBe("P5");
    expect(INSTITUTIONAL_ARCHETYPE.isSecondary).toBe(true);
  });

  it("ARCHETYPES reúne os 5 arquétipos com ids únicos e cobertura 1:1 de P1–P5", () => {
    expect(ARCHETYPES).toHaveLength(5);
    const ids = ARCHETYPES.map((a) => a.id);
    expect(new Set(ids).size).toBe(5);

    const personas = ARCHETYPES.map((a) => a.persona);
    expect(personas).toEqual(["P1", "P2", "P3", "P4", "P5"]);
    expect(new Set(personas).size).toBe(5);
  });

  it("archetypeById e archetypeIdForPersona resolvem 1:1 e toleram valores ausentes", () => {
    for (const arch of ARCHETYPES) {
      expect(archetypeById(arch.id)).toEqual(arch);
      expect(archetypeIdForPersona(arch.persona)).toBe(arch.id);
    }
    expect(archetypeById(null)).toBeNull();
    expect(archetypeById(undefined)).toBeNull();
    expect(archetypeById("")).toBeNull();
    expect(archetypeById("nao_existe")).toBeNull();
  });
});

describe("STARTER_POST_IDEAS — 3 ideias clicáveis por persona", () => {
  it("fornece 3 ideias válidas (>= 10 caracteres) para cada persona P1–P5", () => {
    const personas: PersonaType[] = ["P1", "P2", "P3", "P4", "P5"];
    for (const persona of personas) {
      const ideas = STARTER_POST_IDEAS[persona];
      expect(ideas, `${persona} deve ter 3 ideias`).toHaveLength(3);
      for (const idea of ideas) {
        expect(idea.label.trim().length).toBeGreaterThan(0);
        expect(idea.prompt.trim().length).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe("archetypeVoiceSuggestion — lê o preset do domínio", () => {
  it("devolve o tom e o público do PERSONA_PRESETS para cada persona P1–P5", () => {
    for (const arch of ARCHETYPES) {
      const sugestao = archetypeVoiceSuggestion(arch);
      const preset = getPersonaPreset(arch.persona);
      expect(sugestao.tone).toBe(preset.voice.tone);
      expect(sugestao.goals).toBe(preset.voice.audience);
      expect(sugestao.tone.trim()).not.toBe("");
      expect(sugestao.goals.trim()).not.toBe("");
    }
  });
});

describe("applySuggestion — preenchimento assistido sem sobrescrever autoria", () => {
  it("campo vazio aceita a sugestão, seja qual for a origem registada", () => {
    expect(applySuggestion({ value: "", source: "default" }, "visão, concisão")).toEqual({
      value: "visão, concisão",
      source: "suggested",
    });
    expect(applySuggestion({ value: "   ", source: "authored" }, "visão, concisão")).toEqual({
      value: "visão, concisão",
      source: "suggested",
    });
  });

  it("o default de fábrica NÃO é autoria e aceita a sugestão", () => {
    expect(
      applySuggestion({ value: "prático e direto", source: "default" }, "visão, concisão e liderança"),
    ).toEqual({ value: "visão, concisão e liderança", source: "suggested" });
  });

  it("texto escrito ou escolhido pela pessoa nunca é sobrescrito", () => {
    const proprio: SuggestionState = { value: "falo para CTOs de retalho", source: "authored" };
    expect(applySuggestion(proprio, "investidores, parceiros e liderança de mercado")).toEqual(
      proprio,
    );
  });

  it("uma sugestão anterior é substituída quando se troca de arquétipo", () => {
    const deAntes: SuggestionState = {
      value: "prático, direto e orientado a equipas",
      source: "suggested",
    };
    expect(applySuggestion(deAntes, "visão, concisão e liderança")).toEqual({
      value: "visão, concisão e liderança",
      source: "suggested",
    });
  });

  it("isAuthored só é true para texto da pessoa", () => {
    expect(isAuthored("authored")).toBe(true);
    expect(isAuthored("suggested")).toBe(false);
    expect(isAuthored("default")).toBe(false);
  });
});
