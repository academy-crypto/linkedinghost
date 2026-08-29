import { describe, expect, it } from "vitest";
import { MemoryStore } from "./store";

describe("MemoryStore", () => {
  it("não deriva keywords do texto livre de objetivos; usa o preset da persona (T6.1.2)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta A",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa em scale-ups em crescimento rápido com foco em product-led growth", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });
    const kw = await store.getKeywordProfile(ws.id);
    // A frase inteira de objetivos NÃO pode virar keyword (bug T6.1.2).
    const all = [...(kw?.priorityKeywords ?? []), ...(kw?.differentiationKeywords ?? [])];
    for (const k of all) {
      expect(kw?.priorityKeywords).not.toContain("gestores de equipa em scale-ups em crescimento rápido com foco em product-led growth");
      expect(k.length).toBeLessThanOrEqual(30);
    }
    // Keywords vêm do preset da persona P2 (liderança, gestão de equipa, decisão).
    expect(kw?.priorityKeywords).toEqual(["liderança", "gestão de equipa", "decisão"]);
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

  it("atualiza nome, persona e voz da conta nas Definições (T6.2.1)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta X", persona: "P2" });
    const updated = await store.updateWorkspace(ws.id, {
      name: "Marca Nova",
      persona: "P3",
      voice: { tone: "autoridade", audience: "decisores", language: "pt-PT", volume: "medium", preferredHook: "number_result", offLimitsTopics: ["política"] },
    });
    expect(updated.name).toBe("Marca Nova");
    expect(updated.persona).toBe("P3");
    expect(updated.voice.tone).toBe("autoridade");
    const reRead = await store.getWorkspace(ws.id);
    expect(reRead?.voice.audience).toBe("decisores");
    expect(reRead?.voice.preferredHook).toBe("number_result");
  });

  it("lista, atualiza e remove regras de redação continuamente (T6.2.2)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta R", persona: "P5" });
    const r1 = await store.createRedactionRule({ workspaceId: ws.id, forbiddenTerm: "AcmeCorp", substituteTerm: "um cliente" });
    const r2 = await store.createRedactionRule({ workspaceId: ws.id, forbiddenTerm: "Secret", substituteTerm: "um parceiro" });

    const list = await store.listRedactionRules(ws.id);
    expect(list).toHaveLength(2);

    const updated = await store.updateRedactionRule(r1.id, { substituteTerm: "um cliente do setor", isActive: false });
    expect(updated.substituteTerm).toBe("um cliente do setor");
    expect(updated.isActive).toBe(false);

    await store.removeRedactionRule(r2.id);
    const after = await store.listRedactionRules(ws.id);
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(r1.id);
  });

  it("atualiza o KeywordProfile de forma explícita (T6.2.3)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta K", persona: "P2" });
    const updated = await store.updateKeywordProfile(ws.id, {
      priorityKeywords: ["liderança", "crescimento"],
      differentiationKeywords: ["escala de equipas"],
    });
    expect(updated.priorityKeywords).toEqual(["liderança", "crescimento"]);
    expect(updated.differentiationKeywords).toEqual(["escala de equipas"]);
    const reRead = await store.getKeywordProfile(ws.id);
    expect(reRead?.priorityKeywords).toEqual(["liderança", "crescimento"]);
  });

  it("adiciona, lista e remove documentos da biblioteca de referência (T6.2.4)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta D", persona: "P1" });
    const doc = await store.createReferenceDocument({
      workspaceId: ws.id,
      title: "Guia de branding",
      description: "Regras de marca",
      contentType: "branding",
      fileUrl: "https://example.com/branding.pdf",
    });
    expect(doc.title).toBe("Guia de branding");
    expect(doc.contentType).toBe("branding");

    const list = await store.listReferenceDocuments(ws.id);
    expect(list).toHaveLength(1);
    expect(list[0]!.fileUrl).toBe("https://example.com/branding.pdf");

    await store.removeReferenceDocument(doc.id);
    const after = await store.listReferenceDocuments(ws.id);
    expect(after).toHaveLength(0);
  });
});