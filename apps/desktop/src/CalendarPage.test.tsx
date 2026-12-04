// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ContentItem, Workspace } from "@ghost/domain";
import CalendarPage from "./CalendarPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";
import { buildLocalWeekDays, formatWeekKeyLocal, weekKeyFromDateStr } from "./lib/dates";
import * as publishService from "./lib/publishService";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Conta Editorial",
  persona: "P2",
  voice: {
    tone: "direto e sóbrio",
    audience: "líderes técnicos",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
  },
  aiQuotaMonthlyTokens: 100000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("CalendarPage — RF-05 e bloqueio de publicação", () => {
  let store: MemoryStore;

  beforeEach(async () => {
    localStorage.clear();
    useBackgroundTasksStore.getState().resetAll();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    await store.updateKeywordProfile(WS_ID, {
      priorityKeywords: ["engenharia", "arquitetura"],
      differentiationKeywords: ["autonomia"],
      isActive: true,
    });
    await store.createStory({
      workspaceId: WS_ID,
      title: "Migração de arquitetura sem paragem",
      context: "Equipa precisava de atualizar o motor sem downtime.",
      fact: "Aplicámos engenharia progressiva com rollback automático.",
      categories: ["decision"],
    });

    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "calendar",
      draft: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("handleGenerateTopic grava conteúdo e entrada com status 'draft' (RF-05) e abre o rascunho para revisão", async () => {
    const updateStatusSpy = vi.spyOn(store, "updateContentStatus");
    const upsertCalSpy = vi.spyOn(store, "upsertCalendarEntry");

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    const generateBtn = await screen.findByRole("button", { name: /Agendar próximo tema/i });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(upsertCalSpy).toHaveBeenCalled();
    });

    // Nunca auto-aprova nem marca "scheduled" sem revisão humana
    expect(updateStatusSpy).not.toHaveBeenCalled();

    const [createdEntry] = upsertCalSpy.mock.calls[0]!;
    expect(createdEntry.status).toBe("draft");

    const contents = await store.listContent(WS_ID);
    expect(contents).toHaveLength(1);
    expect(contents[0]!.status).toBe("draft");

    // Abre o PostDrawer com o rascunho para revisão
    expect(await screen.findByText("Detalhes do post")).toBeTruthy();
  });

  it("bloqueia PublishDialog para draft sem gate aprovado", async () => {
    const slotDate = new Date();
    slotDate.setHours(9, 30, 0, 0);
    const unvalidatedItem: ContentItem = {
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      type: "post",
      status: "draft",
      topic: "Rascunho sem gate",
      body: "Texto ainda por validar no gate editorial.",
      hashtags: [],
      keywordsUsed: [],
      storyBankItemId: null,
      source: "user_written",
      aiRunId: null,
      lastGateResultId: null,
      scheduledFor: slotDate.toISOString(),
      publishedAt: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    await store.saveDraft({
      item: unvalidatedItem,
      gateResult: {
        id: crypto.randomUUID(),
        contentItemId: unvalidatedItem.id,
        status: "failed",
        checks: [],
        failedReasons: ["Critérios por cumprir"],
        gateVersion: "0.4.0",
        createdAt: "2026-01-01T00:00:00Z",
      },
      correctionIterations: 0,
    });
    await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      scheduledFor: slotDate.toISOString(),
      weekKey: formatWeekKeyLocal(slotDate),
      topic: unvalidatedItem.topic,
      status: "draft",
      contentItemId: unvalidatedItem.id,
      publishedAt: null,
      publishError: null,
    });

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    // Muda para vista Semana (onde a semana atual é carregada) e Lista ou abre o cartão
    fireEvent.click(await screen.findByRole("button", { name: "Semana" }));
    const card = await screen.findByText("Rascunho sem gate");
    fireEvent.click(card);

    const publishBtn = (await screen.findByRole("button", { name: /Publicar agora/i })) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(true);
    fireEvent.click(publishBtn);
    expect(screen.queryByRole("dialog", { name: "Confirmar publicação" })).toBeNull();
  });

  it("passa onGoToSettings ao PublishDialog para navegar às definições em erro de ligação", async () => {
    const slotDate = new Date();
    slotDate.setHours(9, 30, 0, 0);
    const approvedId = crypto.randomUUID();
    await store.saveDraft({
      item: {
        id: approvedId,
        workspaceId: WS_ID,
        type: "post",
        status: "draft",
        topic: "Post validado",
        body: "Post aprovado pelo gate para testar ligação a definições.",
        hashtags: [],
        keywordsUsed: ["engenharia"],
        storyBankItemId: null,
        source: "user_written",
        aiRunId: null,
        lastGateResultId: null,
        scheduledFor: slotDate.toISOString(),
        publishedAt: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      gateResult: {
        id: crypto.randomUUID(),
        contentItemId: approvedId,
        status: "approved",
        checks: [],
        failedReasons: [],
        gateVersion: "0.4.0",
        createdAt: "2026-01-01T00:00:00Z",
      },
      correctionIterations: 0,
    });
    await store.updateContentStatus(approvedId, "approved");
    await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      scheduledFor: slotDate.toISOString(),
      weekKey: formatWeekKeyLocal(slotDate),
      topic: "Post validado",
      status: "scheduled",
      contentItemId: approvedId,
      publishedAt: null,
      publishError: null,
    });

    vi.spyOn(publishService, "publishToLinkedIn").mockResolvedValue({
      success: false,
      error: "Token expirado",
      failureKind: "reauth",
    });

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Semana" }));
    fireEvent.click(await screen.findByText("Post validado"));
    fireEvent.click(await screen.findByRole("button", { name: /Publicar agora/i }));

    await screen.findByRole("dialog", { name: "Confirmar publicação" });
    fireEvent.click(screen.getByLabelText(/Confirmo que quero publicar/i));
    fireEvent.click(screen.getByRole("button", { name: /Publicar no LinkedIn/i }));

    const settingsBtn = await screen.findByRole("button", { name: "Ir a Definições" });
    act(() => {
      fireEvent.click(settingsBtn);
    });
    expect(useAppStore.getState().page).toBe("settings");
  });

  it("ao clicar 'Editar conteúdo' no drawer popula draft no appState antes de navegar para architect", async () => {
    const slotDate = new Date();
    slotDate.setHours(9, 30, 0, 0);
    const contentId = crypto.randomUUID();
    const item: ContentItem = {
      id: contentId,
      workspaceId: WS_ID,
      type: "post",
      status: "draft",
      topic: "Post para editar no Arquiteto",
      body: "Corpo do post a abrir diretamente no editor.",
      hashtags: [],
      keywordsUsed: ["engenharia"],
      storyBankItemId: null,
      source: "user_written",
      aiRunId: null,
      lastGateResultId: null,
      scheduledFor: slotDate.toISOString(),
      publishedAt: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    await store.saveDraft({
      item,
      gateResult: {
        id: crypto.randomUUID(),
        contentItemId: contentId,
        status: "approved",
        checks: [],
        failedReasons: [],
        gateVersion: "0.4.0",
        createdAt: "2026-01-01T00:00:00Z",
      },
      correctionIterations: 0,
    });
    await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      scheduledFor: slotDate.toISOString(),
      weekKey: formatWeekKeyLocal(slotDate),
      topic: item.topic,
      status: "draft",
      contentItemId: contentId,
      publishedAt: null,
      publishError: null,
    });

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Semana" }));
    fireEvent.click(await screen.findByText("Post para editar no Arquiteto"));
    fireEvent.click(await screen.findByRole("button", { name: /Editar conteúdo/i }));

    expect(useAppStore.getState().draft?.item.id).toBe(contentId);
    expect(useAppStore.getState().page).toBe("architect");
  });

  it("buildLocalWeekDays e weekKeyFromDateStr mantêm Segunda..Domingo e última semana consistentes sem desfasamento UTC", () => {
    // 2026-09-30 (quarta) pertence à última semana de setembro (segunda = 2026-09-28)
    const wed = new Date(2026, 8, 30, 0, 15, 0);
    const days = buildLocalWeekDays(wed);
    expect(days.map((d) => d.dateStr)).toEqual([
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
    ]);
    expect(weekKeyFromDateStr("2026-09-28")).toBe("2026-09-28");
    expect(formatWeekKeyLocal(new Date(2026, 8, 28, 0, 0, 0))).toBe("2026-09-28");
  });

  it("executa handleGenerateTopic via backgroundTasksStore.runAiTask e regista toast.error em falha de retry", async () => {
    const runAiSpy = vi.spyOn(useBackgroundTasksStore.getState(), "runAiTask");
    const slotDate = new Date();
    slotDate.setHours(9, 30, 0, 0);
    const failedEntryId = crypto.randomUUID();
    await store.upsertCalendarEntry({
      id: failedEntryId,
      workspaceId: WS_ID,
      scheduledFor: slotDate.toISOString(),
      weekKey: formatWeekKeyLocal(slotDate),
      topic: "Entrada falhada",
      status: "scheduled",
      contentItemId: null,
      publishedAt: null,
      publishError: "Timeout do LinkedIn",
    });

    vi.spyOn(store, "reopenCalendarEntry").mockRejectedValueOnce(new Error("Failed to fetch"));

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    const generateBtn = await screen.findByRole("button", { name: /Agendar próximo tema/i });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(runAiSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WS_ID,
          kind: "calendar_topic",
          targetPage: "calendar",
        }),
      );
    });

    // Abre entrada falhada e testa toast.error em handleRetry
    fireEvent.click(await screen.findByRole("button", { name: "Semana" }));
    fireEvent.click(await screen.findByText("Entrada falhada"));
    const retryBtn = await screen.findByRole("button", { name: /Não saiu, tentar de novo/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.some((a) => a.textContent?.includes("Sem ligação ao servidor"))).toBe(true);
    });
  });

  it("PostDrawer mobile tem role=dialog, aria-modal=true, fecha com Escape e repõe foco", async () => {
    const slotDate = new Date();
    slotDate.setHours(9, 30, 0, 0);
    await store.upsertCalendarEntry({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      scheduledFor: slotDate.toISOString(),
      weekKey: formatWeekKeyLocal(slotDate),
      topic: "Post mobile drawer",
      status: "draft",
      contentItemId: null,
      publishedAt: null,
      publishError: null,
    });

    render(
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Semana" }));
    const cardBtn = (await screen.findByText("Post mobile drawer")).closest("button")!;
    cardBtn.focus();
    fireEvent.click(cardBtn);

    const drawer = await screen.findByRole("dialog", { name: "Detalhes do post" });
    expect(drawer.getAttribute("aria-modal")).toBe("true");

    const closeBtn = screen.getByRole("button", { name: "Fechar painel de detalhes" });
    await waitFor(() => {
      expect(document.activeElement).toBe(closeBtn);
    });

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Detalhes do post" })).toBeNull();
    });
    expect(document.activeElement).toBe(cardBtn);
  });
});
