import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building,
  ChevronRight,
  ClipboardList,
  LifeBuoy,
  RefreshCw,
  Settings,
  Terminal,
  Users,
} from "lucide-react";
import { formatKz, type BillingRequest, type PaymentStatus } from "@ghost/domain";
import { useAppStore } from "./lib/appState";
import { getSupabaseClient } from "./lib/authService";
import { mensagemDeErro } from "./lib/copy";
import type { AdminWorkspaceOverview, SupportRequestItem } from "./lib/store";
import { EmptyState, LoadingState } from "./components/ui";
import { useToast } from "./components/ToastProvider";
import AdminMfaGate from "./components/AdminMfaGate";
import Icon from "./components/Icon";
import AdminBillingTab from "./components/admin/AdminBillingTab";
import AdminWorkspacesTab from "./components/admin/AdminWorkspacesTab";
import AdminSupportTab from "./components/admin/AdminSupportTab";
import AdminSystemConfigTab from "./components/admin/AdminSystemConfigTab";
import AdminAuditTab from "./components/admin/AdminAuditTab";
import {
  ADMIN_TABS,
  describeBillingPlan,
  formatTimePt,
  type AdminTabId,
  type BillingActionState,
  type SchedulerHeartbeatRow,
} from "./components/admin/adminTypes";

const HEARTBEAT_STALE_MS = 15 * 60 * 1000;

const VALID_TABS = new Set<AdminTabId>(ADMIN_TABS.map((t) => t.id));

