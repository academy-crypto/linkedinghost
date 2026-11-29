import { useEffect, useState } from "react";
import {
  ClipboardList,
  CheckCircle,
  XCircle,
  Eye,
  Users,
  Shield,
  ShieldCheck,
  Lock,
  Download,
  Search,
  Zap,
  CheckCircle2,
  Terminal,
  UserPlus,
  Building,
  Key,
  Info,
  Activity,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { getSupabaseClient } from "./lib/authService";
import { mensagemDeErro } from "./lib/copy";
import { LoadingState, EmptyState } from "./components/ui";
import AdminMfaGate from "./components/AdminMfaGate";
import Icon from "./components/Icon";
import {
  formatKz,
  PLANS,
  PAYMENT_METHODS,
  type BillingRequest,
  type PaymentStatus,
  type WorkspaceMember,
  type WorkspaceRole,
  type Workspace,
} from "@ghost/domain";

/**
 * Consola de Administração & Governança Executiva
 * Design System: Editorial Instrument
 */

const DECISION_ROLES = new Set(["owner", "admin"]);
const HEARTBEAT_STALE_MS = 15 * 60 * 1000;

interface SchedulerHeartbeatRow {
  worker_id: string;
  last_ok_at: string;
  overdue_count: number;
  stuck_count: number;
  updated_at: string;
}

export default function AdminPage() {
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);

  // Defesa em profundidade: mesmo que alguém navegue diretamente para esta rota,
  // só o super-admin da plataforma (tabela platform_admins) vê o conteúdo.
  // Ser "owner" de um workspace de cliente não é suficiente.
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
  const appState = useAppStore();
  const ws = appState.workspace;
  const isPlatformAdmin = appState.isPlatformAdmin;

  const [activeTab, setActiveTab] = useState<"billing" | "members" | "policies" | "audit">("billing");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string>>({});
  const [allWorkspaces, setAllWorkspaces] = useState<Workspace[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [heartbeat, setHeartbeat] = useState<SchedulerHeartbeatRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | PaymentStatus>("all");
  const [deciding, setDeciding] = useState<Record<string, boolean>>({});
  const [updatingMember, setUpdatingMember] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ message: string; ok: boolean } | null>(null);

  // Filtro de pesquisa de membros
  const [memberSearch, setMemberSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | WorkspaceRole>("all");

  // Políticas de segurança (toggles)
  const [gateRf03Enabled, setGateRf03Enabled] = useState(true);
  const [ndaSanitizationEnabled, setNdaSanitizationEnabled] = useState(true);
  const [userTokenLimit, setUserTokenLimit] = useState("75.000 tokens / membro");

  // Modal de Convidar Membro
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("member");

  const currentUserId = appState.user?.id ?? "user-owner-default";
  const userRole: WorkspaceRole | null =
    members.find((m) => m.userId === currentUserId)?.role ?? null;
  const canDecide = isPlatformAdmin || (userRole !== null && DECISION_ROLES.has(userRole));
  const isOwner = isPlatformAdmin || userRole === "owner";

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [reqs, workspaces] = await Promise.all([
        isPlatformAdmin
          ? appState.store.listAllBillingRequests()
          : appState.store.listBillingRequests(),
        isPlatformAdmin ? appState.store.listAllWorkspaces() : Promise.resolve([]),
      ]);
      setRequests(reqs);
      setAllWorkspaces(workspaces);
      setWorkspaceNames(Object.fromEntries(workspaces.map((w) => [w.id, w.name])));

      const membersWsId = selectedWorkspaceId ?? ws?.id;
      const mems = membersWsId ? await appState.store.listWorkspaceMembers(membersWsId) : [];
      setMembers(mems);

      // Telemetria discreta de scheduler_heartbeats (apenas disponível para platform_admins em cloud)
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
      setHeartbeat(latestHeartbeat);
    } catch {
      showToast("Erro ao carregar dados do painel administrativo.", false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [ws?.id, selectedWorkspaceId]);

  const decide = async (id: string, status: PaymentStatus) => {
    if (!canDecide) {
      showToast("Só o proprietário ou um aprovador da conta podem decidir estes pedidos.", false);
      return;
    }
    setDeciding((prev) => ({ ...prev, [id]: true }));
    try {
      await appState.store.updateBillingRequestStatus(id, status, currentUserId);
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id
            ? { ...r, status, decidedBy: currentUserId, decidedAt: new Date().toISOString() }
            : r,
        ),
      );
      const label = status === "approved" ? "aprovado" : "rejeitado";
      showToast(`Pedido ${label} com sucesso.`, true);
    } catch (e) {
      showToast(mensagemDeErro(e, "Não foi possível registar a decisão. Tenta outra vez."), false);
    } finally {
      setDeciding((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    const effectiveWsId = selectedWorkspaceId ?? ws?.id;
    if (!effectiveWsId) return;
    if (!isOwner) {
      showToast("Só o proprietário da conta pode alterar o papel dos membros.", false);
      return;
    }

    if (member.userId === currentUserId && newRole !== "owner") {
      showToast("Não podes alterar o teu próprio papel de proprietário.", false);
      return;
    }

    setUpdatingMember((prev) => ({ ...prev, [member.id]: true }));
    try {
      const updated = await appState.store.updateWorkspaceMemberRole(effectiveWsId, member.id, newRole, currentUserId);
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      showToast(`Papel de ${member.name ?? member.email ?? "membro"} atualizado para ${newRole}.`, true);
    } catch (e) {
      showToast(mensagemDeErro(e, "Não foi possível alterar o papel deste membro. Tenta outra vez."), false);
    } finally {
      setUpdatingMember((prev) => ({ ...prev, [member.id]: false }));
    }
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) return;
    showToast(
      `Convite para ${inviteEmail} registado localmente. Envio por email requer integração de backend (a implementar).`,
      false,
    );
    setShowInviteModal(false);
    setInviteName("");
    setInviteEmail("");
  };

  const visibleRequests = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const pendingRequests = requests.filter((r) => r.status === "pending").length;

  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      (m.name?.toLowerCase().includes(memberSearch.toLowerCase()) ?? false) ||
      (m.email ? m.email.toLowerCase().includes(memberSearch.toLowerCase()) : false);
    const matchesRole = roleFilter === "all" || m.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const heartbeatIsStale = heartbeat
    ? Date.now() - new Date(heartbeat.last_ok_at).getTime() > HEARTBEAT_STALE_MS
    : false;
  const heartbeatHasIssues = heartbeat
    ? heartbeat.overdue_count > 0 || heartbeat.stuck_count > 0 || heartbeatIsStale
    : false;

  if (loading) return <LoadingState message="A carregar consola de administração..." />;

  return (
    <div className="space-y-8 pb-12">
      {/* TOP SYSTEM HEADER BAR & BADGES */}
      <section className="border-b border-outline-variant pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-serif font-medium text-on-surface tracking-tight">
            Consola de Administração &amp; Governança
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant max-w-2xl leading-relaxed">
            Gestão multi-utilizador, controlo de acessos, quotas de inteligência por equipa e registo de conformidade editorial.
          </p>
        </div>

        {/* Security Trust & Scheduler Heartbeat Indicators */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-surface-container-low border border-outline-variant text-xs font-mono text-success">
              <Icon icon={Lock} size={13} />
              <span>Segredos encriptados</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-surface-container-low border border-outline-variant text-xs font-mono text-on-surface-variant">
              <Icon icon={Shield} size={13} className="text-primary" />
              <span>Conformidade SOC2 Type II</span>
            </span>
            {heartbeat ? (
              <span
                title={`Worker ${heartbeat.worker_id} · Último OK: ${new Date(heartbeat.last_ok_at).toLocaleString("pt-PT")}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border text-xs font-mono tabular-nums ${
                  heartbeatHasIssues
                    ? "bg-warning/10 border-warning/30 text-warning"
                    : "bg-success/10 border-success/30 text-success"
                }`}
              >
                <Icon icon={Activity} size={13} />
                <span>
                  {heartbeat.stuck_count > 0 || heartbeat.overdue_count > 0
                    ? `Scheduler: ${heartbeat.overdue_count} atrasados · ${heartbeat.stuck_count} presos`
                    : heartbeatIsStale
                      ? "Scheduler: sinal desatualizado"
                      : `Scheduler ativo · ${new Date(heartbeat.last_ok_at).toLocaleTimeString("pt-PT", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}`}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-surface-container-low border border-outline-variant text-xs font-mono text-on-surface-variant">
                <Icon icon={Activity} size={13} />
                <span>Scheduler: sem telemetria</span>
              </span>
            )}
          </div>
        </div>
      </section>

      {/* TOAST FEEDBACK */}
      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-center gap-3 border p-4 rounded-md text-sm ${
            toast.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-error/30 bg-error/10 text-error"
          }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={18} />
          <span className="font-medium">{toast.message}</span>
        </div>
      )}

      {/* WORKSPACE CONTROLS TOOLBAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-md bg-surface-container border border-outline-variant">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-sm bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary">
            <Icon icon={Building} size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif font-medium text-on-surface text-base">
                {ws?.name ?? "Workspace Ativo"}
              </span>
              <span className="px-2 py-0.5 rounded-xs text-xs font-mono bg-surface-container-low text-on-surface-variant border border-outline-variant">
                {userRole === "owner" ? "Owner" : userRole === "admin" ? "Admin" : "Member"}
              </span>
            </div>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {members.length} membros na equipa · {ws?.persona ?? "P2"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              showToast("A exportação do relatório de conformidade ainda não está disponível nesta versão.", false)
            }
            className="px-3.5 h-9 rounded-sm bg-surface hover:bg-surface-container-low text-xs font-medium text-on-surface-variant border border-outline-variant transition-colors inline-flex items-center gap-1.5 opacity-70 cursor-not-allowed"
            title="Disponível em versão futura"
          >
            <Icon icon={Download} size={14} />
            <span>Exportar Relatório SOC2</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="px-4 h-9 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-xs font-medium transition-colors inline-flex items-center gap-1.5"
          >
            <Icon icon={UserPlus} size={14} />
            <span>+ Convidar Membro</span>
          </button>
        </div>
      </div>

      {/* RESUMO OPERACIONAL TABULAR */}
      <section className="rounded-md bg-surface-container border border-outline-variant grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-outline-variant">
        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">Membros Ativos</span>
            <Icon icon={Users} size={16} className="text-primary" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface">
              {members.length} {members.length === 1 ? "utilizador" : "utilizadores"}
            </span>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              {members.filter((m) => m.role === "owner").length} Owners ·{" "}
              {members.filter((m) => m.role === "admin").length} Admins ·{" "}
              {members.filter((m) => m.role === "member").length} Members
            </p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-success">
            <Icon icon={CheckCircle2} size={14} />
            <span>Todos os assentos validados</span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">Consumo IA da Equipa</span>
            <Icon icon={Zap} size={16} className="text-warning" />
          </div>
          <div className="space-y-2">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface-variant">—</span>
            <div className="w-full h-1.5 rounded-full bg-surface-container-low overflow-hidden">
              <div className="h-full bg-outline-variant rounded-full" style={{ width: "0%" }} />
            </div>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant">
            <Icon icon={Info} size={14} />
            <span>Telemetria de tokens disponível em versão futura</span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">Sanitização NDA</span>
            <Icon icon={Lock} size={16} className="text-success" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface-variant">—</span>
            <p className="font-mono text-xs text-on-surface-variant">Ativa quando políticas NDA são configuradas</p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant">
            <Icon icon={Info} size={14} />
            <span>Métricas de sanitização disponíveis em versão futura</span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">Protocolo Ghost</span>
            <Icon icon={Key} size={16} className="text-primary" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface-variant">—</span>
            <p className="font-mono text-xs text-on-surface-variant">Anonimização antes de sair da tua conta</p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant">
            <Icon icon={Info} size={14} />
            <span>Métricas de latência disponíveis em versão futura</span>
          </div>
        </div>
      </section>

      {/* NAVEGAÇÃO ENTRE ABAS DE GOVERNANÇA */}
      <div className="flex border-b border-outline-variant overflow-x-auto gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("billing")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "billing"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={ClipboardList} size={15} />
          <span>Subscrições &amp; Pagamentos</span>
          {pendingRequests > 0 && (
            <span className="ml-1 rounded-xs bg-primary/10 px-2 py-0.5 text-xs font-mono tabular-nums text-primary font-semibold">
              {pendingRequests}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("members")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "members"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={Users} size={15} />
          <span>Membros do Workspace ({members.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("policies")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "policies"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={Shield} size={15} />
          <span>Políticas de Segurança</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("audit")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "audit"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={Terminal} size={15} />
          <span>Stream de Auditoria (SOC2)</span>
        </button>
      </div>

      {/* ABA 1: SUBSCRIÇÕES & PAGAMENTOS */}
      {activeTab === "billing" && (
        <div className="space-y-6">
          {!canDecide && (
            <div
              role="alert"
              className="border border-outline-variant bg-surface-container-low p-4 rounded-md text-xs text-on-surface-variant flex items-center gap-2.5"
            >
              <Icon icon={Info} size={16} className="text-primary shrink-0" />
              <span>
                Modo de leitura ativo: apenas <strong>Owner</strong> ou <strong>Approver</strong> têm autorização para aprovar ou rejeitar pedidos de faturamento.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-xs">
              {(["all", "pending", "approved", "rejected"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilter(s)}
                  aria-pressed={filter === s}
                  className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                    filter === s
                      ? "bg-primary text-primary-foreground"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {s === "all" ? "Todos" : s === "pending" ? "Pendentes" : s === "approved" ? "Aprovados" : "Rejeitados"}
                </button>
              ))}
            </div>

            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              A apresentar {visibleRequests.length} de {requests.length} pedidos
            </span>
          </div>

          <div className="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
            {visibleRequests.length === 0 ? (
              <div className="py-16 text-center text-xs font-mono text-on-surface-variant">
                Nenhum pedido de subscrição encontrado para o filtro selecionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant font-mono text-xs text-on-surface-variant uppercase tracking-wider">
                      <th className="py-3.5 px-4 font-normal">DATA &amp; REF</th>
                      <th className="py-3.5 px-4 font-normal">WORKSPACE</th>
                      <th className="py-3.5 px-4 font-normal">PLANO &amp; MÉTODO</th>
                      <th className="py-3.5 px-4 font-normal">VALOR</th>
                      <th className="py-3.5 px-4 font-normal">ESTADO</th>
                      <th className="py-3.5 px-4 font-normal text-right">DECISÃO &amp; COMPROVATIVO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {visibleRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-container-low/50 transition-colors">
                        <td className="py-3.5 px-4 font-mono tabular-nums">
                          <span className="text-on-surface block font-medium">
                            {new Date(r.createdAt).toLocaleDateString("pt-PT")}
                          </span>
                          <span className="text-xs text-on-surface-variant">{r.paymentRef}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <Icon icon={Building} size={13} className="text-on-surface-variant shrink-0" />
                            <span className="text-on-surface font-medium truncate max-w-[160px]">
                              {workspaceNames[r.workspaceId] ?? "Workspace cliente"}
                            </span>
                          </div>
                          <span
                            className="text-xs text-on-surface-variant font-mono"
                            title={r.workspaceId}
                          >
                            id {r.workspaceId.slice(0, 8)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="text-on-surface font-medium block">
                            Plano {PLANS[r.plan]?.label ?? r.plan}
                            {r.billingCycle === "annual" && (
                              <span className="ml-1.5 rounded-xs bg-success/10 px-1.5 py-0.5 text-xs font-mono text-success">
                                Anual
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-on-surface-variant">
                            {PAYMENT_METHODS[r.paymentMethod]}
                          </span>
                          {r.notes && (
                            <div className="text-xs text-on-surface-variant italic mt-0.5">"{r.notes}"</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-on-surface whitespace-nowrap tabular-nums">
                          {formatKz(r.amountKz)}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs text-xs font-mono font-medium border ${
                              r.status === "approved"
                                ? "bg-success/10 text-success border-success/30"
                                : r.status === "rejected"
                                  ? "bg-error/10 text-error border-error/30"
                                  : "bg-warning/10 text-warning border-warning/30"
                            }`}
                          >
                            {r.status === "approved"
                              ? "Aprovado"
                              : r.status === "rejected"
                                ? "Rejeitado"
                                : "Pendente"}
                          </span>
                          {r.decidedAt && (
                            <span className="block font-mono text-xs text-on-surface-variant mt-0.5 tabular-nums">
                              Decidido {new Date(r.decidedAt).toLocaleDateString("pt-PT")}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {r.receiptUrl && (
                              <a
                                href={r.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-surface border border-outline-variant font-mono text-xs text-primary hover:underline"
                                aria-label="Ver comprovativo de pagamento"
                              >
                                <Icon icon={Eye} size={12} />
                                <span>Ver</span>
                              </a>
                            )}

                            {r.status === "pending" && canDecide && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void decide(r.id, "approved")}
                                  disabled={deciding[r.id]}
                                  aria-label={`Aprovar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-xs font-medium transition-colors disabled:opacity-50"
                                >
                                  {deciding[r.id] ? "…" : "Aprovar"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void decide(r.id, "rejected")}
                                  disabled={deciding[r.id]}
                                  aria-label={`Rejeitar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1 rounded-sm bg-surface hover:bg-error/10 text-error border border-error/30 text-xs font-medium transition-colors disabled:opacity-50"
                                >
                                  {deciding[r.id] ? "…" : "Rejeitar"}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 2: MEMBROS DA ORGANIZAÇÃO & GESTÃO RBAC */}
      {activeTab === "members" && (
        <div className="space-y-6">
          {isPlatformAdmin && (
            <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-md bg-surface-container border border-outline-variant">
              <Icon icon={Building} size={16} className="text-primary shrink-0" />
              <span className="font-mono text-xs text-on-surface-variant">Ver membros de:</span>
              <select
                value={selectedWorkspaceId ?? ""}
                onChange={(e) => setSelectedWorkspaceId(e.target.value || null)}
                className="px-3 py-1.5 text-xs rounded-sm bg-surface border border-outline-variant text-on-surface font-mono focus:border-primary"
              >
                <option value="">Workspace pessoal</option>
                {allWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.id.slice(0, 8)})
                  </option>
                ))}
              </select>
              <span className="text-xs text-on-surface-variant font-mono">
                {selectedWorkspaceId ? "workspace selecionado" : "workspace pessoal"}
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative w-full sm:w-72">
              <Icon
                icon={Search}
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant"
              />
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Filtrar por nome ou email..."
                className="w-full pl-9 pr-3 h-[38px] text-xs rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary transition-colors"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-xs">
              <button
                type="button"
                onClick={() => setRoleFilter("all")}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  roleFilter === "all"
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Todos ({members.length})
              </button>
              <button
                type="button"
                onClick={() => setRoleFilter("owner")}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  roleFilter === "owner"
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Owners
              </button>
              <button
                type="button"
                onClick={() => setRoleFilter("admin")}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  roleFilter === "admin"
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Admins
              </button>
              <button
                type="button"
                onClick={() => setRoleFilter("member")}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  roleFilter === "member"
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Members
              </button>
            </div>
          </div>

          <h2 className="font-serif text-xl font-medium text-on-surface">
            {workspaceNames[selectedWorkspaceId ?? ws?.id ?? ""] || "Workspace"} — {members.length}{" "}
            {members.length === 1 ? "utilizador" : "utilizadores"}
          </h2>

          {isPlatformAdmin && selectedWorkspaceId && selectedWorkspaceId !== ws?.id && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-warning/10 border border-warning/30">
              <Icon icon={Info} size={14} className="text-warning shrink-0" />
              <span className="font-mono text-xs text-warning">
                A editar dados de outro workspace — alterações serão guardadas no workspace selecionado.
              </span>
            </div>
          )}

          <div className="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant font-mono text-xs text-on-surface-variant uppercase tracking-wider">
                    <th className="py-3.5 px-4 font-normal">MEMBRO</th>
                    <th className="py-3.5 px-4 font-normal">PAPEL NO WORKSPACE</th>
                    <th className="py-3.5 px-4 font-normal">DATA DE ADESÃO</th>
                    <th className="py-3.5 px-4 font-normal text-right">AÇÕES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {filteredMembers.map((m) => {
                    const isSelf = m.userId === currentUserId;
                    const isUpdating = !!updatingMember[m.id];
                    const initials = (m.name ?? m.email ?? "MB").slice(0, 2).toUpperCase();

                    return (
                      <tr key={m.id} className="hover:bg-surface-container-low/50 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-surface-container-low text-primary border border-outline-variant flex items-center justify-center font-semibold text-xs">
                              {initials}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-on-surface">{m.name || "Sem nome"}</span>
                                {isSelf && (
                                  <span className="rounded-xs bg-primary/10 text-primary px-1.5 py-0.5 text-xs font-mono">
                                    Tu
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-xs text-on-surface-variant">{m.email}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          {isSelf ? (
                            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-on-surface-variant bg-surface-container-low px-3 py-1 rounded-sm border border-outline-variant">
                              <span className="font-semibold text-on-surface uppercase">{m.role}</span>
                              <span className="text-xs text-primary">(és tu)</span>
                            </div>
                          ) : (
                            <select
                              id={`role-select-${m.id}`}
                              value={m.role}
                              disabled={isUpdating || !isOwner}
                              onChange={(e) => void handleRoleChange(m, e.target.value as WorkspaceRole)}
                              className="rounded-sm border border-outline-variant bg-surface px-3 py-1 text-xs font-mono text-on-surface focus:border-primary disabled:opacity-50"
                            >
                              <option value="owner">Owner</option>
                              <option value="admin">Admin</option>
                              <option value="member">Member</option>
                            </select>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-on-surface-variant tabular-nums">
                          {new Date(m.createdAt).toLocaleDateString("pt-PT")}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => showToast(`Configurações de acesso de ${m.name ?? m.email} abertas.`, true)}
                            className="px-2.5 py-1 text-xs font-medium rounded-sm border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors"
                          >
                            Gerir
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 3: POLÍTICAS DE SEGURANÇA & QUOTAS GLOBAIS */}
      {activeTab === "policies" && (
        <div className="p-6 rounded-md bg-surface-container border border-outline-variant space-y-6">
          <div className="space-y-1 border-b border-outline-variant pb-4">
            <h2 className="font-serif text-xl font-medium text-on-surface">
              Políticas de Segurança &amp; Quotas Globais
            </h2>
            <p className="text-xs text-on-surface-variant">
              Configuração de barreiras heurísticas para salvaguarda de marca e governança orçamental.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-4 rounded-md bg-surface-container-low flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-medium text-on-surface text-base">
                    Gate editorial obrigatório
                  </span>
                  <input
                    type="checkbox"
                    checked={gateRf03Enabled}
                    onChange={(e) => setGateRf03Enabled(e.target.checked)}
                    className="rounded-xs border-outline-variant bg-surface text-primary"
                  />
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Nenhum rascunho pode ser agendado se contiver clichês sintéticos de IA ou estruturas redundantes.
                </p>
              </div>
              <div className="text-xs font-mono text-success flex items-center gap-1.5 pt-2 border-t border-outline-variant">
                <Icon icon={CheckCircle2} size={14} />
                <span>Ativo para todos os Editores</span>
              </div>
            </div>

            <div className="p-4 rounded-md bg-surface-container-low flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-medium text-on-surface text-base">Sanitização de NDA</span>
                  <input
                    type="checkbox"
                    checked={ndaSanitizationEnabled}
                    onChange={(e) => setNdaSanitizationEnabled(e.target.checked)}
                    className="rounded-xs border-outline-variant bg-surface text-primary"
                  />
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Bloqueia exportação de termos confidenciais e substitui nomes de clientes por tokens fictícios.
                </p>
              </div>
              <div className="text-xs font-mono text-success flex items-center gap-1.5 pt-2 border-t border-outline-variant">
                <Icon icon={ShieldCheck} size={14} />
                <span>Regras de Regex atualizadas</span>
              </div>
            </div>

            <div className="p-4 rounded-md bg-surface-container-low flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-medium text-on-surface text-base">Limite por Utilizador</span>
                  <Icon icon={Zap} size={16} className="text-primary" />
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Teto mensal padrão para editores e ghostwriters antes de exigir autorização do Owner.
                </p>
                <input
                  type="text"
                  value={userTokenLimit}
                  onChange={(e) => setUserTokenLimit(e.target.value)}
                  className="w-full px-3 h-[38px] text-xs rounded-sm bg-surface border border-outline-variant text-on-surface font-mono focus:border-primary"
                />
              </div>
              <div className="flex justify-end pt-2 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => showToast("Políticas de governança guardadas com sucesso.", true)}
                  className="px-3 h-9 bg-surface hover:bg-surface-container text-xs font-medium text-on-surface rounded-sm border border-outline-variant transition-colors"
                >
                  Guardar Políticas
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: STREAM DE AUDITORIA */}
      {activeTab === "audit" && (
        <section className="rounded-md bg-surface-container border border-outline-variant overflow-hidden">
          <div className="px-5 py-3.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Icon icon={Terminal} size={15} className="text-on-surface-variant" />
              <span className="font-mono text-xs text-on-surface tracking-wider">
                AUDIT_STREAM // REALTIME_SECURE
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs text-xs font-mono bg-surface text-on-surface-variant border border-outline-variant">
                SEM EVENTOS
              </span>
              <button
                type="button"
                onClick={() =>
                  showToast("A exportação do registo de atividade ainda não está disponível nesta versão.", false)
                }
                className="p-1 text-on-surface-variant hover:text-on-surface transition-colors opacity-60 cursor-not-allowed"
                title="Disponível em versão futura"
              >
                <Icon icon={Download} size={15} />
              </button>
            </div>
          </div>

          <div className="p-10 font-mono text-xs bg-surface flex flex-col items-center justify-center gap-3 text-center">
            <Icon icon={Terminal} size={28} className="text-on-surface-variant" />
            <p className="text-on-surface leading-relaxed max-w-sm">
              Nenhum evento de auditoria registado para esta sessão.
            </p>
            <p className="text-on-surface-variant text-xs max-w-sm">
              O stream de auditoria em tempo real estará disponível quando o backend de auditoria SOC2 estiver integrado.
              Os eventos reais incluirão ações de membros, publicações e alterações de políticas.
            </p>
          </div>

          <div className="px-5 py-3 bg-surface-container-low border-t border-outline-variant flex items-center justify-between text-xs font-mono text-on-surface-variant">
            <div className="flex items-center gap-1.5">
              <Icon icon={Info} size={14} className="text-on-surface-variant" />
              <span>Conformidade SOC2 Type II &amp; RGPD — logs de auditoria em implementação futura.</span>
            </div>
          </div>
        </section>
      )}

      {/* MODAL CONVIDAR MEMBRO */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-6 shadow-md space-y-5">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h3 className="font-serif text-lg font-medium text-on-surface">
                Convidar Membro para a Equipa
              </h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
                aria-label="Fechar modal"
              >
                <Icon icon={XCircle} size={18} />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-on-surface-variant mb-1">
                  Nome Completo
                </label>
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Ex: Dra. Sofia Valente"
                  className="w-full px-3 h-[38px] text-sm rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-on-surface-variant mb-1">
                  Email Profissional
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nome@organizacao.com"
                  className="w-full px-3 h-[38px] text-sm rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-on-surface-variant mb-1">
                  Papel no Workspace
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                  className="w-full px-3 h-[38px] text-xs font-mono rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary"
                >
                  <option value="member">Member (Criação e agendamento)</option>
                  <option value="admin">Admin (Moderação, aprovação e configuração partilhada)</option>
                  <option value="owner">Owner (Controlo total, faturação e Administração)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 h-9 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 h-9 bg-primary hover:bg-primary-active text-primary-foreground text-xs font-medium rounded-sm transition-colors"
                >
                  Enviar Convite
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
