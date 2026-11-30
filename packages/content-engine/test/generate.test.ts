import { describe, expect, it } from "vitest";
import { generateFirstDraft, generateDraftVariations, computeDraftScores } from "../src/generate.js";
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

  it("P3-3: substituteTerm com $& ou $1 não reintroduz o termo proibido nem corrompe a substituição", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Projeto AcmeCorp",
        context: "Trabalhei com a AcmeCorp em auditoria",
        fact: "reduzimos erros com a AcmeCorp",
        categories: ["win"],
      },
      keywords: ["auditoria", "erros"],
      voice,
      redactionRules: [
        { forbiddenTerm: "AcmeCorp", substituteTerm: "$& / US$1", isActive: true },
      ],
    });

    expect(result.item.body).not.toContain("AcmeCorp");
    expect(result.item.body).toContain("$& / US$1");
  });

  it("P3-3: quando evidence=[] explícito é passado, números sem evidência falham o gate", () => {
    const result = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Resultados de equipa",
        context: "No último trimestre",
        fact: "aumentámos a entrega em 40%",
        number: "+40%",
        categories: ["win"],
      },
      keywords: ["entrega", "equipa"],
      voice,
      evidence: [],
    });

    expect(result.gateResult.status).toBe("failed");
    const check = result.gateResult.checks.find((c) => c.key === "evidence_sourced");
    expect(check?.passed).toBe(false);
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

describe("4 Frameworks Editoriais", () => {
  const baseInput = {
    workspaceId: "22222222-2222-4222-8222-222222222222",
    story: {
      title: "Liderança de Dados",
      context: "Numa consultoria em Luanda",
      fact: "adotámos dashboards em tempo real",
      number: "+40% de rapidez na tomada de decisão",
      categories: ["win" as const],
    },
    keywords: ["dados", "liderança", "decisão"],
    voice,
  };

  it("gera rascunho com framework AIDA", () => {
    const draft = generateFirstDraft({ ...baseInput, framework: "aida" });
    expect(draft.gateResult.status).toBe("approved");
    expect(draft.item.body).toContain("O contexto");
    expect(draft.item.body).toContain("O ponto de viragem");
  });

  it("gera rascunho com framework PAS", () => {
    const draft = generateFirstDraft({ ...baseInput, framework: "pas" });
    expect(draft.gateResult.status).toBe("approved");
    expect(draft.item.body).toContain("O problema com");
    expect(draft.item.body).toContain("A solução começou");
  });

  it("gera rascunho com framework BAB", () => {
    const draft = generateFirstDraft({ ...baseInput, framework: "bab" });
    expect(draft.gateResult.status).toBe("approved");
    expect(draft.item.body).toContain("Antes:");
    expect(draft.item.body).toContain("Depois:");
    expect(draft.item.body).toContain("A ponte:");
  });

  it("gera rascunho com framework Three Acts (default)", () => {
    const draft = generateFirstDraft({ ...baseInput, framework: "three_acts" });
    expect(draft.gateResult.status).toBe("approved");
    expect(draft.item.body).toContain("Quando me lembro de");
  });
});

describe("generateDraftVariations (3 variações com rampa de criatividade)", () => {
  it("devolve exatamente 3 variações distintas, todas aprovadas pelo gate", () => {
    const variations = generateDraftVariations({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Transição de Carreira",
        context: "Depois de 8 anos na banca",
        fact: "migrei para liderança de produto",
        number: "3x mais impacto",
        categories: ["learning" as const, "win" as const],
      },
      keywords: ["carreira", "produto", "liderança"],
      voice,
    });

    expect(variations).toHaveLength(3);

    // Variação 1: PAS / Conservative
    expect(variations[0]!.framework).toBe("pas");
    expect(variations[0]!.creativityLevel).toBe("conservative");
    expect(variations[0]!.gateResult.status).toBe("approved");
    expect(variations[0]!.scores.viralScore).toBeGreaterThan(0);

    // Variação 2: AIDA / Balanced
    expect(variations[1]!.framework).toBe("aida");
    expect(variations[1]!.creativityLevel).toBe("balanced");
    expect(variations[1]!.gateResult.status).toBe("approved");

    // Variação 3: BAB / Creative
    expect(variations[2]!.framework).toBe("bab");
    expect(variations[2]!.creativityLevel).toBe("creative");
    expect(variations[2]!.gateResult.status).toBe("approved");

    // Conteúdos são distintos
    expect(variations[0]!.item.body).not.toBe(variations[1]!.item.body);
    expect(variations[1]!.item.body).not.toBe(variations[2]!.item.body);
  });
});

describe("computeDraftScores (determinismo puro)", () => {
  it("calcula scores de forma determinística e reproduzível (sem Math.random)", () => {
    const draft = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Consistência de Publicação",
        context: "Nos últimos 6 meses",
        fact: "publicámos 3 vezes por semana",
        number: "+150% seguidores qualificados",
        categories: ["win" as const],
      },
      keywords: ["conteúdo", "consistência", "linkedin"],
      voice,
    });

    const score1 = computeDraftScores(draft.item, draft.gateResult);
    const score2 = computeDraftScores(draft.item, draft.gateResult);

    expect(score1.viralScore).toBe(score2.viralScore);
    expect(score1.ethicalScore).toBe(score2.ethicalScore);
    expect(score1.overallScore).toBe(score2.overallScore);
    expect(score1.diagnostics).toEqual(score2.diagnostics);

    expect(score1.overallScore).toBeGreaterThan(50);
    expect(score1.ethicalScore).toBe(100);
  });

  it("penaliza linguagem hiperbólica/sensacionalista", () => {
    const draft = generateFirstDraft({
      workspaceId: "22222222-2222-4222-8222-222222222222",
      story: {
        title: "Teste Ético",
        context: "Contexto",
        fact: "facto normal",
        categories: ["learning" as const],
      },
      keywords: ["teste", "liderança"],
      voice,
    });

    draft.item.body = `${draft.item.body}\n\nIsto é 100% garantido para enriquecer.`;
    const score = computeDraftScores(draft.item, draft.gateResult);

    expect(score.ethicalScore).toBeLessThan(100);
    expect(score.diagnostics.some((d) => d.includes("hiperbólica"))).toBe(true);
  });
});
