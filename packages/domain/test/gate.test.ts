import { describe, expect, it } from "vitest";
import {
  runGate,
  GATE_VERSION,
  isCtaSpecific,
  countKeywordHits,
  collectHashtags,
  findRedactionHits,
  findClichéHits,
  splitParagraphs,
} from "../src/gate/gate.js";
import { hasValidHook, detectHookStructure } from "../src/gate/hooks.js";
import type { ContentItem } from "../src/entities/content.js";
import type { RedactionRule, KeywordProfile } from "../src/entities/redaction.js";

const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";
const CONTENT_ID = "11111111-1111-4111-8111-111111111111";

function makeItem(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: CONTENT_ID,
    workspaceId: WORKSPACE_ID,
    type: "post",
    status: "draft",
    topic: "Liderança em equipas em crescimento",
    body: [
      "Achava que liderar equipas era intuitivo; na verdade, é a decisão mais estratégica que tomo.",
      "",
      "Quando entrei na equipa, percebi que a gestão de equipa não se improvisa: cada decisão de liderança molda a cultura do grupo.",
      "",
      "Por isso, o resultado aparece quando a liderança é prática e consistente.",
    ].join("\n"),
    structure: {
      hook: "Achava que liderar equipas era intuitivo; na verdade, é a decisão mais estratégica que tomo.",
      development:
        "Quando entrei na equipa, percebi que a gestão de equipa não se improvisa: cada decisão de liderança molda a cultura do grupo.",
      conclusion: "O resultado aparece quando a liderança é prática e consistente.",
    },
    hashtags: ["#liderança", "#gestão", "#equipas"],
    cta: "Concordas? O que farias diferente na tua equipa?",
    keywordsUsed: ["liderança", "gestão de equipa"],
    storyBankItemId: null,
    source: "ai_generated",
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const keywords: Pick<KeywordProfile, "priorityKeywords"> = {
  priorityKeywords: ["liderança", "gestão de equipa", "decisão"],
};

const redactionRules: Pick<RedactionRule, "forbiddenTerm" | "isActive">[] = [
  { forbiddenTerm: "nome do cliente secreto", isActive: true },
];

describe("runGate — conteúdo válido", () => {
  const result = runGate({
    content: makeItem(),
    keywordProfile: keywords,
    redactionRules,
    language: "pt-PT",
  });

  it("aprova um ContentItem que cumpre toda a checklist", () => {
    expect(result.status).toBe("approved");
    expect(result.gateVersion).toBe(GATE_VERSION);
  });

  it("regista os 11 checks com todos aprovados", () => {
    expect(result.checks).toHaveLength(11);
    expect(result.checks.every((c) => c.passed)).toBe(true);
    expect(result.failedReasons).toEqual([]);
  });
});

describe("runGate — cada check reprova isoladamente", () => {
  it("hook_present reprova sem estrutura de hook reconhecível", () => {
    const result = runGate({
      content: makeItem({
        body: "Este post fala sobre liderança em equipas.\n\nOutro parágrafo aqui.\n\nMais um parágrafo.",
        structure: {
          hook: "Este post fala sobre liderança em equipas.",
          development: "Outro parágrafo aqui com conteúdo suficiente para o desenvolvimento do tema.",
          conclusion: "Mais um parágrafo de conclusão.",
        },
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "hook_present");
    expect(check?.passed).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("three_acts reprova sem desenvolvimento", () => {
    const result = runGate({
      content: makeItem({
        structure: {
          hook: "Achava que liderar era intuitivo — na verdade, não.",
          development: "",
          conclusion: "Fim.",
        },
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "three_acts");
    expect(check?.passed).toBe(false);
  });

  it("min_keywords reprova sem 2 keywords do perfil", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "Achava que o trabalho era fácil — na verdade, não era.",
          "",
          "Quando entrei no projeto, percebi o esforço real de cada entrega.",
          "",
          "Por isso, o empenho faz a diferença todos os dias.",
        ].join("\n"),
        structure: undefined,
        keywordsUsed: [],
      }),
      keywordProfile: { priorityKeywords: ["liderança", "gestão de equipa", "estratégia"] },
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "min_keywords");
    expect(check?.passed).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("cta_specific reprova sem CTA de pergunta específica", () => {
    const result = runGate({
      content: makeItem({ cta: "Espero que gostem." }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "cta_specific");
    expect(check?.passed).toBe(false);
  });

  it("cta_specific reprova CTA genérico «o que achas?» (RF-2.3)", () => {
    const result = runGate({
      content: makeItem({ cta: "O que achas? Deixa a tua opinião nos comentários." }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "cta_specific");
    expect(check?.passed).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("no_employer_reference reprova nível 0 com nome do empregador (RF-5.1)", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "Achava que o HCTA era imune a falhas — na verdade, não.",
          "",
          "Quando entrei no projeto, percebi o esforço real de cada entrega.",
          "",
          "Por isso, o empenho faz a diferença todos os dias.",
        ].join("\n"),
        structure: {
          hook: "Achava que o HCTA era imune a falhas — na verdade, não.",
          development:
            "Quando entrei no projeto, percebi o esforço real de cada entrega.",
          conclusion: "O empenho faz a diferença todos os dias.",
        },
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
      employerReferenceLevel: 0,
      blockedEmployerNames: ["HCTA"],
    });
    const check = result.checks.find((c) => c.key === "no_employer_reference");
    expect(check?.passed).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("no_employer_reference passa em nível 1 com referência ao setor (RF-5.1)", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "No setor hoteleiro de luxo em Angola, a gestão de equipas muda.",
          "",
          "Quando entrei no projeto, percebi o esforço real de cada entrega.",
          "",
          "Por isso, o empenho faz a diferença todos os dias.",
        ].join("\n"),
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
      employerReferenceLevel: 1,
      blockedEmployerNames: ["HCTA"],
    });
    const check = result.checks.find((c) => c.key === "no_employer_reference");
    expect(check?.passed).toBe(true);
  });

  it("regista gate_version 0.4.0 no resultado (bump da Fase 2 — evidência)", () => {
    const result = runGate({
      content: makeItem(),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    expect(result.gateVersion).toBe("0.4.0");
  });

  it("max_hashtags reprova com mais de 5 hashtags", () => {
    const result = runGate({
      content: makeItem({
        hashtags: ["#a", "#b", "#c", "#d", "#e", "#f"],
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "max_hashtags");
    expect(check?.passed).toBe(false);
  });

  it("no_redaction_terms reprova quando aparece termo proibido", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "Achava que tudo estava pronto — na verdade, não.",
          "",
          "Quando falei com o Nome do Cliente Secreto, percebi o problema.",
          "",
          "A lição: perguntar antes de assumir.",
        ].join("\n"),
      }),
      keywordProfile: keywords,
      redactionRules: [{ forbiddenTerm: "Nome do Cliente Secreto", isActive: true }],
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "no_redaction_terms");
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("Nome do Cliente Secreto");
  });

  it("no_forbidden_cliches reprova quando aparece cliché de voz", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "É com imensa alegria que partilho a minha primeira liderança.",
          "",
          "Quando entrei na equipa, percebi o valor da gestão de equipa.",
          "",
          "O resultado fala por si.",
        ].join("\n"),
        structure: undefined,
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "no_forbidden_cliches");
    expect(check?.passed).toBe(false);
  });

  it("no_forbidden_transitions reprova com transição de assinatura de IA (RF-2.3)", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "Achava que liderar era intuitivo — na verdade, é o mais difícil.",
          "",
          "A verdade é que a gestão de equipa exige prática diária.",
          "",
          "Por isso, o resultado aparece quando a liderança é consistente.",
        ].join("\n"),
        structure: undefined,
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "no_forbidden_transitions");
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("a verdade é que");
    expect(result.status).toBe("failed");
  });

  it("no_dashes reprova com travessão — (RF-2.3)", () => {
    const result = runGate({
      content: makeItem({
        body: [
          "Achava que liderar era intuitivo — na verdade, não é.",
          "",
          "Quando entrei na equipa, percebi que cada decisão molda a cultura.",
          "",
          "Por isso, o empenho faz a diferença todos os dias.",
        ].join("\n"),
        structure: undefined,
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "no_dashes");
    expect(check?.passed).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("no_title_case é aviso não bloqueante quando o título está em maiúsculas (RF-2.3)", () => {
    // Hook em title case que é também uma pergunta (question_challenge) válida.
    const result = runGate({
      content: makeItem({
        structure: {
          hook: "Porque É Que A Maioria Das Equipas Falha Na Passagem À Escala?",
          development:
            "Quando entrei na equipa, percebi que cada decisão molda a cultura do grupo.",
          conclusion: "O resultado aparece quando a liderança é prática e consistente.",
        },
      }),
      keywordProfile: keywords,
      redactionRules,
      language: "pt-PT",
    });
    const check = result.checks.find((c) => c.key === "no_title_case");
    expect(check).toBeDefined();
    expect(check?.passed).toBe(false);
    expect(check?.blocking).toBe(false);
    // Aviso não bloqueia aprovação quando todos os checks bloqueantes passam.
    expect(result.status).toBe("approved");
  });

  it("reprova com múltiplos checks falhados e regista os motivos", () => {
    const result = runGate({
      content: makeItem({
        cta: "",
        hashtags: ["#a", "#b", "#c", "#d", "#e", "#f", "#g"],
        body: "um\n\ndois\n\ntrês",
        structure: undefined,
      }),
      keywordProfile: { priorityKeywords: ["xyz-inexistente"] },
      redactionRules,
      language: "pt-PT",
    });
    expect(result.status).toBe("failed");
    expect(result.failedReasons.length).toBeGreaterThan(1);
    expect(result.checks.every((c) => c.passed)).toBe(false);
  });
});

describe("helpers do gate", () => {
  it("isCtaSpecific aceita pergunta que termina em ?", () => {
    expect(isCtaSpecific("Concordas? O que farias diferente?")).toBe(true);
  });
  it("isCtaSpecific rejeita «o que achas» mesmo terminando em ? (RF-2.3)", () => {
    expect(isCtaSpecific("O que achas? Conta-me a tua perspetiva sobre liderança.")).toBe(
      false,
    );
  });
  it("isCtaSpecific rejeita texto curto e genérico", () => {
    expect(isCtaSpecific("Espero que gostem.")).toBe(false);
    expect(isCtaSpecific("")).toBe(false);
  });

  it("countKeywordHits conta keywords únicas presentes", () => {
    expect(
      countKeywordHits("Liderança exige gestão de equipa e decisão.", [
        "liderança",
        "gestão de equipa",
        "decisão",
        "não-presente",
      ]),
    ).toBe(3);
  });

  it("collectHashtags junta campo e inline sem duplicar", () => {
    expect(
      collectHashtags({
        hashtags: ["#liderança", "gestão"],
        body: "texto com #liderança e #equipas",
      }),
    ).toEqual(["#liderança", "#equipas", "#gestão"]);
  });

  it("findRedactionHits ignora regras inativas", () => {
    expect(
      findRedactionHits("menciona o Nome do Cliente", [
        { forbiddenTerm: "Nome do Cliente", isActive: false },
      ]),
    ).toEqual([]);
    expect(
      findRedactionHits("menciona o Nome do Cliente", [
        { forbiddenTerm: "Nome do Cliente", isActive: true },
      ]),
    ).toEqual(["Nome do Cliente"]);
  });

  it("findClichéHits deteta cliché no idioma pedido", () => {
    expect(findClichéHits("É com imensa alegria que anuncio.", "pt-PT")).toHaveLength(1);
    expect(findClichéHits("É com imensa alegria que anuncio.", "en-US")).toHaveLength(0);
  });

  it("splitParagraphs ignora linhas vazias", () => {
    expect(splitParagraphs("um\n\n\ndois\n\ntrês")).toEqual(["um", "dois", "três"]);
  });
});

describe("detecção de hook", () => {
  it("reconhece contradiction", () => {
    expect(
      detectHookStructure("Achava que liderar era fácil. Na verdade, é o mais difícil."),
    ).toBe("contradiction");
  });
  it("reconhece number_result", () => {
    expect(
      detectHookStructure("Este número mudou a minha semana: +32% de conversão."),
    ).toBe("number_result");
  });
  it("reconhece story_open", () => {
    expect(detectHookStructure("Há três meses estava numa sala vazia a apresentar.")).toBe(
      "story_open",
    );
  });
  it("reconhece question_challenge", () => {
    expect(
      detectHookStructure("Porque é que a maioria das equipas falha na passagem à escala?"),
    ).toBe("question_challenge");
  });
  it("rejeita frase sem estrutura", () => {
    expect(detectHookStructure("Hoje vou partilhar um apontamento sobre trabalho.")).toBeNull();
    expect(hasValidHook("Hoje vou partilhar um apontamento sobre trabalho.")).toBe(false);
  });
  it("avalia só as duas primeiras linhas", () => {
    expect(
      hasValidHook("Hoje vou partilhar um apontamento sobre trabalho.\nAchava que era fácil."),
    ).toBe(true);
  });
});
