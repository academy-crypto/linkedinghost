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
});
