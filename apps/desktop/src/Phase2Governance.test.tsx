// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import SettingsPage from "./SettingsPage";
import NotificationBell from "./components/NotificationBell";
import Sidebar from "./components/Sidebar";
import AccountSecurityPanel from "./components/settings/AccountSecurityPanel";
import WorkspaceApiKeysPanel from "./components/settings/WorkspaceApiKeysPanel";
import WorkspacePrivacyPanel from "./components/settings/WorkspacePrivacyPanel";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import * as authService from "./lib/authService";
import { generateDraftWithAI } from "./lib/generateAi";
import {
  listWorkspaceApiKeys,
  resetMultichannelMemoryStore,
  seedMemoryWorkspaceApiKeys,
} from "./lib/multichannelService";
import * as mfaService from "./lib/mfaService";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const WS_2_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Executivo Alpha",
  persona: "P3",
  voice: {
    tone: "direto e sóbrio",
    audience: "CTOs e líderes de produto",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
    timezone: "Europe/Lisbon",
    publishingWindows: [],
  },
  aiQuotaMonthlyTokens: 100000,
  aiQuotaUsedTokens: 1000,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const SECOND_WORKSPACE: Workspace = {
  ...BASE_WORKSPACE,
  id: WS_2_ID,
  name: "Cliente Beta",
  persona: "P4",
};

