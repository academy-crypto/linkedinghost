import { describe, expect, it, vi, beforeEach } from "vitest";
import { buildGateResult, type CalendarEntry, type ContentItem, type ContentGateResult } from "@ghost/domain";
import type { GeneratedDraft } from "@ghost/content-engine";
import { MemoryStore } from "./store";
import { findDueEntries, runPublishCycle, resetSchedulerState, type PublishFn } from "./scheduler";

function makeEntry(overrides: Partial<CalendarEntry> = {}): CalendarEntry {
  const now = new Date().toISOString();
  return {
    id: "entry-1",
    workspaceId: "ws-1",
    scheduledFor: "2020-01-01T00:00:00.000Z",
    weekKey: "2020-01-06",
    topic: "Post de teste",
    status: "scheduled",
    contentItemId: "content-1",
    publishedAt: null,
    publishError: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function approvedDraft(workspaceId: string, status: ContentItem["status"] = "approved"): GeneratedDraft {
  const now = new Date().toISOString();
  const item: ContentItem = {
    id: "content-1",
    workspaceId,
    type: "post",
    status,
    topic: "Post de teste",
    body: "Conteúdo do post",
    hashtags: [],
    keywordsUsed: [],
    source: "ai_generated",
    lastGateResultId: "gate-1",
    storyBankItemId: null,
    aiRunId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const gate: ContentGateResult = buildGateResult(item.id, [
    { key: "hook_present", passed: true, message: "ok" },
    { key: "three_acts", passed: true, message: "ok" },
    { key: "min_keywords", passed: true, message: "ok" },
    { key: "cta_specific", passed: true, message: "ok" },
    { key: "max_hashtags", passed: true, message: "ok" },
    { key: "no_redaction_terms", passed: true, message: "ok" },
    { key: "no_forbidden_cliches", passed: true, message: "ok" },
    { key: "no_employer_reference", passed: true, message: "ok" },
  ]);
  return { item, gateResult: gate, correctionIterations: 0 };
}

async function seedScheduled(status: ContentItem["status"] = "approved") {
  const store = new MemoryStore();
  const ws = await store.createWorkspace({ name: "test", persona: "P4" });
  const draft = approvedDraft(ws.id, status);
  const saved = await store.saveDraft(draft);
  await store.upsertCalendarEntry({
    id: "entry-1",
    workspaceId: ws.id,
    scheduledFor: "2020-01-01T00:00:00.000Z",
    weekKey: "2020-01-06",
    topic: "Post",
    status: "scheduled",
    contentItemId: saved.item.id,
    publishedAt: null,
    publishError: null,
  });
  return { store, ws };
}

describe("findDueEntries", () => {
  it("devolve entradas scheduled com data passada", () => {
    const entries: CalendarEntry[] = [
      makeEntry({ id: "1", status: "scheduled", scheduledFor: "2020-01-01T00:00:00.000Z" }),
      makeEntry({ id: "2", status: "scheduled", scheduledFor: "2099-12-31T00:00:00.000Z" }),
      makeEntry({ id: "3", status: "draft" }),
      makeEntry({ id: "4", status: "published" }),
      makeEntry({ id: "5", status: "scheduled", contentItemId: null }),
    ];
    const due = findDueEntries(entries, "2025-01-01T00:00:00.000Z");
    expect(due).toHaveLength(1);
    expect(due[0]!.id).toBe("1");
  });

  it("devolve vazio se nenhuma entrada vencida", () => {
    const entries: CalendarEntry[] = [
      makeEntry({ id: "1", status: "scheduled", scheduledFor: "2099-12-31T00:00:00.000Z" }),
    ];
    expect(findDueEntries(entries, "2025-01-01T00:00:00.000Z")).toHaveLength(0);
  });
});

describe("runPublishCycle", () => {
  beforeEach(() => {
    // Isola o estado do scheduler entre testes
    resetSchedulerState();
  });

  it("publica conteúdo scheduled e atualiza estados", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const result = await runPublishCycle(store, ws.id, mockPublish, "2025-01-01T00:00:00.000Z");

    expect(result.published).toBe(1);
    expect(result.errors).toBe(0);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.type).toBe("publish_success");
    const due = await store.entriesDue(ws.id, "2025-01-01T00:00:00.000Z");
    expect(due).toHaveLength(0);
    const published = await store.listContent(ws.id, "published");
    expect(published).toHaveLength(1);
  });

  it("não publica se o conteúdo não estiver aprovado", async () => {
    const { store, ws } = await seedScheduled("draft");
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const result = await runPublishCycle(store, ws.id, mockPublish, "2025-01-01T00:00:00.000Z");
    expect(result.published).toBe(0);
    expect(result.errors).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.type).toBe("publish_failure");
  });

  it("regista erro e mantém entrada para retry se falhar", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: false, error: "API error" }));

    const result = await runPublishCycle(store, ws.id, mockPublish, "2025-01-01T00:00:00.000Z");
    expect(result.published).toBe(0);
    expect(result.errors).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.type).toBe("publish_failure");

    const stillDue = await store.entriesDue(ws.id, "2025-01-01T00:00:00.000Z");
    expect(stillDue).toHaveLength(1);
    expect(stillDue[0]!.publishError).toContain("API error");
  });

  it("modo demo não publica na cloud nem atualiza para published", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, demo: true, preview: "fake", id: "demo-x" }));

    const result = await runPublishCycle(store, ws.id, mockPublish, "2025-01-01T00:00:00.000Z");
    expect(result.published).toBe(0);
    expect(result.errors).toBe(1);

    const stillDue = await store.entriesDue(ws.id, "2025-01-01T00:00:00.000Z");
    expect(stillDue).toHaveLength(1);
  });

  it("devolve zero sem entradas vencidas", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "test", persona: "P4" });
    const result = await runPublishCycle(store, ws.id, vi.fn(), "2025-01-01T00:00:00.000Z");
    expect(result).toEqual({ published: 0, errors: 0, events: [] });
  });

  it("lock global: segundo ciclo concorrente retorna zero sem processar", async () => {
    const { store, ws } = await seedScheduled();
    let resolveCycle!: () => void;
    const publishBlock = new Promise<void>((res) => { resolveCycle = res; });

    // Primeiro ciclo fica bloqueado na publicação
    const mockPublishBlocking: PublishFn = async () => {
      await publishBlock;
      return { success: true, id: "li-post-1" };
    };

    const cycle1 = runPublishCycle(store, ws.id, mockPublishBlocking, "2025-01-01T00:00:00.000Z");

    // Segundo ciclo deve retornar imediatamente com zeros (lock ativo)
    const cycle2Result = await runPublishCycle(store, ws.id, vi.fn(), "2025-01-01T00:00:00.000Z");
    expect(cycle2Result).toEqual({ published: 0, errors: 0, events: [] });

    // Desbloquear e verificar que o primeiro ciclo publicou
    resolveCycle();
    const cycle1Result = await cycle1;
    expect(cycle1Result.published).toBe(1);
  });
});

