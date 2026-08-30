import { describe, expect, it } from "vitest";
import {
  computeMaturity,
  deriveRecommendations,
  MATURITY_VERSION,
  VOLUME_TARGET_POSTS_PER_WEEK,
  type MaturityInput,
} from "../src/index.js";
import type { ContentItem } from "../src/entities/content.js";

const NOW = "2026-07-01T00:00:00.000Z";

/** Conteúdo publicado com 3 tipos de hook distintos e 2 formatos. */
const PUBLISHED: Pick<ContentItem, "type" | "body" | "publishedAt">[] = [
  // contradiction
  { type: "post", body: "Achava que liderar era fácil. Na verdade, é o mais difícil.", publishedAt: "2026-06-01T00:00:00.000Z" },
  { type: "post", body: "Pensava que a escala era linear. Na verdade, quebra em cada etapa.", publishedAt: "2026-06-04T00:00:00.000Z" },
  { type: "post", body: "Achava que só o esforço contava. Na verdade, o processo decide.", publishedAt: "2026-06-08T00:00:00.000Z" },
  // number_result
  { type: "article", body: "Este número mudou a minha semana: +32% de conversão.", publishedAt: "2026-06-12T00:00:00.000Z" },
  { type: "article", body: "Este resultado fechámos o trimestre: +20% de receita.", publishedAt: "2026-06-16T00:00:00.000Z" },
  { type: "post", body: "Este número reduziu o churn: -15% em 3 meses.", publishedAt: "2026-06-20T00:00:00.000Z" },
  // story_open
  { type: "carousel", body: "Há três meses estava numa sala vazia a apresentar.", publishedAt: "2026-06-24T00:00:00.000Z" },
  { type: "post", body: "Há um mês estava eu a reescrever todo o pipeline.", publishedAt: "2026-06-27T00:00:00.000Z" },
  { type: "article", body: "Quando entrei na equipa, percebi o tamanho do problema.", publishedAt: "2026-06-30T00:00:00.000Z" },
];

/** Base que passa todos os critérios até ao nível 3 (topical_authority). */
function baseInput(overrides: Partial<MaturityInput> = {}): MaturityInput {
  return {
    workspace: { persona: "P3", voice: { tone: "Direto", audience: "gestores de produto", volume: "medium", preferredHook: null, offLimitsTopics: [], language: "pt-PT" } },
    latestAudit: { completenessScore: 85, createdAt: "2026-06-01T00:00:00.000Z" },
    recentAudits: [{ completenessScore: 88, createdAt: "2026-06-10T00:00:00.000Z" }],
    recentPublishedContent: PUBLISHED,
    recentlyUsedStories: [{ id: "11111111-1111-4111-8111-111111111111", lastUsedAt: "2026-06-15T00:00:00.000Z" }],
    activeHighPriorityContacts: [{ priority: "high", lastInteractionAt: "2026-06-20T00:00:00.000Z" }],
    selfReportedSSI: null,
    selfNominationSubmitted: false,
    now: NOW,
    ...overrides,
  };
}

describe("computeMaturity — nível atingido", () => {
  it("nível 0 (foundation) quando só a conta e a voz existem", () => {
    const result = computeMaturity(
      baseInput({
        latestAudit: null,
        recentAudits: [],
        recentPublishedContent: [],
        recentlyUsedStories: [],
        activeHighPriorityContacts: [],
      }),
    );
    expect(result.level).toBe("foundation");
  });

  it("nível 1 (solid_profile) com auditoria ≥70", () => {
    const result = computeMaturity(
      baseInput({
        recentAudits: [],
        recentPublishedContent: [],
        recentlyUsedStories: [],
        activeHighPriorityContacts: [],
      }),
    );
    expect(result.level).toBe("solid_profile");
  });

  it("nível 2 (consistent_content) com cadência nas 6 semanas", () => {
    const result = computeMaturity(
      baseInput({
        recentAudits: [],
        recentlyUsedStories: [],
        activeHighPriorityContacts: [],
      }),
    );
    expect(result.level).toBe("consistent_content");
  });

  it("nível 3 (topical_authority) com todos os critérios de autoridade", () => {
    const result = computeMaturity(baseInput());
    expect(result.level).toBe("topical_authority");
  });

  it("nível 4 (top_voice_eligible) quando a auto-nomeação está submetida", () => {
    const result = computeMaturity(baseInput({ selfNominationSubmitted: true }));
    expect(result.level).toBe("top_voice_eligible");
  });
});

