import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MemoryStore } from "./store";
import {
  listChannelConnections,
  listPublishTargets,
  listWorkspaceApiKeys,
  seedMemoryPublishTargets,
  upsertChannelConnection,
  createWorkspaceApiKey,
  resetMultichannelMemoryStore,
} from "./multichannelService";
import { useAppStore } from "./appState";
import type { AiRun, Profile, Workspace } from "@ghost/domain";
import * as authService from "./authService";
import { setStorageAdapter } from "./workspaceStorage";

describe("MemoryStore", () => {
  beforeEach(() => {
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
  });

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

  it("createWorkspace regista o workspace no outbox com owner_id (SYNC-01)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Sync", persona: "P2", ownerId: "user-abc" });
    const entry = store.pendingOutbox.find((o) => o.entity === "workspace" && o.entityId === ws.id);
    expect(entry).toBeDefined();
    expect(entry!.operation).toBe("upsert");
    // DATA-02: payload com as colunas reais de `workspaces` — a quota passou a
    // ser incluída (as colunas existem desde 20260908000000).
    //
    // FASE 2: `voice` e `profile` passaram a ser ENVIADOS. Antes, este teste
    // fixava o contrário ("voice continua local") — e esse era o bug: a voz
    // configurada pelo utilizador vivia só no localStorage e o ai-gateway, que
    // corre no servidor, não tinha de onde a ler. As colunas existem desde a
    // migração 20260919100000.
    expect(entry!.payload).toEqual({
      id: ws.id,
      name: "Conta Sync",
      persona: "P2",
      voice: ws.voice,
      profile: ws.profile,
      ownerId: "user-abc",
      aiQuotaMonthlyTokens: ws.aiQuotaMonthlyTokens,
      aiQuotaUsedTokens: ws.aiQuotaUsedTokens,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
    });
  });

  it("createWorkspace sem ownerId não inventa owner_id no payload (SYNC-01)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Demo", persona: "P1" });
    const entry = store.pendingOutbox.find((o) => o.entity === "workspace" && o.entityId === ws.id);
    expect(entry).toBeDefined();
    expect(entry!.payload.ownerId).toBeUndefined();
  });

  it("updateWorkspace faz push projetado (só colunas reais de workspaces) (SYNC-02)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta S2", persona: "P2", ownerId: "u1" });
    await store.updateWorkspace(ws.id, { name: "Renomeada" });
    const pushes = store.pendingOutbox.filter((o) => o.entity === "workspace");
    const upd = pushes[pushes.length - 1]!;
    expect(upd.operation).toBe("update");
    // FASE 2: `voice` e `profile` entram no push projetado — é esta linha que
    // faz a voz do utilizador ser dado do workspace em vez de estado do
    // browser. O conjunto tem de continuar a ser só colunas reais da tabela.
    expect(Object.keys(upd.payload).sort()).toEqual([
      "id",
      "name",
      "persona",
      "profile",
      "updatedAt",
      "voice",
    ]);
    expect(upd.payload.name).toBe("Renomeada");
  });

  it("Fase 2: a voz endurecida no update sobrevive ao push (é dado do workspace)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Voz", persona: "P3" });
    await store.updateWorkspace(ws.id, {
      voice: { tone: "autoridade calma, com dados" },
      profile: { niche: "segurança corporativa" },
    });
    const upd = store.pendingOutbox
      .filter((o) => o.entity === "workspace" && o.operation === "update")
      .pop();
    const payload = upd!.payload as { voice: { tone: string }; profile: { niche: string } };
    expect(payload.voice.tone).toBe("autoridade calma, com dados");
    expect(payload.profile.niche).toBe("segurança corporativa");
  });

  it("Fase 2: o banco de evidências sincroniza com a coluna occurred_on", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Ev", persona: "P3" });
    const evidence = await store.createEvidence({
      workspaceId: ws.id,
      claim: "reduzi o onboarding de 3 semanas para 5 dias",
      number: "+35%",
      source: "relatório interno Q1",
      date: "2026-03-31",
    });
    const entry = store.pendingOutbox.find(
      (o) => o.entity === "workspace_evidence" && o.entityId === evidence.id,
    );
    expect(entry).toBeDefined();
    // A coluna chama-se `occurred_on` (o campo do domínio chama-se `date`, por
    // ser uma data — e porque `date` em SQL é um tipo). A tradução é explícita,
    // e este teste é o que impede alguém de a "simplificar" para `date` e
    // escrever numa coluna que não existe.
    expect(entry!.payload).toEqual({
      id: evidence.id,
      workspace_id: ws.id,
      claim: "reduzi o onboarding de 3 semanas para 5 dias",
      number: "+35%",
      source: "relatório interno Q1",
      occurred_on: "2026-03-31",
      created_at: evidence.createdAt,
      updated_at: evidence.updatedAt,
    });

    // E é o mesmo dado que o gate do cliente vai usar.
    expect(await store.listEvidence(ws.id)).toEqual([evidence]);
  });

  it("upsertCalendarEntry e markCalendarPublished fazem push de calendar_entry (SYNC-02)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Cal", persona: "P2" });
    const entry = await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      scheduledFor: "2025-01-02T09:00:00.000Z",
      weekKey: "2025-01-01",
      topic: "Tema",
      status: "scheduled",
      contentItemId: null,
      publishedAt: null,
      publishError: null,
    });
    const upsert = store.pendingOutbox.find(
      (o) => o.entity === "calendar_entry" && o.entityId === entry.id && o.operation === "upsert",
    );
    expect(upsert).toBeDefined();
    expect((upsert!.payload as { workspaceId: string }).workspaceId).toBe(ws.id);
    await store.markCalendarPublished(entry.id, "2025-01-02T09:05:00.000Z", null);
    const upd = store.pendingOutbox
      .filter((o) => o.entity === "calendar_entry" && o.operation === "update")
      .pop();
    expect(upd).toBeDefined();
    expect((upd!.payload as { status: string }).status).toBe("published");
  });

  it("Fase 1: entradas em estado incerto voltam a ser retentáveis pelas duas decisões do utilizador", async () => {
    // O painel do calendário dá duas respostas a "o post saiu ou não?" e cada uma
    // tem de deixar a entrada num estado coerente. Um erro aqui não é cosmético:
    // a resposta errada ou deixa a entrada presa para sempre, ou reabre uma
    // entrada que o utilizador acabou de confirmar como publicada.
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Incerto", persona: "P2" });

    const incerta = await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      scheduledFor: "2025-01-02T09:00:00.000Z",
      weekKey: "2025-01-01",
      topic: "Estado incerto",
      status: "scheduled",
      contentItemId: null,
      publishedAt: null,
      publishError: "não foi possível confirmar se o post saiu",
    });

    // "Não saiu, tentar de novo": a entrada volta a ser elegível para o ciclo.
    // `reopenCalendarEntry` e não `markCalendarPublished(id, null, null)`: este
    // último deriva o estado do erro e sem erro marca PUBLICADO, que é o
    // contrário do que o utilizador acabou de dizer.
    const reaberta = await store.reopenCalendarEntry(incerta.id);
    expect(reaberta?.status).toBe("scheduled");
    expect(reaberta?.publishedAt).toBeNull();
    expect(reaberta?.publishError).toBeNull();
    expect(
      store.pendingOutbox.some(
        (o) => o.entity === "calendar_entry" && o.entityId === incerta.id && o.operation === "update",
      ),
    ).toBe(true);

    // "Confirmo que saiu": fica publicada e o aviso desaparece.
    const confirmada = await store.markCalendarPublished(
      reaberta!.id,
      "2025-01-02T09:05:00.000Z",
      null,
    );
    expect(confirmada?.status).toBe("published");
    expect(confirmada?.publishedAt).toBe("2025-01-02T09:05:00.000Z");
    expect(confirmada?.publishError).toBeNull();
  });

  it("createLead/updateLead/removeLead fazem push de lead (SYNC-02)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Lead", persona: "P2" });
    const lead = await store.createLead({ workspaceId: ws.id, name: "Ana" });
    expect(
      store.pendingOutbox.some((o) => o.entity === "lead" && o.entityId === lead.id && o.operation === "insert"),
    ).toBe(true);
    await store.updateLead(lead.id, { status: "contacted" });
    expect(
      store.pendingOutbox.some((o) => o.entity === "lead" && o.entityId === lead.id && o.operation === "update"),
    ).toBe(true);
    await store.removeLead(lead.id);
    expect(
      store.pendingOutbox.some((o) => o.entity === "lead" && o.entityId === lead.id && o.operation === "delete"),
    ).toBe(true);
  });

  it("computeMaturity guarda prefs e faz push do snapshot com colunas snake_case (SSI-01)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta SSI", persona: "P2" });
    expect(await store.getMaturityPrefs(ws.id)).toEqual({ selfReportedSSI: null, selfNominationSubmitted: false });
    await store.computeMaturity(ws.id, { selfReportedSSI: 42, selfNominationSubmitted: true });
    expect(await store.getMaturityPrefs(ws.id)).toEqual({ selfReportedSSI: 42, selfNominationSubmitted: true });
    const snap = store.pendingOutbox.find((o) => o.entity === "maturity_snapshot");
    expect(snap).toBeDefined();
    // Chaves snake_case EXPLÍCITAS: o acrónimo SSI não converte via camelToSnake.
    expect(snap!.payload.self_reported_ssi).toBe(42);
    expect(snap!.payload.self_nomination_submitted).toBe(true);
    expect(snap!.payload).toHaveProperty("checks_json");
    expect(snap!.payload).toHaveProperty("workspace_id");
    expect(snap!.payload).not.toHaveProperty("self_reported_s_s_i");
    expect(snap!.payload).not.toHaveProperty("checks");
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

  it("Fase 0.2: o gate result é enviado à cloud com colunas snake_case (o trigger da BD depende dele)", async () => {
    // Sem esta linha no outbox, o trigger `content_gate_guard` rejeita qualquer
    // transição de content_items.status para ready/approved/scheduled/published,
    // porque exige um content_gate_results aprovado para o item.
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Gate", persona: "P1" });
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

    await store.saveDraft(generated);

    const entry = store.pendingOutbox.find(
      (o) => o.entity === "content_gate_result" && o.entityId === generated.gateResult.id,
    );
    expect(entry).toBeDefined();
    const payload = entry!.payload as Record<string, unknown>;
    // O outbox guarda o objeto de DOMÍNIO (camelCase); a conversão para as
    // colunas do Postgres acontece no SyncEngine via toDbRow (map.ts:52-59).
    // Assertamos a cadeia como ela corre, não uma suposição sobre onde converte.
    const { toDbRow } = await import("@ghost/sync");
    const row = toDbRow(payload);
    // Nomes das colunas da tabela content_gate_results.
    expect(row.content_item_id).toBe(generated.item.id);
    expect(row.status).toBe(generated.gateResult.status);
    expect(row.failed_reasons).toEqual(generated.gateResult.failedReasons);
    expect(row.gate_version).toBeTruthy();
    // O gate tem de ser enviado ANTES do item, para o trigger o encontrar.
    const gateIdx = store.pendingOutbox.findIndex((o) => o.entity === "content_gate_result");
    const itemIdx = store.pendingOutbox.findIndex((o) => o.entity === "content_item" && o.entityId === generated.item.id);
    expect(gateIdx).toBeGreaterThanOrEqual(0);
    expect(itemIdx).toBeGreaterThan(gateIdx);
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

  it("regista AiRuns com idempotência por chave (T6.4.1)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta AI", persona: "P2" });
    const run: AiRun = {
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      operation: "generate_content",
      model: "mock-v1",
      promptVersion: "1.0.0",
      inputTokens: 0,
      outputTokens: 0,
      status: "queued",
      error: null,
      idempotencyKey: "run-1",
      startedAt: new Date().toISOString(),
      completedAt: null,
      createdAt: new Date().toISOString(),
    };
    const created = await store.createRun(run);
    expect(created.id).toBe(run.id);

    const again = await store.createRun({ ...run, id: crypto.randomUUID() });
    expect(again.id).toBe(run.id); // mesma chave → devolve o existente

    const found = await store.findByKey(ws.id, "run-1");
    expect(found?.id).toBe(run.id);

    await store.updateStatus(run.id, "succeeded", new Date().toISOString());
    const updated = await store.findByKey(ws.id, "run-1");
    expect(updated?.status).toBe("succeeded");
  });

  it("carrega e aplica a quota mensal de tokens (T6.4.1)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Quota", persona: "P3" });

    const initial = await store.load(ws.id);
    expect(initial.monthlyTokens).toBeGreaterThan(0);
    expect(initial.usedTokens).toBe(0);

    await store.save(ws.id, { monthlyTokens: 100_000, usedTokens: 1_500 });
    const reloaded = await store.load(ws.id);
    expect(reloaded.usedTokens).toBe(1_500);
  });

  it("marca conteúdo como publicado após aprovação (T6.4.2)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Pub", persona: "P2" });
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
      keywords: ["liderança"],
      voice: ws.voice,
      redactionRules: [],
    });
    const saved = await store.saveDraft(generated);
    expect(saved.item.status).toBe("draft");

    const published = await store.updateContentStatus(saved.item.id, "published");
    expect(published.status).toBe("published");

    const list = await store.listContent(ws.id, "published");
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe(saved.item.id);
  });

  it("updateContentStatus propaga o flip para o outbox (code-review 09/15: vivia só em memória)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Sync Status", persona: "P2" });
    const { generateFirstDraft } = await import("@ghost/content-engine");
    const generated = generateFirstDraft({
      workspaceId: ws.id,
      story: { title: "Tema", context: "Contexto", fact: "Resultado", categories: ["win"] },
      keywords: ["liderança"],
      voice: ws.voice,
      redactionRules: [],
    });
    const saved = await store.saveDraft(generated);

    const before = store.pendingOutbox.length;
    await store.updateContentStatus(saved.item.id, "approved");
    const flip = store.pendingOutbox
      .slice(before)
      .find((o) => o.entity === "content_item" && o.entityId === saved.item.id);
    expect(flip?.operation).toBe("upsert");
    expect((flip?.payload as { status?: string } | undefined)?.status).toBe("approved");
  });

  it("calcula a maturidade e guarda o primeiro snapshot (Escala Ghost)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta Maturidade",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });

    // Só a conta existe → nível foundation.
    const result = await store.computeMaturity(ws.id);
    expect(result.level).toBe("foundation");
    expect(result.checks.some((c) => c.key === "voice_configured" && c.passed)).toBe(true);

    const snaps = await store.listMaturitySnapshots(ws.id);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.level).toBe("foundation");

    // Mesmo nível em chamada imediata → NÃO duplica o snapshot (política 30 dias).
    await store.computeMaturity(ws.id);
    expect(await store.listMaturitySnapshots(ws.id)).toHaveLength(1);
  });

  it("guarda a prioridade do contacto (CRM, Escala Ghost)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Prioridade", persona: "P4" });
    const c = await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Board Member",
      tags: [],
      priority: "high",
      lastInteractionAt: null,
    });
    expect(c.priority).toBe("high");
    const list = await store.listContacts(ws.id);
    expect(list[0]!.priority).toBe("high");
  });

  it("aplica defaults RF-4.1 (tier=2, observing, DM null) quando omissos no upsertContact", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta RF41", persona: "P4" });
    const c = await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Diretora de Marketing",
      tags: [],
      lastInteractionAt: null,
    });
    expect(c.tier).toBe(2);
    expect(c.connectionPhase).toBe("observing");
    expect(c.lastDMAt).toBeNull();
    expect(c.commentActivityStartedAt).toBeNull();

    const list = await store.listContacts(ws.id);
    expect(list[0]!.tier).toBe(2);
    expect(list[0]!.connectionPhase).toBe("observing");
    expect(list[0]!.lastDMAt).toBeNull();
    expect(list[0]!.commentActivityStartedAt).toBeNull();
  });

  it("aceita valores explícitos RF-4.1 no upsertContact", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta RF41-expl", persona: "P4" });
    const lastDMAt = new Date("2026-08-20T10:00:00.000Z").toISOString();
    const startedAt = new Date("2026-08-01T09:00:00.000Z").toISOString();
    const c = await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "CTO Partner",
      tags: ["decisor"],
      tier: 1,
      connectionPhase: "connect_requested",
      lastDMAt,
      commentActivityStartedAt: startedAt,
      linkedinSsiRelevance: 88,
      lastInteractionAt: null,
    });
    expect(c.tier).toBe(1);
    expect(c.connectionPhase).toBe("connect_requested");
    expect(c.lastDMAt).toBe(lastDMAt);
    expect(c.commentActivityStartedAt).toBe(startedAt);
    expect(c.linkedinSsiRelevance).toBe(88);

    const list = await store.listContacts(ws.id);
    expect(list[0]!.tier).toBe(1);
    expect(list[0]!.connectionPhase).toBe("connect_requested");
    expect(list[0]!.lastDMAt).toBe(lastDMAt);
    expect(list[0]!.linkedinSsiRelevance).toBe(88);
  });

  it("grava novo snapshot quando o nível sobe (política: nível mudou)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta Evolução",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });

    const t0 = new Date("2026-01-01T00:00:00.000Z").toISOString();
    // Só a conta existe → foundation, 1º snapshot.
    await store.computeMaturity(ws.id, { now: t0 });
    expect(await store.listMaturitySnapshots(ws.id)).toHaveLength(1);

    // Perfil completo → auditoria ≥70 → nível sobe para solid_profile.
    const t1 = new Date("2026-01-02T00:00:00.000Z").toISOString();
    const profile: Profile = {
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      fullName: "Teste Ghost",
      headline: "Diretor de Produto com 10 anos de experiência em escala",
      summary: "Lidero equipas de produto há uma década, com foco em growth. Construí plataformas usadas por milhares de pessoas em três continentes, coordenando engenharia, design e dados. Acredito em decisões informadas por métricas e em equipas com autonomia para experimentar. Ao longo dos anos desenvolvi uma rotina de melhoria contínua que aplico a cada produto que toco, do primeiro esboço à escala internacional.",
      experience: [
        {
          title: "Diretor de Produto",
          company: "Scale Co",
          startDate: "2020-01",
          description: "Lidero o roadmap de produto e a estratégia de growth da plataforma.",
          isCurrent: true,
        },
        {
          title: "Product Manager",
          company: "Growth Lda",
          startDate: "2015-01",
          description: "Gestão de ciclo de vida de produto e métricas de retenção da base.",
          isCurrent: false,
        },
      ],
      skills: ["produto", "growth", "estratégia", "analítica", "roadmap", "liderança", "OKR", "kanban", "entrevistas", "priorização"],
      languages: ["Português", "Inglês"],
      photoUrl: "https://example.com/foto.jpg",
      createdAt: t1,
      updatedAt: t1,
    };
    await store.saveProfile(profile);
    await store.auditProfile(profile);

    const result = await store.computeMaturity(ws.id, { now: t1 });
    expect(result.level).toBe("solid_profile");
    const snaps = await store.listMaturitySnapshots(ws.id);
    expect(snaps).toHaveLength(2);
    expect(snaps[0]!.level).toBe("solid_profile");
  });

  it("grava novo snapshot quando passam 30 dias (política: stale)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta Stale",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });

    const t0 = new Date("2026-01-01T00:00:00.000Z").toISOString();
    await store.computeMaturity(ws.id, { now: t0 });
    expect(await store.listMaturitySnapshots(ws.id)).toHaveLength(1);

    // Mesmo nível, mas 31 dias depois → grava novo snapshot (política 30 dias).
    const t1 = new Date("2026-02-01T00:00:00.000Z").toISOString();
    const r = await store.computeMaturity(ws.id, { now: t1 });
    expect(r.level).toBe("foundation");
    const snaps = await store.listMaturitySnapshots(ws.id);
    expect(snaps).toHaveLength(2);
  });

  it("persiste o SSI autorreportado pedido no onboarding (Escala Ghost)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta SSI",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores de equipa", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
      selfReportedSSI: 62,
    });

    const result = await store.computeMaturity(ws.id);
    expect(result.level).toBe("foundation");
    const snaps = await store.listMaturitySnapshots(ws.id);
    expect(snaps[0]!.selfReportedSSI).toBe(62);
  });

  it("regista e lista interações manuais de um post publicado (v0.3)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Engagement", persona: "P2" });

    const item = await store.saveDraft({
      item: {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        type: "post",
        status: "draft",
        topic: "Liderança",
        body: "Corpo do post.",
        hashtags: [],
        keywordsUsed: [],
        source: "user_written",
        aiRunId: null,
        storyBankItemId: null,
        lastGateResultId: null,
        scheduledFor: null,
        publishedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      gateResult: {
        id: crypto.randomUUID(),
        contentItemId: "x",
        status: "approved",
        checks: [],
        failedReasons: [],
        gateVersion: "1.0.0",
        createdAt: new Date().toISOString(),
      },
      correctionIterations: 0,
    });

    const recordedAt = new Date().toISOString();
    const eng = await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: item.item.id,
      likes: 42,
      comments: 3,
      shares: 1,
      impressions: 1200,
      recordedAt,
    });

    expect(eng.likes).toBe(42);
    const list = await store.listEngagements(ws.id);
    expect(list).toHaveLength(1);
    expect(list[0]!.contentItemId).toBe(item.item.id);
  });

  it("recordEngagement aplica defaults saves=0, longComments=0, repliedWithin90min=false (RF-3.1)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Eng RF-3.1", persona: "P2" });

    const eng = await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: crypto.randomUUID(),
      likes: 5,
      comments: 0,
      shares: 0,
      impressions: 0,
      recordedAt: new Date().toISOString(),
    });

    expect(eng.saves).toBe(0);
    expect(eng.longComments).toBe(0);
    expect(eng.repliedWithin90min).toBe(false);

    // Confirma que valores explícitos passam.
    const eng2 = await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: crypto.randomUUID(),
      likes: 10,
      comments: 3,
      shares: 1,
      impressions: 500,
      saves: 3,
      longComments: 1,
      repliedWithin90min: true,
      recordedAt: new Date().toISOString(),
    });
    expect(eng2.saves).toBe(3);
    expect(eng2.longComments).toBe(1);
    expect(eng2.repliedWithin90min).toBe(true);
  });

  it("lista interações por workspace, sem misturar contas", async () => {
    const store = new MemoryStore();
    const ws1 = await store.createWorkspace({ name: "Conta A", persona: "P2" });
    const ws2 = await store.createWorkspace({ name: "Conta B", persona: "P3" });

    await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: ws1.id,
      contentItemId: crypto.randomUUID(),
      likes: 10,
      comments: 0,
      shares: 0,
      impressions: 0,
      recordedAt: new Date().toISOString(),
    });
    await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: ws2.id,
      contentItemId: crypto.randomUUID(),
      likes: 99,
      comments: 0,
      shares: 0,
      impressions: 0,
      recordedAt: new Date().toISOString(),
    });

    const list1 = await store.listEngagements(ws1.id);
    expect(list1).toHaveLength(1);
    expect(list1[0]!.likes).toBe(10);
  });

  it("savePendingOAuthConnection regista ligação pendente com oauth_state e code_verifier", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta OAuth", persona: "P2" });

    const conn = await store.savePendingOAuthConnection(ws.id, "state-xyz", "verifier-abc");
    expect(conn.status).toBe("pending");
    expect(conn.oauthState).toBe("state-xyz");
    expect(conn.codeVerifier).toBe("verifier-abc");
    expect(conn.tokenRef).toBeNull();
    expect(conn.workspaceId).toBe(ws.id);

    // Segunda chamada atualiza a mesma conexão
    const updated = await store.savePendingOAuthConnection(ws.id, "state-xyz-2", "verifier-abc-2");
    expect(updated.id).toBe(conn.id);
    expect(updated.status).toBe("pending");
    expect(updated.oauthState).toBe("state-xyz-2");
    expect(updated.codeVerifier).toBe("verifier-abc-2");

    const fetched = await store.getLinkedInConnection(ws.id);
    expect(fetched?.id).toBe(conn.id);
    expect(fetched?.status).toBe("pending");
  });

  it("upsertContact e removeContact enfileiram no outbox e notificam subscribers (Fase 5)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta CRM", persona: "P2" });

    let notifications = 0;
    const unsub = store.subscribeOutbox(() => {
      notifications++;
    });

    const contactId = crypto.randomUUID();
    const contact = await store.upsertContact({
      id: contactId,
      workspaceId: ws.id,
      name: "Carlos Silva",
      company: "Tech Scale",
      role: "CTO",
      priority: "high",
      tier: 1,
      tags: [],
      lastInteractionAt: null,
    });

    expect(contact.name).toBe("Carlos Silva");
    const upsertEntry = store.pendingOutbox.find((o) => o.entity === "contact" && o.entityId === contactId);
    expect(upsertEntry).toBeDefined();
    expect(upsertEntry!.operation).toBe("upsert");
    expect(upsertEntry!.payload.name).toBe("Carlos Silva");

    await store.removeContact(contactId);
    const deleteEntry = store.pendingOutbox.find((o) => o.entity === "contact" && o.entityId === contactId && o.operation === "delete");
    expect(deleteEntry).toBeDefined();

    expect(notifications).toBeGreaterThanOrEqual(2);
    unsub();
  });

  it("createRedactionRule, updateRedactionRule e removeRedactionRule enfileiram no outbox (Fase 5)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Redaction", persona: "P2" });

    const rule = await store.createRedactionRule({
      workspaceId: ws.id,
      forbiddenTerm: "Confidencial",
      substituteTerm: "Público",
    });
    const insertEntry = store.pendingOutbox.find((o) => o.entity === "redaction_rule" && o.entityId === rule.id);
    expect(insertEntry).toBeDefined();
    expect(insertEntry!.operation).toBe("insert");

    await store.updateRedactionRule(rule.id, { substituteTerm: "Geral" });
    const updateEntry = store.pendingOutbox.find((o) => o.entity === "redaction_rule" && o.entityId === rule.id && o.operation === "update");
    expect(updateEntry).toBeDefined();

    await store.removeRedactionRule(rule.id);
    const deleteEntry = store.pendingOutbox.find((o) => o.entity === "redaction_rule" && o.entityId === rule.id && o.operation === "delete");
    expect(deleteEntry).toBeDefined();
  });

  it("listWorkspaceMembers não fabrica membros falsos e retorna apenas o owner real (Fase 3 / F5)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Admin Workspace", persona: "P2" });

    const members = await store.listWorkspaceMembers(ws.id);
    // Deve retornar apenas 1 membro real (Owner) e NUNCA 3 membros fictícios com emails @ghostprofile.ao
    expect(members).toHaveLength(1);
    expect(members[0]!.role).toBe("owner");
    expect(members.some((m) => m.email === "editorial@ghostprofile.ao")).toBe(false);
    expect(members.some((m) => m.email === "redator@ghostprofile.ao")).toBe(false);
    expect(members.some((m) => m.name === "Gestor Editorial")).toBe(false);
    expect(members.some((m) => m.name === "Redator Convidado")).toBe(false);
  });

  it("getCreditBalance deriva do plano ativo aprovado e transações do ledger (Fase 3 / F6)", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Billing Workspace", persona: "P2" });

    // 1. Sem pedido aprovado: plano 'free' -> 10 créditos base
    const initialBalance = await store.getCreditBalance(ws.id);
    expect(initialBalance).toBe(10);

    // 2. Deduzir 3 créditos
    await store.deductCredits(ws.id, 3, "Geração de conteúdo");
    const balanceAfterDeduction = await store.getCreditBalance(ws.id);
    expect(balanceAfterDeduction).toBe(7);

    // 3. Criar pedido para plano 'silver' (200 créditos) e aprovar
    const req = await store.createBillingRequest({
      workspaceId: ws.id,
      plan: "silver",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-SILVER-001",
      amountKz: 9_900,
    });
    await store.updateBillingRequestStatus(req.id, "approved", "admin-approver");

    // Saldo agora deve refletir 200 base do Silver - 3 deduzidos = 197 créditos
    const balanceAfterUpgrade = await store.getCreditBalance(ws.id);
    expect(balanceAfterUpgrade).toBe(197);
  });

  it("getWorkspace migra-na-leitura de ghost_current_workspace para ghost.workspace (WP-05 / F12)", async () => {
    const store = new MemoryStore();
    const map = new Map<string, string>();
    const mockStorage: Storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, String(value)); },
      removeItem: (key: string) => { map.delete(key); },
      clear: () => { map.clear(); },
      key: (index: number) => Array.from(map.keys())[index] ?? null,
      get length() { return map.size; },
    };
    setStorageAdapter(mockStorage);
    try {
      const legacyWs: Workspace = {
        id: "ws-legacy-999",
        name: "Conta Legada",
        persona: "P1",
        voice: {
          tone: "analítico",
          audience: "engenheiros",
          language: "pt-PT",
          volume: "low",
          preferredHook: null,
          offLimitsTopics: [],
        },
        aiQuotaMonthlyTokens: 50_000,
        aiQuotaUsedTokens: 0,
        createdAt: "2026-09-01T00:00:00Z",
        updatedAt: "2026-09-01T00:00:00Z",
      };

      mockStorage.setItem("ghost_current_workspace", JSON.stringify(legacyWs));
      mockStorage.removeItem("ghost.workspace");

      const found = await store.getWorkspace("ws-legacy-999");
      expect(found).not.toBeNull();
      expect(found?.id).toBe("ws-legacy-999");
      expect(found?.name).toBe("Conta Legada");

      // Gravou no novo local canónico ghost.workspace
      expect(mockStorage.getItem("ghost.workspace")).toContain("ws-legacy-999");
      // Limpou a chave legada ghost_current_workspace
      expect(mockStorage.getItem("ghost_current_workspace")).toBeNull();
    } finally {
      setStorageAdapter(null);
    }
  });

  // AUDITORIA 2026-09-20 — OUTBOX-02, fecho definitivo. `inviteMember` deixou
  // de enfileirar no outbox genérico (a causa dos três problemas) e passou a
  // chamar `invite_workspace_member` via RPC, que resolve a identidade
  // server-side. Estes testes usam um cliente Supabase falso para confirmar
  // que a chamada é feita correctamente e que o resultado (added vs pending)
  // chega tal como o servidor decidiu — nunca um id inventado no cliente.
  describe("OUTBOX-02: inviteMember/removeMember via RPC, não via outbox genérico", () => {
    it("conta já existente ('added'): não enfileira nada no outbox, e o member tem o user_id real do servidor", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: {
          status: "added",
          member: {
            workspace_id: "ws-1",
            user_id: "real-user-id-from-server",
            role: "member",
            created_at: "2026-09-20T10:00:00.000Z",
          },
        },
        error: null,
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const result = await store.inviteMember({ workspaceId: "ws-1", email: "Ana@Exemplo.PT ", role: "member" });

      expect(rpc).toHaveBeenCalledWith("invite_workspace_member", {
        p_workspace_id: "ws-1",
        p_email: "ana@exemplo.pt", // normalizado: minúsculas, sem espaços
        p_role: "member",
      });
      expect(result.status).toBe("added");
      if (result.status === "added") {
        expect(result.member.userId).toBe("real-user-id-from-server"); // nunca um crypto.randomUUID() inventado
      }

      // O ponto central da correcção: nada disto passou pelo outbox genérico.
      expect(store.pendingOutbox.some((o) => o.entity === "workspace_member")).toBe(false);
      expect(store.pendingOutbox).toHaveLength(0);
    });

    it("sem conta ainda ('pending'): fica como convite, não como membro, e também não toca o outbox", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: {
          status: "pending",
          invitation: {
            id: "inv-1",
            workspace_id: "ws-1",
            email: "novo@exemplo.pt",
            role: "member",
            status: "pending",
            invited_by: "owner-id",
            created_at: "2026-09-20T10:00:00.000Z",
            updated_at: "2026-09-20T10:00:00.000Z",
          },
        },
        error: null,
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const result = await store.inviteMember({ workspaceId: "ws-1", email: "novo@exemplo.pt" });

      expect(result.status).toBe("pending");
      const pending = await store.listPendingInvitations("ws-1");
      expect(pending).toHaveLength(1);
      expect(pending[0]!.email).toBe("novo@exemplo.pt");
      expect(store.pendingOutbox).toHaveLength(0);
    });

    it("erro do servidor (ex.: sem permissão) propaga como Error, não fica preso em silêncio", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "sem permissão para convidar membros neste workspace" },
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      await expect(store.inviteMember({ workspaceId: "ws-1", email: "x@exemplo.pt" })).rejects.toThrow(/sem permissão/);
    });

    it("sem cliente Supabase (demo/offline): convite fica só local, marcado como pending — nunca finge ser membro", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const store = new MemoryStore();
      const result = await store.inviteMember({ workspaceId: "ws-1", email: "demo@exemplo.pt" });
      expect(result.status).toBe("pending");
    });

    it("removeMember de um membro real chama delete direto na tabela, por workspace_id+user_id (a PK composta real)", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: {
          status: "added",
          member: { workspace_id: "ws-1", user_id: "user-real", role: "member", created_at: "2026-09-20T10:00:00.000Z" },
        },
        error: null,
      });
      const eq2 = vi.fn().mockResolvedValue({ error: null });
      const eq1 = vi.fn(() => ({ eq: eq2 }));
      const del = vi.fn(() => ({ eq: eq1 }));
      const from = vi.fn(() => ({ delete: del }));
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc, from } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const result = await store.inviteMember({ workspaceId: "ws-1", email: "user@exemplo.pt" });
      if (result.status !== "added") throw new Error("esperava added");

      await store.removeMember(result.member.id);

      expect(from).toHaveBeenCalledWith("workspace_members");
      expect(eq1).toHaveBeenCalledWith("workspace_id", "ws-1");
      expect(eq2).toHaveBeenCalledWith("user_id", "user-real");
    });

    it("removeMember de um convite pendente chama revoke_workspace_invitation, não o delete de membros", async () => {
      const rpc = vi.fn().mockImplementation((fn: string) => {
        if (fn === "invite_workspace_member") {
          return Promise.resolve({
            data: {
              status: "pending",
              invitation: {
                id: "inv-9",
                workspace_id: "ws-1",
                email: "pendente@exemplo.pt",
                role: "member",
                status: "pending",
                invited_by: "owner-id",
                created_at: "2026-09-20T10:00:00.000Z",
                updated_at: "2026-09-20T10:00:00.000Z",
              },
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const result = await store.inviteMember({ workspaceId: "ws-1", email: "pendente@exemplo.pt" });
      if (result.status !== "pending") throw new Error("esperava pending");

      await store.removeMember(result.invitation.id);

      expect(rpc).toHaveBeenCalledWith("revoke_workspace_invitation", { p_invitation_id: "inv-9" });
      expect(await store.listPendingInvitations("ws-1")).toHaveLength(0);
    });
  });

  describe("WP-02: outbox enqueue para entidades conectadas", () => {
    it("createBillingRequest e updateBillingRequestStatus disparam enqueue no outbox", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Billing", persona: "P1" });

      const req = await store.createBillingRequest({
        workspaceId: ws.id,
        plan: "bronze",
        paymentMethod: "multicaixa_express",
        paymentRef: "REF-999",
        amountKz: 25000,
      });

      const entry = store.pendingOutbox.find((o) => o.entity === "billing_request" && o.entityId === req.id);
      expect(entry).toBeDefined();
      expect(entry!.operation).toBe("upsert");

      await store.updateBillingRequestStatus(req.id, "approved", "admin-1");
      const updatedEntry = store.pendingOutbox
        .filter((o) => o.entity === "billing_request" && o.entityId === req.id)
        .pop();
      expect(updatedEntry?.payload.status).toBe("approved");
    });

    it("deductCredits dispara enqueue no outbox para credit_transaction com clientOperationId", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Créditos", persona: "P1" });

      const tx = await store.deductCredits(ws.id, 5, "generate_post");
      const entry = store.pendingOutbox.find((o) => o.entity === "credit_transaction" && o.entityId === tx.id);
      expect(entry).toBeDefined();
      expect(entry!.operation).toBe("upsert");
      expect(entry!.payload.amount).toBe(-5);
      // WP-02: clientOperationId gerado no deductCredits viaja no payload para o SyncEngine
      // usar onConflict em "client_operation_id" (idempotência de retries no outbox).
      expect(entry!.payload.clientOperationId).toBeDefined();
      expect(typeof entry!.payload.clientOperationId).toBe("string");
      expect(entry!.payload.clientOperationId).toMatch(/^[0-9a-f]{8}-/);
    });

    it("B-003: deductCredits com o mesmo clientOperationId é idempotente e retorna a mesma transação", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Workspace Idempotente", persona: "P1" });

      const customOpId = crypto.randomUUID();
      const tx1 = await store.deductCredits(ws.id, 3, "generate_post", undefined, customOpId);
      const tx2 = await store.deductCredits(ws.id, 3, "generate_post", undefined, customOpId);

      expect(tx1.id).toBe(tx2.id);
      expect(tx1.clientOperationId).toBe(customOpId);
      expect(tx2.clientOperationId).toBe(customOpId);

      const allTxs = await store.listCreditTransactions(ws.id);
      expect(allTxs.length).toBe(1);

      const balance = await store.getCreditBalance(ws.id);
      expect(balance).toBe(7); // 10 base - 3 (apenas uma dedução de 3)
    });

    it("B-004: hydrateCreditTransactions deduplica por id e clientOperationId", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Workspace Hidratação", persona: "P1" });
      const opId = crypto.randomUUID();

      store.hydrateCreditTransactions([
        {
          id: "tx-cloud-1",
          workspaceId: ws.id,
          userId: null,
          amount: -2,
          balanceAfter: 8,
          reason: "IA Post",
          clientOperationId: opId,
          createdAt: new Date().toISOString(),
        },
      ]);

      // Re-hidratar com id diferente mas mesmo clientOperationId
      store.hydrateCreditTransactions([
        {
          id: "tx-cloud-2",
          workspaceId: ws.id,
          userId: null,
          amount: -2,
          balanceAfter: 8,
          reason: "IA Post Duplicado",
          clientOperationId: opId,
          createdAt: new Date().toISOString(),
        },
      ]);

      const txs = await store.listCreditTransactions(ws.id);
      expect(txs.length).toBe(1);
      expect(txs[0]!.id).toBe("tx-cloud-1");
    });

    it("P1-5: com cliente Supabase, deductCredits não cai no ledger local em erro de saldo ou permissão da RPC", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Cloud", persona: "P1" });

      const rpcInsufficient = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "P0001", message: "Créditos insuficientes (saldo atual: 0, pedido: 1)" },
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        rpc: rpcInsufficient,
      } as unknown as SupabaseClient);

      await expect(store.deductCredits(ws.id, 1, "ai_run:generate_content")).rejects.toThrow(
        /Créditos insuficientes/,
      );
      expect(store.pendingOutbox.some((o) => o.entity === "credit_transaction")).toBe(false);
      expect(await store.listCreditTransactions(ws.id)).toHaveLength(0);

      const rpcDenied = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "42501", message: "Acesso negado: não és membro deste workspace" },
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        rpc: rpcDenied,
      } as unknown as SupabaseClient);

      await expect(store.deductCredits(ws.id, 1, "ai_run:generate_content")).rejects.toThrow(
        /Acesso negado/,
      );
      expect(store.pendingOutbox.some((o) => o.entity === "credit_transaction")).toBe(false);
    });

    it("createMediaItem e removeMediaItem disparam enqueue de upsert e delete", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Media", persona: "P1" });

      const media = await store.createMediaItem({
        workspaceId: ws.id,
        kind: "avatar",
        mime: "image/jpeg",
        originalName: "foto.jpg",
        size: 5000,
      });

      const upsertEntry = store.pendingOutbox.find((o) => o.entity === "media_item" && o.entityId === media.id);
      expect(upsertEntry).toBeDefined();
      expect(upsertEntry!.operation).toBe("upsert");
      // MEDIA-02: o payload sincronizado não leva localPath nenhum — bytes de
      // ficheiro (ou o seu prefixo base64) nunca viajam para o journal/cloud.
      expect(upsertEntry!.payload).not.toHaveProperty("localPath");
      expect(JSON.stringify(upsertEntry!.payload)).not.toMatch(/data:/);

      store.removeMediaItem(media.id);
      const deleteEntry = store.pendingOutbox
        .filter((o) => o.entity === "media_item" && o.entityId === media.id)
        .pop();
      expect(deleteEntry).toBeDefined();
      expect(deleteEntry!.operation).toBe("delete");
    });

    it("MEDIA-04: entrada que falha OUTBOX_MAX_ATTEMPTS vezes sai para deadOutbox e deixa de ser re-enviada", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Poison", persona: "P1" });
      await store.createMediaItem({
        workspaceId: ws.id,
        kind: "post_image",
        mime: "image/png",
        originalName: "x.png",
        size: 10,
      });
      const src = store.asOutboxSource();
      const entry = store.pendingOutbox.find((o) => o.entity === "media_item")!;
      // 8 falhas (OUTBOX_MAX_ATTEMPTS) → dead-letter; pending() deixa de a ver.
      for (let i = 0; i < 8; i++) {
        await src.markFailed(entry.id, "new row violates check constraint original_name");
      }
      expect(store.deadOutbox.some((d) => d.id === entry.id)).toBe(true);
      const remaining = await src.pending(100);
      expect(remaining.some((o) => o.id === entry.id)).toBe(false);
      expect(store.deadOutbox.find((d) => d.id === entry.id)!.error).toMatch(/check constraint/);
    });

    it("MEDIA-01 galeria: setPostMedia grava linhas ordenadas e enfileira upsert por linha", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Galeria", persona: "P1" });
      const a = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/png", originalName: "a.png", size: 10 });
      const b = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/jpeg", originalName: "b.jpg", size: 10 });
      const postId = crypto.randomUUID();

      const rows = await store.setPostMedia(ws.id, postId, [b.id, a.id, b.id, "media-inexistente"]);
      // Duplicados e refs mortas fora; ordem de seleção = position.
      expect(rows.map((r) => r.mediaId)).toEqual([b.id, a.id]);
      expect(rows.map((r) => r.position)).toEqual([0, 1]);
      const listed = await store.listPostMedia(postId);
      expect(listed.map((r) => r.mediaId)).toEqual([b.id, a.id]);
      for (const r of rows) {
        const entry = store.pendingOutbox.find((o) => o.entity === "post_media" && o.entityId === r.id);
        expect(entry?.operation).toBe("upsert");
        expect(entry?.payload.postId).toBe(postId);
      }
    });

    it("MEDIA-01 galeria: reescrever a galeria enfileira delete das linhas antigas antes dos upserts", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Galeria2", persona: "P1" });
      const a = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/png", originalName: "a.png", size: 10 });
      const b = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/png", originalName: "b.png", size: 10 });
      const postId = crypto.randomUUID();

      const primeiras = await store.setPostMedia(ws.id, postId, [a.id, b.id]);
      const seguintes = await store.setPostMedia(ws.id, postId, [b.id]);

      expect(seguintes.map((r) => r.mediaId)).toEqual([b.id]);
      const ops = store.pendingOutbox.filter((o) => o.entity === "post_media");
      // As duas primeiras linhas são eliminadas (substituição); fica só b em position 0.
      expect(ops.filter((o) => o.operation === "delete").map((o) => o.entityId).sort()).toEqual(
        [...primeiras.map((r) => r.id)].sort(),
      );
      const restantes = await store.listPostMedia(postId);
      expect(restantes.length).toBe(1);
      expect(restantes[0]?.position).toBe(0);
    });

    it("MEDIA-01 galeria: removeMediaItem cascata para as linhas de junção (local + outbox)", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Galeria3", persona: "P1" });
      const a = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/png", originalName: "a.png", size: 10 });
      const postId = crypto.randomUUID();
      const [row] = await store.setPostMedia(ws.id, postId, [a.id]);

      store.removeMediaItem(a.id);

      expect(await store.listPostMedia(postId)).toEqual([]);
      const delJoin = store.pendingOutbox
        .filter((o) => o.entity === "post_media" && o.entityId === row!.id)
        .pop();
      expect(delJoin?.operation).toBe("delete");
    });

    it("MEDIA-01: setMediaRemoteUrl guarda caminho do objeto e sincroniza sem localPath", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Remote", persona: "P1" });
      const a = await store.createMediaItem({ workspaceId: ws.id, kind: "post_image", mime: "image/png", originalName: "a.png", size: 10 });

      store.setMediaRemoteUrl(a.id, `${ws.id}/${a.id}.png`);

      const listed = (await store.listMediaItems(ws.id))[0];
      expect(listed?.remoteUrl).toBe(`${ws.id}/${a.id}.png`);
      const entry = store.pendingOutbox.filter((o) => o.entity === "media_item" && o.entityId === a.id).pop()!;
      expect(entry.operation).toBe("upsert");
      expect(entry.payload.remoteUrl).toBe(`${ws.id}/${a.id}.png`);
      expect(entry.payload).not.toHaveProperty("localPath");
    });

    it("createReferenceDocument e removeReferenceDocument disparam enqueue", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta RefDoc", persona: "P1" });

      const doc = await store.createReferenceDocument({
        workspaceId: ws.id,
        title: "Manual",
        contentType: "branding",
        fileUrl: "https://docs.local/manual.pdf",
      });

      const upsertEntry = store.pendingOutbox.find((o) => o.entity === "reference_document" && o.entityId === doc.id);
      expect(upsertEntry).toBeDefined();
      expect(upsertEntry!.operation).toBe("upsert");

      await store.removeReferenceDocument(doc.id);
      const deleteEntry = store.pendingOutbox
        .filter((o) => o.entity === "reference_document" && o.entityId === doc.id)
        .pop();
      expect(deleteEntry).toBeDefined();
      expect(deleteEntry!.operation).toBe("delete");
    });

    it("recordEngagement dispara enqueue para post_engagement", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Engagement", persona: "P1" });

      const eng = await store.recordEngagement({
        id: "eng-test-1",
        workspaceId: ws.id,
        contentItemId: "post-test-1",
        likes: 10,
        comments: 2,
        shares: 1,
        impressions: 100,
        recordedAt: "2026-09-12T00:00:00Z",
      });

      const entry = store.pendingOutbox.find((o) => o.entity === "post_engagement" && o.entityId === eng.id);
      expect(entry).toBeDefined();
      expect(entry!.operation).toBe("upsert");
      expect(entry!.payload.likes).toBe(10);
    });

    it("recordAuditEvent dispara enqueue para audit_event", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Audit", persona: "P1" });

      const evt = await store.recordAuditEvent({
        id: "aud-test-1",
        workspaceId: ws.id,
        actorId: "user-1",
        action: "export_data",
        resourceId: null,
        metadata: { format: "csv" },
        createdAt: "2026-09-12T00:00:00Z",
      });

      const entry = store.pendingOutbox.find((o) => o.entity === "audit_event" && o.entityId === evt.id);
      expect(entry).toBeDefined();
      expect(entry!.operation).toBe("upsert");
    });

    it("auditProfile dispara enqueue para profile_audit, getLatestAudit e listAudits funcionam", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Profile Audit", persona: "P1" });

      const profile = {
        id: "prof-1",
        workspaceId: ws.id,
        fullName: "Engenheiro Teste",
        headline: "Engenheiro de Software Especialista em Sistemas Distribuídos e Cloud",
        summary: "Mais de 10 anos de experiência com TypeScript, Go e arquitetura serverless em larga escala.",
        experience: [],
        skills: ["TypeScript", "PostgreSQL", "Cloud"],
        languages: ["Português", "Inglês"],
        createdAt: "2026-09-18T00:00:00Z",
        updatedAt: "2026-09-18T00:00:00Z",
      };

      const audit = await store.auditProfile(profile);
      expect(audit).toBeDefined();
      expect(audit.workspaceId).toBe(ws.id);

      // Verifica enqueue no outbox
      const outboxEntry = store.pendingOutbox.find((o) => o.entity === "profile_audit" && o.entityId === audit.id);
      expect(outboxEntry).toBeDefined();
      expect(outboxEntry!.operation).toBe("insert");

      // getLatestAudit e listAudits
      const latest = await store.getLatestAudit(ws.id);
      expect(latest?.id).toBe(audit.id);

      const list = await store.listAudits(ws.id);
      expect(list).toHaveLength(1);
      expect(list[0]?.id).toBe(audit.id);

      // hydrateProfileAudits
      const store2 = new MemoryStore();
      expect(await store2.getLatestAudit(ws.id)).toBeNull();
      store2.hydrateProfileAudits([audit]);
      const hydrated = await store2.getLatestAudit(ws.id);
      expect(hydrated?.id).toBe(audit.id);
    });

    // AUDITORIA 2026-09-20 — DATA-LOSS-01. `saveProfile` fazia só
    // `this.profiles.set(...)` num Map em memória: sem tabela, sem entrada em
    // `ENTITY_TABLES`, sem `enqueue`. O perfil inteiro — Headline, About, e a
    // proveniência do import do Profile.csv que a auditoria de 2026-09-19
    // protegeu com redação — desaparecia no primeiro F5. Estes testes cobrem
    // o push (enqueue com as colunas certas) e o pull (hydrateProfiles a
    // partir do formato snake_case que a tabela devolve).
    it("saveProfile enfileira um upsert em 'profile' com os campos certos (DATA-LOSS-01)", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Perfil", persona: "P2" });

      const now = new Date().toISOString();
      const profile: Profile = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        fullName: "Ana Silva",
        headline: "Chief Technology Officer @ Nexus",
        summary: "Líder tecnológica com 15 anos de experiência.",
        industry: "Computer Software",
        location: "Lisbon, Portugal",
        profileDataSource: "csv_import",
        profileImportedAt: now,
        experience: [],
        skills: [],
        languages: [],
        createdAt: now,
        updatedAt: now,
      };
      await store.saveProfile(profile);

      // getProfile continua a ler do Map em memória — comportamento inalterado.
      expect((await store.getProfile(ws.id))?.headline).toBe(profile.headline);

      // O QUE MUDOU: existe agora uma entrada no outbox, pronta para ir à cloud.
      const entry = store.pendingOutbox.find((o) => o.entity === "profile" && o.entityId === profile.id);
      expect(entry).toBeDefined();
      expect(entry!.operation).toBe("upsert");
      expect(entry!.payload.workspaceId).toBe(ws.id);
      expect(entry!.payload.headline).toBe("Chief Technology Officer @ Nexus");
      expect(entry!.payload.summary).toBe("Líder tecnológica com 15 anos de experiência.");
      expect(entry!.payload.profileDataSource).toBe("csv_import");
      expect(entry!.payload.profileImportedAt).toBe(now);
    });

    it("hydrateProfiles reconstrói o perfil a partir de linhas snake_case — sobrevive a um F5 simulado", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Perfil", persona: "P2" });

      const now = new Date().toISOString();
      const profile: Profile = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        fullName: "Ana Silva",
        headline: "Chief Technology Officer @ Nexus",
        summary: "Líder tecnológica com 15 anos de experiência.",
        profileDataSource: "csv_import",
        profileImportedAt: now,
        experience: [],
        skills: [],
        languages: [],
        createdAt: now,
        updatedAt: now,
      };
      await store.saveProfile(profile);
      expect((await store.getProfile(ws.id))?.headline).toBe(profile.headline);

      // Simula o F5: uma instância nova, sem nada em memória — é exactamente
      // o estado em que o bug deixava o utilizador.
      const reloaded = new MemoryStore();
      expect(await reloaded.getProfile(ws.id)).toBeNull();

      // hydrateProfiles recebe o formato que authService.ts monta a partir da
      // leitura da tabela (chaves camelCase; a conversão snake→camel já
      // aconteceu em authService, hydrateProfiles só arruma no Map).
      reloaded.hydrateProfiles([
        {
          id: profile.id,
          workspaceId: ws.id,
          fullName: "Ana Silva",
          headline: "Chief Technology Officer @ Nexus",
          summary: "Líder tecnológica com 15 anos de experiência.",
          profileDataSource: "csv_import",
          profileImportedAt: now,
          experience: [],
          skills: [],
          languages: [],
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const survived = await reloaded.getProfile(ws.id);
      expect(survived?.headline).toBe("Chief Technology Officer @ Nexus");
      expect(survived?.summary).toBe("Líder tecnológica com 15 anos de experiência.");
      expect(survived?.profileDataSource).toBe("csv_import");
      expect(survived?.profileImportedAt).toBe(now);
    });

    it("hydrateProfiles com zero linhas não inventa um perfil vazio (workspace novo, sem perfil ainda)", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Nova", persona: "P1" });

      // Nunca houve saveProfile — o estado correcto é null, não um objecto
      // com campos vazios que a UI trataria como "perfil existe e está vazio".
      expect(await store.getProfile(ws.id)).toBeNull();

      store.hydrateProfiles([]);

      expect(await store.getProfile(ws.id)).toBeNull();
    });
  });

  // ────────────────────────────────────────────────────────────────────────
  // PLANO E (Fase 1) — Visão cross-tenant do Platform Admin.
  // O AdminPage lia a lista de pedidos da cache em memória, que só alguma vez
  // foi hidratada com o workspace corrente do utilizador logado — por isso o
  // platform admin via "0 de 0" mesmo com a RLS a permitir o acesso aos
  // pedidos dos clientes. listAllBillingRequests vai à cloud sem filtro de
  // workspace; listAllWorkspaces resolve workspace_id → nome para a nova
  // coluna da lista.
  // ────────────────────────────────────────────────────────────────────────
  describe("Admin Console cross-workspace (PLANO E)", () => {
    const mockFrom = (rows: unknown[] | null, error: unknown = null) => {
      // Honora o contrato do `.order(col, { ascending })` para os testes
      // poderem provar a ordenação real esperada pela UI (fila do admin).
      const createdAt = (r: unknown) => String((r as Record<string, unknown>).created_at ?? "");
      const order = vi.fn().mockImplementation((_col: string, opts?: { ascending?: boolean }) => {
        const sorted = [...(rows ?? [])].sort((a, b) => createdAt(a).localeCompare(createdAt(b)));
        if (opts?.ascending === false) sorted.reverse();
        return Promise.resolve({ data: sorted, error });
      });
      const select = vi.fn().mockReturnValue({ order });
      const from = vi.fn().mockReturnValue({ select });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ from } as unknown as SupabaseClient);
      return { from, order };
    };

    const billingRow = (overrides: Partial<Record<string, unknown>> = {}) => ({
      id: "req-cloud-1",
      workspace_id: "ws-cliente-a",
      plan: "bronze",
      billing_cycle: "monthly",
      payment_method: "transferencia",
      payment_ref: "GP-CLI-001",
      amount_kz: 25000,
      status: "pending",
      decided_by: null,
      decided_at: null,
      created_at: "2026-09-01T10:00:00Z",
      updated_at: "2026-09-01T10:00:00Z",
      ...overrides,
    });

    it("listAllBillingRequests lê a cloud SEM filtro de workspace e cobre workspaces alheios", async () => {
      const { from, order } = mockFrom([
        billingRow({ id: "req-1", workspace_id: "ws-proprio", created_at: "2026-09-01T10:00:00Z" }),
        billingRow({ id: "req-2", workspace_id: "ws-cliente-b", plan: "silver", created_at: "2026-09-02T10:00:00Z" }),
      ]);

      const store = new MemoryStore();
      const reqs = await store.listAllBillingRequests();

      expect(from).toHaveBeenCalledWith("billing_requests");
      expect(reqs).toHaveLength(2);
      // Descendente: a fila do admin começa no pedido mais recente.
      expect(order).toHaveBeenCalledWith("created_at", { ascending: false });
      expect(reqs.map((r) => r.id)).toEqual(["req-2", "req-1"]);
      // Mapeamento snake→camel (mesmo formato que hydrateFromCloud).
      expect(reqs[0]!.workspaceId).toBe("ws-cliente-b");
      expect(reqs[0]!.plan).toBe("silver");
      expect(reqs[0]!.billingCycle).toBe("monthly");
    });

    it("updateBillingRequestStatus em modo cloud chama decide_billing_request via RPC e nunca usa o outbox", async () => {
      const createdAt = (r: unknown) => String((r as Record<string, unknown>).created_at ?? "");
      const rows = [
        billingRow({
          id: "req-outro-ws",
          workspace_id: "ws-cliente-a",
          requested_by: "user-cliente-a",
          rejection_reason: null,
        }),
      ];
      const order = vi.fn().mockImplementation((_col: string, opts?: { ascending?: boolean }) => {
        const sorted = [...rows].sort((a, b) => createdAt(a).localeCompare(createdAt(b)));
        if (opts?.ascending === false) sorted.reverse();
        return Promise.resolve({ data: sorted, error: null });
      });
      const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ order }) });
      const rpc = vi.fn().mockResolvedValue({
        data: billingRow({
          id: "req-outro-ws",
          workspace_id: "ws-cliente-a",
          status: "rejected",
          decided_by: "platform-admin-id",
          decided_at: "2026-09-02T12:00:00Z",
          rejection_reason: "Comprovativo ilegível",
          requested_by: "user-cliente-a",
        }),
        error: null,
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ from, rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const reqs = await store.listAllBillingRequests();
      expect(reqs[0]!.workspaceId).toBe("ws-cliente-a");
      expect(reqs[0]!.requestedBy).toBe("user-cliente-a");

      const updated = await store.updateBillingRequestStatus(
        "req-outro-ws",
        "rejected",
        "platform-admin-id",
        "Comprovativo ilegível",
      );
      expect(rpc).toHaveBeenCalledWith("decide_billing_request", {
        p_request_id: "req-outro-ws",
        p_status: "rejected",
        p_rejection_reason: "Comprovativo ilegível",
      });
      expect(updated?.status).toBe("rejected");
      expect(updated?.decidedBy).toBe("platform-admin-id");
      expect(updated?.rejectionReason).toBe("Comprovativo ilegível");
      // Nunca deve enfileirar billing_request no outbox em modo cloud.
      expect(store.pendingOutbox.some((o) => o.entity === "billing_request")).toBe(false);
    });

    it("updateBillingRequestStatus em modo cloud propaga erro da RPC", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "forbidden: platform admin with MFA (aal2) required" },
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);

      const store = new MemoryStore();
      await expect(
        store.updateBillingRequestStatus("req-1", "approved", "admin-1"),
      ).rejects.toThrow(/platform admin/i);
    });

    it("listAllBillingRequests sem cliente Supabase (demo/offline) cai na cache em memória e não inventa pedidos", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Local", persona: "P1" });
      const local = await store.createBillingRequest({
        workspaceId: ws.id,
        plan: "bronze",
        paymentMethod: "transferencia",
        paymentRef: "GP-LOCAL-001",
        amountKz: 1000,
      });

      const reqs = await store.listAllBillingRequests();
      expect(reqs.map((r) => r.id)).toEqual([local.id]);
    });

    it("listAllBillingRequests com erro da cloud propaga Error em vez de devolver lista vazia silenciosa", async () => {
      mockFrom(null, { message: "permission denied" });
      const store = new MemoryStore();
      await expect(store.listAllBillingRequests()).rejects.toThrow(/permission denied/);
    });

    it("listAllWorkspaces mapeia workspaces da cloud e tolera voice/profile em falta", async () => {
      const { from } = mockFrom([
        {
          id: "ws-a",
          name: "CCTA",
          persona: "P3",
          voice: null,
          profile: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
          ai_quota_monthly_tokens: 50000,
          ai_quota_used_tokens: 1200,
        },
        {
          id: "ws-b",
          name: "Vanda Dos Santos",
          persona: "P2",
          voice: { tone: "próximo", audience: "coaching", language: "pt-PT", volume: "high", preferredHook: null, offLimitsTopics: [] },
          profile: null,
          created_at: "2026-02-01T00:00:00Z",
          updated_at: "2026-02-01T00:00:00Z",
        },
      ]);

      const store = new MemoryStore();
      const wss = await store.listAllWorkspaces();

      expect(from).toHaveBeenCalledWith("workspaces");
      expect(wss.map((w) => w.name)).toEqual(["CCTA", "Vanda Dos Santos"]);
      // voice em falta → default, nunca undefined (a UI lê ws.voice.tone).
      expect(wss[0]!.voice.tone).toBe("neutro");
      expect(wss[1]!.voice.tone).toBe("próximo");
      // quota real da cloud (DATA-02).
      expect(wss[0]!.aiQuotaMonthlyTokens).toBe(50000);
      expect(wss[0]!.aiQuotaUsedTokens).toBe(1200);
    });

    it("listAllWorkspaces sem cliente Supabase devolve [] (demo/offline)", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const store = new MemoryStore();
      expect(await store.listAllWorkspaces()).toEqual([]);
    });

    // ─────────────────────────────────────────────────────────────────────
    // PLANO E (Fase 4.1) — updateWorkspaceMemberRole só escrevia em memória
    // (this.members.set); a mudança de papel perdia-se no primeiro F5. Agora
    // tem de chegar à cloud via workspace_members UPDATE.
    // ─────────────────────────────────────────────────────────────────────
    it("updateWorkspaceMemberRole persiste a mudança na cloud (workspace_members UPDATE)", async () => {
      const WS = "11111111-1111-4111-8111-000000000001";
      const MEMBER = "22222222-2222-4222-8222-000000000002";
      const filters: string[] = [];
      const eqUpdate2 = vi.fn().mockImplementation((col: string, val: string) => {
        filters.push(`${col}=${val}`);
        return Promise.resolve({ data: [{ workspace_id: WS, user_id: MEMBER, role: "admin" }], error: null });
      });
      const eqUpdate1 = vi.fn().mockImplementation((col: string, val: string) => {
        filters.push(`${col}=${val}`);
        return { eq: eqUpdate2 };
      });
      const update = vi.fn().mockImplementation((_payload: Record<string, unknown>) => ({ eq: eqUpdate1 }));
      const eqSelect = vi.fn().mockImplementation((col: string, _val: string) =>
        Promise.resolve({
          data: col === "workspace_id" ? [{ workspace_id: WS, user_id: MEMBER, role: "member", created_at: "2026-01-01T00:00:00Z" }] : [],
          error: null,
        }),
      );
      const from = vi.fn((table: string) => {
        if (table === "workspace_members") return { select: vi.fn(() => ({ eq: eqSelect })), update };
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) };
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ from } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const members = await store.listWorkspaceMembers(WS);
      const member = members[0]!;
      expect(member.userId).toBe(MEMBER);

      const updated = await store.updateWorkspaceMemberRole(WS, member.id, "admin", "outra-pessoa");

      // A escrita tem de chegar à BD, não ficar só em memória.
      expect(update).toHaveBeenCalledWith({ role: "admin" });
      expect(filters).toContain(`workspace_id=${WS}`);
      expect(filters).toContain(`user_id=${MEMBER}`);
      expect(updated.role).toBe("admin");
    });

    it("updateWorkspaceMemberRole sem cliente Supabase bloqueia rebaixamento do último owner e permite com 2 owners", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Conta Local", persona: "P2" });
      const members = await store.listWorkspaceMembers(ws.id);
      const owner = members[0]!;

      // Último owner não pode ser rebaixado nem removido
      await expect(store.updateWorkspaceMemberRole(ws.id, owner.id, "admin")).rejects.toThrow(/último proprietário/i);
      await expect(store.removeMember(owner.id)).rejects.toThrow(/último proprietário/i);

      // Com um segundo owner hidratado no cache, é permitido rebaixar o primeiro
      const secondOwnerId = crypto.randomUUID();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).members.set(secondOwnerId, {
        id: secondOwnerId,
        workspaceId: ws.id,
        userId: "second-owner-user",
        role: "owner",
        name: "Segundo Owner",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const updated = await store.updateWorkspaceMemberRole(ws.id, owner.id, "admin");
      expect(updated.role).toBe("admin");
      const again = await store.listWorkspaceMembers(ws.id);
      expect(again.find((m) => m.id === owner.id)?.role).toBe("admin");
    });

    it("createBillingRequest inclui requestedBy da sessão e updateBillingRequestStatus demo valida estado e regista auditoria", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const map = new Map<string, string>([
        ["ghost.session", JSON.stringify({ id: "user-req-1", email: "u@teste.pt" })],
      ]);
      vi.stubGlobal("localStorage", {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => map.set(k, v),
        removeItem: (k: string) => map.delete(k),
      });
      try {
        const store = new MemoryStore();
        const ws = await store.createWorkspace({ name: "Conta Audit Billing", persona: "P2" });
        const req = await store.createBillingRequest({
          workspaceId: ws.id,
          plan: "platinum",
          billingCycle: "annual",
          paymentMethod: "transferencia",
          paymentRef: "GP-PLAT-1",
          amountKz: 479040,
        });
        expect(req.requestedBy).toBe("user-req-1");

        // Rejeição exige motivo não-vazio
        await expect(
          store.updateBillingRequestStatus(req.id, "rejected", "admin-1", "   "),
        ).rejects.toThrow(/motivo/i);

        // Aprovação funciona e regista audit_event + saldo Platinum 999_999
        const approved = await store.updateBillingRequestStatus(req.id, "approved", "admin-1");
        expect(approved?.status).toBe("approved");
        expect(await store.getCreditBalance(ws.id)).toBe(999_999);

        // Re-decidir pedido já decidido é bloqueado
        await expect(
          store.updateBillingRequestStatus(req.id, "rejected", "admin-1", "tarde"),
        ).rejects.toThrow(/pendentes/i);

        const auditItems = await store.listAuditEvents({ workspaceId: ws.id, action: "billing_request.approved" });
        expect(auditItems).toHaveLength(1);
        expect(auditItems[0]!.entityId).toBe(req.id);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("listWorkspaceMembers usa admin_list_workspace_members, suporta forceRefresh e NUNCA fabrica owner falso na cloud", async () => {
      let callCount = 0;
      const rpc = vi.fn().mockImplementation(async (fn: string) => {
        if (fn === "admin_list_workspace_members") {
          callCount += 1;
          return {
            data:
              callCount === 1
                ? [
                    {
                      workspace_id: "ws-cloud-1",
                      user_id: "u-1",
                      role: "owner",
                      email: "joao@empresa.ao",
                      full_name: "João Silva",
                      created_at: "2026-09-01T10:00:00Z",
                    },
                  ]
                : [],
            error: null,
          };
        }
        return { data: null, error: null };
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ rpc } as unknown as SupabaseClient);
      const map = new Map<string, string>([
        ["ghost.session", JSON.stringify({ id: "admin-1", email: "admin@ghost.ao" })],
      ]);
      vi.stubGlobal("localStorage", {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => map.set(k, v),
        removeItem: (k: string) => map.delete(k),
      });

      try {
        const store = new MemoryStore();
        const first = await store.listWorkspaceMembers("ws-cloud-1");
        expect(first).toHaveLength(1);
        expect(first[0]!.email).toBe("joao@empresa.ao");
        expect(first[0]!.name).toBe("João Silva");

        // Sem forceRefresh usa cache
        const cached = await store.listWorkspaceMembers("ws-cloud-1");
        expect(cached).toHaveLength(1);
        expect(rpc).toHaveBeenCalledTimes(1);

        // Com forceRefresh vai à cloud e, mesmo com 0 linhas, não fabrica owner com sessionUser
        const refreshed = await store.listWorkspaceMembers("ws-cloud-1", { forceRefresh: true });
        expect(rpc).toHaveBeenCalledTimes(2);
        expect(refreshed).toEqual([]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("governança em modo demo: workspaces overview, ajuste de quota, suporte, settings, admins e signed URL", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const map = new Map<string, string>([
        [
          "ghost.session",
          JSON.stringify({ id: "admin-main", email: "luciano@ghost.ao", name: "Luciano" }),
        ],
      ]);
      vi.stubGlobal("localStorage", {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => map.set(k, v),
        removeItem: (k: string) => map.delete(k),
      });
      try {
        const store = new MemoryStore();
        const ws = await store.createWorkspace({ name: "Conta Gov", persona: "P4" });

        // 1. Overview
        const overview = await store.listWorkspacesOverview();
        expect(overview).toHaveLength(1);
        expect(overview[0]!.activePlan).toBe("free");
        expect(overview[0]!.creditBalance).toBe(10);

        // 2. Ajuste de quota e créditos exige motivo
        await expect(
          store.adjustWorkspaceQuota(ws.id, { monthlyTokens: 250_000, reason: "  " }),
        ).rejects.toThrow(/motivo/i);
        await store.adjustWorkspaceQuota(ws.id, {
          monthlyTokens: 250_000,
          creditDelta: 25,
          reason: "Cortesia onboarding",
        });
        expect((await store.getWorkspace(ws.id))?.aiQuotaMonthlyTokens).toBe(250_000);
        expect(await store.getCreditBalance(ws.id)).toBe(35);

        // 3. Platform settings
        const initialSettings = await store.getPlatformSettings();
        expect(initialSettings.annualDiscountPct).toBe(20);
        const updatedSettings = await store.updatePlatformSettings({
          annualDiscountPct: 25,
          maintenanceMode: true,
          maintenanceMessage: "Manutenção agendada",
        });
        expect(updatedSettings.annualDiscountPct).toBe(25);
        expect(updatedSettings.maintenanceMode).toBe(true);

        // 4. Platform admins (auto-remoção e último admin bloqueados)
        const admins0 = await store.listPlatformAdmins();
        expect(admins0).toHaveLength(1);
        await expect(store.removePlatformAdmin("admin-main")).rejects.toThrow(/próprio acesso/i);
        const added = await store.addPlatformAdmin("ops@ghost.ao");
        expect((await store.listPlatformAdmins())).toHaveLength(2);
        await store.removePlatformAdmin(added.userId);
        expect((await store.listPlatformAdmins())).toHaveLength(1);

        // 5. getReceiptSignedUrl devolve null com segurança offline
        expect(await store.getReceiptSignedUrl("ws/receipt.pdf")).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("cloud governance RPCs: support_requests, revokeInvitation, audit_events e getReceiptSignedUrl", async () => {
      const signedUrlMock = vi.fn().mockResolvedValue({
        data: { signedUrl: "https://cdn.supabase.test/signed-receipt.pdf" },
        error: null,
      });
      const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
      const range = vi.fn().mockResolvedValue({
        data: [
          {
            id: "aud-1",
            workspace_id: "ws-1",
            actor_id: "admin-1",
            action: "billing_request.approved",
            resource_type: "billing_request",
            resource_id: "req-1",
            metadata: { plan: "silver" },
            created_at: "2026-09-20T10:00:00Z",
          },
        ],
        error: null,
      });
      const singleSupport = vi.fn().mockResolvedValue({
        data: {
          id: "sup-1",
          user_id: "u-1",
          email: "cli@ao.co",
          name: "Cliente",
          type: "demo",
          message: "Quero demo",
          status: "archived",
          admin_notes: "Contactado por telefone",
          resolved_by: "admin-1",
          resolved_at: "2026-09-20T11:00:00Z",
          created_at: "2026-09-20T09:00:00Z",
        },
        error: null,
      });
      const from = vi.fn((table: string) => {
        if (table === "audit_events") {
          const chain = {
            order: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            range,
          };
          return { select: vi.fn(() => chain) };
        }
        if (table === "support_requests") {
          return {
            select: vi.fn(() => ({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: "sup-1",
                    user_id: "u-1",
                    email: "cli@ao.co",
                    name: "Cliente",
                    type: "demo",
                    message: "Quero demo",
                    status: "pending",
                    admin_notes: null,
                    resolved_by: null,
                    resolved_at: null,
                    created_at: "2026-09-20T09:00:00Z",
                  },
                ],
                error: null,
              }),
            })),
            update: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({
                  single: singleSupport,
                })),
              })),
            })),
          };
        }
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) };
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from,
        rpc,
        storage: { from: vi.fn(() => ({ createSignedUrl: signedUrlMock })) },
      } as unknown as SupabaseClient);

      const store = new MemoryStore();
      const support = await store.listSupportRequests();
      expect(support).toHaveLength(1);
      expect(support[0]!.type).toBe("demo");

      const updatedSup = await store.updateSupportRequestStatus("sup-1", "archived", "Contactado por telefone");
      expect(updatedSup?.status).toBe("archived");
      expect(updatedSup?.adminNotes).toBe("Contactado por telefone");

      const audits = await store.listAuditEvents({ workspaceId: "ws-1", limit: 10, offset: 0 });
      expect(audits).toHaveLength(1);
      expect(audits[0]!.actorUserId).toBe("admin-1");
      expect(audits[0]!.entityType).toBe("billing_request");

      await store.revokeInvitation("inv-123");
      expect(rpc).toHaveBeenCalledWith("revoke_workspace_invitation", { p_invitation_id: "inv-123" });

      const url = await store.getReceiptSignedUrl("ws-1/receipt.pdf");
      expect(url).toBe("https://cdn.supabase.test/signed-receipt.pdf");
    });
  });

  describe("Isolamento de memória em purgeOnLogout e bindUser (P0-6)", () => {
    it("clearMemory limpa evidence em purgeOnLogout e na troca de utilizador via bindUser", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      const store = new MemoryStore();
      store.bindUser("user-a");

      const ws = await store.createWorkspace({ name: "Conta A", persona: "P2", ownerId: "user-a" });
      await store.createEvidence({
        workspaceId: ws.id,
        claim: "Reduzi churn em 20%",
        number: "20%",
        source: "Relatório Q2",
        date: "2026-06-01",
      });
      expect(await store.listEvidence(ws.id)).toHaveLength(1);

      // Troca para outro utilizador: clearMemory tem de limpar evidence
      store.bindUser("user-b");
      expect(await store.listEvidence(ws.id)).toEqual([]);

      // Novo dado no user-b, depois purgeOnLogout
      const wsB = await store.createWorkspace({ name: "Conta B", persona: "P3", ownerId: "user-b" });
      await store.createEvidence({
        workspaceId: wsB.id,
        claim: "Aumentei retenção para 95%",
        number: "95%",
        source: "Board Q3",
        date: "2026-09-01",
      });
      expect(await store.listEvidence(wsB.id)).toHaveLength(1);

      store.purgeOnLogout();
      expect(await store.listEvidence(wsB.id)).toEqual([]);
    });

    it("purgeOnLogout e bindUser (troca de utilizador) limpam multichannelService em memória", async () => {
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
      resetMultichannelMemoryStore();
      useAppStore.setState({ user: { id: "user-a", email: "a@teste.pt", demo: true } });

      const store = new MemoryStore();
      store.bindUser("user-a");
      const wsA = await store.createWorkspace({ name: "WS A", persona: "P2", ownerId: "user-a" });

      await upsertChannelConnection(wsA.id, {
        provider: "x",
        transport: "direct",
        handle: "@user_a",
      });
      await createWorkspaceApiKey(wsA.id, "user-a", { name: "Key A", scopes: ["read"] });
      seedMemoryPublishTargets([
        {
          id: "target-a-1",
          workspaceId: wsA.id,
          contentItemId: "content-a-1",
          calendarEntryId: null,
          connectionId: "conn-a-1",
          variantId: null,
          platform: "x",
          transport: "direct",
          handle: "@user_a",
          displayName: "User A",
          contentTopic: "Tópico A",
          contentBody: "Corpo A",
          status: "scheduled",
          scheduledFor: "2026-12-01T10:00:00.000Z",
          nextRetryAt: null,
          attemptCount: 0,
          remotePostId: null,
          remoteUrl: null,
          errorCode: null,
          errorMessage: null,
          createdAt: "2026-11-30T00:00:00.000Z",
          updatedAt: "2026-11-30T00:00:00.000Z",
        },
      ]);

      // Mesmo utilizador -> no-op, mantém dados em memória
      store.bindUser("user-a");
      expect(await listChannelConnections(wsA.id)).toHaveLength(1);
      expect(await listWorkspaceApiKeys(wsA.id)).toHaveLength(1);
      expect(await listPublishTargets(wsA.id)).toHaveLength(1);

      // Troca de utilizador -> limpa memória multicanal
      store.bindUser("user-b");
      expect(await listChannelConnections(wsA.id)).toEqual([]);
      expect(await listWorkspaceApiKeys(wsA.id)).toEqual([]);
      expect(await listPublishTargets(wsA.id)).toEqual([]);

      // Volta a popular e testa purgeOnLogout
      await upsertChannelConnection(wsA.id, {
        provider: "threads",
        transport: "direct",
        handle: "@user_b",
      });
      expect(await listChannelConnections(wsA.id)).toHaveLength(1);

      store.purgeOnLogout();
      expect(await listChannelConnections(wsA.id)).toEqual([]);
    });

    it("Billing & Créditos: booster-only preserva plano pago, soma créditos ao saldo e cancelBillingRequest cancela pendente", async () => {
      const store = new MemoryStore();
      const ws = await store.createWorkspace({ name: "Empresa Billing", persona: "P4" });

      const planReq = await store.createBillingRequest({
        workspaceId: ws.id,
        requestType: "plan",
        plan: "gold",
        billingCycle: "monthly",
        paymentMethod: "transferencia",
        paymentRef: "GP-GOLD-1",
        amountKz: 19900,
        receiptUrl: "https://example.com/gold.pdf",
      });
      await store.updateBillingRequestStatus(planReq.id, "approved", "admin-1");
      expect(await store.getActivePlan(ws.id)).toBe("gold");
      expect(await store.getCreditBalance(ws.id)).toBe(500);

      const boosterReq = await store.createBillingRequest({
        workspaceId: ws.id,
        requestType: "booster",
        plan: "free",
        billingCycle: "monthly",
        boosterId: "mini",
        paymentMethod: "multicaixa_express",
        paymentRef: "GP-MINI-1",
        amountKz: 4900,
        receiptStoragePath: `${ws.id}/mini.pdf`,
      });
      await store.updateBillingRequestStatus(boosterReq.id, "approved", "admin-1");

      expect(await store.getActivePlan(ws.id)).toBe("gold");
      expect(await store.getCreditBalance(ws.id)).toBe(525);

      const pendingReq = await store.createBillingRequest({
        workspaceId: ws.id,
        requestType: "plan",
        plan: "platinum",
        billingCycle: "monthly",
        paymentMethod: "referencia",
        paymentRef: "GP-PLAT-CANCEL",
        amountKz: 49900,
        receiptUrl: "https://example.com/plat.pdf",
      });
      const canceled = await store.cancelBillingRequest(pendingReq.id);
      expect(canceled?.status).toBe("canceled");
    });
  });
});