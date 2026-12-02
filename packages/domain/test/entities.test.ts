import { describe, expect, it } from "vitest";
import {
  WorkspaceSchema,
  WorkspaceMemberSchema,
  PersonaTypeSchema,
  ProfileSchema,
  ContentItemSchema,
  ContentGateResultSchema,
  StoryBankItemSchema,
  RedactionRuleSchema,
  KeywordProfileSchema,
  CalendarEntrySchema,
  AiOperationSchema,
  AiRunSchema,
  IntegrationProviderSchema,
  IntegrationConnectionSchema,
  SubscriptionSchema,
  AuditEventSchema,
  ContactSchema,
  ContactPrioritySchema,
  MaturitySnapshotSchema,
  PostEngagementSchema,
  PostMediaSchema,
  BillingRequestSchema,
  PLANS,
  TOKEN_BOOSTERS,
  computePlanTotalKz,
  computeExpectedBillingAmountKz,
  generatePaymentRef,
} from "../src/index.js";

const UUID = "00000000-0000-4000-8000-000000000000";
const DATE = "2026-01-01T00:00:00.000Z";

describe("WorkspaceSchema", () => {
  it("aceita uma workspace válida", () => {
    expect(
      WorkspaceSchema.parse({
        id: UUID,
        name: "Minha Conta",
        persona: "P1",
        voice: {
          tone: "próximo",
          audience: "iniciantes",
          language: "pt-PT",
          volume: "low",
          preferredHook: null,
          offLimitsTopics: [],
        },
        aiQuotaMonthlyTokens: 10000,
        aiQuotaUsedTokens: 0,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });

  it("rejeita persona inválida", () => {
    expect(() => PersonaTypeSchema.parse("P0")).toThrow();
    expect(() => PersonaTypeSchema.parse("p1")).toThrow();
  });

  it("rejeita workspace sem nome", () => {
    expect(() =>
      WorkspaceSchema.parse({
        id: UUID,
        name: "",
        persona: "P1",
        voice: { tone: "x", audience: "y", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });
});

describe("ProfileSchema", () => {
  const valid = {
    id: UUID,
    workspaceId: UUID,
    fullName: "João Silva",
    headline: "Engenheiro de Software @ Empresa",
    summary: "Profissional com 10 anos de experiência.",
    experience: [
      {
        title: "Engenheiro Sénior",
        company: "Empresa X",
        startDate: "2020-01",
        isCurrent: true,
      },
    ],
    skills: ["TypeScript", "React"],
    languages: ["Português", "Inglês"],
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aceita perfil válido", () => {
    expect(ProfileSchema.parse(valid)).toBeDefined();
  });

  it("rejeita experiência sem título", () => {
    expect(() =>
      ProfileSchema.parse({
        ...valid,
        experience: [{ company: "", startDate: "2020" }],
      }),
    ).toThrow();
  });
});

describe("ContentItemSchema", () => {
  const base = {
    id: UUID,
    workspaceId: UUID,
    type: "post",
    status: "draft",
    topic: "Liderança em equipas",
    body: "Conteúdo do post.",
    hashtags: ["#liderança"],
    cta: "Concordas?",
    keywordsUsed: ["liderança"],
    storyBankItemId: null,
    source: "ai_generated" as const,
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aceita draft sem gate result", () => {
    expect(ContentItemSchema.parse(base)).toBeDefined();
  });

  it("rejeita ready sem lastGateResultId", () => {
    expect(() => ContentItemSchema.parse({ ...base, status: "ready" })).toThrow();
  });
});

describe("ContentGateResultSchema", () => {
  it("aceita resultado aprovado com todos os checks", () => {
    expect(
      ContentGateResultSchema.parse({
        id: UUID,
        contentItemId: UUID,
        status: "approved",
        checks: [
          { key: "hook_present", passed: true, message: "Ok" },
          { key: "three_acts", passed: true, message: "Ok" },
          { key: "min_keywords", passed: true, message: "Ok" },
          { key: "cta_specific", passed: true, message: "Ok" },
          { key: "max_hashtags", passed: true, message: "Ok" },
          { key: "no_redaction_terms", passed: true, message: "Ok" },
          { key: "no_forbidden_cliches", passed: true, message: "Ok" },
        ],
        failedReasons: [],
        gateVersion: "1.0.0",
        createdAt: DATE,
      }),
    ).toBeDefined();
  });
});

describe("StoryBankItemSchema", () => {
  const valid = {
    id: UUID,
    workspaceId: UUID,
    title: "Primeiro cliente",
    context: "Estava a começar na empresa X.",
    fact: "Consegui um NPS de 85.",
    number: "+32%",
    categories: ["win", "learning"],
    reuseCount: 0,
    lastUsedAt: null,
    sensitive: false,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aceita história válida", () => {
    expect(StoryBankItemSchema.parse(valid)).toBeDefined();
  });

  it("rejeita categoria inválida", () => {
    expect(() =>
      StoryBankItemSchema.parse({ ...valid, categories: ["invalid"] }),
    ).toThrow();
  });

  it("rejeita sem contexto", () => {
    expect(() => StoryBankItemSchema.parse({ ...valid, context: "" })).toThrow();
  });

  it("rejeita sem categorias", () => {
    expect(() => StoryBankItemSchema.parse({ ...valid, categories: [] })).toThrow();
  });
});

describe("RedactionRuleSchema", () => {
  it("aceita regra ativa", () => {
    expect(
      RedactionRuleSchema.parse({
        id: UUID,
        workspaceId: UUID,
        forbiddenTerm: "Nome do Cliente",
        substituteTerm: "Um cliente do setor",
        isActive: true,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });
});

describe("KeywordProfileSchema", () => {
  it("aceita perfil de keywords", () => {
    expect(
      KeywordProfileSchema.parse({
        id: UUID,
        workspaceId: UUID,
        priorityKeywords: ["liderança", "gestão"],
        differentiationKeywords: ["liderança prática"],
        preset: "P1-keywords",
        isActive: true,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });
});

describe("CalendarEntrySchema", () => {
  it("aceita entrada de calendário", () => {
    expect(
      CalendarEntrySchema.parse({
        id: UUID,
        workspaceId: UUID,
        scheduledFor: DATE,
        weekKey: "2026-01-06",
        topic: "Liderança em equipas",
        status: "draft",
        contentItemId: null,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });

  it("rejeita weekKey mal formatado", () => {
    expect(() =>
      CalendarEntrySchema.parse({
        id: UUID,
        workspaceId: UUID,
        scheduledFor: DATE,
        weekKey: "2026-01", // incompleto
        topic: null,
        status: "draft",
        contentItemId: null,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });
});

describe("AiRunSchema", () => {
  it("aceita AiRun válido", () => {
    expect(
      AiRunSchema.parse({
        id: UUID,
        workspaceId: UUID,
        operation: "generate_content",
        model: "gpt-4o",
        promptVersion: "1.0.0",
        inputTokens: 150,
        outputTokens: 300,
        status: "succeeded",
        error: null,
        idempotencyKey: "gen-20260101-001",
        startedAt: DATE,
        completedAt: DATE,
        createdAt: DATE,
      }),
    ).toBeDefined();
  });

  it("aceita operação adapt_platform_variant em AiOperationSchema e AiRunSchema", () => {
    expect(AiOperationSchema.parse("adapt_platform_variant")).toBe("adapt_platform_variant");
    expect(AiOperationSchema.options).toContain("adapt_platform_variant");
    expect(
      AiRunSchema.parse({
        id: UUID,
        workspaceId: UUID,
        operation: "adapt_platform_variant",
        model: "gpt-4o",
        promptVersion: "1.2.0",
        createdAt: DATE,
      }).operation,
    ).toBe("adapt_platform_variant");
  });

  it("rejeita operação desconhecida em AiOperationSchema", () => {
    expect(() => AiOperationSchema.parse("unknown_operation")).toThrow();
  });
});

describe("IntegrationConnectionSchema", () => {
  it("aceita ligação LinkedIn sem campos multi-canal (retrocompatibilidade)", () => {
    expect(
      IntegrationConnectionSchema.parse({
        id: UUID,
        workspaceId: UUID,
        provider: "linkedin",
        status: "connected",
        scopes: ["w_member_social", "r_liteprofile"],
        tokenRef: "secret-manager/ref-001",
        connectedAt: DATE,
        expiresAt: "2027-01-01T00:00:00.000Z",
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });

  it("aceita todos os provedores multi-canal da BD e metadados opcionais", () => {
    const providers = ["linkedin", "x", "threads", "bluesky", "mastodon"] as const;
    for (const provider of providers) {
      expect(IntegrationProviderSchema.parse(provider)).toBe(provider);
      const parsed = IntegrationConnectionSchema.parse({
        id: UUID,
        workspaceId: UUID,
        provider,
        status: "connected",
        transport: provider === "linkedin" ? "direct" : "zernio",
        handle: `@conta_${provider}`,
        displayName: `Conta ${provider}`,
        avatarUrl: "https://cdn.example.com/avatar.png",
        instanceUrl: provider === "mastodon" ? "https://mastodon.social" : null,
        metaJson: { accountId: "ext-123" },
        createdAt: DATE,
        updatedAt: DATE,
      });
      expect(parsed.provider).toBe(provider);
      expect(parsed.handle).toBe(`@conta_${provider}`);
      expect(parsed.metaJson).toEqual({ accountId: "ext-123" });
    }
    expect(() => IntegrationProviderSchema.parse("tiktok")).toThrow();
  });
});

describe("PostMediaSchema (P2-6 multi-canal)", () => {
  const base = {
    id: UUID,
    workspaceId: UUID,
    postId: UUID,
    mediaId: UUID,
    position: 0,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("mantém retrocompatibilidade sem campos multi-canal", () => {
    expect(PostMediaSchema.parse(base)).toMatchObject(base);
  });

  it("aceita campos opcionais de thread, acessibilidade, dimensões e R2", () => {
    const parsed = PostMediaSchema.parse({
      ...base,
      segmentIndex: 2,
      altText: "Gráfico de evolução trimestral",
      width: 1200,
      height: 675,
      storageProvider: "r2",
      storageKey: "ws/video.mp4",
      coverStorageKey: "ws/cover.jpg",
      videoMetaJson: { durationSec: 45, codec: "h264" },
    });
    expect(parsed.segmentIndex).toBe(2);
    expect(parsed.storageProvider).toBe("r2");
    expect(parsed.width).toBe(1200);
    expect(parsed.videoMetaJson).toEqual({ durationSec: 45, codec: "h264" });
  });

  it("rejeita dimensões não-positivas ou altText acima de 4086 caracteres", () => {
    expect(() => PostMediaSchema.parse({ ...base, width: 0 })).toThrow();
    expect(() => PostMediaSchema.parse({ ...base, height: -10 })).toThrow();
    expect(() => PostMediaSchema.parse({ ...base, segmentIndex: -1 })).toThrow();
    expect(() => PostMediaSchema.parse({ ...base, altText: "a".repeat(4087) })).toThrow();
  });
});

describe("BillingRequestSchema & PLANS (P2-6)", () => {
  const base = {
    id: UUID,
    workspaceId: UUID,
    plan: "bronze" as const,
    paymentMethod: "multicaixa_express" as const,
    paymentRef: "GP-TEST-0001",
    amountKz: 4900,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aceita BillingRequest sem requestedBy, com UUID ou com null", () => {
    expect(BillingRequestSchema.parse(base).requestedBy).toBeUndefined();
    expect(BillingRequestSchema.parse({ ...base, requestedBy: UUID }).requestedBy).toBe(UUID);
    expect(BillingRequestSchema.parse({ ...base, requestedBy: null }).requestedBy).toBeNull();
  });

  it("mantém consistência entre copy e limites reais dos planos (sem legado)", () => {
    expect(PLANS.free.limits.aiCredits).toBe(10);
    expect(PLANS.free.limits.monthlyTokens).toBe(100_000);
    expect(PLANS.platinum.limits.monthlyTokens).toBe(100_000_000);
    expect(PLANS.free.features).toContain("10 créditos de IA por mês");
    expect(PLANS.bronze.features).not.toContain("5 utilizadores");
    expect(PLANS.gold.features).not.toContain("Webhooks customizados");
    expect(PLANS.platinum.features).not.toContain("SLA 99.9%");
  });

  it("valida requestType, boosterId, URL https://, SubscriptionPlan alinhado e cálculo esperado em KZ", () => {
    const req = BillingRequestSchema.parse({
      ...base,
      requestType: "booster",
      boosterId: "mini",
      receiptUrl: "https://example.com/comprovativo.pdf",
      status: "canceled",
    });
    expect(req.requestType).toBe("booster");
    expect(req.boosterId).toBe("mini");
    expect(() =>
      BillingRequestSchema.parse({ ...base, receiptUrl: "javascript:alert(1)" }),
    ).toThrow();
    expect(() =>
      BillingRequestSchema.parse({ ...base, receiptUrl: "C:\\comprovativo.pdf" }),
    ).toThrow();
    expect(BillingRequestSchema.parse({ ...base, receiptUrl: "   " }).receiptUrl).toBeUndefined();

    expect(SubscriptionSchema.parse({
      id: UUID,
      workspaceId: UUID,
      plan: "silver",
      createdAt: DATE,
      updatedAt: DATE,
    }).plan).toBe("silver");

    expect(TOKEN_BOOSTERS.master.credits).toBe(200);
    expect(computePlanTotalKz("silver", "annual", 20)).toBe(95_040);
    expect(
      computeExpectedBillingAmountKz({
        requestType: "booster",
        plan: "gold",
        billingCycle: "monthly",
        boosterId: "mini",
      }),
    ).toBe(4_900);
    expect(generatePaymentRef()).toMatch(/^GP-[A-Z0-9]+-[A-Z0-9]{4}$/);
  });
});

describe("WorkspaceMemberSchema (P2-6)", () => {
  it("aceita linha da BD sem id e sem updatedAt", () => {
    const parsed = WorkspaceMemberSchema.parse({
      workspaceId: UUID,
      userId: UUID,
      role: "member",
      createdAt: DATE,
    });
    expect(parsed.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(parsed.updatedAt).toBeUndefined();
    expect(WorkspaceMemberSchema.shape.id.isOptional()).toBe(true);
    expect(WorkspaceMemberSchema.shape.updatedAt.isOptional()).toBe(true);
  });

  it("preserva id e updatedAt quando fornecidos", () => {
    const parsed = WorkspaceMemberSchema.parse({
      id: UUID,
      workspaceId: UUID,
      userId: UUID,
      role: "owner",
      createdAt: DATE,
      updatedAt: DATE,
    });
    expect(parsed.id).toBe(UUID);
    expect(parsed.updatedAt).toBe(DATE);
  });
});

describe("SubscriptionSchema", () => {
  it("aceita subscrição ativa", () => {
    expect(
      SubscriptionSchema.parse({
        id: UUID,
        workspaceId: UUID,
        plan: "pro",
        status: "active",
        providerRef: "stripe-sub-001",
        currentPeriodStart: DATE,
        currentPeriodEnd: "2027-01-01T00:00:00.000Z",
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });
});

describe("AuditEventSchema", () => {
  it("aceita evento de auditoria", () => {
    expect(
      AuditEventSchema.parse({
        id: UUID,
        workspaceId: UUID,
        actorId: UUID,
        action: "content.generate",
        resourceType: "content_item",
        resourceId: UUID,
        metadata: { model: "gpt-4o" },
        ipAddress: "192.168.1.1",
        userAgent: "Mozilla/5.0",
        createdAt: DATE,
      }),
    ).toBeDefined();
  });
});

describe("ContactSchema — prioridade (Escala Ghost)", () => {
  const valid = {
    id: UUID,
    workspaceId: UUID,
    name: "Ana Martins",
    company: "Exemplo Lda",
    tags: ["board"],
    lastInteractionAt: DATE,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aceita contacto válido com prioridade por omissão 'medium'", () => {
    expect(ContactSchema.parse(valid).priority).toBe("medium");
  });

  it("aceita prioridade high, medium e low", () => {
    expect(ContactSchema.parse({ ...valid, priority: "high" }).priority).toBe("high");
    expect(ContactSchema.parse({ ...valid, priority: "medium" }).priority).toBe("medium");
    expect(ContactSchema.parse({ ...valid, priority: "low" }).priority).toBe("low");
  });

  it("rejeita prioridade inválida", () => {
    expect(() => ContactSchema.parse({ ...valid, priority: "urgent" })).toThrow();
    expect(() => ContactPrioritySchema.parse("urgent")).toThrow();
  });
});

describe("ContactSchema — extensão RF-4.1 (tier, connectionPhase, DM, SSI)", () => {
  const valid = {
    id: UUID,
    workspaceId: UUID,
    name: "Diretora de Marketing",
    company: "Exemplo Lda",
    tags: ["board"],
    lastInteractionAt: DATE,
    createdAt: DATE,
    updatedAt: DATE,
  };

  it("aplica defaults de tier=2 e connectionPhase=observing quando omissos", () => {
    const parsed = ContactSchema.parse(valid);
    expect(parsed.tier).toBe(2);
    expect(parsed.connectionPhase).toBe("observing");
    expect(parsed.lastDMAt).toBeNull();
    expect(parsed.commentActivityStartedAt).toBeNull();
    expect(parsed.linkedinSsiRelevance).toBeUndefined();
  });

  it("aceita tier 1, 2 e 3", () => {
    expect(ContactSchema.parse({ ...valid, tier: 1 }).tier).toBe(1);
    expect(ContactSchema.parse({ ...valid, tier: 2 }).tier).toBe(2);
    expect(ContactSchema.parse({ ...valid, tier: 3 }).tier).toBe(3);
  });

  it("rejeita tier inválido (fora de 1..3)", () => {
    expect(() => ContactSchema.parse({ ...valid, tier: 0 })).toThrow();
    expect(() => ContactSchema.parse({ ...valid, tier: 4 })).toThrow();
    expect(() => ContactSchema.parse({ ...valid, tier: "2" })).toThrow();
  });

  it("rejeita connectionPhase inválido", () => {
    expect(() => ContactSchema.parse({ ...valid, connectionPhase: "ghosted" })).toThrow();
  });

  it("aceita todos os connectionPhase válidos", () => {
    const phases = ["observing", "commenting", "connect_requested", "connected", "relationship"];
    for (const phase of phases) {
      expect(ContactSchema.parse({ ...valid, connectionPhase: phase }).connectionPhase).toBe(phase);
    }
  });

  it("aceita lastDMAt e commentActivityStartedAt como datas ISO", () => {
    const parsed = ContactSchema.parse({
      ...valid,
      lastDMAt: DATE,
      commentActivityStartedAt: DATE,
    });
    expect(parsed.lastDMAt).toBe(DATE);
    expect(parsed.commentActivityStartedAt).toBe(DATE);
  });

  it("rejeita datas inválidas em lastDMAt/commentActivityStartedAt", () => {
    expect(() => ContactSchema.parse({ ...valid, lastDMAt: "ontem" })).toThrow();
    expect(() => ContactSchema.parse({ ...valid, commentActivityStartedAt: "2026-13-99" })).toThrow();
  });

  it("aceita linkedinSsiRelevance opcional entre 0 e 100", () => {
    expect(ContactSchema.parse({ ...valid, linkedinSsiRelevance: 0 }).linkedinSsiRelevance).toBe(0);
    expect(ContactSchema.parse({ ...valid, linkedinSsiRelevance: 100 }).linkedinSsiRelevance).toBe(100);
    expect(ContactSchema.parse({ ...valid, linkedinSsiRelevance: 62 }).linkedinSsiRelevance).toBe(62);
  });

  it("rejeita linkedinSsiRelevance fora de 0..100", () => {
    expect(() => ContactSchema.parse({ ...valid, linkedinSsiRelevance: -1 })).toThrow();
    expect(() => ContactSchema.parse({ ...valid, linkedinSsiRelevance: 101 })).toThrow();
  });
});

describe("MaturitySnapshotSchema (Escala Ghost)", () => {
  it("aceita um snapshot de maturidade válido", () => {
    expect(
      MaturitySnapshotSchema.parse({
        id: UUID,
        workspaceId: UUID,
        level: "topical_authority",
        checks: [{ key: "audit_completeness_70", passed: true, message: "Ok" }],
        maturityVersion: "0.2.0",
        selfReportedSSI: 70,
        selfNominationSubmitted: false,
        computedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });

  it("aceita SSI nulo por omissão", () => {
    const parsed = MaturitySnapshotSchema.parse({
      id: UUID,
      workspaceId: UUID,
      level: "foundation",
      checks: [],
      maturityVersion: "0.2.0",
      computedAt: DATE,
      createdAt: DATE,
      updatedAt: DATE,
    });
    expect(parsed.selfReportedSSI).toBeNull();
  });

  it("rejeita SSI fora do intervalo 0–100", () => {
    expect(() =>
      MaturitySnapshotSchema.parse({
        id: UUID,
        workspaceId: UUID,
        level: "foundation",
        checks: [],
        maturityVersion: "0.2.0",
        selfReportedSSI: 150,
        computedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });

  it("rejeita nível inválido", () => {
    expect(() =>
      MaturitySnapshotSchema.parse({
        id: UUID,
        workspaceId: UUID,
        level: "top_voice",
        checks: [],
        maturityVersion: "0.2.0",
        computedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });
});

describe("PostEngagementSchema (v0.3, interações manuais)", () => {
  it("aceita uma leitura de interações válida", () => {
    expect(
      PostEngagementSchema.parse({
        id: UUID,
        workspaceId: UUID,
        contentItemId: UUID,
        likes: 42,
        comments: 3,
        shares: 1,
        impressions: 1000,
        recordedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toBeDefined();
  });

  it("defaults de contadores são 0 (registos sem números)", () => {
    const parsed = PostEngagementSchema.parse({
      id: UUID,
      workspaceId: UUID,
      contentItemId: UUID,
      recordedAt: DATE,
      createdAt: DATE,
      updatedAt: DATE,
    });
    expect(parsed.likes).toBe(0);
    expect(parsed.comments).toBe(0);
    expect(parsed.shares).toBe(0);
    expect(parsed.impressions).toBe(0);
  });

  it("rejeita contadores negativos", () => {
    expect(() =>
      PostEngagementSchema.parse({
        id: UUID,
        workspaceId: UUID,
        contentItemId: UUID,
        likes: -1,
        recordedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });

  it("rejeita sem contentItemId (engagement é por post publicado)", () => {
    expect(() =>
      PostEngagementSchema.parse({
        id: UUID,
        workspaceId: UUID,
        recordedAt: DATE,
        createdAt: DATE,
        updatedAt: DATE,
      }),
    ).toThrow();
  });
});