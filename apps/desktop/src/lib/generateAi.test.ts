import { describe, expect, it, vi } from "vitest";
import { MockProvider } from "@ghost/ai-gateway";
import { MemoryStore } from "./store";
import { generateDraftWithAI } from "./generateAi";

describe("generateDraftWithAI (T6.4.1)", () => {
  it("gera rascunho via AiGateway com source ai_generated e AiRun associado", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta AI", persona: "P2" });

    const result = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Liderança em equipas",
        keywords: ["liderança", "equipa"],
        voice: ws.voice,
        story: {
          title: "Como liderei uma equipa",
          context: "Mudança de processo",
          fact: "Reduzimos tempo pela metade",
          categories: ["win"],
          number: "+50%",
        },
      },
      () => new MockProvider(),
    );

    // Proveniente do AiGateway (MockProvider por omissão).
    expect(result.item.source).toBe("ai_generated");
    expect(result.item.aiRunId).not.toBeNull();
    expect(result.item.body).toContain("[resposta mock]");

    // O AiRun foi persistido com idempotência na store.
    const runs = await store.findByKey(ws.id, result.item.aiRunId ?? "");
    expect(runs).toBeDefined();
  });

  it("aplica a quota mensal ao executar", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Quota2", persona: "P3" });

    await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Produtividade",
        keywords: ["gestão"],
        voice: ws.voice,
      },
      () => new MockProvider(),
    );

    const quota = await store.load(ws.id);
    expect(quota.usedTokens).toBeGreaterThan(0);
  });

  it("corre o gate sobre o texto gerado (sem o marcar pronto sem aprovação)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Gate", persona: "P4" });

    const result = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Inovação",
        keywords: ["inovação"],
        voice: ws.voice,
      },
      () => new MockProvider(),
    );

    expect(result.item.status).toBe("draft");
    expect(result.gateResult).toBeDefined();
  });

  it("chama a Edge Function quando accessToken é fornecido e retorna source ai", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
    const fakeBody = {
      text: "Liderar não é comandar, é capacitar a equipa a tomar decisões com clareza e autonomia.",
      runId: "run-real-ai-123",
      promptVersion: "content-v1",
      tokensUsed: 120,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => fakeBody,
      }),
    );

    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Pro", persona: "P2" });

    const result = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Liderança Real",
        keywords: ["autonomia", "liderança"],
        voice: ws.voice,
      },
      undefined,
      "fake-jwt-token",
    );

    expect(result.source).toBe("ai");
    expect(result.item.body).toBe(fakeBody.text);
    expect(result.item.aiRunId).toBe("run-real-ai-123");
    expect(result.item.body).not.toContain("[resposta mock]");

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("faz fallback determinístico transparente quando a Edge Function devolve erro de quota", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ error: "Quota mensal esgotada." }),
      }),
    );

    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Sem Quota", persona: "P2" });

    const result = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Gestão Ágil",
        keywords: ["agilidade"],
        voice: ws.voice,
      },
      undefined,
      "fake-jwt-token",
    );

    expect(result.source).toBe("deterministic");
    expect(result.fallbackReason).toBeDefined();
    expect(result.fallbackReason).toContain("quota");
    expect(result.item.body).not.toContain("[resposta mock]");

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("P3-3: fallback após unsupported_evidence e após erro de rede repassa evidence (ou []) para generateFirstDraft", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: async () => ({
          code: "unsupported_evidence",
          error: "Números sem evidência registada: 50.",
          unsupportedNumbers: ["50"],
        }),
      }),
    );

    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Evidência", persona: "P2" });

    const blockedResult = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Eficiência operacional",
        keywords: ["eficiência", "equipa"],
        voice: ws.voice,
        story: {
          title: "Eficiência operacional",
          context: "Num projeto piloto",
          fact: "reduzimos tempo em 50%",
          number: "+50%",
          categories: ["win"],
        },
      },
      undefined,
      "fake-jwt-token",
    );

    expect(blockedResult.source).toBe("deterministic");
    const evidenceCheckBlocked = blockedResult.gateResult.checks.find(
      (c) => c.key === "evidence_sourced",
    );
    expect(evidenceCheckBlocked).toBeDefined();
    expect(evidenceCheckBlocked?.passed).toBe(false);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: "indisponível" }),
      }),
    );

    const errResult = await generateDraftWithAI(
      store,
      ws,
      {
        workspaceId: ws.id,
        topic: "Eficiência operacional",
        keywords: ["eficiência", "equipa"],
        voice: ws.voice,
        story: {
          title: "Eficiência operacional",
          context: "Num projeto piloto",
          fact: "reduzimos tempo em 50%",
          number: "+50%",
          categories: ["win"],
        },
      },
      undefined,
      "fake-jwt-token",
    );

    expect(errResult.source).toBe("deterministic");
    const evidenceCheckErr = errResult.gateResult.checks.find(
      (c) => c.key === "evidence_sourced",
    );
    expect(evidenceCheckErr).toBeDefined();
    expect(evidenceCheckErr?.passed).toBe(false);

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sem accessToken e sem providerFactory usa gerador determinístico e nunca devolve [resposta mock]", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Demo", persona: "P4" });

    const result = await generateDraftWithAI(store, ws, {
      workspaceId: ws.id,
      topic: "Segurança em hotéis",
      keywords: ["segurança", "hospitalidade"],
      voice: ws.voice,
      story: {
        title: "Reserva sequestrada",
        context: "Trezentos e cinquenta hotéis tiveram confirmações sequestradas.",
        fact: "Trezentos e cinquenta hotéis tiveram confirmações sequestradas.",
        categories: ["learning"],
      },
    });

    expect(result.source).toBe("deterministic");
    expect(result.item.source).toBe("template_offline");
    expect(result.item.body).not.toContain("[resposta mock]");
    expect(result.item.body).not.toContain("<dados_utilizador>");
  });
});