describe("Fase 0.3 — lock de publicação (claim gate)", () => {
  beforeEach(() => {
    resetSchedulerState();
  });

  /** Gate controlável: permite simular "outro worker tem o lock" e seguir o fecho. */
  function makeGate(claimIds: (string | null)[] = ["claim-a"]) {
    let i = 0;
    const finishCalls: Array<{ entryId: string; claimId: string; success: boolean; error?: string | null }> = [];
    const claim = vi.fn(async () => {
      const claimId = claimIds[Math.min(i, claimIds.length - 1)] ?? null;
      i++;
      return { claimId };
    });
    const finish = vi.fn(async (entryId: string, claimId: string, success: boolean, error?: string | null) => {
      finishCalls.push({ entryId, claimId, success, error });
      return { ok: true };
    });
    return { claim, finish, finishCalls };
  }

  it("publica normalmente quando o servidor concede o claim, e fecha-o com sucesso", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const gate = makeGate(["claim-a"]);
    const result = await runPublishCycle(
      store,
      ws.id,
      mockPublish,
      "2025-01-01T00:00:00.000Z",
      undefined,
      undefined,
      gate as never,
    );

    expect(result.published).toBe(1);
    expect(gate.claim).toHaveBeenCalledWith("entry-1", undefined);
    expect(gate.finishCalls).toHaveLength(1);
    expect(gate.finishCalls[0]).toMatchObject({ entryId: "entry-1", claimId: "claim-a", success: true });
  });

  it("NÃO publica quando o claim é recusado, e não conta como erro", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const result = await runPublishCycle(
      store,
      ws.id,
      mockPublish,
      "2025-01-01T00:00:00.000Z",
      undefined,
      undefined,
      { claim: (async () => ({ claimId: null })) as never, finish: (async () => ({ ok: true })) as never },
    );

    // O ponto central: sem claim obtido, o LinkedIn nunca é contactado.
    expect(mockPublish).not.toHaveBeenCalled();
    expect(result.published).toBe(0);
    // Ser saltado por lock alheio não é avaria.
    expect(result.errors).toBe(0);
    expect(result.events[0]!.type).toBe("publish_skipped");
  });

  it("claim indisponível (sem servidor) também não publica nem inventa erro na entrada", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const result = await runPublishCycle(
      store,
      ws.id,
      mockPublish,
      "2025-01-01T00:00:00.000Z",
      undefined,
      undefined,
      { claim: (async () => ({ claimId: null, unavailable: true })) as never, finish: (async () => ({ ok: true })) as never },
    );

    expect(mockPublish).not.toHaveBeenCalled();
    expect(result.errors).toBe(0);
    const evt = result.events[0]!;
    expect(evt.type).toBe("publish_skipped");
    if (evt.type === "publish_skipped") {
      expect(evt.reason).toContain("lock indisponível");
    }

    // A entrada mantém-se `scheduled` e sem publishError: o problema era de infra,
    // não do conteúdo — gravar erro aqui seria ruído que o utilizador não pode agir.
    const entries = await store.listCalendarWeek(ws.id, "2020-01-06");
    expect(entries[0]!.status).toBe("scheduled");
    expect(entries[0]!.publishError).toBeNull();
  });

  it("estado ambíguo NÃO liberta o claim (libertá-lo permitiria republicar um post que já saiu)", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({
      success: false,
      ambiguous: true,
      error: "não foi possível confirmar se o post saiu",
    }));

    const finish = vi.fn(async () => ({ ok: true }));
    const result = await runPublishCycle(
      store,
      ws.id,
      mockPublish,
      "2025-01-01T00:00:00.000Z",
      undefined,
      undefined,
      { claim: (async () => ({ claimId: "claim-a" })) as never, finish: finish as never },
    );

    expect(result.errors).toBe(1);
    // O claim tem de ficar por fechar para o ciclo não voltar a tentar.
    expect(finish).not.toHaveBeenCalled();
  });

  it("sem gate injetado mantém o comportamento anterior (modo demo/testes)", async () => {
    const { store, ws } = await seedScheduled();
    const mockPublish: PublishFn = vi.fn(async () => ({ success: true, id: "li-post-1" }));

    const result = await runPublishCycle(store, ws.id, mockPublish, "2025-01-01T00:00:00.000Z");

    expect(result.published).toBe(1);
    expect(mockPublish).toHaveBeenCalled();
  });
});