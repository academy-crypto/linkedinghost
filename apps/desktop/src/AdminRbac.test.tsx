// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Workspace } from "@ghost/domain";
import AdminPage from "./AdminPage";
import App from "./App";
import Sidebar from "./components/Sidebar";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";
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

  // ─────────────────────────────────────────────────────────────────────────
  // PLANO E (Fase 1) — a lista de pedidos do Admin lia apenas a cache em
  // memória, que só conhece o workspace corrente. Um platform admin via
  // "0 de 0" mesmo com a RLS a devolver os pedidos dos seus clientes.
  // ─────────────────────────────────────────────────────────────────────────
  describe("AdminPage — Lista de billing cross-workspace (PLANO E)", () => {
    const CLIENT_WS_ID = "dddddddd-4ddd-4ddd-8ddd-dddddddddddd";

    /** Mock do cliente Supabase com as três tabelas que o AdminPage lê. */
    const mockCloudTables = (tables: {
      billingRequests?: Record<string, unknown>[];
      workspaces?: Record<string, unknown>[];
      members?: Record<string, unknown>[];
    }) => {
      const resolve = (rows: unknown[]) => ({ data: rows, error: null });
      const from = vi.fn((table: string) => {
        if (table === "billing_requests") {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() => Promise.resolve(resolve(tables.billingRequests ?? []))),
            })),
          };
        }
        if (table === "workspaces") {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() => Promise.resolve(resolve(tables.workspaces ?? []))),
            })),
          };
        }
        if (table === "workspace_members") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve(resolve(tables.members ?? []))),
            })),
          };
        }
        return { select: vi.fn(() => Promise.resolve(resolve([]))) };
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ from } as unknown as SupabaseClient);
    };

    it("lista pedidos de TODOS os workspaces e mostra o nome do workspace de cada linha", async () => {
      // Store virgem: a cache em memória NÃO tem os pedidos do cliente. Se a
      // UI os mostrar, é porque veio da cloud (listAllBillingRequests).
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      mockCloudTables({
        billingRequests: [
          {
            id: "req-vanda",
            workspace_id: CLIENT_WS_ID,
            plan: "silver",
            billing_cycle: "monthly",
            payment_method: "unitel_money",
            payment_ref: "GP-VANDA-1",
            amount_kz: 9900,
            status: "pending",
            decided_by: null,
            decided_at: null,
            created_at: "2026-09-10T10:00:00Z",
            updated_at: "2026-09-10T10:00:00Z",
          },
          {
            id: "req-proprio",
            workspace_id: WS_ID,
            plan: "bronze",
            billing_cycle: "monthly",
            payment_method: "transferencia",
            payment_ref: "GP-PROP-1",
            amount_kz: 25000,
            status: "approved",
            decided_by: PLATFORM_ADMIN_ID,
            decided_at: "2026-09-11T10:00:00Z",
            created_at: "2026-09-05T10:00:00Z",
            updated_at: "2026-09-11T10:00:00Z",
          },
        ],
        workspaces: [
          { id: WS_ID, name: "Workspace Teste", persona: "P2", voice: null, profile: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
          { id: CLIENT_WS_ID, name: "Vanda Dos Santos", persona: "P3", voice: null, profile: null, created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z" },
        ],
        members: [
          { workspace_id: WS_ID, user_id: PLATFORM_ADMIN_ID, role: "owner", created_at: "2026-01-01T00:00:00Z" },
        ],
      });

      render(<AdminPage />);

      // O pedido do workspace do cliente aparece (antes: "Nenhum pedido...").
      expect(await screen.findByText("GP-VANDA-1")).not.toBeNull();
      // Com o nome do workspace respetivo, não só o hash do id.
      expect(screen.getByText("Vanda Dos Santos")).not.toBeNull();
      // A contagem reflete os dois workspaces.
      expect(screen.getByText(/A apresentar 2 de 2 pedidos/)).not.toBeNull();
    });

    it("platform admin pode decidir pedidos de outro workspace, mesmo sem ser approver lá", async () => {
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      mockCloudTables({
        billingRequests: [
          {
            id: "req-vanda",
            workspace_id: CLIENT_WS_ID,
            plan: "gold",
            billing_cycle: "annual",
            payment_method: "referencia",
            payment_ref: "GP-VANDA-2",
            amount_kz: 19900,
            status: "pending",
            decided_by: null,
            decided_at: null,
            created_at: "2026-09-12T10:00:00Z",
            updated_at: "2026-09-12T10:00:00Z",
          },
        ],
        workspaces: [
          { id: WS_ID, name: "Workspace Teste", persona: "P2", voice: null, profile: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
          { id: CLIENT_WS_ID, name: "Vanda Dos Santos", persona: "P3", voice: null, profile: null, created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z" },
        ],
        // Membro do workspace do cliente — o platform admin não é approver lá.
        members: [
          { workspace_id: CLIENT_WS_ID, user_id: CLIENT_OWNER_ID, role: "owner", created_at: "2026-02-01T00:00:00Z" },
        ],
      });

      render(<AdminPage />);

      // Sem o canDecide do platform admin, os botões de decisão não
      // apareceriam para um pedido fora de um workspace onde seja approver.
      const approveBtn = await screen.findByRole("button", { name: /Aprovar pedido GP-VANDA-2/i });
      expect(approveBtn).not.toBeNull();
      expect(screen.getByRole("button", { name: /Rejeitar pedido GP-VANDA-2/i })).not.toBeNull();
    });
  });
});
