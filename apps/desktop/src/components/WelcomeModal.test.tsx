// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import WelcomeModal from "./WelcomeModal";
import { useAppStore } from "../lib/appState";
import { MemoryStore } from "../lib/store";

const spyRpc = (s: MemoryStore) =>
  vi.spyOn(s, "rpc").mockResolvedValue({ data: null, error: null });

describe("WelcomeModal", () => {
  let store: MemoryStore;
  let rpcSpy: ReturnType<typeof spyRpc>;

  beforeEach(() => {
    cleanup();
    store = new MemoryStore();
    rpcSpy = spyRpc(store);
    useAppStore.setState({
      store,
      page: "dashboard",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("usa copy PT-PT corrigida (sem 'para revir' nem jargão inglês) e permite navegar entre passos", () => {
    const onClose = vi.fn();
    render(<WelcomeModal workspaceId="ws-1" onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Modo Concierge")).toBeTruthy();
    expect(within(dialog).getByText(/guiões e lotes semanais/i)).toBeTruthy();
    expect(within(dialog).getByText(/menu lateral/i)).toBeTruthy();
    expect(within(dialog).getByText(/O Arquiteto Editorial usa isto/i)).toBeTruthy();
    expect(within(dialog).getByText(/para rever\./i)).toBeTruthy();
    expect(within(dialog).queryByText(/para revir/i)).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: /Continuar/i }));
    expect(within(dialog).getByRole("button", { name: /Abrir Modo Concierge/i })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Abrir Banco de Histórias/i })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Abrir Mesa Editorial/i })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: /Voltar/i }));
    expect(within(dialog).getByRole("button", { name: /Continuar/i })).toBeTruthy();
  });

  it("chama mark_welcomed e navega para concierge ao escolher 'Abrir Modo Concierge'", () => {
    const onClose = vi.fn();
    render(<WelcomeModal workspaceId="ws-42" onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Abrir Modo Concierge/i }));

    expect(rpcSpy).toHaveBeenCalledWith("mark_welcomed", { p_workspace_id: "ws-42" });
    expect(useAppStore.getState().page).toBe("concierge");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("fecha com Escape, marca welcomed, mantém focus trap e restaura foco anterior ao desmontar", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Abrir Boas-vindas";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const onClose = vi.fn();
    const { unmount } = render(<WelcomeModal workspaceId="ws-trap" onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    const closeBtn = within(dialog).getByRole("button", { name: "Fechar" });
    const continueBtn = within(dialog).getByRole("button", { name: /Continuar/i });

    // Shift+Tab no primeiro elemento foca o último (focus trap)
    closeBtn.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(continueBtn);

    // Tab no último elemento volta ao primeiro
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    // Escape fecha e chama mark_welcomed
    fireEvent.keyDown(document, { key: "Escape" });
    expect(rpcSpy).toHaveBeenCalledWith("mark_welcomed", { p_workspace_id: "ws-trap" });
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("exibe nome do workspace e estado do Escudo NDA no passo 1", async () => {
    const wsId = "ws-nda";
    await store.createRedactionRule({ workspaceId: wsId, forbiddenTerm: "Alpha", substituteTerm: "[A]" });
    await store.createRedactionRule({ workspaceId: wsId, forbiddenTerm: "Beta", substituteTerm: "[B]" });
    useAppStore.setState({
      workspace: {
        id: wsId,
        name: "Estúdio Executivo",
        persona: "P3",
        voice: {
          tone: "direto",
          audience: "líderes",
          language: "pt-PT",
          volume: "medium",
          preferredHook: null,
          offLimitsTopics: [],
        },
        aiQuotaMonthlyTokens: 100000,
        aiQuotaUsedTokens: 0,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    });
    render(<WelcomeModal workspaceId={wsId} onClose={vi.fn()} />);
    expect(screen.getByText(/Estúdio Executivo/)).toBeTruthy();
    expect(await screen.findByText(/Escudo NDA ativo \(2 regra\(s\)\)/i)).toBeTruthy();
  });

  it("em modo demonstração não promete central de notificações no passo 2", () => {
    useAppStore.setState({
      user: { id: "demo-1", email: "demo@teste.pt", name: "Demo", demo: true },
    });
    render(<WelcomeModal workspaceId="ws-demo" onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
    expect(screen.queryByText(/central de notificações/i)).toBeNull();
    expect(screen.getByText(/modo demonstração/i)).toBeTruthy();
  });
});