function readInitialQueryParams(): { tab: AdminTabId; workspace: string | null } {
  if (typeof window === "undefined") {
    return { tab: "billing", workspace: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawTab = params.get("tab") as AdminTabId | null;
    const rawWs = params.get("workspace");
    return {
      tab: rawTab && VALID_TABS.has(rawTab) ? rawTab : "billing",
      workspace: rawWs && rawWs.trim() ? rawWs.trim() : null,
    };
  } catch {
    return { tab: "billing", workspace: null };
  }
}

function syncQueryParams(tab: AdminTabId, workspaceId: string | null) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    if (workspaceId) {
      url.searchParams.set("workspace", workspaceId);
    } else {
      url.searchParams.delete("workspace");
    }
    const nextSearch = url.searchParams.toString();
    const nextRelative = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`;
    window.history.replaceState(window.history.state, "", nextRelative);
  } catch {
    // Ambientes sem History API completa
  }
}

const TAB_ICONS: Record<AdminTabId, typeof ClipboardList> = {
  billing: ClipboardList,
  workspaces: Users,
  support: LifeBuoy,
  system: Settings,
  audit: Terminal,
};

/**
 * Consola de Administração & Governança
 * Superfície Operate — Editorial Instrument (docs/DESIGN.md)
 */
export default function AdminPage() {
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);

  // Defesa em profundidade: apenas utilizadores em `platform_admins` acedem à consola.
  if (!isPlatformAdmin) {
    return (
      <div className="pt-8">
        <EmptyState message="Acesso restrito à equipa de operações da plataforma Ghost Profile." />
      </div>
    );
  }

  return (
    <AdminMfaGate>
      <AdminConsoleContent />
    </AdminMfaGate>
  );
}

function AdminConsoleContent() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const userId = useAppStore((s) => s.user?.id);
  const toast = useToast();

  const initialQuery = useRef(readInitialQueryParams());
  const [activeTab, setActiveTab] = useState<AdminTabId>(initialQuery.current.tab);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    initialQuery.current.workspace,
  );

  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [workspacesOverview, setWorkspacesOverview] = useState<AdminWorkspaceOverview[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequestItem[]>([]);
  const [heartbeat, setHeartbeat] = useState<SchedulerHeartbeatRow | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Billing filters & per-action loading state
  const [billingStatusFilter, setBillingStatusFilter] = useState<"all" | PaymentStatus>("all");
  const [billingWorkspaceFilter, setBillingWorkspaceFilter] = useState("");
  const [billingAction, setBillingAction] = useState<BillingActionState>(null);

  // WAI-ARIA tab refs & mobile overflow indicator
  const tabRefs = useRef<Record<AdminTabId, HTMLButtonElement | null>>({
    billing: null,
    workspaces: null,
    support: null,
    system: null,
    audit: null,
  });
  const tablistRef = useRef<HTMLDivElement>(null);
  const [showTabOverflowHint, setShowTabOverflowHint] = useState(false);

  const currentUserId = userId ?? "user-owner-default";

  // Sync tab & selected workspace to URL query params safely
  useEffect(() => {
    syncQueryParams(activeTab, selectedWorkspaceId);
  }, [activeTab, selectedWorkspaceId]);

  // Monitor horizontal overflow of the tablist on mobile
  useEffect(() => {
    const el = tablistRef.current;
    if (!el) return;
    const checkOverflow = () => {
      setShowTabOverflowHint(el.scrollWidth > el.clientWidth + 4 && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    checkOverflow();
    el.addEventListener("scroll", checkOverflow, { passive: true });
    window.addEventListener("resize", checkOverflow);
    return () => {
      el.removeEventListener("scroll", checkOverflow);
      window.removeEventListener("resize", checkOverflow);
    };
  }, [loading]);

  const loadConsoleData = useCallback(
    async (isBackgroundRefresh = false) => {
      if (isBackgroundRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const [reqs, overviews, supports] = await Promise.all([
          store.listAllBillingRequests(),
          store.listWorkspacesOverview(),
          store.listSupportRequests(),
        ]);

        let latestHeartbeat: SchedulerHeartbeatRow | null = null;
        const client = getSupabaseClient();
        if (client && typeof client.from === "function") {
          try {
            const { data: hbRows, error: hbErr } = await client
              .from("scheduler_heartbeats")
              .select("worker_id, last_ok_at, overdue_count, stuck_count, updated_at");
            if (!hbErr && Array.isArray(hbRows) && hbRows.length > 0) {
              const sorted = [...(hbRows as SchedulerHeartbeatRow[])].sort((a, b) =>
                String(b.last_ok_at).localeCompare(String(a.last_ok_at)),
              );
              latestHeartbeat = sorted[0] ?? null;
            }
          } catch {
            latestHeartbeat = null;
          }
        }

        setRequests(reqs);
        setWorkspacesOverview(overviews);
        setSupportRequests(supports);
        setHeartbeat(latestHeartbeat);

        // Ensure selectedWorkspaceId defaults cleanly if unset
        setSelectedWorkspaceId((prev) => {
          if (prev && overviews.some((w) => w.id === prev)) return prev;
          if (ws?.id && overviews.some((w) => w.id === ws.id)) return ws.id;
          return overviews[0]?.id ?? ws?.id ?? prev ?? null;
        });
      } catch (err) {
        const message = mensagemDeErro(
          err,
          "Erro ao carregar dados da consola administrativa.",
        );
        setLoadError(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [store, ws?.id],
  );

  useEffect(() => {
    void loadConsoleData(false);
  }, [loadConsoleData]);

  const refreshWorkspacesOnly = useCallback(async () => {
    try {
      const overviews = await store.listWorkspacesOverview();
      setWorkspacesOverview(overviews);
    } catch {
      // Silencioso em refresh parcial
    }
  }, [store]);

  const inFlightBillingRef = useRef<Set<string>>(new Set());

  const handleApproveBilling = async (request: BillingRequest) => {
    if (inFlightBillingRef.current.has(request.id)) return;
    inFlightBillingRef.current.add(request.id);
    setBillingAction({ id: request.id, action: "approve" });
    const planInfo = describeBillingPlan(request);
    const wsName = workspaceNames[request.workspaceId] ?? "workspace selecionado";
    const cycleSuffix = planInfo.cycleLabel ? ` (${planInfo.cycleLabel})` : "";
    try {
      const updated = await store.updateBillingRequestStatus(
        request.id,
        "approved",
        currentUserId,
      );
      setRequests((prev) =>
        prev.map((r) =>
          r.id === request.id
            ? updated ?? {
                ...r,
                status: "approved",
                decidedBy: currentUserId,
                decidedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      toast.success(
        `Aprovado: ${planInfo.title}${cycleSuffix} para ${wsName} (${formatKz(request.amountKz)} · Ref. ${request.paymentRef}).`,
      );
      void refreshWorkspacesOnly();
    } catch (e) {
      toast.error(
        mensagemDeErro(
          e,
          `Não foi possível aprovar ${planInfo.title} (Ref. ${request.paymentRef}). Tenta novamente.`,
        ),
      );
    } finally {
      inFlightBillingRef.current.delete(request.id);
      setBillingAction(null);
    }
  };

  const handleRejectBilling = async (request: BillingRequest, reason: string) => {
    if (inFlightBillingRef.current.has(request.id)) return;
    inFlightBillingRef.current.add(request.id);
    setBillingAction({ id: request.id, action: "reject" });
    const planInfo = describeBillingPlan(request);
    const wsName = workspaceNames[request.workspaceId] ?? "workspace selecionado";
    try {
      const updated = await store.updateBillingRequestStatus(
        request.id,
        "rejected",
        currentUserId,
        reason,
      );
      setRequests((prev) =>
        prev.map((r) =>
          r.id === request.id
            ? updated ?? {
                ...r,
                status: "rejected",
                rejectionReason: reason,
                decidedBy: currentUserId,
                decidedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      toast.success(
        `Rejeitado: ${planInfo.title} de ${wsName} (Ref. ${request.paymentRef}) — Motivo: ${reason}`,
      );
      void refreshWorkspacesOnly();
    } catch (e) {
      toast.error(
        mensagemDeErro(
          e,
          `Não foi possível rejeitar ${planInfo.title} (Ref. ${request.paymentRef}). Tenta novamente.`,
        ),
      );
    } finally {
      inFlightBillingRef.current.delete(request.id);
      setBillingAction(null);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % ADMIN_TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = ADMIN_TABS.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const targetTab = ADMIN_TABS[nextIndex]!;
      setActiveTab(targetTab.id);
      tabRefs.current[targetTab.id]?.focus();
    }
  };

  const workspaceNames: Record<string, string> = {};
  for (const w of workspacesOverview) {
    workspaceNames[w.id] = w.name;
  }
  if (ws && !workspaceNames[ws.id]) {
    workspaceNames[ws.id] = ws.name;
  }

  const pendingBillingCount = requests.filter((r) => r.status === "pending").length;
  const pendingSupportCount = supportRequests.filter((s) => s.status === "pending").length;

  const heartbeatIsStale = heartbeat
    ? Date.now() - new Date(heartbeat.last_ok_at).getTime() > HEARTBEAT_STALE_MS
    : false;
  const heartbeatHasIssues = heartbeat
    ? heartbeat.overdue_count > 0 || heartbeat.stuck_count > 0 || heartbeatIsStale
    : false;

  if (loading) {
    return (
      <div className="py-8">
        <LoadingState message="A carregar consola de administração..." />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="py-8 max-w-xl mx-auto">
        <section
          role="alert"
          className="bg-surface-container border border-error/30 rounded-md p-6 space-y-4"
        >
          <div className="flex items-start gap-3">
            <Icon icon={AlertTriangle} size={20} className="text-error shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h1 className="font-sans text-lg font-semibold text-on-surface">
                Não foi possível carregar a consola de administração
              </h1>
              <p className="text-sm text-on-surface-variant leading-relaxed">{loadError}</p>
            </div>
          </div>
          <div className="pt-3 border-t border-outline-variant flex justify-end">
            <button
              type="button"
              onClick={() => void loadConsoleData(false)}
              className="inline-flex items-center gap-2 px-4 h-9 rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-[13px] font-medium transition-colors"
            >
              <Icon icon={RefreshCw} size={14} />
              <span>Tentar novamente</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Global Header */}
      <header className="border-b border-outline-variant pb-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-sans text-2xl font-semibold text-on-surface tracking-tight">
            Consola de Administração &amp; Governança
          </h1>
          <p className="mt-1.5 text-sm text-on-surface-variant max-w-2xl leading-relaxed">
            Faturação, gestão de workspaces e membros, triagem de suporte, definições globais e auditoria.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("system")}
            title={
              heartbeat
                ? `Worker ${heartbeat.worker_id} · Abrir configuração do sistema`
                : "Abrir estado do scheduler em Configuração do Sistema"
            }
            className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-sm border text-xs font-mono tabular-nums transition-colors ${
              !heartbeat
                ? "bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface"
                : heartbeatHasIssues
                  ? "bg-warning/10 border-warning/30 text-warning hover:bg-warning/15"
                  : "bg-success/10 border-success/30 text-success hover:bg-success/15"
            }`}
          >
            <Icon icon={Activity} size={14} />
            <span>
              {!heartbeat
                ? "Scheduler: sem telemetria"
                : heartbeat.stuck_count > 0 || heartbeat.overdue_count > 0
                  ? `Scheduler: ${heartbeat.overdue_count} atrasados · ${heartbeat.stuck_count} bloqueados`
                  : heartbeatIsStale
                    ? "Scheduler: sinal desatualizado"
                    : `Scheduler ativo · ${formatTimePt(heartbeat.last_ok_at)}`}
            </span>
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadConsoleData(true)}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-50"
          >
            <Icon icon={RefreshCw} size={14} className={refreshing ? "animate-spin" : undefined} />
            <span>{refreshing ? "A atualizar..." : "Atualizar"}</span>
          </button>
        </div>
      </header>

      {/* 3 Compact Clickable KPI Cards */}
      <section
        aria-label="Indicadores operacionais"
        className="rounded-md bg-surface-container border border-outline-variant grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-outline-variant overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setActiveTab("workspaces")}
          className="p-4 text-left hover:bg-surface-container-low/70 transition-colors flex items-center justify-between gap-4"
        >
          <div>
            <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
              Workspaces Ativos
            </span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-on-surface">
              {workspacesOverview.length}
            </p>
            <span className="text-xs text-on-surface-variant">
              Ver planos, quotas e membros
            </span>
          </div>
          <Icon icon={Building} size={18} className="text-primary shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            setBillingStatusFilter("pending");
            setActiveTab("billing");
          }}
          className="p-4 text-left hover:bg-surface-container-low/70 transition-colors flex items-center justify-between gap-4"
        >
          <div>
            <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
              Pagamentos Pendentes
            </span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-on-surface">
              {pendingBillingCount}
            </p>
            <span
              className={`text-xs ${
                pendingBillingCount > 0 ? "text-warning font-medium" : "text-on-surface-variant"
              }`}
            >
              {pendingBillingCount > 0
                ? "Requer validação de comprovativo"
                : "Fila de faturação em dia"}
            </span>
          </div>
          <Icon
            icon={ClipboardList}
            size={18}
            className={pendingBillingCount > 0 ? "text-warning shrink-0" : "text-primary shrink-0"}
          />
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("support")}
          className="p-4 text-left hover:bg-surface-container-low/70 transition-colors flex items-center justify-between gap-4"
        >
          <div>
            <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
              Suporte &amp; Demos Pendentes
            </span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-on-surface">
              {pendingSupportCount}
            </p>
            <span
              className={`text-xs ${
                pendingSupportCount > 0 ? "text-warning font-medium" : "text-on-surface-variant"
              }`}
            >
              {pendingSupportCount > 0
                ? "A aguardar resposta (SLA 24h úteis)"
                : "Sem pedidos pendentes"}
            </span>
          </div>
          <Icon
            icon={LifeBuoy}
            size={18}
            className={pendingSupportCount > 0 ? "text-warning shrink-0" : "text-primary shrink-0"}
          />
        </button>
      </section>

      {/* WAI-ARIA Tablist + Mobile Horizontal Overflow Indicator */}
      <div className="relative border-b border-outline-variant flex items-center">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Secções de administração"
          className="flex items-center gap-1 overflow-x-auto flex-1"
        >
          {ADMIN_TABS.map((tab, index) => {
            const isSelected = activeTab === tab.id;
            const TabIcon = TAB_ICONS[tab.id];
            const badgeCount =
              tab.id === "billing"
                ? pendingBillingCount
                : tab.id === "support"
                  ? pendingSupportCount
                  : 0;

            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`admin-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`admin-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                  isSelected
                    ? "border-primary text-primary"
                    : "border-transparent text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <Icon icon={TabIcon} size={15} />
                <span>{tab.label}</span>
                {badgeCount > 0 && (
                  <span className="ml-0.5 rounded-xs bg-primary/10 px-1.5 py-0.5 text-xs font-mono tabular-nums text-primary font-semibold">
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {showTabOverflowHint && (
          <div
            aria-hidden="true"
            className="md:hidden shrink-0 pl-2 pr-1 py-2 border-l border-outline-variant bg-surface text-on-surface-variant flex items-center"
          >
            <Icon icon={ChevronRight} size={15} />
          </div>
        )}
      </div>

      {/* WAI-ARIA Tabpanels */}
      <div
        role="tabpanel"
        id={`admin-panel-${activeTab}`}
        aria-labelledby={`admin-tab-${activeTab}`}
      >
        {activeTab === "billing" && (
          <AdminBillingTab
            requests={requests}
            workspaceNames={workspaceNames}
            statusFilter={billingStatusFilter}
            onStatusFilterChange={setBillingStatusFilter}
            workspaceFilter={billingWorkspaceFilter}
            onWorkspaceFilterChange={setBillingWorkspaceFilter}
            onSelectWorkspaceDrillDown={(wsId) => {
              setSelectedWorkspaceId(wsId);
              setActiveTab("workspaces");
            }}
            store={store}
            activeAction={billingAction}
            onApprove={handleApproveBilling}
            onReject={handleRejectBilling}
          />
        )}

        {activeTab === "workspaces" && (
          <AdminWorkspacesTab
            workspaces={workspacesOverview}
            fallbackWorkspace={ws}
            selectedWorkspaceId={selectedWorkspaceId}
            onSelectWorkspace={(wsId) => setSelectedWorkspaceId(wsId)}
            onRefreshWorkspaces={refreshWorkspacesOnly}
            store={store}
            currentUserId={currentUserId}
          />
        )}

        {activeTab === "support" && (
          <AdminSupportTab
            requests={supportRequests}
            store={store}
            onRequestsChange={setSupportRequests}
          />
        )}

        {activeTab === "system" && (
          <AdminSystemConfigTab
            store={store}
            currentUserId={currentUserId}
            heartbeat={heartbeat}
            heartbeatStaleMs={HEARTBEAT_STALE_MS}
          />
        )}

        {activeTab === "audit" && (
          <AdminAuditTab
            store={store}
            workspaces={workspacesOverview}
            workspaceNames={workspaceNames}
          />
        )}
      </div>
    </div>
  );
}
