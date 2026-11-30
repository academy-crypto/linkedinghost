// @vitest-environment jsdom
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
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

  // ─────────────────────────────────────────────────────────────────────────
  // PLANO E (Fases 2, 3 e 4.1) — o seletor de workspace e a edição de membros
  // de outros workspaces não tinham NENHUM teste. Aqui cobrem-se os três
  // comportamentos críticos: trocar de workspace carrega os membros certos;
  // mudar o papel de um membro de outro workspace chega à cloud; um não
  // platform admin nunca chega a ver a consola.
  // ─────────────────────────────────────────────────────────────────────────
  describe("AdminPage — Seletor de workspace e edição de membros (PLANO E, Fases 2 e 3)", () => {
    const CLIENT_WS_ID = "eeeeeeee-4eee-4eee-8eee-eeeeeeeeeeee";
    const CLIENT_OWNER_ID = "cccccccc-3333-4333-8333-cccccccccccc";

    /** Mock da cloud com membros por workspace e rastreio de UPDATEs. */
    const mockCloudWithMembers = (
      membersByWs: Record<string, Record<string, unknown>[]>,
      workspaces: Record<string, unknown>[],
    ) => {
      const eqSelect = vi.fn().mockImplementation((col: string, val: string) => {
        const rows = col === "workspace_id" ? (membersByWs[val] ?? []) : [];
        return Promise.resolve({ data: rows, error: null });
      });
      // Cada UPDATE regista o seu payload e os filtros .eq() aplicados.
      const updateCalls: Array<{ payload: Record<string, unknown>; filters: string[] }> = [];
      const update = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
        const entry = { payload, filters: [] as string[] };
        updateCalls.push(entry);
        const eq2 = vi.fn().mockImplementation((col: string, val: string) => {
          entry.filters.push(`${col}=${val}`);
          return Promise.resolve({ data: [], error: null });
        });
        const eq1 = vi.fn().mockImplementation((col: string, val: string) => {
          entry.filters.push(`${col}=${val}`);
          return { eq: eq2 };
        });
        return { eq: eq1 };
      });
      const from = vi.fn((table: string) => {
        if (table === "workspaces") {
          return { select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: workspaces, error: null })) })) };
        }
        if (table === "workspace_members") {
          return { select: vi.fn(() => ({ eq: eqSelect })), update };
        }
        if (table === "billing_requests") {
          return { select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: [], error: null })) })) };
        }
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) };
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({ from } as unknown as SupabaseClient);
      return { eqSelect, updateCalls };
    };

    const workspaces = () => [
      { id: WS_ID, name: "Workspace Teste", persona: "P2", voice: null, profile: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
      { id: CLIENT_WS_ID, name: "Vanda Dos Santos", persona: "P3", voice: null, profile: null, created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z" },
    ];

    it("trocar de workspace no dropdown carrega os membros do workspace selecionado e atualiza o título do painel", async () => {
      const membersByWs: Record<string, Record<string, unknown>[]> = {
        [WS_ID]: [{ workspace_id: WS_ID, user_id: PLATFORM_ADMIN_ID, role: "owner", created_at: "2026-01-01T00:00:00Z" }],
        [CLIENT_WS_ID]: [
          { workspace_id: CLIENT_WS_ID, user_id: CLIENT_OWNER_ID, role: "owner", created_at: "2026-02-01T00:00:00Z" },
          { workspace_id: CLIENT_WS_ID, user_id: MEMBER_ID, role: "member", created_at: "2026-02-02T00:00:00Z" },
        ],
      };
      const { eqSelect } = mockCloudWithMembers(membersByWs, workspaces());
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      const { container } = render(<AdminPage />);

      // A aba de membros tem de ser ativada antes de o seletor existir.
      fireEvent.click(await screen.findByRole("button", { name: /Membros do Workspace/i }));
      // Pré-selecionado: workspace pessoal (1 utilizador).
      expect(await screen.findByText(/Workspace Teste — 1 utilizador/)).not.toBeNull();
      expect(eqSelect).toHaveBeenCalledWith("workspace_id", WS_ID);

      // Trocar para o workspace do cliente.
      const wsSelect = container.querySelector("select") as HTMLSelectElement;
      fireEvent.change(wsSelect, { target: { value: CLIENT_WS_ID } });

      // A lista passa a ser a do cliente (2 utilizadores), nunca a do
      // workspace pessoal do admin; o título mostra o workspace certo.
      expect(await screen.findByText(/Vanda Dos Santos — 2 utilizadores/)).not.toBeNull();
      expect(eqSelect).toHaveBeenCalledWith("workspace_id", CLIENT_WS_ID);
    });

    it("mudar o papel de um membro de OUTRO workspace chega à cloud (Fase 4.1: persiste, não fica só em memória)", async () => {
      const membersByWs: Record<string, Record<string, unknown>[]> = {
        [WS_ID]: [{ workspace_id: WS_ID, user_id: PLATFORM_ADMIN_ID, role: "owner", created_at: "2026-01-01T00:00:00Z" }],
        [CLIENT_WS_ID]: [
          { workspace_id: CLIENT_WS_ID, user_id: CLIENT_OWNER_ID, role: "owner", created_at: "2026-02-01T00:00:00Z" },
          { workspace_id: CLIENT_WS_ID, user_id: MEMBER_ID, role: "member", created_at: "2026-02-02T00:00:00Z" },
        ],
      };
      const { updateCalls } = mockCloudWithMembers(membersByWs, workspaces());
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      const { container } = render(<AdminPage />);
      fireEvent.click(await screen.findByRole("button", { name: /Membros do Workspace/i }));
      const wsSelect = container.querySelector("select") as HTMLSelectElement;
      fireEvent.change(wsSelect, { target: { value: CLIENT_WS_ID } });
      await screen.findByText(/Vanda Dos Santos — 2 utilizadores/);

      // Nenhum membro do cliente é o próprio admin → o select de papel está
      // ativo (isOwner vale true por isPlatformAdmin).
      const roleSelect = container.querySelector('select[id^="role-select-"]') as HTMLSelectElement;
      expect(roleSelect).not.toBeNull();
      expect(roleSelect.disabled).toBe(false);
      fireEvent.change(roleSelect, { target: { value: "admin" } });

      await waitFor(() => {
        expect(updateCalls).toHaveLength(1);
      });
      expect(updateCalls[0]!.payload).toEqual({ role: "admin" });
      expect(updateCalls[0]!.filters).toContain(`workspace_id=${CLIENT_WS_ID}`);
    });

    it("utilizador que NÃO é platform admin não vê a consola nem controlos de papel (isolamento mantido)", async () => {
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: CLIENT_OWNER_ID, email: "cliente@teste.com", demo: false },
        currentUserRole: "owner", // owner do SEU workspace, mas não platform admin
        isPlatformAdmin: false,
      });

      render(<AdminPage />);

      expect(await screen.findByText("Acesso restrito à equipa de operações da plataforma Ghost Profile.")).not.toBeNull();
      expect(screen.queryByText(/Consola de Administração/i)).toBeNull();
      // Sem aba de membros, sem dropdown de workspace, sem selects de papel.
      expect(screen.queryByRole("button", { name: /Membros do Workspace/i })).toBeNull();
    });

    it("a opção 'Workspace pessoal' (vazia) volta a carregar os membros do próprio admin (4.4)", async () => {
      const membersByWs: Record<string, Record<string, unknown>[]> = {
        [WS_ID]: [{ workspace_id: WS_ID, user_id: PLATFORM_ADMIN_ID, role: "owner", created_at: "2026-01-01T00:00:00Z" }],
        [CLIENT_WS_ID]: [
          { workspace_id: CLIENT_WS_ID, user_id: CLIENT_OWNER_ID, role: "owner", created_at: "2026-02-01T00:00:00Z" },
          { workspace_id: CLIENT_WS_ID, user_id: MEMBER_ID, role: "member", created_at: "2026-02-02T00:00:00Z" },
        ],
      };
      const { eqSelect } = mockCloudWithMembers(membersByWs, workspaces());
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      const { container } = render(<AdminPage />);
      fireEvent.click(await screen.findByRole("button", { name: /Membros do Workspace/i }));
      await screen.findByText(/Workspace Teste — 1 utilizador/);

      const wsSelect = container.querySelector("select") as HTMLSelectElement;
      // Para o cliente e volta ao workspace pessoal pela opção vazia.
      fireEvent.change(wsSelect, { target: { value: CLIENT_WS_ID } });
      await screen.findByText(/Vanda Dos Santos — 2 utilizadores/);
      // Após o re-render (loading true→false), o select é desmontado e
      // remontado: o nó `wsSelect` original fica detached e fireEvent nele não
      // dispara o onChange do React. Re-obter o nó fresco.
      const wsSelect2 = container.querySelector("select") as HTMLSelectElement;
      fireEvent.change(wsSelect2, { target: { value: "" } });

      expect(await screen.findByText(/Workspace Teste — 1 utilizador/)).not.toBeNull();
      expect(eqSelect).toHaveBeenCalledWith("workspace_id", WS_ID);
    });

    it("exige ConfirmDialog antes de promover membro para owner", async () => {
      const membersByWs: Record<string, Record<string, unknown>[]> = {
        [WS_ID]: [{ workspace_id: WS_ID, user_id: PLATFORM_ADMIN_ID, role: "owner", created_at: "2026-01-01T00:00:00Z" }],
        [CLIENT_WS_ID]: [
          { workspace_id: CLIENT_WS_ID, user_id: MEMBER_ID, role: "member", created_at: "2026-02-02T00:00:00Z" },
        ],
      };
      const { updateCalls } = mockCloudWithMembers(membersByWs, workspaces());
      useAppStore.setState({
        store: new MemoryStore(),
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      const { container } = render(<AdminPage />);
      fireEvent.click(await screen.findByRole("button", { name: /Membros do Workspace/i }));
      const wsSelect = container.querySelector("select") as HTMLSelectElement;
      fireEvent.change(wsSelect, { target: { value: CLIENT_WS_ID } });
      await screen.findByText(/Vanda Dos Santos — 1 utilizador/);

      const roleSelect = container.querySelector('select[id^="role-select-"]') as HTMLSelectElement;
      fireEvent.change(roleSelect, { target: { value: "owner" } });

      // Ainda NÃO chamou update antes de confirmar no diálogo
      expect(updateCalls).toHaveLength(0);
      const dialog = await screen.findByRole("dialog");
      expect(dialog.textContent).toContain("Promover membro para Owner?");

      fireEvent.click(screen.getByRole("button", { name: /Confirmar promoção/i }));
      await waitFor(() => {
        expect(updateCalls).toHaveLength(1);
      });
      expect(updateCalls[0]!.payload).toEqual({ role: "owner" });
    });

    it("remove badge SOC2 enganoso, exige ConfirmDialog em faturação e liga + Convidar Membro a store.inviteMember", async () => {
      const store = new MemoryStore();
      const inviteSpy = vi.spyOn(store, "inviteMember");
      const updateStatusSpy = vi.spyOn(store, "updateBillingRequestStatus");
      store.hydrateWorkspace(BASE_WORKSPACE);
      const req = await store.createBillingRequest({
        workspaceId: WS_ID,
        plan: "silver",
        billingCycle: "monthly",
        paymentMethod: "transferencia",
        paymentRef: "GP-CONF-1",
        amountKz: 19900,
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);

      await screen.findByText(/Consola de Administração/i);
      expect(screen.queryByText(/Conformidade SOC2 Type II/i)).toBeNull();

      // 1. Aprovar pedido exige ConfirmDialog
      const approveBtn = await screen.findByRole("button", { name: /Aprovar pedido GP-CONF-1/i });
      fireEvent.click(approveBtn);
      expect(updateStatusSpy).not.toHaveBeenCalled();

      const confirmBtn = await screen.findByRole("button", { name: /Confirmar aprovação/i });
      fireEvent.click(confirmBtn);
      await waitFor(() => {
        expect(updateStatusSpy).toHaveBeenCalledWith(req.id, "approved", PLATFORM_ADMIN_ID);
      });

      // 2. + Convidar Membro chama store.inviteMember
      fireEvent.click(screen.getByRole("button", { name: /\+ Convidar Membro/i }));
      const emailInput = screen.getByLabelText(/Email Profissional/i);
      fireEvent.change(emailInput, { target: { value: "novo@empresa.pt" } });
      fireEvent.click(screen.getByRole("button", { name: /Enviar Convite/i }));

      await waitFor(() => {
        expect(inviteSpy).toHaveBeenCalledWith({
          workspaceId: WS_ID,
          email: "novo@empresa.pt",
          role: "member",
        });
      });
    });
  });
});
