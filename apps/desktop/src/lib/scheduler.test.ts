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