describe("Fase 2 (P2) — Definições, Governança e Multi-Workspace", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    resetMultichannelMemoryStore();
    vi.unstubAllEnvs();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    store.hydrateWorkspace(SECOND_WORKSPACE);

    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      availableWorkspaces: [
        { workspace: BASE_WORKSPACE, role: "owner", welcomedAt: "2026-01-01T00:00:00Z" },
        { workspace: SECOND_WORKSPACE, role: "admin", welcomedAt: "2026-01-01T00:00:00Z" },
      ],
      user: { id: USER_ID, email: "luciano@empresa.pt", name: "Luciano", demo: true },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "settings",
      linkedInStatus: null,
      linkedInExpiresAt: null,
      settingsTargetTab: null,
      settingsDirty: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("P2-1: Sidebar permite alternar e criar workspaces para agências/ghostwriters", () => {
    const onSwitch = vi.fn();
    const onCreate = vi.fn();

    render(
      <ToastProvider>
        <Sidebar
          page="dashboard"
          onNavigate={vi.fn()}
          workspace={BASE_WORKSPACE}
          availableWorkspaces={useAppStore.getState().availableWorkspaces}
          onSwitchWorkspace={onSwitch}
          onCreateWorkspace={onCreate}
          userEmail="luciano@empresa.pt"
          userName="Luciano"
          onSignOut={vi.fn()}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByTestId("workspace-switcher-trigger"));
    const menu = screen.getByTestId("workspace-switcher-menu");
    expect(within(menu).getByText("Cliente Beta")).toBeTruthy();

    fireEvent.click(within(menu).getByTestId(`workspace-option-${WS_2_ID}`));
    expect(onSwitch).toHaveBeenCalledWith(WS_2_ID);

    fireEvent.click(screen.getByTestId("workspace-switcher-trigger"));
    fireEvent.click(screen.getByRole("button", { name: /Novo workspace/i }));
    fireEvent.change(screen.getByLabelText("Nome do novo workspace"), {
      target: { value: "Cliente Gama" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));
    expect(onCreate).toHaveBeenCalledWith("Cliente Gama", "P2");
  });

  it("P2-2 & P2-7: guarda fuso horário e janelas editoriais, gere Biblioteca de Referência e injeta guias sanitizados na IA", async () => {
    await store.createRedactionRule({
      workspaceId: WS_ID,
      forbiddenTerm: "ClienteConfidencial",
      substituteTerm: "Empresa Parceira",
    });

    render(
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByTestId("open-voice-drawer-btn"));
    fireEvent.click(screen.getByRole("tab", { name: /Cadência & Fuso/i }));

    const tzSelect = (await screen.findByLabelText(
      "Fuso horário do workspace",
    )) as HTMLSelectElement;
    fireEvent.change(tzSelect, { target: { value: "Africa/Luanda" } });
    fireEvent.click(screen.getByRole("button", { name: /Preset B2B/i }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar alterações/i }));

    await waitFor(() => {
      const updated = useAppStore.getState().workspace;
      expect(updated?.voice.timezone).toBe("Africa/Luanda");
      expect(updated?.voice.publishingWindows).toEqual([
        { day: "tue", time: "08:30" },
        { day: "thu", time: "08:30" },
      ]);
    });

    // Adicionar documento à Biblioteca de Referência
    fireEvent.click(screen.getByRole("tab", { name: /Keywords & Referência/i }));
    fireEvent.change(screen.getByLabelText("Título do guia"), {
      target: { value: "Guia ClienteConfidencial 2026" },
    });
    fireEvent.change(screen.getByLabelText("URL de referência"), {
      target: { value: "https://docs.exemplo.pt/guia-marca" },
    });
    fireEvent.change(screen.getByLabelText(/Diretrizes e resumo/i), {
      target: { value: "Linguagem direta sobre arquitetura em ClienteConfidencial." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar documento/i }));

    await waitFor(() => {
      expect(screen.getByText("Guia ClienteConfidencial 2026")).toBeTruthy();
    });

    // Verificar injeção no prompt do AiGateway com sanitização NDA pré-LLM
    let capturedSystemPrompt = "";
    const draftRes = await generateDraftWithAI(
      store,
      useAppStore.getState().workspace!,
      {
        workspaceId: WS_ID,
        topic: "Decisões de arquitetura em escala",
        keywords: ["arquitetura", "decisão"],
        voice: useAppStore.getState().workspace!.voice,
        redactionRules: await store.listRedactionRules(WS_ID),
      },
      () => ({
        model: "mock-1",
        async complete({ system }) {
          capturedSystemPrompt = system;
          return {
            text:
              "Achava que mais camadas resolviam arquitetura e decisão.\n\nNa prática, simplificar limites de domínio cortou falhas recorrentes.\n\nQual regra manténs na tua equipa?",
            inputTokens: 60,
            outputTokens: 60,
          };
        },
      }),
    );

    expect(draftRes.source).toBe("ai");
    expect(capturedSystemPrompt).toContain("Documentos de referência do workspace");
    expect(capturedSystemPrompt).toContain("Empresa Parceira");
    expect(capturedSystemPrompt).not.toContain("ClienteConfidencial");
  });

  it("P2-3: NotificationBell exibe alerta proativo de token LinkedIn a expirar e encaminha para Canais de Publicação", () => {
    const inFiveDays = new Date(Date.now() + 5 * 86_400_000).toISOString();
    useAppStore.setState({
      linkedInStatus: "connected",
      linkedInExpiresAt: inFiveDays,
      page: "dashboard",
    });

    render(
      <ToastProvider>
        <NotificationBell />
      </ToastProvider>,
    );

    const bellBtn = screen.getByRole("button", { name: /Notificações \(1 não lidas\)/i });
    fireEvent.click(bellBtn);

    const alertItem = screen.getByTestId("linkedin-expiry-notification");
    expect(alertItem.textContent).toContain("Ligação LinkedIn expira em");

    fireEvent.click(within(alertItem).getByRole("button"));
    expect(useAppStore.getState().page).toBe("settings");
    expect(useAppStore.getState().settingsTargetTab).toBe("channels");
  });

  it("P2-4: WorkspacePrivacyPanel exporta JSON sanitizado (sem segredos) e exige confirmação exata para apagar", async () => {
    await store.createStory({
      workspaceId: WS_ID,
      title: "História Pública",
      context: "Contexto real",
      fact: "Resultado real",
      categories: ["decision"],
    });

    let exportedBlob: Blob | null = null;
    const urlGlobal = URL as unknown as {
      createObjectURL?: (obj: Blob) => string;
      revokeObjectURL?: (url: string) => void;
    };
    const prevCreate = urlGlobal.createObjectURL;
    const prevRevoke = urlGlobal.revokeObjectURL;
    const createObjectUrlSpy = vi.fn((b: Blob) => {
      exportedBlob = b;
      return "blob:mock-rgpd";
    });
    const revokeSpy = vi.fn();
    urlGlobal.createObjectURL = createObjectUrlSpy;
    urlGlobal.revokeObjectURL = revokeSpy;
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      render(
        <ToastProvider>
          <WorkspacePrivacyPanel
            workspace={BASE_WORKSPACE}
            user={useAppStore.getState().user}
            currentUserRole="owner"
          />
        </ToastProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: /Exportar dados \(JSON\)/i }));

      await waitFor(() => {
        expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      });
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledTimes(1);

      const rawText = await exportedBlob!.text();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      expect(parsed.schemaVersion).toBe("ghost-profile-rgpd-v1");
      expect(rawText).toContain("História Pública");
      expect(rawText).not.toContain("keyHash");
      expect(rawText).not.toContain("accessToken");

      const deleteBtn = screen.getByRole("button", { name: "Eliminar workspace" }) as HTMLButtonElement;
      expect(deleteBtn.disabled).toBe(true);

      fireEvent.change(screen.getByLabelText(/Escreve exatamente/i), {
        target: { value: "Executivo Alpha" },
      });
      expect(deleteBtn.disabled).toBe(false);
    } finally {
      urlGlobal.createObjectURL = prevCreate;
      urlGlobal.revokeObjectURL = prevRevoke;
    }
  });

  it("P2-5: AccountSecurityPanel valida força mínima e atualiza palavra-passe em sessão cloud", async () => {
    vi.spyOn(mfaService, "getMfaStatus").mockResolvedValue({
      mode: "cloud",
      currentLevel: "aal1",
      nextLevel: "aal1",
      verified: false,
      needsEnrollment: true,
      factors: [],
    });
    const updatePwSpy = vi.spyOn(authService, "updateAccountPassword").mockResolvedValue({ ok: true });

    render(
      <ToastProvider>
        <AccountSecurityPanel isDemo={false} userProvider="linkedin" />
      </ToastProvider>,
    );

    expect(await screen.findByText(/Entraste via LinkedIn/i)).toBeTruthy();

    const newPwInput = screen.getByLabelText("Nova palavra-passe");
    const confirmPwInput = screen.getByLabelText("Confirmar palavra-passe");

    fireEvent.change(newPwInput, { target: { value: "curta" } });
    fireEvent.change(confirmPwInput, { target: { value: "curta" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar palavra-passe" }));

    expect(screen.getByRole("alert").textContent).toContain("pelo menos 8 caracteres");
    expect(updatePwSpy).not.toHaveBeenCalled();

    fireEvent.change(newPwInput, { target: { value: "Segredo2026" } });
    fireEvent.change(confirmPwInput, { target: { value: "Segredo2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar palavra-passe" }));

    await waitFor(() => {
      expect(updatePwSpy).toHaveBeenCalledWith("Segredo2026");
      expect(screen.getByText("Palavra-passe atualizada com sucesso.")).toBeTruthy();
    });
  });

  it("P2-6: WorkspaceApiKeysPanel suporta validade configurável, estado Expirada e rotação de chave", async () => {
    seedMemoryWorkspaceApiKeys([
      {
        id: "key-expired-1",
        workspaceId: WS_ID,
        createdBy: USER_ID,
        name: "Automação Antiga",
        prefix: "gp_live_oldold11",
        scopes: ["read"],
        lastUsedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);

    render(
      <ToastProvider>
        <WorkspaceApiKeysPanel
          workspaceId={WS_ID}
          userId={USER_ID}
          currentUserRole="owner"
          isDemo
        />
      </ToastProvider>,
    );

    const oldRow = await screen.findByTestId("api-key-row-key-expired-1");
    expect(within(oldRow).getByText("Expirada")).toBeTruthy();

    // Criar nova chave com validade de 30 dias
    fireEvent.change(screen.getByLabelText("Nome da chave"), {
      target: { value: "Claude Editorial" },
    });
    fireEvent.change(screen.getByLabelText("Validade da chave"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Gerar chave API" }));

    const revealedBox = await screen.findByTestId("revealed-api-key-box");
    const firstKey = revealedBox.querySelector("code")?.textContent ?? "";
    expect(firstKey.startsWith("gp_live_")).toBe(true);

    // Rodar a chave recém-criada
    fireEvent.click(screen.getByRole("button", { name: "Rodar chave Claude Editorial" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, gerar nova chave" }));

    await waitFor(async () => {
      const keys = await listWorkspaceApiKeys(WS_ID);
      const claudeKeys = keys.filter((k) => k.name === "Claude Editorial");
      expect(claudeKeys).toHaveLength(2);
      expect(claudeKeys.filter((k) => k.revokedAt !== null)).toHaveLength(1);
      expect(claudeKeys.filter((k) => k.revokedAt === null && k.expiresAt !== null)).toHaveLength(1);
    });
  });
});
