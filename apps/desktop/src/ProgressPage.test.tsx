// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MaturitySnapshot, Workspace } from "@ghost/domain";
import ProgressPage from "./ProgressPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import * as aiBridge from "./lib/aiBridge";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Conta Executiva",
  persona: "P2",
  voice: {
    tone: "direto e sóbrio",
    audience: "Líderes técnicos",
    language: "pt-PT",
    volume: "low",
    preferredHook: null,
    offLimitsTopics: [],
  },
  aiQuotaMonthlyTokens: 100000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("ProgressPage — P0 persistência F5, CTAs, copy e a11y", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: {
        id: USER_ID,
        email: "exec@teste.pt",
        name: "Luciano Amós",
        demo: false,
        accessToken: "jwt-real",
      },
      page: "progress",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("restaura SSI e auto-nomeação pós-F5 a partir de hydrateMaturitySnapshots e persiste alterações <30d", async () => {
    const snap: MaturitySnapshot = {
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      level: "foundation",
      checks: [],
      maturityVersion: "0.2.0",
      selfReportedSSI: 76,
      selfNominationSubmitted: true,
      computedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.hydrateMaturitySnapshots([snap]);

    render(
      <ToastProvider>
        <ProgressPage />
      </ToastProvider>,
    );

    const ssiInput = (await screen.findByLabelText(/SSI do LinkedIn/i)) as HTMLInputElement;
    expect(ssiInput.value).toBe("76");
    const checkbox = screen.getByLabelText(/Formulário de auto-nomeação submetido/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    // Altera SSI no mesmo nível (<30d) e recalcula — deve gravar novo snapshot persistido
    const beforeCount = (await store.listMaturitySnapshots(WS_ID)).length;
    fireEvent.change(ssiInput, { target: { value: "84" } });
    fireEvent.click(screen.getByRole("button", { name: /Recalcular Maturidade/i }));

    await waitFor(async () => {
      const snaps = await store.listMaturitySnapshots(WS_ID);
      expect(snaps.length).toBe(beforeCount + 1);
      expect(snaps[0]?.selfReportedSSI).toBe(84);
    });
  });

  it("não mostra aviso de demonstração para conta real sem OAuth e deriva meta semanal do volume", async () => {
    render(
      <ToastProvider>
        <ProgressPage />
      </ToastProvider>,
    );

    expect(
      await screen.findByText(/maturidade calculada pela atividade no Ghost Profile/i),
    ).toBeTruthy();
    expect(screen.queryByText(/estás a ver dados de demonstração/i)).toBeNull();
    expect(screen.getByText(/1 publicação\/semana/i)).toBeTruthy();
  });

  it("navega corretamente em CTAs de /dashboard e mantém ctaHref ao gerar recomendações por IA", async () => {
    vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
      status: "ok",
      text: "audit_completeness_70| Atualiza a tua auditoria executiva agora.",
      runId: "run-1",
      model: "gemini-2.5-flash",
      promptVersion: "v1",
    });

    render(
      <ToastProvider>
        <ProgressPage />
      </ToastProvider>,
    );

    const aiBtn = await screen.findByRole("button", { name: /Gerar Recomendações por IA/i });
    fireEvent.click(aiBtn);

    const dashCta = await screen.findByRole("button", { name: /Rever no Centro de Ações/i });
    fireEvent.click(dashCta);
    expect(useAppStore.getState().page).toBe("dashboard");
  });

  it("usa role='progressbar' nos 5 pilares e não usa role='status' nos itens da checklist colapsável", async () => {
    render(
      <ToastProvider>
        <ProgressPage />
      </ToastProvider>,
    );

    const toggleBtn = await screen.findByRole("button", { name: /Ver checklist completa/i });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

    const progressBars = screen.getAllByRole("progressbar");
    expect(progressBars.length).toBeGreaterThanOrEqual(7); // jornada + cadência + 5 pilares

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    const checklistItems = screen.getAllByText(/Conta e perfil configurados|Auditoria de perfil/i);
    expect(checklistItems.length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("status")).toHaveLength(0);
  });

  it("persiste Modo Pausa em workspace.voice.pausedUntil e celebra patamar >= M2", async () => {
    const now = new Date().toISOString();
    const snap: MaturitySnapshot = {
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      level: "solid_profile",
      checks: [],
      maturityVersion: "0.3.0",
      selfReportedSSI: 72,
      selfNominationSubmitted: false,
      computedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    store.hydrateMaturitySnapshots([snap]);
    store.hydrateProfileAudits([
      {
        id: crypto.randomUUID(),
        workspaceId: WS_ID,
        profileId: crypto.randomUUID(),
        status: "completed",
        completenessScore: 85,
        strengths: ["Headline clara"],
        weaknesses: [],
        opportunities: [],
        recommendations: [],
        aiRunId: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    render(
      <ToastProvider>
        <ProgressPage />
      </ToastProvider>,
    );

    expect(await screen.findByTestId("milestone-celebration-maturity:solid_profile")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => {
      expect(useAppStore.getState().workspace?.voice.pausedUntil).toBeTruthy();
    });
    expect(await screen.findByText(/Modo Pausa ativo até/i)).toBeTruthy();
  });
});
