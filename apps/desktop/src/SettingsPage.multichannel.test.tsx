// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import SettingsPage from "./SettingsPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { resetMultichannelMemoryStore } from "./lib/multichannelService";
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

function renderSettings() {
  return render(
    <ToastProvider>
      <SettingsPage />
    </ToastProvider>,
  );
}

describe("SettingsPage — Multi-Canal & Workspace API Keys", () => {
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
      page: "settings",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("liga e desliga um canal multi-canal com confirmação explícita", async () => {
    renderSettings();

    const xRow = await screen.findByTestId("channel-row-x");
    expect(within(xRow).getByText("Desligado")).toBeTruthy();

    fireEvent.click(within(xRow).getByRole("button", { name: /Ligar X/i }));

    const transportSelect = screen.getByLabelText("Modo de transporte") as HTMLSelectElement;
    fireEvent.change(transportSelect, { target: { value: "direct" } });
    fireEvent.change(screen.getByLabelText("Handle / identificador"), {
      target: { value: "@ana_exec" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar ligação" }));

    await waitFor(() => {
      expect(within(xRow).getByText("Ligado")).toBeTruthy();
      expect(within(xRow).getByText("@ana_exec")).toBeTruthy();
      expect(within(xRow).getByText("API Direta")).toBeTruthy();
    });

    fireEvent.click(within(xRow).getByRole("button", { name: /Desligar X/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Desligar X");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, desligar" }));

    await waitFor(() => {
      expect(within(xRow).getByText("Desligado")).toBeTruthy();
    });
  });

  it("restringe visualmente a gestão de chaves API quando o papel é member", async () => {
    useAppStore.setState({ currentUserRole: "member" });
    renderSettings();

    const restricted = await screen.findByTestId("api-keys-role-restricted");
    expect(restricted.textContent).toContain("proprietários e administradores");
    expect(screen.queryByLabelText("Nome da chave")).toBeNull();
  });

  it("cria chave API com aviso RF-05, exibe rawKey uma vez, atualiza JSON MCP e revoga com confirmação", async () => {
    renderSettings();

    const nameInput = await screen.findByLabelText("Nome da chave");
    fireEvent.change(nameInput, { target: { value: "Claude Desktop" } });

    const publishScopeCheckbox = screen.getByRole("checkbox", { name: /publish:approved/i });
    fireEvent.click(publishScopeCheckbox);

    const rf05Warning = screen.getByTestId("rf05-publish-approved-warning");
    expect(rf05Warning.textContent).toContain("RF-05");

    fireEvent.click(screen.getByRole("button", { name: /Gerar chave API/i }));

    const revealedBox = await screen.findByTestId("revealed-api-key-box");
    expect(revealedBox.textContent).toMatch(/gp_live_[0-9a-f]{32}/);

    const mcpPre = screen.getByTestId("mcp-config-json");
    expect(mcpPre.textContent).toContain("/mcp");
    expect(mcpPre.textContent).toContain("gp_live_");

    fireEvent.click(screen.getByRole("button", { name: "Já guardei" }));
    expect(screen.queryByTestId("revealed-api-key-box")).toBeNull();

    const revokeBtn = await screen.findByRole("button", { name: /Revogar chave Claude Desktop/i });
    fireEvent.click(revokeBtn);

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, revogar" }));

    await waitFor(() => {
      expect(screen.getByText("Revogada")).toBeTruthy();
    });
  });
});
