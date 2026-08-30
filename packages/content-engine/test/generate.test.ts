import { describe, expect, it } from "vitest";
import { generateFirstDraft } from "../src/generate.js";
import type { VoiceConfig, RedactionRule } from "@ghost/domain";

const voice: VoiceConfig = {
  tone: "prático e direto",
  audience: "gestores de equipa",
  language: "pt-PT",
  volume: "medium",
  preferredHook: null,
  offLimitsTopics: [],
};

const rules: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[] = [
  { forbiddenTerm: "AcmeCorp", substituteTerm: "um cliente do setor", isActive: true },
];

describe("generateFirstDraft", () => {
  it("gera um draft que passa no gate (RF-03 positivo)", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Passagem à escala de equipas",
        context: "No meio de um ciclo de crescimento",
        fact: "reduzi o tempo de onboarding de 3 semanas para 1",
        number: "-66% de tempo de onboarding",
        categories: ["team", "win"],
      },
      keywords: ["liderança", "equipas", "escala"],
      voice,
      redactionRules: rules,
    });

    expect(result.gateResult.status).toBe("approved");
    expect(result.item.status).toBe("draft");
    expect(result.item.cta).toContain("?");
    expect(result.item.hashtags.length).toBeLessThanOrEqual(5);
    expect(result.item.structure).toBeDefined();
    expect(result.correctionIterations).toBeGreaterThanOrEqual(0);
  });

  it("substitui termos proibidos pela regra de redação", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Projeto AcmeCorp",
        context: "Trabalhei com a AcmeCorp num projeto de dados",
        fact: "o projeto AcmeCorp duplicou a receita",
        categories: ["win"],
      },
      keywords: ["dados", "resultados"],
      voice,
      redactionRules: rules,
    });

    expect(result.item.body).not.toContain("AcmeCorp");
    expect(result.item.body).toContain("um cliente do setor");
  });

  it("respeita a preferência de hook da voz", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Uma lição de liderança",
        context: "Quando assumi a primeira equipa",
        fact: "aprendi a delegar",
        categories: ["learning"],
      },
      keywords: ["liderança", "equipas"],
      voice: { ...voice, preferredHook: "question_challenge" },
    });

    expect(result.item.structure?.hook.trim().endsWith("?")).toBe(true);
  });

  it("gera hook polarizante quando voice.preferredHook=polarizing_statement (RF-2.1)", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "O que separa bons líderes",
        context: "No setor hoteleiro de luxo em Angola",
        fact: "a maioria ainda ignora os dados de retenção",
        categories: ["vision"],
      },
      keywords: ["liderança", "retenção"],
      voice: { ...voice, preferredHook: "polarizing_statement" },
      redactionRules: [],
    });

    expect(result.item.structure?.hook).toContain("A maioria ainda");
    expect(result.gateResult.status).toBe("approved");
  });

  it("CTA corrigido não usa «o que achas» (RF-2.3)", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "CTA limpo",
        context: "Contexto offline",
        fact: "facto determinístico",
        categories: ["learning"],
      },
      keywords: ["liderança", "equipas"],
      voice,
      redactionRules: [],
    });

    expect(result.item.cta?.toLowerCase()).not.toContain("o que achas");
    expect(result.item.cta?.toLowerCase()).not.toContain("o que acha");
  });

  it("marca a origem como template_offline, não ai_generated (T6.1.4)", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Origem do rascunho",
        context: "Contexto offline",
        fact: "facto determinístico",
        categories: ["learning"],
      },
      keywords: ["liderança", "equipas"],
      voice,
      redactionRules: [],
    });

    // O motor offline (Fase 1) nunca deve rotular-se como IA gerada.
    expect(result.item.source).toBe("template_offline");
    expect(result.item.source).not.toBe("ai_generated");
  });

  it("inclui CTA e hashtags no body apresentado (T6.1.3)", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "CTA no corpo",
        context: "Contexto",
        fact: "facto",
        categories: ["learning"],
      },
      keywords: ["liderança", "equipas"],
      voice,
      redactionRules: [],
    });

    // A UI (Onboarding/Dashboard/Concierge/Calendar) só renderiza item.body:
    // o body tem de conter o CTA (pergunta específica) e as hashtags.
    expect(result.item.cta).toBeTruthy();
    expect(result.item.body).toContain(result.item.cta!);
    for (const tag of result.item.hashtags) {
      expect(result.item.body).toContain(tag);
    }
  });
});
