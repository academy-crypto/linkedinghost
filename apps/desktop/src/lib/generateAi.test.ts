import { describe, expect, it } from "vitest";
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
});
