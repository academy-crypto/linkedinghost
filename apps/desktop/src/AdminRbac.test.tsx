// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import type { Workspace } from "@ghost/domain";
import AdminPage from "./AdminPage";
import App from "./App";
import Sidebar from "./components/Sidebar";
import { useAppStore } from "./lib/appState";
import * as authService from "./lib/authService";
import * as syncService from "./lib/syncService";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const PLATFORM_ADMIN_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const CLIENT_OWNER_ID = "cccccccc-3333-4333-8333-cccccccccccc";
const MEMBER_ID = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Workspace Teste",
  persona: "P2",
  voice: { tone: "direto", audience: "público", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
  aiQuotaMonthlyTokens: 100000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("RBAC Granular — Administração é exclusiva do Platform Admin", () => {
  beforeEach(() => {
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
    localStorage.clear();
    useAppStore.setState({
      workspace: BASE_WORKSPACE,
      user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
      currentUserRole: "owner",
      isPlatformAdmin: true,
      page: "dashboard",
    });
  });

  describe("AdminPage — Guarda isPlatformAdmin", () => {
    it("bloqueia membro comum (isPlatformAdmin=false) com EmptyState", () => {
      useAppStore.setState({
        user: { id: MEMBER_ID, email: "member@teste.com", demo: false },
        currentUserRole: "member",
        isPlatformAdmin: false,
      });

      render(<AdminPage />);
      expect(screen.getByText("Acesso restrito à equipa de operações da plataforma Ghost Profile.")).not.toBeNull();
      expect(screen.queryByText(/Consola de Administração/i)).toBeNull();
    });

    it("bloqueia workspace owner (cliente) que NÃO é platform admin", () => {
      // Cenário chave: um cliente pode ser owner do SEU workspace mas nunca deve
      // aceder à consola da plataforma. isPlatformAdmin=false é o único critério.
      useAppStore.setState({
        user: { id: CLIENT_OWNER_ID, email: "cliente@teste.com", demo: false },
        currentUserRole: "owner",   // owner do workspace mas NÃO platform admin
        isPlatformAdmin: false,
      });

      render(<AdminPage />);
      expect(screen.getByText("Acesso restrito à equipa de operações da plataforma Ghost Profile.")).not.toBeNull();
      expect(screen.queryByText(/Consola de Administração/i)).toBeNull();
    });

    it("bloqueia admin de workspace (isPlatformAdmin=false)", () => {
      useAppStore.setState({
        user: { id: MEMBER_ID, email: "admin@teste.com", demo: false },
        currentUserRole: "admin",
        isPlatformAdmin: false,
      });

      render(<AdminPage />);
      expect(screen.getByText("Acesso restrito à equipa de operações da plataforma Ghost Profile.")).not.toBeNull();
      expect(screen.queryByText(/Consola de Administração/i)).toBeNull();
    });

    it("permite acesso apenas com isPlatformAdmin=true e renderiza o título da consola", async () => {
      useAppStore.setState({
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      const title = await screen.findByText(/Consola de Administração/i);
      expect(title).not.toBeNull();
    });
  });

  describe("Sidebar — Filtro do Menu de Administração", () => {
    it("oculta o item Administração quando isPlatformAdmin=false (membro)", () => {
      useAppStore.setState({
        user: { id: MEMBER_ID, email: "member@teste.com", demo: false },
        currentUserRole: "member",
        isPlatformAdmin: false,
      });

      const { container } = render(
        <Sidebar
          page="dashboard"
          onNavigate={vi.fn()}
          workspace={useAppStore.getState().workspace}
          userEmail="member@teste.com"
          onSignOut={vi.fn()}
        />
      );

      const trigger = container.querySelector("button[aria-haspopup='menu']");
      if (trigger) act(() => { trigger.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

      expect(screen.queryByText("Administração")).toBeNull();
    });

    it("oculta o item Administração quando isPlatformAdmin=false (workspace owner/cliente)", () => {
      // Cenário chave: cliente que é owner do seu workspace NÃO vê Administração.
      useAppStore.setState({
        user: { id: CLIENT_OWNER_ID, email: "cliente@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: false,
      });

      const { container } = render(
        <Sidebar
          page="dashboard"
          onNavigate={vi.fn()}
          workspace={useAppStore.getState().workspace}
          userEmail="cliente@teste.com"
          onSignOut={vi.fn()}
        />
      );

      const trigger = container.querySelector("button[aria-haspopup='menu']");
      if (trigger) act(() => { trigger.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

      expect(screen.queryByText("Administração")).toBeNull();
    });

    it("exibe o item Administração apenas com isPlatformAdmin=true", () => {
      useAppStore.setState({
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      const { container } = render(
        <Sidebar
          page="dashboard"
          onNavigate={vi.fn()}
          workspace={useAppStore.getState().workspace}
          userEmail="luciano@teste.com"
          onSignOut={vi.fn()}
        />
      );

      const trigger = container.querySelector("button[aria-haspopup='menu']");
      if (trigger) act(() => { trigger.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

      expect(screen.getByText("Administração")).not.toBeNull();
    });
  });

  describe("App — Montagem da rota admin (regressão App.tsx:387)", () => {
    // Antes da correção a MONTAGEM do AdminPage estava ancorada em
    // `currentUserRole === "owner"` em vez de `isPlatformAdmin`. Um platform
    // admin cujo papel no workspace corrente fosse member/admin passava a
    // guarda de rota (:93), ao menu (Sidebar) e à guarda interna do AdminPage
    // — mas a página ficava em BRANCO porque o componente nunca chegava a
    // montar. Estes dois testes só passam com a âncora em isPlatformAdmin.
    const renderAppIsolated = () => {
      // Neutraliza os efeitos de montagem (sessão/OAuth/sync) para o teste
      // depender só da store e do render.
      vi.spyOn(authService, "handleOAuthCallback").mockResolvedValue(null);
      vi.spyOn(authService, "restoreSession").mockResolvedValue(null);
      vi.spyOn(authService, "fetchWorkspaceFromCloud").mockResolvedValue(null);
      vi.spyOn(authService, "hydrateFromCloud").mockResolvedValue(undefined as never);
      vi.spyOn(authService, "subscribeAuth").mockReturnValue(() => {});
      vi.spyOn(syncService, "startAutoSync").mockReturnValue(() => {});
      return render(<App />);
    };

    it("renderiza a Consola para platform admin cujo papel no workspace é member", async () => {
      useAppStore.setState({
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "member", // não é owner do workspace corrente
        isPlatformAdmin: true, // mas É platform admin
        page: "admin",
      });

      renderAppIsolated();
      const title = await screen.findByText(/Consola de Administração/i);
      expect(title).not.toBeNull();
    });

    it("renderiza a Consola para platform admin cujo papel no workspace é admin", async () => {
      useAppStore.setState({
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "admin",
        isPlatformAdmin: true,
        page: "admin",
      });

      renderAppIsolated();
      const title = await screen.findByText(/Consola de Administração/i);
      expect(title).not.toBeNull();
    });
  });
});
