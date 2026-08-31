import { describe, expect, it, vi } from "vitest";
import { buildMessages, listPromptVersions } from "../src/prompts.js";
import { checkQuotaAvailable, estimateTokens, applyQuota } from "../src/quota.js";
import { createRunIdempotent, type AiRunStore } from "../src/aiRun.js";
import { AiGateway } from "../src/gateway.js";
import { MockProvider, type AiProvider, type ProviderFactory } from "../src/providers.js";
import type { AiRun, Workspace } from "@ghost/domain";

const WS = "22222222-2222-4222-8222-222222222222";

describe("prompts", () => {
  it("buildMessages monta sistema e user com versão", () => {
    const { system, user, version } = buildMessages("generate_content", {
      topic: "Liderança",
      story: "História",
      keywords: "equipa",
    });
    expect(system).toContain("Ghost Profile");
    expect(user).toContain("Liderança");
    expect(version).toBe("1.0.0");
  });

  it("listPromptVersions devolve todas as operações", () => {
    const v = listPromptVersions();
    expect(v.audit_profile).toBe("1.0.0");
    expect(v.generate_content).toBe("1.0.0");
    expect(v.suggest_story).toBe("1.0.0");
    expect(v.generate_calendar).toBe("1.0.0");
    expect(v.concierge_package).toBe("1.0.0");
  });
});

describe("quota", () => {
  it("checkQuotaAvailable permite com quota suficiente", () => {
    expect(checkQuotaAvailable({ monthlyTokens: 100_000, usedTokens: 0 }, 500)).toEqual({ ok: true });
  });

  it("checkQuotaAvailable bloqueia com quota esgotada", () => {
    const r = checkQuotaAvailable({ monthlyTokens: 100_000, usedTokens: 100_000 }, 500);
    expect(r.ok).toBe(false);
    expect((r as any).reason).toContain("esgotada");
  });

  it("checkQuotaAvailable bloqueia com quota não configurada", () => {
    const r = checkQuotaAvailable({ monthlyTokens: 0, usedTokens: 0 }, 500);
    expect(r.ok).toBe(false);
    expect((r as any).reason).toContain("não configurada");
  });

  it("applyQuota soma tokens", () => {
    const q = applyQuota({ monthlyTokens: 100_000, usedTokens: 1_000 }, 500);
    expect(q.usedTokens).toBe(1_500);
  });

  it("estimateTokens é conservador", () => {
    const e = estimateTokens(100, 600);
    expect(e).toBeGreaterThan(0);
    expect(e).toBeLessThanOrEqual(100_000);
  });
});

describe("AiRun (idempotente)", () => {
  it("cria run novo quando não existe chave", async () => {
    const store: AiRunStore = {
      createRun: vi.fn().mockImplementation((r: AiRun) => Promise.resolve(r)),
      findByKey: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };
    const run = await createRunIdempotent(store, {
      workspaceId: WS,
      operation: "generate_content",
      model: "mock-v1",
      promptVersion: "1.0.0",
      idempotencyKey: "key-1",
    });
    expect(run.workspaceId).toBe(WS);
    expect(store.findByKey).toHaveBeenCalledWith(WS, "key-1");
    expect(store.createRun).toHaveBeenCalledOnce();
  });

  it("devolve run existente quando a chave já existe", async () => {
    const existing: AiRun = {
      id: "existing-id",
      workspaceId: WS,
      operation: "generate_content",
      model: "mock-v1",
      promptVersion: "1.0.0",
      inputTokens: 0,
      outputTokens: 0,
      status: "succeeded",
      error: null,
      idempotencyKey: "key-dup",
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    const store: AiRunStore = {
      createRun: vi.fn(),
      findByKey: vi.fn().mockResolvedValue(existing),
      updateStatus: vi.fn(),
    };
    const run = await createRunIdempotent(store, {
      workspaceId: WS,
      operation: "generate_content",
      model: "mock-v1",
      promptVersion: "1.0.0",
      idempotencyKey: "key-dup",
    });
    expect(run.id).toBe("existing-id");
    expect(store.createRun).not.toHaveBeenCalled();
  });
});

describe("AiGateway", () => {
  const makeWorkspace = (overrides?: Partial<Workspace>): Workspace => ({
    id: WS,
    name: "Teste",
    persona: "P2",
    voice: { tone: "direto", audience: "", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    aiQuotaMonthlyTokens: 100_000,
    aiQuotaUsedTokens: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  });

  it("executa o fluxo completo com quota suficiente e resultado mock", async () => {
    const provider: AiProvider = new MockProvider();
    const providerFactory: ProviderFactory = () => provider;

    const runStore: AiRunStore = {
      createRun: vi.fn().mockImplementation((r: AiRun) => Promise.resolve(r)),
      findByKey: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };

    const quotaLoader = {
      load: vi.fn().mockResolvedValue({ monthlyTokens: 100_000, usedTokens: 0 }),
      save: vi.fn().mockResolvedValue(undefined),
    };

    const gateway = new AiGateway(providerFactory, runStore, quotaLoader);
    const ws = makeWorkspace();

    const result = await gateway.run(ws, {
      operation: "generate_content",
      variables: { topic: "Liderança", story: "Minha história", keywords: "equipa" },
      idempotencyKey: "idem-1",
    });

    expect(result.text).toContain("[resposta mock]");
    expect(result.run.model).toBe("mock-v1");
    expect(result.run.status).toBe("succeeded");
    expect(result.promptVersion).toBe("1.0.0");
    expect(quotaLoader.save).toHaveBeenCalled();
    expect(runStore.updateStatus).toHaveBeenCalledWith(
      result.run.id,
      "succeeded",
      expect.any(String),
    );
  });

  it("bloqueia se a quota estiver esgotada (antes do primeiro token)", async () => {
    const providerFactory: ProviderFactory = () => new MockProvider();
    const runStore: AiRunStore = {
      createRun: vi.fn(),
      findByKey: vi.fn(),
      updateStatus: vi.fn(),
    };
    const quotaLoader = {
      load: vi.fn().mockResolvedValue({ monthlyTokens: 100_000, usedTokens: 100_000 }),
      save: vi.fn(),
    };

    const gateway = new AiGateway(providerFactory, runStore, quotaLoader);
    const ws = makeWorkspace({ aiQuotaUsedTokens: 100_000 });

    await expect(
      gateway.run(ws, { operation: "generate_content", variables: { topic: "x" } }),
    ).rejects.toThrow(/quota.*esgotada/);

    expect(quotaLoader.save).not.toHaveBeenCalled();
  });
});