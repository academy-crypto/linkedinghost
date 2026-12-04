// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import QueuePage from "./QueuePage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import * as multichannelService from "./lib/multichannelService";
import {
  resetMultichannelMemoryStore,
  seedMemoryPublishTargets,
  type PublishTargetRecord,
} from "./lib/multichannelService";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Estúdio Editorial",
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

function makeTarget(overrides: Partial<PublishTargetRecord>): PublishTargetRecord {
  const now = "2026-11-29T10:00:00.000Z";
  return {
    id: crypto.randomUUID(),
    workspaceId: WS_ID,
    contentItemId: "22222222-2222-4222-8222-222222222222",
    calendarEntryId: null,
    connectionId: "33333333-3333-4333-8333-333333333333",
    variantId: null,
    platform: "linkedin",
    transport: "direct",
    handle: "ana-silva",
    displayName: "Ana Silva",
    contentTopic: "Arquitetura de filas resilientes",
    contentBody: "Texto completo do post agendado para validação.",
    status: "scheduled",
    scheduledFor: "2026-12-02T09:30:00.000Z",
    nextRetryAt: null,
    attemptCount: 0,
    remotePostId: null,
    remoteUrl: null,
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function renderQueue() {
  return render(
    <ToastProvider>
      <QueuePage />
    </ToastProvider>,
  );
}

describe("QueuePage", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    resetMultichannelMemoryStore();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: { id: USER_ID, email: "owner@teste.pt", name: "Ana Silva", demo: true },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "queue",
    });

    seedMemoryPublishTargets([
      makeTarget({
        id: "target-scheduled",
        platform: "linkedin",
        status: "scheduled",
        contentTopic: "Post Agendado LinkedIn",
      }),
      makeTarget({
        id: "target-failed",
        platform: "x",
        status: "failed",
        attemptCount: 2,
        errorCode: "rate_limit",
        errorMessage: "429 Too Many Requests",
        contentTopic: "Thread Técnica X",
      }),
      makeTarget({
        id: "target-ambiguous",
        platform: "threads",
        status: "ambiguous",
        attemptCount: 1,
        errorCode: "timeout",
        errorMessage: "Gateway timeout após envio",
        contentTopic: "Nota Threads Ambígua",
      }),
      makeTarget({
        id: "target-published",
        platform: "bluesky",
        status: "published",
        remoteUrl: "https://bsky.app/profile/ana/post/123",
        contentTopic: "Post Publicado Bluesky",
      }),
    ]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("mostra tira de Delivery Insights, filtra por estado e exibe alerta manual para ambíguos", async () => {
    renderQueue();

    const strip = await screen.findByTestId("delivery-insights-strip");
    expect(strip.textContent).toContain("Total");
    expect(strip.textContent).toContain("4");
    expect(strip.textContent).toContain("33%");
    expect(strip.textContent).toContain("rate_limit (1)");

    const ambiguousAlert = screen.getByTestId("ambiguous-alert-target-ambiguous");
    expect(ambiguousAlert.textContent).toContain("Verificação manual necessária");

    fireEvent.click(screen.getByRole("tab", { name: /Falhados/i }));
    expect(screen.getByText("Thread Técnica X")).toBeTruthy();
    expect(screen.queryByText("Post Agendado LinkedIn")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Ambíguos/i }));
    expect(screen.getByText("Nota Threads Ambígua")).toBeTruthy();
    expect(screen.queryByText("Thread Técnica X")).toBeNull();
  });

  it("permite reagendar, tentar novamente, cancelar com confirmação e ver detalhes do post", async () => {
    renderQueue();

    const scheduledCard = await screen.findByTestId("queue-target-target-scheduled");
    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Ver post/i }));
    expect(screen.getByTestId("post-detail-target-scheduled").textContent).toContain(
      "Texto completo do post agendado",
    );

    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Reagendar/i }));
    const dateInput = screen.getByLabelText("Nova data e hora") as HTMLInputElement;
    const futureLocal = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16);
    fireEvent.change(dateInput, { target: { value: futureLocal } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar agendamento" }));

    await waitFor(() => {
      expect(screen.queryByLabelText("Nova data e hora")).toBeNull();
    });

    const failedCard = screen.getByTestId("queue-target-target-failed");
    fireEvent.click(within(failedCard).getByRole("button", { name: /Tentar novamente/i }));
    await waitFor(() => {
      expect(within(failedCard).getByText("Agendado")).toBeTruthy();
    });

    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Cancelar/i }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, cancelar entrega" }));

    await waitFor(() => {
      expect(within(scheduledCard).getByText("Cancelado")).toBeTruthy();
    });
  });

  it("permite confirmar publicação manual de uma entrega ambígua", async () => {
    renderQueue();

    const ambiguousAlert = await screen.findByTestId("ambiguous-alert-target-ambiguous");
    fireEvent.click(within(ambiguousAlert).getByRole("button", { name: /Confirmo que saiu/i }));

    await waitFor(() => {
      expect(screen.queryByTestId("ambiguous-alert-target-ambiguous")).toBeNull();
    });
    const card = screen.getByTestId("queue-target-target-ambiguous");
    expect(within(card).getByText("Publicado")).toBeTruthy();
  });

  it("P1-10: carrega o item no draft antes de navegar para o Compositor Multi-Canal", async () => {
    renderQueue();

    const scheduledCard = await screen.findByTestId("queue-target-target-scheduled");
    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Ver post/i }));
    fireEvent.click(
      within(screen.getByTestId("post-detail-target-scheduled")).getByRole("button", {
        name: /Abrir no Compositor Multi-Canal/i,
      }),
    );

    await waitFor(() => {
      expect(useAppStore.getState().page).toBe("composer");
    });
    const loadedDraft = useAppStore.getState().draft;
    expect(loadedDraft?.item.topic).toBe("Post Agendado LinkedIn");
    expect(loadedDraft?.item.body).toContain("Texto completo do post agendado");
  });

  it("rejeita data passada em handleConfirmReschedule e emite toast.error em falha de rede", async () => {
    renderQueue();

    const scheduledCard = await screen.findByTestId("queue-target-target-scheduled");
    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Reagendar/i }));
    const dateInput = screen.getByLabelText("Nova data e hora") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2020-01-01T09:00" } });

    const rescheduleSpy = vi.spyOn(multichannelService, "reschedulePublishTarget");
    fireEvent.click(screen.getByRole("button", { name: "Guardar agendamento" }));

    expect(rescheduleSpy).not.toHaveBeenCalled();
    expect(
      screen.getAllByRole("alert").some((a) => a.textContent?.includes("no futuro")),
    ).toBe(true);

    // Falha de API emite alerta local e toast.error
    vi.spyOn(multichannelService, "retryPublishTarget").mockRejectedValueOnce(
      new Error("Failed to fetch"),
    );
    const failedCard = screen.getByTestId("queue-target-target-failed");
    fireEvent.click(within(failedCard).getByRole("button", { name: /Tentar novamente/i }));

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.some((a) => a.textContent?.includes("Sem ligação ao servidor"))).toBe(true);
    });
  });

  it("ativa busyTargetId ao abrir no Compositor evitando cliques duplicados", async () => {
    let resolveList!: (items: Awaited<ReturnType<typeof store.listContent>>) => void;
    const listSpy = vi.spyOn(store, "listContent").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );

    renderQueue();

    const scheduledCard = await screen.findByTestId("queue-target-target-scheduled");
    fireEvent.click(within(scheduledCard).getByRole("button", { name: /Ver post/i }));
    const openBtn = within(screen.getByTestId("post-detail-target-scheduled")).getByRole(
      "button",
      { name: /Abrir no Compositor Multi-Canal/i },
    ) as HTMLButtonElement;

    fireEvent.click(openBtn);
    expect(openBtn.disabled).toBe(true);
    fireEvent.click(openBtn);
    expect(listSpy).toHaveBeenCalledTimes(1);

    resolveList([]);
    await waitFor(() => {
      expect(useAppStore.getState().page).toBe("composer");
    });
  });
});
