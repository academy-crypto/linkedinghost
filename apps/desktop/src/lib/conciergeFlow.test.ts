import { describe, expect, it } from "vitest";
import { ContentItemSchema, type VoiceConfig } from "@ghost/domain";
import {
  artifactToContentItem,
  hookVariationArtifacts,
  storyFromArtifact,
  type DraftArtifact,
} from "./conciergeFlow";

const WS = "33333333-3333-4333-8333-333333333333";

const voice: VoiceConfig = {
  tone: "direto",
  audience: "founders e CTOs",
  language: "pt-PT",
  volume: "medium",
  preferredHook: "question_challenge",
  offLimitsTopics: [],
};

const artifact: DraftArtifact = {
  title: "Rascunho Editorial #1",
  format: "LinkedIn Post",
  viralScore: null,
  hook: "Recusar 250.000€ foi a decisão mais aterrorizante da minha carreira.",
  body: [
    "Era um contrato chave-na-mão com um asterisco silencioso.",
    "Dizer sim sepultaria o produto que tínhamos prometido construir.",
  ],
  cta: "Qual foi o cliente que te ensinou a dizer não?",
  tags: ["#lideranca", "#saas"],
  rawText: "Recusar 250.000€...\n\nEra um contrato...\n\n#lideranca #saas",
};

describe("artifactToContentItem", () => {
  it("produz um ContentItem válido para o store (Bloco 3 — Inserir no Calendário com conteúdo)", () => {
    const item = artifactToContentItem(artifact, WS);
    const parsed = ContentItemSchema.parse(item); // schema-zod como contrato
    expect(parsed.workspaceId).toBe(WS);
    expect(parsed.status).toBe("draft");
    expect(parsed.body).toBe(artifact.rawText); // conteúdo completo, não só o título
    expect(parsed.hashtags).toEqual(["#lideranca", "#saas"]);
    expect(parsed.cta).toBe(artifact.cta);
    // Origem honesta: texto de exemplo do modo demo, não IA.
    expect(parsed.source).toBe("template_offline");
    expect(parsed.lastGateResultId).toBeNull();
  });
});

describe("storyFromArtifact", () => {
  it("mapeia um rascunho para story-like determinística (fallback sem história anexada)", () => {
    const story = storyFromArtifact(artifact);
    expect(story.title).toBe(artifact.title);
    expect(story.context).toContain(artifact.body[0]!.slice(0, 10));
    expect(story.fact).toContain(artifact.body[1]!.slice(0, 10));
  });
});

describe("hookVariationArtifacts", () => {
  it("gera variações de gancho REALMENTE distintas (corrige o canned idêntico)", () => {
    const variations = hookVariationArtifacts({
      workspaceId: WS,
      story: {
        title: "Como reduzimos o onboarding de 3 semanas para 5 dias",
        context: "Equipa a crescer",
        fact: "reduzi o onboarding",
        number: "5 dias",
        categories: ["win"],
      },
      keywords: ["liderança", "escala"],
      voice,
    });

    expect(variations).toHaveLength(3);
    const hooks = new Set(variations.map((v) => v.hook));
    expect(hooks.size).toBe(3);
    // Cada variação é conteúdo gerado pelo motor local, não texto fixo.
    for (const v of variations) {
      expect(v.rawText).toContain(v.hook);
      expect(typeof v.viralScore).toBe("number"); // score determinístico real
      expect(v.title).toMatch(/Variação/i);
      // FIXTURE-01: o cartão mostra o estado REAL do gate (generateSingleDraft
      // pode sair do loop de correção sem aprovação) — nunca claim de "validado".
      expect(["approved", "failed"]).toContain(v.gateStatus);
    }
    // O número da história aparece na variação number_result.
    expect(variations.some((v) => v.hook.includes("5 dias"))).toBe(true);
  });

  it("funciona com o mapeamento de artefacto (sem história anexada no banco)", () => {
    const variations = hookVariationArtifacts({
      workspaceId: WS,
      story: storyFromArtifact(artifact),
      keywords: ["liderança", "escala"],
      voice,
    });
    const hooks = new Set(variations.map((v) => v.hook));
    expect(hooks.size).toBe(3);
  });
});
