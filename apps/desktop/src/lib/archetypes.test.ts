/**
 * Testes do módulo de arquétipos — a prova das correções 3.1 (seleção dupla) e
 * da regra de merge da Fase A (preenchimento assistido sem sobrescrever).
 *
 * São testes de função pura: a lógica que decide o que a UI mostra e o que os
 * campos recebem vive aqui, não dentro do JSX — foi essa a razão de extrair o
 * módulo de `OnboardingPage.tsx`.
 */
import { describe, expect, it } from "vitest";
import { getPersonaPreset, type PersonaType } from "@ghost/domain";
import {
  ARCHETYPES,
  applySuggestion,
  archetypeById,
  archetypeIdForPersona,
  archetypeVoiceSuggestion,
  isAuthored,
  type SuggestionState,
} from "./archetypes";

describe("ARCHETYPES — identidade da escolha (auditoria 2026-09-24, achado 3.1)", () => {
  it("cada cartão tem um id próprio (nunca dois cartões com o mesmo id)", () => {
    const ids = ARCHETYPES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("cobre todas as 5 personas (P1–P5) com 8 cartões distintos", () => {
    expect(ARCHETYPES).toHaveLength(8);
    const personas = [...new Set(ARCHETYPES.map((a) => a.persona))];
    expect(personas.sort()).toEqual(["P1", "P2", "P3", "P4", "P5"]);

    // P1 e P5 têm cartões explícitos dedicados.
    expect(ARCHETYPES.filter((a) => a.persona === "P1").map((a) => a.id)).toEqual(["career_starter"]);
    expect(ARCHETYPES.filter((a) => a.persona === "P5").map((a) => a.id)).toEqual([
      "institutional_spokesperson",
    ]);

    // A causa raiz do achado 3.1: P2, P3 e P4 continuam com 2 cartões distintos cada,
    // pelo que a identidade da escolha tem de ser o `id` do cartão e nunca a persona.
    for (const persona of ["P2", "P3", "P4"] as const) {
      const cartoes = ARCHETYPES.filter((a) => a.persona === persona);
      expect(cartoes, `${persona} devia ter 2 cartões`).toHaveLength(2);
      expect(cartoes[0]!.id).not.toBe(cartoes[1]!.id);
      expect(cartoes[0]!.title).not.toBe(cartoes[1]!.title);
      expect(cartoes[0]!.persona).toBe(cartoes[1]!.persona);
    }
  });

  it("o par P4 (Tech Founder / Venture Capital) é o caso concreto do achado", () => {
    const p4 = ARCHETYPES.filter((a) => a.persona === "P4").map((a) => a.id);
    expect(p4).toEqual(["tech_founder", "vc_investor"]);
  });

  it("archetypeById distingue os dois cartões da mesma persona", () => {
    expect(archetypeById("tech_founder")?.persona).toBe("P4");
    expect(archetypeById("vc_investor")?.persona).toBe("P4");
    expect(archetypeById("tech_founder")?.title).not.toBe(archetypeById("vc_investor")?.title);
  });

  it("archetypeById tolera id ausente ou desconhecido sem rebentar", () => {
    expect(archetypeById(null)).toBeNull();
    expect(archetypeById(undefined)).toBeNull();
    expect(archetypeById("")).toBeNull();
    expect(archetypeById("nao_existe")).toBeNull();
  });
});

describe("archetypeIdForPersona — só para mostrar a escolha já feita", () => {
  it("devolve o cartão representante das personas que têm cartão", () => {
    expect(archetypeIdForPersona("P4")).toBe("tech_founder");
    expect(archetypeIdForPersona("P3")).toBe("growth_gtm");
    expect(archetypeIdForPersona("P2")).toBe("contrarian");
  });

  it("P1 e P5 têm cartões explícitos dedicados", () => {
    expect(archetypeIdForPersona("P1")).toBe("career_starter");
    expect(archetypeIdForPersona("P5")).toBe("institutional_spokesperson");
  });
});

describe("archetypeVoiceSuggestion — Fase A lê o preset do domínio, não inventa texto", () => {
  it("devolve o tom e o público do PERSONA_PRESETS para cada persona", () => {
    for (const persona of ["P1", "P2", "P3", "P4", "P5"] as PersonaType[]) {
      const arch = archetypeIdForPersona(persona);
      if (!arch) continue;
      const sugestao = archetypeVoiceSuggestion(archetypeById(arch)!);
      const preset = getPersonaPreset(persona);
      expect(sugestao.tone).toBe(preset.voice.tone);
      expect(sugestao.goals).toBe(preset.voice.audience);
    }
  });

  it("o caso do plano (P4 → visão, concisão e liderança) bate certo com o domínio", () => {
    const sugestao = archetypeVoiceSuggestion(archetypeById("tech_founder")!);
    expect(sugestao.tone).toBe("visão, concisão e liderança");
    expect(sugestao.goals).toBe("investidores, parceiros e liderança de mercado");
  });

  it("a sugestão nunca vem vazia (senão o campo ficaria por preencher na mesma)", () => {
    for (const arch of ARCHETYPES) {
      const sugestao = archetypeVoiceSuggestion(arch);
      expect(sugestao.tone.trim(), `${arch.id} sem tom`).not.toBe("");
      expect(sugestao.goals.trim(), `${arch.id} sem público`).not.toBe("");
    }
  });
});

describe("applySuggestion — a regra que impede o preenchimento automático de apagar trabalho", () => {
  it("campo vazio aceita a sugestão, seja qual for a origem registada", () => {
    expect(applySuggestion({ value: "", source: "default" }, "visão, concisão")).toEqual({
      value: "visão, concisão",
      source: "suggested",
    });
    expect(applySuggestion({ value: "   ", source: "authored" }, "visão, concisão")).toEqual({
      value: "visão, concisão",
      source: "suggested",
    });
    // Apagar um campo que a pessoa tinha escrito devolve-o ao estado
    // "por preencher": não se pode ter apagado uma afirmação.
  });

  it("o default de fábrica NÃO é autoria — e por isso aceita a sugestão", () => {
    // Este é o caso que a Fase A precisa: o Tom nasce com "prático e direto"
    // (valor do produto, não do utilizador). Tratar texto presente como autoria
    // fazia a sugestão do arquétipo nunca chegar ao campo.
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
    // Sem isto, a voz do arquétipo antigo ficava colada a uma escolha nova e o
    // utilizador via texto que já não correspondia ao que tinha escolhido.
    const deAntes: SuggestionState = {
      value: "prático, direto e orientado a equipas",
      source: "suggested",
    };
    expect(applySuggestion(deAntes, "visão, concisão e liderança")).toEqual({
      value: "visão, concisão e liderança",
      source: "suggested",
    });
  });

  it("depois de a pessoa editar, o campo congela para todas as sugestões seguintes", () => {
    // Sequência real: arquétipo sugere → pessoa edita → troca de arquétipo.
    const sugerido = applySuggestion(
      { value: "", source: "default" },
      "autoridade, com opinião forte e dados",
    );
    // `setGoals`/`setTone` marcam `authored` ao escrever; simulamos isso.
    const editado = { value: sugerido.value + " e sem jargão", source: "authored" as const };
    expect(applySuggestion(editado, "visão, concisão e liderança")).toEqual(editado);
  });

  it("isAuthored só é true para texto da pessoa", () => {
    expect(isAuthored("authored")).toBe(true);
    expect(isAuthored("suggested")).toBe(false);
    expect(isAuthored("default")).toBe(false);
  });
});