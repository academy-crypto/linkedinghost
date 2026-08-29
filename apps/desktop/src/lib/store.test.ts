import { describe, expect, it } from "vitest";
import { MemoryStore } from "./store";

describe("MemoryStore", () => {
  it("cria workspace com keywords derivadas do público-alvo (mínimo 2)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta A",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });
    const kw = await store.getKeywordProfile(ws.id);
    expect(kw?.priorityKeywords.length).toBeGreaterThanOrEqual(2);
  });

  it("guarda rascunho e associa gate apenas quando aprovado (RF-03)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta B", persona: "P1" });
    const story = await store.createStory({
      workspaceId: ws.id,
      title: "Tema",
      context: "Contexto",
      fact: "Resultado",
      categories: ["win"],
    });

    const { generateFirstDraft } = await import("@ghost/content-engine");
    const generated = generateFirstDraft({
      workspaceId: ws.id,
      story: { title: story.title, context: story.context, fact: story.fact, categories: story.categories },
      keywords: ["liderança", "equipas", "escala"],
      voice: ws.voice,
      redactionRules: [],
    });

    const saved = await store.saveDraft(generated);
    if (generated.gateResult.status === "approved") {
      expect(saved.item.lastGateResultId).toBe(generated.gateResult.id);
    } else {
      expect(saved.item.lastGateResultId).toBeNull();
    }
    const list = await store.listContent(ws.id);
    expect(list).toHaveLength(1);
  });

  it("sugere a história menos usada com idempotência persistida", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta C", persona: "P3" });
    await store.createStory({ workspaceId: ws.id, title: "A", context: "c", fact: "f", categories: ["learning"] });
    await store.createStory({ workspaceId: ws.id, title: "B", context: "c", fact: "f", categories: ["learning"] });

    const first = await store.suggestLeastUsedStory(ws.id, "idem-1");
    expect(first?.title).toBe("A");
    await store.registerStoryUse(first!.id);
    const second = await store.suggestLeastUsedStory(ws.id, "idem-1");
    expect(second).toBeNull(); // idempotência: mesma chave não repete
    const third = await store.suggestLeastUsedStory(ws.id, "idem-2");
    expect(third?.title).toBe("B"); // agora a menos usada
  });

  it("cria, lista e remove contactos do CRM por workspace", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta CRM", persona: "P4" });
    const c1 = await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Ana Silva",
      company: "Exemplo SA",
      role: "Diretora",
      tags: ["decisor"],
      lastInteractionAt: null,
    });
    await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Bruno Costa",
      tags: [],
      lastInteractionAt: null,
    });

    const list = await store.listContacts(ws.id);
    expect(list).toHaveLength(2);
    expect(list[0]!.name).toBe("Ana Silva"); // ordenado por nome
    expect(list.some((c) => c.tags.includes("decisor"))).toBe(true);

    await store.removeContact(c1.id);
    const after = await store.listContacts(ws.id);
    expect(after).toHaveLength(1);
    expect(after[0]!.name).toBe("Bruno Costa");
  });
});