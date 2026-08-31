import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./store";
import { generateDraftWithAI } from "./generateAi";

describe("generateDraftWithAI (T6.4.1)", () => {
  it("gera rascunho via AiGateway com source ai_generated e AiRun associado", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta AI", persona: "P2" });

    const result = await generateDraftWithAI(store, ws, {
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
    });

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

    await generateDraftWithAI(store, ws, {
      workspaceId: ws.id,
      topic: "Produtividade",
      keywords: ["gestão"],
      voice: ws.voice,
    });

    const quota = await store.load(ws.id);
    expect(quota.usedTokens).toBeGreaterThan(0);
  });

  it("corre o gate sobre o texto gerado (sem o marcar pronto sem aprovação)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Gate", persona: "P4" });

    const result = await generateDraftWithAI(store, ws, {
      workspaceId: ws.id,
      topic: "Inovação",
      keywords: ["inovação"],
      voice: ws.voice,
    });

    expect(result.item.status).toBe("draft");
    expect(result.gateResult).toBeDefined();
  });

  describe("R5 — bridge Edge Function (accessToken)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    it("com accessToken, sem env configurado, cai para MockProvider (offline)", async () => {
      vi.stubEnv("VITE_SUPABASE_URL", "");
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "R5 offline", persona: "P2" });
      const result = await generateDraftWithAI(store, ws, {
        workspaceId: ws.id,
        topic: "Teste R5",
        keywords: ["teste"],
        voice: ws.voice,
      }, undefined, "fake-token-que-sera-ignorada");

      // Falls back to MockProvider since env is empty
      expect(result.item.source).toBe("ai_generated");
      expect(result.item.body).toContain("[resposta mock]");
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("com accessToken + env + bridge ok, usa o texto do Edge Function", async () => {
      vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          text: "Texto gerado pela Edge Function real.",
          runId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
          promptVersion: "1.0.0",
        }),
      } as unknown as Response));

      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "R5 bridge", persona: "P2" });
      const result = await generateDraftWithAI(store, ws, {
        workspaceId: ws.id,
        topic: "Bridge AI",
        keywords: ["ponte", "ia"],
        voice: ws.voice,
      }, undefined, "real-session-token");

      expect(result.item.source).toBe("ai_generated");
      expect(result.item.body).toBe("Texto gerado pela Edge Function real.");
      expect(result.item.aiRunId).toBe("a1b2c3d4-e5f6-7890-abcd-ef1234567890");
    });
  });
});
