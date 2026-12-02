// @vitest-environment jsdom
import { cleanup, render, screen, act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Workspace } from "@ghost/domain";
import AdminPage from "./AdminPage";
import App from "./App";
import AdminMfaGate from "./components/AdminMfaGate";
import Sidebar from "./components/Sidebar";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { MemoryStore, type AuditEventItem, type PlatformAdminUser, type PlatformSettings, type SupportRequestItem } from "./lib/store";
import * as authService from "./lib/authService";
import * as mfaService from "./lib/mfaService";
import * as syncService from "./lib/syncService";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const CLIENT_WS_ID = "dddddddd-4ddd-4ddd-8ddd-dddddddddddd";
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

describe("RBAC Granular & Consola de Administração — Platform Admin", () => {
  beforeEach(() => {
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
    localStorage.clear();
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/");
    }
    useAppStore.setState({
      store: new MemoryStore(),
      workspace: BASE_WORKSPACE,
      user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
      currentUserRole: "owner",
      isPlatformAdmin: true,
      page: "dashboard",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
      useAppStore.setState({
        user: { id: CLIENT_OWNER_ID, email: "cliente@teste.com", demo: false },
        currentUserRole: "owner",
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
      const title = await screen.findByRole("heading", { name: /Consola de Administração/i });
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
        />,
      );

      const trigger = container.querySelector("button[aria-haspopup='menu']");
      if (trigger) act(() => { trigger.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

      expect(screen.queryByText("Administração")).toBeNull();
    });

    it("oculta o item Administração quando isPlatformAdmin=false (workspace owner/cliente)", () => {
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
        />,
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
        />,
      );

      const trigger = container.querySelector("button[aria-haspopup='menu']");
      if (trigger) act(() => { trigger.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

      expect(screen.getByText("Administração")).not.toBeNull();
    });
  });

  describe("App — Montagem da rota admin (regressão App.tsx)", () => {
    const renderAppIsolated = () => {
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
        currentUserRole: "member",
        isPlatformAdmin: true,
        page: "admin",
      });

      renderAppIsolated();
      const title = await screen.findByText(/Consola de Administração/i, {}, { timeout: 5000 });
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
      const title = await screen.findByText(/Consola de Administração/i, {}, { timeout: 5000 });
      expect(title).not.toBeNull();
    });
  });

  describe("AdminPage — Faturação cross-workspace & PaymentReviewDrawer", () => {
    const mockCloudTables = (tables: {
      billingRequests?: Record<string, unknown>[];
      workspaces?: Record<string, unknown>[];
      members?: Record<string, unknown>[];
      supportRequests?: Record<string, unknown>[];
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
        if (table === "support_requests") {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() => Promise.resolve(resolve(tables.supportRequests ?? []))),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve(resolve([]))),
            eq: vi.fn(() => Promise.resolve(resolve([]))),
          })),
        };
      });
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "PGRST202", message: "function not found" },
      });
      const auth = {
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: ["password", "totp"] },
            error: null,
          }),
          listFactors: vi.fn().mockResolvedValue({
            data: { all: [{ id: "f-1", factor_type: "totp", status: "verified", friendly_name: "Admin" }] },
            error: null,
          }),
        },
      };
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from,
        rpc,
        auth,
      } as unknown as SupabaseClient);
    };

    it("lista pedidos de TODOS os workspaces e mostra o nome do workspace de cada linha", async () => {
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
            amount_kz: 4900,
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

      expect((await screen.findAllByText("GP-VANDA-1")).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Vanda Dos Santos").length).toBeGreaterThan(0);
      expect(screen.getByText(/A apresentar 2 de 2 pedidos/)).not.toBeNull();
    });

    it("PaymentReviewDrawer: aprova pedido, exige motivo obrigatório na rejeição, rotula Booster-only e alerta divergência de valor", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const updateStatusSpy = vi.spyOn(store, "updateBillingRequestStatus");

      const reqApprove = await store.createBillingRequest({
        workspaceId: WS_ID,
        plan: "silver",
        billingCycle: "monthly",
        paymentMethod: "transferencia",
        paymentRef: "GP-CONF-1",
        amountKz: 9900,
      });

      const reqReject = await store.createBillingRequest({
        workspaceId: WS_ID,
        plan: "free",
        billingCycle: "monthly",
        paymentMethod: "multicaixa_express",
        paymentRef: "GP-BOOST-2",
        amountKz: 3000, // diverge do Pack Mini (4.900 Kz)
        notes: "Booster: Pack Mini (+25.000 tokens, 4.900 Kz)",
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(
        <ToastProvider>
          <AdminPage />
        </ToastProvider>,
      );
      await screen.findByRole("heading", { name: /Consola de Administração/i });

      // Booster-only não aparece como "Plano Gratuito"
      expect(screen.getAllByText(/Recarga Pack Mini/i).length).toBeGreaterThan(0);
      expect(screen.queryByText(/Plano Gratuito/i)).toBeNull();

      // 1. Aprovar pedido abre PaymentReviewDrawer e exige confirmação no drawer
      const approveBtns = await screen.findAllByRole("button", { name: /Aprovar pedido GP-CONF-1/i });
      fireEvent.click(approveBtns[0]!);
      expect(updateStatusSpy).not.toHaveBeenCalled();

      const drawer = await screen.findByRole("dialog");
      expect(drawer.textContent).toContain("Sem comprovativo anexado");

      // Guarda de risco: pedido sem comprovativo exige confirmação explícita antes de aprovar
      const confirmApproveBtn = within(drawer).getByRole("button", { name: /Confirmar aprovação/i }) as HTMLButtonElement;
      expect(confirmApproveBtn.disabled).toBe(true);
      fireEvent.click(within(drawer).getByRole("checkbox"));
      expect(confirmApproveBtn.disabled).toBe(false);

      fireEvent.click(confirmApproveBtn);
      await waitFor(() => {
        expect(updateStatusSpy).toHaveBeenCalledWith(reqApprove.id, "approved", PLATFORM_ADMIN_ID);
      });

      // 2. Rejeitar pedido exige motivo obrigatório e mostra divergência de valor
      const rejectBtns = await screen.findAllByRole("button", { name: /Rejeitar pedido GP-BOOST-2/i });
      fireEvent.click(rejectBtns[0]!);

      const rejectDrawer = await screen.findByRole("dialog");
      expect(rejectDrawer.textContent).toContain("Divergência no valor declarado");

      // Tentar rejeitar sem motivo falha na validação do drawer
      fireEvent.click(within(rejectDrawer).getByRole("button", { name: /Confirmar rejeição/i }));
      expect(await within(rejectDrawer).findByText(/Indica o motivo da rejeição/i)).not.toBeNull();
      expect(updateStatusSpy).toHaveBeenCalledTimes(1);

      // Preencher motivo e confirmar rejeição
      const reasonInput = within(rejectDrawer).getByLabelText(/Motivo da rejeição/i);
      fireEvent.change(reasonInput, { target: { value: "Comprovativo inválido" } });
      fireEvent.click(within(rejectDrawer).getByRole("button", { name: /Confirmar rejeição/i }));

      await waitFor(() => {
        expect(updateStatusSpy).toHaveBeenCalledWith(
          reqReject.id,
          "rejected",
          PLATFORM_ADMIN_ID,
          "Comprovativo inválido",
        );
      });

      // Toast personalizado com operação, workspace e motivo real + exibição na tabela
      expect(await screen.findByText(/Rejeitado: Recarga Pack Mini/i)).not.toBeNull();
      expect(screen.getAllByText(/Motivo: Comprovativo inválido/i).length).toBeGreaterThan(0);
    });

    it("PaymentReviewDrawer não faz auto-fetch <img> em URL externo, pré-visualiza URL assinado, previne duplo clique e navega na fila", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      let resolveFirstApprove: () => void = () => {};
      const updateStatusSpy = vi
        .spyOn(store, "updateBillingRequestStatus")
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveFirstApprove = () => resolve(null);
            }),
        );
      const signedSpy = vi
        .spyOn(store, "getReceiptSignedUrl")
        .mockResolvedValue("https://storage.supabase.local/receipts/signed-ok.png");

      const reqExternal = await store.createBillingRequest({
        workspaceId: WS_ID,
        requestType: "plan",
        plan: "bronze",
        billingCycle: "monthly",
        paymentMethod: "transferencia",
        paymentRef: "GP-EXT-1",
        amountKz: 4900,
        receiptUrl: "https://evil.example/tracker.png",
      });

      const reqStorage = await store.createBillingRequest({
        workspaceId: WS_ID,
        requestType: "plan",
        plan: "silver",
        billingCycle: "monthly",
        paymentMethod: "multicaixa_express",
        paymentRef: "GP-STOR-2",
        amountKz: 9900,
        receiptStoragePath: `${WS_ID}/${reqExternal.id}.png`,
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(
        <ToastProvider>
          <AdminPage />
        </ToastProvider>,
      );

      // Botão "Ver anexo" visível na linha com receiptStoragePath
      const verAnexoBtns = await screen.findAllByRole("button", { name: /Ver anexo GP-STOR-2/i });
      expect(verAnexoBtns.length).toBeGreaterThan(0);

      // Abre o pedido externo -> NÃO renderiza <img> auto-fetch
      const reviewExtBtns = await screen.findAllByRole("button", { name: /Rever pedido GP-EXT-1/i });
      fireEvent.click(reviewExtBtns[0]!);
      let drawer = await screen.findByRole("dialog");
      expect(within(drawer).queryByRole("img")).toBeNull();
      expect(within(drawer).getByText(/Link externo — abre manualmente/i)).not.toBeNull();

      // Navega Anterior/Seguinte na fila até GP-STOR-2 -> renderiza <img> assinado via workspaceId
      fireEvent.click(within(drawer).getByRole("button", { name: /Pedido pendente seguinte/i }));
      await waitFor(() => {
        expect(signedSpy).toHaveBeenCalledWith(reqStorage.receiptStoragePath, WS_ID);
      });
      drawer = await screen.findByRole("dialog");
      const previewImg = await within(drawer).findByRole("img");
      expect(previewImg.getAttribute("src")).toBe(
        "https://storage.supabase.local/receipts/signed-ok.png",
      );

      // Duplo clique rápido em Confirmar aprovação dispara apenas 1 chamada RPC
      const approveConfirm = within(drawer).getByRole("button", { name: /Confirmar aprovação/i });
      fireEvent.click(approveConfirm);
      fireEvent.click(approveConfirm);
      expect(updateStatusSpy).toHaveBeenCalledTimes(1);
      resolveFirstApprove();
    });
  });

  describe("AdminPage — WAI-ARIA Tablist & loadError recovery", () => {
    it("implementa WAI-ARIA tablist com navegação por setas e recupera de loadError sem falsos 0 pedidos", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);
      let shouldFail = true;
      vi.spyOn(store, "listAllBillingRequests").mockImplementation(async () => {
        if (shouldFail) throw new Error("Falha de rede simulada");
        return [];
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);

      // Mostra role="alert" e NÃO mostra "Fila de faturação em dia"
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Não foi possível carregar a consola");
      expect(screen.queryByText(/Fila de faturação em dia/i)).toBeNull();

      // Recuperação via "Tentar novamente"
      shouldFail = false;
      fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/i }));
      await screen.findByRole("tablist");

      const tabs = screen.getAllByRole("tab");
      expect(tabs).toHaveLength(5);
      expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
      expect(tabs[0]!.getAttribute("aria-controls")).toBe("admin-panel-billing");

      // Navegação por teclado (ArrowRight -> End -> Home)
      fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
      expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe("admin-tab-workspaces");

      fireEvent.keyDown(tabs[1]!, { key: "End" });
      expect(tabs[4]!.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe("admin-tab-audit");

      fireEvent.keyDown(tabs[4]!, { key: "Home" });
      expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    });
  });

  describe("AdminPage — Workspaces & Membros, Proteção Último Owner, Convites & Focus Trap", () => {
    it("gere seleção de workspace, proteção de último owner, revogação de convite, quota e focus trap do modal", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const wsPlatinum: Workspace = {
        ...BASE_WORKSPACE,
        id: CLIENT_WS_ID,
        name: "Agência Platinum",
        persona: "P4",
      };
      store.hydrateWorkspace(wsPlatinum);

      vi.spyOn(store, "listWorkspacesOverview").mockResolvedValue([
        {
          id: WS_ID,
          name: "Workspace Teste",
          persona: "P2",
          ownerId: PLATFORM_ADMIN_ID,
          aiQuotaMonthlyTokens: 100000,
          aiQuotaUsedTokens: 12000,
          createdAt: "2026-01-01T00:00:00Z",
          activePlan: "silver",
          memberCount: 2,
          pendingBillingCount: 0,
          creditBalance: 200,
        },
        {
          id: CLIENT_WS_ID,
          name: "Agência Platinum",
          persona: "P4",
          ownerId: CLIENT_OWNER_ID,
          aiQuotaMonthlyTokens: 500000,
          aiQuotaUsedTokens: 50000,
          createdAt: "2026-02-01T00:00:00Z",
          activePlan: "platinum",
          memberCount: 2,
          pendingBillingCount: 1,
          creditBalance: 999999,
        },
      ]);

      vi.spyOn(store, "listWorkspaceMembers").mockImplementation(async (wsId) => {
        if (wsId === CLIENT_WS_ID) {
          return [
            {
              id: "m-owner",
              workspaceId: CLIENT_WS_ID,
              userId: CLIENT_OWNER_ID,
              role: "owner",
              name: "João Silva",
              email: "joao@agencia.ao",
              createdAt: "2026-02-01T10:00:00Z",
            },
            {
              id: "m-member",
              workspaceId: CLIENT_WS_ID,
              userId: MEMBER_ID,
              role: "member",
              name: "Maria Costa",
              email: "maria@agencia.ao",
              createdAt: "2026-02-02T10:00:00Z",
            },
          ];
        }
        return [
          {
            id: "m-self",
            workspaceId: WS_ID,
            userId: PLATFORM_ADMIN_ID,
            role: "owner",
            name: "Luciano Admin",
            email: "luciano@teste.com",
            createdAt: "2026-01-01T10:00:00Z",
          },
        ];
      });

      vi.spyOn(store, "listPendingInvitations").mockImplementation(async (wsId) =>
        wsId === CLIENT_WS_ID
          ? [
              {
                id: "inv-1",
                workspaceId: CLIENT_WS_ID,
                email: "pendente@agencia.ao",
                role: "admin",
                invitedBy: CLIENT_OWNER_ID,
                status: "pending",
                createdAt: "2026-09-10T10:00:00Z",
                updatedAt: "2026-09-10T10:00:00Z",
              },
            ]
          : [],
      );

      const updateRoleSpy = vi.spyOn(store, "updateWorkspaceMemberRole").mockResolvedValue({
        id: "m-member",
        workspaceId: CLIENT_WS_ID,
        userId: MEMBER_ID,
        role: "admin",
        name: "Maria Costa",
        email: "maria@agencia.ao",
        createdAt: "2026-02-02T10:00:00Z",
      });
      const revokeSpy = vi.spyOn(store, "revokeInvitation").mockResolvedValue();
      const inviteSpy = vi.spyOn(store, "inviteMember");
      const adjustQuotaSpy = vi.spyOn(store, "adjustWorkspaceQuota").mockResolvedValue();

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      fireEvent.click(await screen.findByRole("tab", { name: /Workspaces & Membros/i }));

      // Platinum mostra "Ilimitado"
      expect(await screen.findByText(/Créditos: Ilimitado/i)).not.toBeNull();

      // Seleciona Agência Platinum
      fireEvent.click(screen.getByRole("button", { name: /Agência Platinum/i }));
      expect(await screen.findByText("João Silva")).not.toBeNull();
      // Iniciais de "João Silva" -> "JS"
      expect(screen.getByText("JS")).not.toBeNull();
      // Persona real P4 -> "C-level / fundador / marca"
      expect(screen.getAllByText(/C-level \/ fundador \/ marca/i).length).toBeGreaterThan(0);

      // Proteção último owner: tentar despromover João Silva não abre ConfirmDialog nem chama RPC
      const ownerSelect = document.getElementById("role-select-m-owner") as HTMLSelectElement;
      fireEvent.change(ownerSelect, { target: { value: "admin" } });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(updateRoleSpy).not.toHaveBeenCalled();

      // Botão Remover do último owner está desativado
      const removeOwnerBtn = screen.getByRole("button", { name: /Remover João Silva/i }) as HTMLButtonElement;
      expect(removeOwnerBtn.disabled).toBe(true);

      // Qualquer alteração de papel (member -> admin) exige ConfirmDialog
      const memberSelect = document.getElementById("role-select-m-member") as HTMLSelectElement;
      fireEvent.change(memberSelect, { target: { value: "admin" } });
      const roleDialog = await screen.findByRole("dialog");
      expect(roleDialog.textContent).toContain("Confirmar alteração de papel?");
      fireEvent.click(within(roleDialog).getByRole("button", { name: /Confirmar alteração/i }));
      await waitFor(() => {
        expect(updateRoleSpy).toHaveBeenCalledWith(CLIENT_WS_ID, "m-member", "admin", PLATFORM_ADMIN_ID);
      });

      // Convites pendentes + Revogar
      expect(screen.getByText("pendente@agencia.ao")).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Revogar$/i }));
      const revokeDialog = await screen.findByRole("dialog");
      fireEvent.click(within(revokeDialog).getByRole("button", { name: /Revogar convite/i }));
      await waitFor(() => {
        expect(revokeSpy).toHaveBeenCalledWith("inv-1");
      });

      // Ajustar Quota / Créditos
      fireEvent.change(screen.getByLabelText(/Delta de créditos/i), { target: { value: "50" } });
      fireEvent.change(screen.getByLabelText(/Motivo do ajuste/i), { target: { value: "Compensação" } });
      fireEvent.click(screen.getByRole("button", { name: /Aplicar ajuste/i }));
      await waitFor(() => {
        expect(adjustQuotaSpy).toHaveBeenCalledWith(CLIENT_WS_ID, {
          creditDelta: 50,
          reason: "Compensação",
        });
      });

      // InviteMemberModal + Focus Trap
      const inviteTrigger = screen.getByRole("button", { name: /^Convidar Membro$/i });
      inviteTrigger.focus();
      fireEvent.click(inviteTrigger);

      const inviteDialog = await screen.findByRole("dialog");
      const closeBtn = within(inviteDialog).getByRole("button", { name: /Fechar modal/i });
      const cancelBtn = within(inviteDialog).getByRole("button", { name: /^Cancelar$/i });

      // Shift+Tab do primeiro foco circula para o último elemento focável (Cancelar, pois Enviar está disabled)
      closeBtn.focus();
      fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(cancelBtn);

      // Tab do último elemento circula de volta ao primeiro (closeBtn)
      fireEvent.keyDown(document, { key: "Tab" });
      expect(document.activeElement).toBe(closeBtn);

      // Cancela com Escape e restaura foco ao botão que abriu o modal
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(document.activeElement).toBe(inviteTrigger);

      // Reabre e envia convite
      fireEvent.click(inviteTrigger);
      fireEvent.change(screen.getByLabelText(/Email Profissional/i), {
        target: { value: "novo@empresa.pt" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Enviar Convite/i }));
      await waitFor(() => {
        expect(inviteSpy).toHaveBeenCalledWith({
          workspaceId: CLIENT_WS_ID,
          email: "novo@empresa.pt",
          role: "member",
        });
      });
    });
  });

  describe("AdminPage — Abas Suporte & Demos, Configuração do Sistema e Auditoria", () => {
    it("AdminSupportTab: filtra pedidos, exibe indicador SLA 24h úteis, link mailto e atualiza estado com notas", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const supportItems: SupportRequestItem[] = [
        {
          id: "sup-1",
          userId: CLIENT_OWNER_ID,
          email: "executivo@empresa.ao",
          name: "Carlos Mendes",
          type: "demo",
          message: "Gostaria de agendar uma demo para 5 diretores.",
          status: "pending",
          adminNotes: null,
          resolvedBy: null,
          resolvedAt: null,
          createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        },
        {
          id: "sup-2",
          userId: MEMBER_ID,
          email: "suporte@empresa.ao",
          name: "Ana Paula",
          type: "suporte",
          message: "Erro ao anexar PDF.",
          status: "sent",
          adminNotes: "Respondido por email.",
          resolvedBy: PLATFORM_ADMIN_ID,
          resolvedAt: new Date().toISOString(),
          createdAt: "2026-09-01T10:00:00Z",
        },
      ];

      vi.spyOn(store, "listSupportRequests").mockResolvedValue(supportItems);
      const updateSupportSpy = vi.spyOn(store, "updateSupportRequestStatus").mockResolvedValue({
        ...supportItems[0]!,
        status: "sent",
        adminNotes: "Demo marcada para terça",
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      fireEvent.click(await screen.findByRole("tab", { name: /Suporte & Demos/i }));

      expect(await screen.findByText("Carlos Mendes")).not.toBeNull();
      expect(screen.getByText(/Dentro do SLA/i)).not.toBeNull();

      const mailtoLink = screen.getAllByRole("link", { name: /Responder por e-mail/i })[0] as HTMLAnchorElement;
      expect(mailtoLink.getAttribute("href")).toContain("mailto:executivo%40empresa.ao");

      // Filtrar por Demos
      fireEvent.click(screen.getByRole("button", { name: /^Demos$/i }));
      expect(screen.queryByText("Ana Paula")).toBeNull();

      // Guardar notas de triagem de forma autónoma + marcar respondido com resposta ao utilizador
      fireEvent.change(screen.getByLabelText(/Notas internas de triagem/i), {
        target: { value: "Demo marcada para terça" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Marcar respondido/i }));

      await waitFor(() => {
        expect(updateSupportSpy).toHaveBeenCalledWith("sup-1", "sent", "Demo marcada para terça");
      });
    });

    it("AdminSupportTab: guarda notas sem mudar estado, suporta 4 categorias, resposta pública e SLA legado sem resolvedAt", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const privacyTicket: SupportRequestItem = {
        id: "12345678-aaaa-4bbb-8ccc-000000000001",
        userId: CLIENT_OWNER_ID,
        workspaceId: BASE_WORKSPACE.id,
        workspaceName: BASE_WORKSPACE.name,
        email: "dpo@cliente.ao",
        name: "Dra. Ana Mateus",
        type: "privacidade",
        message: "Solicito cópia DPA.",
        status: "pending",
        notified: true,
        adminNotes: null,
        publicReply: null,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      };
      const legacySentTicket: SupportRequestItem = {
        id: "abcdef12-aaaa-4bbb-8ccc-000000000002",
        userId: MEMBER_ID,
        email: "legacy@cliente.ao",
        name: "João Legado",
        type: "faturacao",
        message: "Fatura pendente.",
        status: "sent",
        adminNotes: null,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: "2026-09-01T10:00:00Z",
      };

      vi.spyOn(store, "listSupportRequests").mockResolvedValue([privacyTicket, legacySentTicket]);
      const updateSupportSpy = vi.spyOn(store, "updateSupportRequestStatus").mockResolvedValue({
        ...privacyTicket,
        adminNotes: "Validado pela equipa.",
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      fireEvent.click(await screen.findByRole("tab", { name: /Suporte & Demos/i }));

      expect(await screen.findByText("#12345678")).not.toBeNull();
      expect(screen.getByText(/Sem data de resolução/i)).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /^Privacidade$/i }));
      expect(screen.queryByText("João Legado")).toBeNull();

      const notesBox = screen.getByLabelText(/Notas internas de triagem/i);
      fireEvent.change(notesBox, { target: { value: "Validado pela equipa." } });
      fireEvent.click(screen.getByRole("button", { name: /Guardar notas/i }));

      await waitFor(() => {
        expect(updateSupportSpy).toHaveBeenCalledWith("12345678-aaaa-4bbb-8ccc-000000000001", "pending", "Validado pela equipa.");
      });

      const replyBox = screen.getByLabelText(/Resposta para o utilizador/i);
      fireEvent.change(replyBox, { target: { value: "DPA enviado em anexo." } });
      fireEvent.click(screen.getByRole("button", { name: /Marcar respondido/i }));

      await waitFor(() => {
        expect(updateSupportSpy).toHaveBeenCalledWith(
          "12345678-aaaa-4bbb-8ccc-000000000001",
          "sent",
          "Validado pela equipa.",
          "DPA enviado em anexo.",
        );
      });
    });

    it("AdminSystemConfigTab: gere platform_admins (proteção self/último), platform_settings e scheduler", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const admins: PlatformAdminUser[] = [
        {
          userId: PLATFORM_ADMIN_ID,
          email: "luciano@teste.com",
          fullName: "Luciano",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ];
      const settings: PlatformSettings = {
        defaultMonthlyTokens: 100000,
        enabledPaymentMethods: ["transferencia", "multicaixa_express"],
        annualDiscountPct: 20,
        maintenanceMode: false,
        maintenanceMessage: "",
        publishBatchSize: 10,
        publishMaxAttempts: 5,
        updatedBy: PLATFORM_ADMIN_ID,
        updatedAt: "2026-09-10T10:00:00Z",
      };

      vi.spyOn(store, "listPlatformAdmins").mockResolvedValue(admins);
      const addAdminSpy = vi.spyOn(store, "addPlatformAdmin").mockResolvedValue({
        userId: "99999999-9999-4999-8999-999999999999",
        email: "ops@ghost.ao",
        fullName: "Ops Team",
        createdAt: "2026-09-20T10:00:00Z",
      });
      vi.spyOn(store, "getPlatformSettings").mockResolvedValue(settings);
      const updateSettingsSpy = vi.spyOn(store, "updatePlatformSettings").mockResolvedValue({
        ...settings,
        defaultMonthlyTokens: 150000,
      });

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      fireEvent.click(await screen.findByRole("tab", { name: /Configuração do Sistema/i }));

      expect(await screen.findByText("Luciano")).not.toBeNull();
      // Botão remover do próprio admin desativado
      const selfRemoveBtn = screen.getByRole("button", { name: /Remover administrador luciano@teste\.com/i }) as HTMLButtonElement;
      expect(selfRemoveBtn.disabled).toBe(true);

      // Adicionar novo admin
      fireEvent.change(screen.getByLabelText(/Email do novo administrador/i), {
        target: { value: "ops@ghost.ao" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Adicionar administrador/i }));
      await waitFor(() => {
        expect(addAdminSpy).toHaveBeenCalledWith("ops@ghost.ao");
      });

      // Guardar definições globais
      fireEvent.change(screen.getByLabelText(/Tokens mensais padrão/i), {
        target: { value: "150000" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Guardar configurações/i }));
      await waitFor(() => {
        expect(updateSettingsSpy).toHaveBeenCalledWith(
          expect.objectContaining({ defaultMonthlyTokens: 150000 }),
        );
      });
    });

    it("AdminAuditTab: lista eventos paginados, filtra por ação e carrega mais", async () => {
      const store = new MemoryStore();
      store.hydrateWorkspace(BASE_WORKSPACE);

      const page1: AuditEventItem[] = Array.from({ length: 25 }, (_, i) => ({
        id: `ev-${i + 1}`,
        workspaceId: WS_ID,
        actorUserId: PLATFORM_ADMIN_ID,
        action: i === 0 ? "billing_request.approved" : "member.role_updated",
        entityType: "billing_request",
        entityId: `ent-${i + 1}`,
        payload: { index: i + 1 },
        createdAt: "2026-09-20T12:00:00Z",
      }));
      const page2: AuditEventItem[] = [
        {
          id: "ev-26",
          workspaceId: WS_ID,
          actorUserId: PLATFORM_ADMIN_ID,
          action: "platform_settings.updated",
          entityType: "platform_settings",
          entityId: "singleton",
          payload: { maintenanceMode: false },
          createdAt: "2026-09-19T12:00:00Z",
        },
      ];

      const listAuditSpy = vi
        .spyOn(store, "listAuditEvents")
        .mockImplementation((async (opts?: { offset?: number } | string) => {
          if (typeof opts === "object" && opts?.offset === 25) return page2;
          return page1;
        }) as unknown as typeof store.listAuditEvents);

      useAppStore.setState({
        store,
        workspace: BASE_WORKSPACE,
        user: { id: PLATFORM_ADMIN_ID, email: "luciano@teste.com", demo: false },
        currentUserRole: "owner",
        isPlatformAdmin: true,
      });

      render(<AdminPage />);
      fireEvent.click(await screen.findByRole("tab", { name: /Auditoria/i }));

      expect(await screen.findByText("billing_request.approved")).not.toBeNull();
      const loadMoreBtn = await screen.findByRole("button", { name: /Carregar mais/i });
      fireEvent.click(loadMoreBtn);

      expect(await screen.findByText("platform_settings.updated")).not.toBeNull();
      expect(listAuditSpy).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 25, offset: 25 }),
      );
    });
  });

  describe("AdminMfaGate — Fail-closed 2FA, Copiar chave e Cancelar reconfiguração", () => {
    it("bloqueia acesso em erro de 2FA (fail-closed) e permite tentar novamente", async () => {
      const spy = vi
        .spyOn(mfaService, "getMfaStatus")
        .mockRejectedValueOnce(new Error("Serviço indisponível"))
        .mockResolvedValueOnce({
          mode: "cloud",
          verified: true,
          currentLevel: "aal2",
          nextLevel: "aal2",
          factors: [],
          needsEnrollment: false,
        });

      render(
        <AdminMfaGate>
          <div>Conteúdo Protegido</div>
        </AdminMfaGate>,
      );

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Serviço indisponível");
      expect(screen.queryByText("Conteúdo Protegido")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/i }));
      expect(await screen.findByText("Conteúdo Protegido")).not.toBeNull();
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it("remove jargão aal1/aal2, oferece Copiar chave e Cancelar ao reconfigurar autenticador", async () => {
      vi.spyOn(mfaService, "getMfaStatus").mockResolvedValue({
        mode: "cloud",
        verified: false,
        currentLevel: "aal1",
        nextLevel: "aal2",
        factors: [{ id: "f-existing", friendlyName: "Admin", status: "verified" }],
        needsEnrollment: false,
      });
      vi.spyOn(mfaService, "enrollTotp").mockResolvedValue({
        factorId: "f-new",
        qrCode: "<svg><rect/></svg>",
        secret: "SECRETKEY123",
        uri: "otpauth://totp/Ghost?secret=SECRETKEY123",
      });
      Object.assign(navigator, {
        clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
      });

      render(
        <AdminMfaGate>
          <div>Conteúdo Protegido</div>
        </AdminMfaGate>,
      );

      const heading = await screen.findByRole("heading", { level: 1, name: /Verificação em dois passos \(2FA\)/i });
      expect(heading).not.toBeNull();
      expect(document.body.textContent).not.toMatch(/\baal1\b|\baal2\b/i);

      fireEvent.click(screen.getByRole("button", { name: /Configurar novo autenticador/i }));
      expect(await screen.findByText("SECRETKEY123")).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Copiar chave/i }));
      expect(await screen.findByText("Copiado")).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
      expect(screen.queryByText("SECRETKEY123")).toBeNull();
    });
  });
});