describe("computeMaturity — um teste por critério (check individual falha isolado)", () => {
  it("workspace_configured passa com conta criada", () => {
    const result = computeMaturity(baseInput());
    expect(result.checks.find((c) => c.key === "workspace_configured")?.passed).toBe(true);
  });

  it("voice_configured falha sem tom ou público definidos", () => {
    const result = computeMaturity(
      baseInput({ workspace: { persona: "P3", voice: { tone: "", audience: "", volume: "medium", preferredHook: null, offLimitsTopics: [], language: "pt-PT" } } }),
    );
    const check = result.checks.find((c) => c.key === "voice_configured");
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("tom de voz e o público");
  });

  it("audit_completeness_70 falha quando a auditoria mais recente é <70", () => {
    const result = computeMaturity(baseInput({ latestAudit: { completenessScore: 55, createdAt: "2026-06-01T00:00:00.000Z" } }));
    const check = result.checks.find((c) => c.key === "audit_completeness_70");
    expect(check?.passed).toBe(false);
  });

  it("cadence_met_6_weeks falha com menos de 70% da cadência esperada", () => {
    const result = computeMaturity(
      baseInput({ recentPublishedContent: [PUBLISHED[0] ?? { type: "post", body: "Achava que liderar era fácil. Na verdade, é o mais difícil.", publishedAt: "2026-06-01T00:00:00.000Z" }] }),
    );
    const check = result.checks.find((c) => c.key === "cadence_met_6_weeks");
    expect(check?.passed).toBe(false);
  });

  it("cadence_met_6_weeks ignora publicações anteriores a 6 semanas", () => {
    const old = PUBLISHED.map((c) => ({ ...c, publishedAt: "2026-01-10T00:00:00.000Z" }));
    const result = computeMaturity(baseInput({ recentPublishedContent: old }));
    const check = result.checks.find((c) => c.key === "cadence_met_6_weeks");
    expect(check?.passed).toBe(false);
  });

  it("hook_diversity_3_of_4 falha com menos de 3 tipos de abertura", () => {
    const onlyTwo = PUBLISHED.slice(0, 6); // só contradiction + number_result
    const result = computeMaturity(baseInput({ recentPublishedContent: onlyTwo }));
    const check = result.checks.find((c) => c.key === "hook_diversity_3_of_4");
    expect(check?.passed).toBe(false);
  });

  it("hook_diversity_3_of_4 passa com 5 tipos de abertura (5 estruturas)", () => {
    const five = [
      ...PUBLISHED,
      {
        type: "post" as const,
        body: "A maioria ainda acha que escala é só contratação.",
        publishedAt: "2026-06-29T00:00:00.000Z",
      },
      {
        type: "post" as const,
        body: "Porque é que a maioria das equipas falha na passagem à escala?",
        publishedAt: "2026-06-30T00:00:00.000Z",
      },
    ];
    const result = computeMaturity(baseInput({ recentPublishedContent: five }));
    expect(result.metrics!.hookTypesCount).toBe(5);
    const check = result.checks.find((c) => c.key === "hook_diversity_3_of_4");
    expect(check?.passed).toBe(true);
    expect(check?.message).toContain("5 tipos");
  });

  it("format_diversity_2_types falha com um único formato", () => {
    const onlyPost = PUBLISHED.map((c) => ({ ...c, type: "post" as const }));
    const result = computeMaturity(baseInput({ recentPublishedContent: onlyPost }));
    const check = result.checks.find((c) => c.key === "format_diversity_2_types");
    expect(check?.passed).toBe(false);
  });

  it("stories_used_recently falha sem histórias usadas nos últimos 90 dias", () => {
    const result = computeMaturity(baseInput({ recentlyUsedStories: [{ id: "11111111-1111-4111-8111-111111111111", lastUsedAt: "2026-03-01T00:00:00.000Z" }] }));
    const check = result.checks.find((c) => c.key === "stories_used_recently");
    expect(check?.passed).toBe(false);
  });

  it("high_priority_contact_active falha sem contacto de prioridade alta ativo", () => {
    const result = computeMaturity(baseInput({ activeHighPriorityContacts: [{ priority: "standard", lastInteractionAt: "2026-06-20T00:00:00.000Z" }] }));
    const check = result.checks.find((c) => c.key === "high_priority_contact_active");
    expect(check?.passed).toBe(false);
  });

  it("high_priority_contact_active falha se a interação tem mais de 60 dias", () => {
    const result = computeMaturity(baseInput({ activeHighPriorityContacts: [{ priority: "critical", lastInteractionAt: "2026-04-20T00:00:00.000Z" }] }));
    const check = result.checks.find((c) => c.key === "high_priority_contact_active");
    expect(check?.passed).toBe(false);
  });

  it("audit_reaudit_85_90d falha sem reauditoria ≥85 nos últimos 90 dias", () => {
    const result = computeMaturity(baseInput({ recentAudits: [{ completenessScore: 82, createdAt: "2026-06-10T00:00:00.000Z" }] }));
    const check = result.checks.find((c) => c.key === "audit_reaudit_85_90d");
    expect(check?.passed).toBe(false);
  });

  it("self_nomination_submitted falha enquanto não está submetida", () => {
    const result = computeMaturity(baseInput({ selfNominationSubmitted: false }));
    const check = result.checks.find((c) => c.key === "self_nomination_submitted");
    expect(check?.passed).toBe(false);
  });
});

