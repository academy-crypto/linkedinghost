// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import {
  VOLUME_TARGET_POSTS_PER_WEEK,
  runGate,
  type CalendarEntry,
  type ContentItem,
  type PostEngagement,
  type Workspace,
} from "@ghost/domain";
import { useAppStore } from "./appState";
import { formatDateLocal, weekKeyFromDateStr } from "./dates";
import { resetMultichannelMemoryStore, seedMemoryPublishTargets } from "./multichannelService";
import { MemoryStore } from "./store";
import {
  buildActionQueue,
  buildCoverage7Days,
  computeEngagement30d,
  computeWeeklySummary,
  selectGateFocus,
  useEditorialCommandCenter,
} from "./useEditorialCommandCenter";

const WS_A = "11111111-1111-4111-8111-111111111111";
const WS_B = "22222222-2222-4222-8222-222222222222";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

function makeWorkspace(id: string, name: string, volume: "low" | "medium" | "high" = "medium"): Workspace {
  return {
    id,
    name,
    persona: "P2",
    voice: {
      tone: "direto",
      audience: "Líderes técnicos",
      language: "pt-PT",
      volume,
      preferredHook: null,
      offLimitsTopics: [],
    },
    aiQuotaMonthlyTokens: 100000,
    aiQuotaUsedTokens: 0,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function makeItem(workspaceId: string, overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: crypto.randomUUID(),
    workspaceId,
    type: "post",
    status: "draft",
    topic: "Liderança operacional",
    body: "Achava que mais reuniões resolviam.\n\nReduzimos 30% do ruído com decisões escritas.\n\nComo alinham a vossa equipa?",
    hashtags: [],
    cta: "Como alinham a vossa equipa?",
    keywordsUsed: ["liderança", "operação"],
    storyBankItemId: null,
    source: "user_written",
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("useEditorialCommandCenter — cálculos, isolamento multi-tenant e triagem", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    resetMultichannelMemoryStore();
    store = new MemoryStore();
  });

  afterEach(() => {
    cleanup();
  });

  it("calcula publicações da semana atual vs anterior sem somar histórico completo", () => {
    // Quarta-feira 2026-11-25T12:00:00Z (local)
    const now = new Date(2026, 10, 25, 12, 0, 0);
    const items: ContentItem[] = [
      makeItem(WS_A, { status: "published", publishedAt: new Date(2026, 10, 24, 10, 0, 0).toISOString() }),
      makeItem(WS_A, { status: "published", publishedAt: new Date(2026, 10, 18, 10, 0, 0).toISOString() }),
      makeItem(WS_A, { status: "published", publishedAt: new Date(2026, 9, 10, 10, 0, 0).toISOString() }),
    ];

    const summary = computeWeeklySummary(items, now);
    expect(summary.publishedThisWeek).toBe(1);
    expect(summary.publishedLastWeek).toBe(1);
    expect(summary.weekTrend).toBe(0);
  });

  it("filtra engajamento por 30 dias, deduplica por post, inclui shares e não fabrica % sem impressões", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    const post1 = crypto.randomUUID();
    const postOld = crypto.randomUUID();
    const rows: PostEngagement[] = [
      {
        id: "1",
        workspaceId: WS_A,
        contentItemId: post1,
        likes: 10,
        comments: 2,
        shares: 1,
        impressions: 0,
        saves: 0,
        longComments: 0,
        repliedWithin90min: false,
        recordedAt: "2026-11-20T10:00:00Z",
        createdAt: "2026-11-20T10:00:00Z",
        updatedAt: "2026-11-20T10:00:00Z",
      },
      {
        id: "2",
        workspaceId: WS_A,
        contentItemId: post1,
        likes: 20,
        comments: 5,
        shares: 3,
        impressions: 0,
        saves: 0,
        longComments: 0,
        repliedWithin90min: false,
        recordedAt: "2026-11-25T10:00:00Z",
        createdAt: "2026-11-25T10:00:00Z",
        updatedAt: "2026-11-25T10:00:00Z",
      },
      {
        id: "3",
        workspaceId: WS_A,
        contentItemId: postOld,
        likes: 50,
        comments: 10,
        shares: 5,
        impressions: 1000,
        saves: 0,
        longComments: 0,
        repliedWithin90min: false,
        recordedAt: "2026-09-01T10:00:00Z",
        createdAt: "2026-09-01T10:00:00Z",
        updatedAt: "2026-09-01T10:00:00Z",
      },
    ];

    const eng = computeEngagement30d(rows, now);
    expect(eng.trackedPostsCount).toBe(1);
    expect(eng.totalLikes).toBe(20);
    expect(eng.totalComments).toBe(5);
    expect(eng.totalShares).toBe(3);
    expect(eng.totalInteractions).toBe(28);
    expect(eng.hasImpressions).toBe(false);
    expect(eng.ratePercent).toBeNull();
    expect(eng.avgInteractionsPerPost).toBe("28.0");
  });

  it("constrói cobertura de 7 dias combinando CalendarEntry e PublishTarget", () => {
    const now = new Date(2026, 10, 30, 9, 0, 0);
    const tomorrow = new Date(2026, 10, 31, 9, 0, 0);
    const tomorrowStr = formatDateLocal(tomorrow);
    const entry: CalendarEntry = {
      id: crypto.randomUUID(),
      workspaceId: WS_A,
      scheduledFor: tomorrow.toISOString(),
      weekKey: weekKeyFromDateStr(tomorrowStr),
      topic: "Arquitetura resiliente",
      status: "scheduled",
      contentItemId: null,
      publishedAt: null,
      publishError: null,
      publishClaimId: null,
      publishClaimedAt: null,
      publishAttemptCount: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    const cov = buildCoverage7Days({
      now,
      items: [],
      calendarEntries: [entry],
      publishTargets: [],
    });

    expect(cov.slots).toHaveLength(7);
    expect(cov.scheduledNext7Days).toBe(1);
    expect(cov.coveredCount).toBe(1);
    expect(cov.slots[1]!.state).toBe("scheduled");
    expect(cov.slots[1]!.topic).toBe("Arquitetura resiliente");
  });

  it("recupera gateFocus e auditoria pós-F5 e isola dados ao trocar de workspace", async () => {
    const wsA = makeWorkspace(WS_A, "Cliente A", "high");
    const wsB = makeWorkspace(WS_B, "Cliente B", "low");
    store.hydrateWorkspace(wsA);
    store.hydrateWorkspace(wsB);

    const draftA = makeItem(WS_A, { topic: "Post exclusivo Cliente A", body: "Texto curto" });
    await store.saveDraft({
      item: draftA,
      gateResult: runGate({ content: draftA, keywordProfile: { priorityKeywords: [] }, redactionRules: [], language: "pt-PT", evidence: [] }),
      correctionIterations: 0,
    });

    await store.saveProfile({
      id: crypto.randomUUID(),
      workspaceId: WS_A,
      fullName: "Ana A",
      headline: "Diretora de Engenharia e Arquitetura de Plataformas",
      summary: "Experiência consolidada em sistemas críticos e equipas de alta fiabilidade.",
      experience: [],
      skills: ["Arquitetura", "Segurança", "Gestão"],
      languages: ["Português", "Inglês"],
      createdAt: "2026-11-30T10:00:00Z",
      updatedAt: "2026-11-30T10:00:00Z",
    });
    const profA = await store.getProfile(WS_A);
    await store.auditProfile(profA!);

    seedMemoryPublishTargets([
      {
        id: "t-1",
        workspaceId: WS_A,
        contentItemId: draftA.id,
        calendarEntryId: null,
        connectionId: "conn-1",
        variantId: null,
        platform: "linkedin",
        transport: "direct",
        handle: null,
        displayName: null,
        contentTopic: draftA.topic,
        contentBody: draftA.body,
        status: "ambiguous",
        scheduledFor: null,
        nextRetryAt: null,
        attemptCount: 1,
        remotePostId: null,
        remoteUrl: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2026-11-30T10:00:00Z",
        updatedAt: "2026-11-30T10:00:00Z",
      },
    ]);

    useAppStore.setState({
      store,
      workspace: wsA,
      user: { id: USER_ID, email: "gw@teste.pt", demo: true },
      draft: null,
      audit: null,
      lastSync: null,
    });

    const { result, rerender } = renderHook(() => useEditorialCommandCenter());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.audit).not.toBeNull();
    });

    expect(result.current.weeklyGoal).toBe(VOLUME_TARGET_POSTS_PER_WEEK.high);
    expect(result.current.gateFocus.item?.id).toBe(draftA.id);
    expect(result.current.gateFocus.isGateApproved).toBe(false);
    expect(result.current.actionQueue.some((a) => a.kind === "resolve_ambiguous_target")).toBe(true);
    expect(result.current.actionQueue.some((a) => a.kind === "fix_blocked_gate_draft")).toBe(true);

    // Troca para Workspace B: dados de A não podem vazar para B
    useAppStore.getState().setWorkspace(wsB);
    rerender();

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.workspace?.id).toBe(WS_B);
    });

    expect(result.current.weeklyGoal).toBe(VOLUME_TARGET_POSTS_PER_WEEK.low);
    expect(result.current.displayItems).toHaveLength(0);
    expect(result.current.audit).toBeNull();
    expect(result.current.actionQueue.some((a) => a.kind === "resolve_ambiguous_target")).toBe(false);
  });

  it("respeita limite ilimitado do plano platinum sem devolver 0% e ordena P1 antes de P2/P3", () => {
    const item = makeItem(WS_A);
    const gate = runGate({
      content: item,
      keywordProfile: { priorityKeywords: ["liderança", "operação"] },
      redactionRules: [],
      language: "pt-PT",
      evidence: [],
    });
    const gateFocus = selectGateFocus({
      activeDraft: { item, gate },
      items: [item],
      evaluateGate: () => gate,
    });
    const queue = buildActionQueue({
      persona: "P4",
      weeklyGoal: 2,
      covered7Days: 0,
      gateFocus,
      publishTargets: [],
      dueEntries: [],
      sync: {
        pendingOutbox: 1,
        deadOutboxCount: 0,
        unrecoverableCount: 0,
        lastFailedCount: 0,
        lastError: null,
        status: "pending",
      },
      linkedinUiState: "needs_reconnect",
      channels: [],
      auditScore: 55,
      profile: null,
      credits: { unlimited: true, balance: 0 },
      contacts: [],
      leads: [],
      stories: [],
    });

    expect(queue[0]?.priority).toBe("P1");
    expect(queue.some((a) => a.kind === "refill_credits_or_quota")).toBe(false);
    expect(queue.some((a) => a.kind === "review_concierge_batch")).toBe(true);
  });

  it("suprime coverage-7d-gap quando pausedUntil está ativo no futuro e passa pausedUntil a computeMaturity", async () => {
    const futurePause = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const gateFocus = selectGateFocus({
      activeDraft: null,
      items: [],
      evaluateGate: () => {
        throw new Error("unused");
      },
    });

    const pausedQueue = buildActionQueue({
      persona: "P2",
      weeklyGoal: 2,
      covered7Days: 0,
      gateFocus,
      publishTargets: [],
      dueEntries: [],
      sync: {
        pendingOutbox: 0,
        deadOutboxCount: 0,
        unrecoverableCount: 0,
        lastFailedCount: 0,
        lastError: null,
        status: "ok",
      },
      linkedinUiState: "active",
      channels: [],
      auditScore: 90,
      profile: {
        id: "prof-1",
        workspaceId: WS_A,
        fullName: "Ana",
        headline: "Engenharia",
        summary: "Resumo",
        experience: [],
        skills: ["Arquitetura"],
        languages: ["pt-PT"],
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      credits: { unlimited: true, balance: 0 },
      contacts: [],
      leads: [],
      stories: [],
      pausedUntil: futurePause,
    });
    expect(pausedQueue.some((a) => a.id === "coverage-7d-gap")).toBe(false);

    const wsPaused = makeWorkspace(WS_A, "Pausada");
    wsPaused.voice.pausedUntil = futurePause;
    store.hydrateWorkspace(wsPaused);
    const computeSpy = vi.spyOn(store, "computeMaturity");

    useAppStore.setState({
      store,
      workspace: wsPaused,
      user: { id: USER_ID, email: "p@teste.pt", demo: true },
      draft: null,
      audit: null,
      lastSync: null,
    });

    const { result } = renderHook(() => useEditorialCommandCenter());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(computeSpy).toHaveBeenCalledWith(
      WS_A,
      expect.objectContaining({ pausedUntil: futurePause }),
    );
    expect(result.current.actionQueue.some((a) => a.id === "coverage-7d-gap")).toBe(false);
  });
});