describe("computeMaturity — critérios met/falta", () => {
  it("criteriaMet e criteriaMissing derivam dos checks", () => {
    const result = computeMaturity(baseInput({ selfNominationSubmitted: true }));
    expect(result.criteriaMet).toContain("workspace_configured");
    expect(result.criteriaMet).toContain("self_nomination_submitted");
    expect(result.criteriaMissing).toEqual([]);
  });

  it("devolve a chave do critério falhado em criteriaMissing", () => {
    const result = computeMaturity(baseInput({ latestAudit: null }));
    expect(result.criteriaMissing).toContain("audit_completeness_70");
  });
});

describe("deriveRecommendations", () => {
  it("devolve uma recomendação acionável por critério em falta", () => {
    const result = computeMaturity(baseInput({ latestAudit: null }));
    const recs = deriveRecommendations(result);
    expect(recs).toHaveLength(result.criteriaMissing.length);
    const rec = recs.find((r) => r.criterionKey === "audit_completeness_70");
    expect(rec?.action).toContain("auditoria");
    expect(rec?.ctaHref).toBe("/dashboard");
  });

  it("sem critérios em falta devolve lista vazia", () => {
    const result = computeMaturity(baseInput({ selfNominationSubmitted: true }));
    expect(deriveRecommendations(result)).toEqual([]);
  });
});

describe("constantes", () => {
  it("MATURITY_VERSION está definido e versionado", () => {
    expect(MATURITY_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
  it("VOLUME_TARGET_POSTS_PER_WEEK mapeia low/medium/high para 1/2/3", () => {
    expect(VOLUME_TARGET_POSTS_PER_WEEK).toEqual({ low: 1, medium: 2, high: 3 });
  });
});

describe("computeMaturity — métricas contínuas (KPIs não-binários, v0.3)", () => {
  it("expõe as métricas contínuas a partir dos dados do cálculo", () => {
    const result = computeMaturity(baseInput());
    expect(result.metrics).toBeDefined();
    expect(result.metrics!.auditScore).toBe(85);
    expect(result.metrics!.postsPublished6Weeks).toBe(9); // PUBLISHED tem 9 posts
    expect(result.metrics!.postsExpected6Weeks).toBe(12); // medium → 2/semana × 6
    expect(result.metrics!.hookTypesCount).toBe(3);
    expect(result.metrics!.formatTypesCount).toBe(3); // post, article, carousel
    expect(result.metrics!.hasStoriesUsedRecently).toBe(true);
    expect(result.metrics!.highPriorityContactsActive).toBe(1);
    expect(result.metrics!.reauditScore).toBe(88);
  });

  it("reflete a falta de dados em valores null/0 (sem auditoria, sem conteúdo)", () => {
    const result = computeMaturity(
      baseInput({
        latestAudit: null,
        recentAudits: [],
        recentPublishedContent: [],
        recentlyUsedStories: [],
        activeHighPriorityContacts: [],
        selfReportedSSI: 62,
      }),
    );
    expect(result.metrics!.auditScore).toBeNull();
    expect(result.metrics!.postsPublished6Weeks).toBe(0);
    expect(result.metrics!.hookTypesCount).toBe(0);
    expect(result.metrics!.hasStoriesUsedRecently).toBe(false);
    expect(result.metrics!.highPriorityContactsActive).toBe(0);
    expect(result.metrics!.reauditScore).toBeNull();
    expect(result.metrics!.selfReportedSSI).toBe(62);
  });
});
