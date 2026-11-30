import { useEffect, useState } from "react";
import {
  ClipboardList,
  XCircle,
  Eye,
  Users,
  Shield,
  Lock,
  Search,
  CheckCircle2,
  Terminal,
  UserPlus,
  Building,
  Info,
  Activity,
  CreditCard,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { getSupabaseClient } from "./lib/authService";
import { mensagemDeErro } from "./lib/copy";
import { LoadingState, EmptyState } from "./components/ui";
import { useToast } from "./components/ToastProvider";
import AdminMfaGate from "./components/AdminMfaGate";
import ConfirmDialog from "./components/ConfirmDialog";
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
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const userId = useAppStore((s) => s.user?.id);
  const toast = useToast();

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

  // Confirmações obrigatórias para decisões críticas
  const [pendingBillingDecision, setPendingBillingDecision] = useState<{
    request: BillingRequest;
    status: "approved" | "rejected";
  } | null>(null);
  const [pendingOwnerPromotion, setPendingOwnerPromotion] = useState<WorkspaceMember | null>(null);

  // Filtro de pesquisa de membros
  const [memberSearch, setMemberSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | WorkspaceRole>("all");

  // Modal de Convidar Membro (ligado a store.inviteMember)
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [inviting, setInviting] = useState(false);

  const currentUserId = userId ?? "user-owner-default";
  const userRole: WorkspaceRole | null =
    members.find((m) => m.userId === currentUserId)?.role ?? null;
  const canDecide = isPlatformAdmin || (userRole !== null && DECISION_ROLES.has(userRole));
  const isOwner = isPlatformAdmin || userRole === "owner";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const run = async () => {
      try {
        const [reqs, workspaces] = await Promise.all([
          isPlatformAdmin ? store.listAllBillingRequests() : store.listBillingRequests(),
          isPlatformAdmin ? store.listAllWorkspaces() : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setRequests(reqs);
        setAllWorkspaces(workspaces);
        setWorkspaceNames(Object.fromEntries(workspaces.map((w) => [w.id, w.name])));

        const membersWsId = selectedWorkspaceId ?? ws?.id;
        const mems = membersWsId ? await store.listWorkspaceMembers(membersWsId) : [];
        if (cancelled) return;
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
        if (cancelled) return;
        setHeartbeat(latestHeartbeat);
      } catch {
        if (!cancelled) {
          toast.error("Erro ao carregar dados do painel administrativo.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, selectedWorkspaceId, isPlatformAdmin, store]);

  // Fechar modal de convite com Escape
  useEffect(() => {
    if (!showInviteModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowInviteModal(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showInviteModal]);

  const decide = async (id: string, status: PaymentStatus) => {
    if (!canDecide) {
      toast.error("Só o proprietário ou um aprovador da conta podem decidir estes pedidos.");
      return;
    }
    setDeciding((prev) => ({ ...prev, [id]: true }));
    try {
      await store.updateBillingRequestStatus(id, status, currentUserId);
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id
            ? { ...r, status, decidedBy: currentUserId, decidedAt: new Date().toISOString() }
            : r,
        ),
      );
      const label = status === "approved" ? "aprovado" : "rejeitado";
      toast.success(`Pedido ${label} com sucesso.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar a decisão. Tenta outra vez."));
    } finally {
      setDeciding((prev) => ({ ...prev, [id]: false }));
    }
  };

  const applyRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    const effectiveWsId = selectedWorkspaceId ?? ws?.id;
    if (!effectiveWsId) return;
    if (!isOwner) {
      toast.error("Só o proprietário da conta pode alterar o papel dos membros.");
      return;
    }

    if (member.userId === currentUserId && newRole !== "owner") {
      toast.error("Não podes alterar o teu próprio papel de proprietário.");
      return;
    }

    setUpdatingMember((prev) => ({ ...prev, [member.id]: true }));
    try {
      const updated = await store.updateWorkspaceMemberRole(
        effectiveWsId,
        member.id,
        newRole,
        currentUserId,
      );
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      toast.success(
        `Papel de ${member.name ?? member.email ?? "membro"} atualizado para ${newRole}.`,
      );
    } catch (e) {
      toast.error(
        mensagemDeErro(e, "Não foi possível alterar o papel deste membro. Tenta outra vez."),
      );
    } finally {
      setUpdatingMember((prev) => ({ ...prev, [member.id]: false }));
    }
  };

  const handleRoleSelectChange = (member: WorkspaceMember, newRole: WorkspaceRole) => {
    if (newRole === member.role) return;
    if (newRole === "owner") {
      setPendingOwnerPromotion(member);
      return;
    }
    void applyRoleChange(member, newRole);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveWsId = selectedWorkspaceId ?? ws?.id;
    if (!effectiveWsId || !inviteEmail.trim() || inviting) return;

    setInviting(true);
    try {
      const result = await store.inviteMember({
        workspaceId: effectiveWsId,
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      if (result.status === "added") {
        setMembers((prev) =>
          prev.some((m) => m.id === result.member.id) ? prev : [...prev, result.member],
        );
        toast.success(`Membro ${inviteEmail.trim()} adicionado ao workspace.`);
      } else {
        toast.success(
          `Convite enviado para ${result.invitation.email}. Fica pendente até a pessoa criar conta.`,
        );
      }
      setShowInviteModal(false);
      setInviteEmail("");
      setInviteRole("member");
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível enviar o convite."));
    } finally {
      setInviting(false);
    }
  };

  const visibleRequests = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const pendingRequests = requests.filter((r) => r.status === "pending").length;
  const approvedRequests = requests.filter((r) => r.status === "approved").length;
  const rejectedRequests = requests.filter((r) => r.status === "rejected").length;
  const approvedVolumeKz = requests
    .filter((r) => r.status === "approved")
    .reduce((sum, r) => sum + r.amountKz, 0);
  const pendingVolumeKz = requests
    .filter((r) => r.status === "pending")
    .reduce((sum, r) => sum + r.amountKz, 0);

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

  const effectiveWorkspaceName =
    workspaceNames[selectedWorkspaceId ?? ws?.id ?? ""] || ws?.name || "Workspace Ativo";

  return (
    <div className="space-y-8 pb-12">
      {/* TOP SYSTEM HEADER BAR & BADGES */}
      <section className="border-b border-outline-variant pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-serif font-medium text-on-surface tracking-tight">
            Consola de Administração &amp; Governança
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant max-w-2xl leading-relaxed">
            Gestão multi-workspace, validação de pagamentos, controlo de acessos RBAC e monitorização do scheduler.
          </p>
        </div>

        {/* Security Trust & Scheduler Heartbeat Indicators */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-surface-container-low border border-outline-variant text-xs font-mono text-success">
              <Icon icon={Lock} size={13} />
              <span>Segredos encriptados</span>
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

      {/* WORKSPACE CONTROLS TOOLBAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-md bg-surface-container border border-outline-variant">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-sm bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary">
            <Icon icon={Building} size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif font-medium text-on-surface text-base">
                {effectiveWorkspaceName}
              </span>
              <span className="px-2 py-0.5 rounded-xs text-xs font-mono bg-surface-container-low text-on-surface-variant border border-outline-variant">
                {isPlatformAdmin
                  ? "Platform Admin"
                  : userRole === "owner"
                    ? "Owner"
                    : userRole === "admin"
                      ? "Admin"
                      : "Member"}
              </span>
            </div>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {members.length} {members.length === 1 ? "membro" : "membros"} na equipa · {ws?.persona ?? "P2"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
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

      {/* RESUMO OPERACIONAL TABULAR (APENAS DADOS REAIS CARREGADOS) */}
      <section className="rounded-md bg-surface-container border border-outline-variant grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-outline-variant">
        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">
              Workspaces
            </span>
            <Icon icon={Building} size={16} className="text-primary" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface">
              {allWorkspaces.length} {allWorkspaces.length === 1 ? "workspace" : "workspaces"}
            </span>
            <p className="font-mono text-xs text-on-surface-variant">
              Contas carregadas na consola
            </p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant">
            <Icon icon={CheckCircle2} size={14} className="text-success" />
            <span>Isolamento multi-tenant ativo</span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">
              Pedidos de Faturação
            </span>
            <Icon icon={ClipboardList} size={16} className="text-primary" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface">
              {requests.length} {requests.length === 1 ? "pedido" : "pedidos"}
            </span>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              {pendingRequests} pendente(s) · {approvedRequests} aprovado(s) · {rejectedRequests} rejeitado(s)
            </p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant tabular-nums">
            <Icon icon={Info} size={14} className={pendingRequests > 0 ? "text-warning" : "text-success"} />
            <span>
              {pendingRequests > 0
                ? `${pendingRequests} a aguardar validação`
                : "Fila de faturação em dia"}
            </span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">
              Volume Aprovado
            </span>
            <Icon icon={CreditCard} size={16} className="text-success" />
          </div>
          <div className="space-y-1">
            <span className="font-mono tabular-nums text-2xl font-medium text-on-surface">
              {formatKz(approvedVolumeKz)}
            </span>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              Pendente: {formatKz(pendingVolumeKz)}
            </p>
          </div>
          <div className="pt-3 border-t border-outline-variant flex items-center gap-2 text-xs font-mono text-on-surface-variant tabular-nums">
            <Icon icon={CheckCircle2} size={14} className="text-success" />
            <span>Baseado em {approvedRequests} aprovação(ões)</span>
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider">
              Membros do Workspace
            </span>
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
            <span>Workspace: {effectiveWorkspaceName}</span>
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
          <span>Registo de Auditoria</span>
        </button>
      </div>

      {/* ABA 1: SUBSCRIÇÕES & PAGAMENTOS */}
      {activeTab === "billing" && (
        <div className="space-y-6">
          <h2 className="sr-only">Subscrições e Pagamentos</h2>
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
                                  onClick={() =>
                                    setPendingBillingDecision({ request: r, status: "approved" })
                                  }
                                  disabled={deciding[r.id]}
                                  aria-label={`Aprovar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1.5 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-xs font-medium transition-colors disabled:opacity-50"
                                >
                                  {deciding[r.id] ? "…" : "Aprovar"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingBillingDecision({ request: r, status: "rejected" })
                                  }
                                  disabled={deciding[r.id]}
                                  aria-label={`Rejeitar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1.5 rounded-sm bg-surface hover:bg-error/10 text-error border border-error/30 text-xs font-medium transition-colors disabled:opacity-50"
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
              <label
                htmlFor="admin-workspace-select"
                className="font-mono text-xs text-on-surface-variant"
              >
                Ver membros de:
              </label>
              <select
                id="admin-workspace-select"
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
              <label htmlFor="admin-member-search" className="sr-only">
                Filtrar membros por nome ou email
              </label>
              <Icon
                icon={Search}
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none"
              />
              <input
                id="admin-member-search"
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
                aria-pressed={roleFilter === "all"}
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
                aria-pressed={roleFilter === "owner"}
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
                aria-pressed={roleFilter === "admin"}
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
                aria-pressed={roleFilter === "member"}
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
              <table className="w-full min-w-[600px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant font-mono text-xs text-on-surface-variant uppercase tracking-wider">
                    <th className="py-3.5 px-4 font-normal">MEMBRO</th>
                    <th className="py-3.5 px-4 font-normal">PAPEL NO WORKSPACE</th>
                    <th className="py-3.5 px-4 font-normal text-right">DATA DE ADESÃO</th>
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
                            <>
                              <label htmlFor={`role-select-${m.id}`} className="sr-only">
                                Papel de {m.name ?? m.email ?? "membro"}
                              </label>
                              <select
                                id={`role-select-${m.id}`}
                                value={m.role}
                                disabled={isUpdating || !isOwner}
                                onChange={(e) =>
                                  handleRoleSelectChange(m, e.target.value as WorkspaceRole)
                                }
                                className="rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-mono text-on-surface focus:border-primary disabled:opacity-50"
                              >
                                <option value="owner">Owner</option>
                                <option value="admin">Admin</option>
                                <option value="member">Member</option>
                              </select>
                            </>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-on-surface-variant tabular-nums text-right">
                          {new Date(m.createdAt).toLocaleDateString("pt-PT")}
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

      {/* ABA 3: POLÍTICAS DE SEGURANÇA (REFERÊNCIA — SEM PERSISTÊNCIA GLOBAL BACKEND) */}
      {activeTab === "policies" && (
        <div className="p-6 rounded-md bg-surface-container border border-outline-variant space-y-6">
          <div className="space-y-1 border-b border-outline-variant pb-4">
            <h2 className="font-serif text-xl font-medium text-on-surface">
              Políticas de Segurança &amp; Quotas da Plataforma
            </h2>
            <p className="text-xs text-on-surface-variant">
              Regras estruturais aplicadas pelo motor Ghost Profile em todos os workspaces.
            </p>
          </div>

          <div
            role="status"
            className="flex items-start gap-2.5 p-3.5 rounded-md bg-surface-container-low text-xs text-on-surface-variant"
          >
            <Icon icon={Info} size={15} className="text-primary shrink-0 mt-0.5" />
            <span>
              <strong>Modo de referência (só leitura):</strong> a configuração global de políticas
              multi-workspace ainda não possui persistência backend dedicada. Regras NDA individuais
              são geridas por workspace em <strong>Definições → NDA &amp; Referências</strong>.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-md bg-surface-container-low space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-serif font-medium text-on-surface text-base">
                  Gate Editorial (RF-03)
                </span>
                <span className="px-2 py-0.5 rounded-xs text-xs font-mono bg-success/10 text-success">
                  Ativo por defeito
                </span>
              </div>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Avalia todos os rascunhos antes do agendamento para detetar clichês, falta de
                evidência e violações de confidencialidade.
              </p>
            </div>

            <div className="p-4 rounded-md bg-surface-container-low space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-serif font-medium text-on-surface text-base">
                  Sanitização NDA
                </span>
                <span className="px-2 py-0.5 rounded-xs text-xs font-mono bg-success/10 text-success">
                  Por workspace
                </span>
              </div>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Substitui termos confidenciais configurados no workspace antes de qualquer envio
                para provedores de IA.
              </p>
            </div>

            <div className="p-4 rounded-md bg-surface-container-low space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-serif font-medium text-on-surface text-base">
                  Confirmação Humana (RF-05)
                </span>
                <span className="px-2 py-0.5 rounded-xs text-xs font-mono bg-success/10 text-success">
                  Obrigatório
                </span>
              </div>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Nenhuma publicação externa ocorre sem confirmação explícita do utilizador ou chave
                API autorizada com scope aprovado.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: REGISTO DE AUDITORIA */}
      {activeTab === "audit" && (
        <section className="rounded-md bg-surface-container border border-outline-variant overflow-hidden">
          <div className="px-5 py-3.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Icon icon={Terminal} size={15} className="text-on-surface-variant" />
              <h2 className="font-mono text-xs text-on-surface tracking-wider font-medium">
                REGISTO DE AUDITORIA
              </h2>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs text-xs font-mono bg-surface text-on-surface-variant border border-outline-variant">
              SEM EVENTOS
            </span>
          </div>

          <div className="p-10 font-mono text-xs bg-surface flex flex-col items-center justify-center gap-3 text-center">
            <Icon icon={Terminal} size={28} className="text-on-surface-variant" />
            <p className="text-on-surface leading-relaxed max-w-sm">
              Nenhum evento de auditoria centralizado disponível nesta versão.
            </p>
            <p className="text-on-surface-variant text-xs max-w-sm">
              O histórico detalhado de eventos administrativos será exibido aqui assim que o
              serviço de auditoria centralizado for ativado na plataforma.
            </p>
          </div>
        </section>
      )}

      {/* MODAL CONVIDAR MEMBRO */}
      {showInviteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-invite-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4"
        >
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-6 shadow-md space-y-5">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h2
                id="admin-invite-modal-title"
                className="font-serif text-lg font-medium text-on-surface"
              >
                Convidar Membro para {effectiveWorkspaceName}
              </h2>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low"
                aria-label="Fechar modal"
              >
                <Icon icon={XCircle} size={18} />
              </button>
            </div>

            <form onSubmit={(e) => void handleInviteSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-invite-email"
                  className="block text-xs font-medium text-on-surface-variant mb-1"
                >
                  Email Profissional
                </label>
                <input
                  id="admin-invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nome@organizacao.com"
                  className="w-full px-3 h-[38px] text-sm rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-invite-role"
                  className="block text-xs font-medium text-on-surface-variant mb-1"
                >
                  Papel no Workspace
                </label>
                <select
                  id="admin-invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "member" | "admin")}
                  className="w-full px-3 h-[38px] text-xs font-mono rounded-sm bg-surface border border-outline-variant text-on-surface focus:border-primary"
                >
                  <option value="member">Member (Criação e agendamento)</option>
                  <option value="admin">Admin (Moderação, aprovação e configuração partilhada)</option>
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
                  disabled={inviting || !inviteEmail.trim()}
                  className="px-4 h-9 bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground text-xs font-medium rounded-sm transition-colors"
                >
                  {inviting ? "A enviar..." : "Enviar Convite"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRMAÇÃO DE DECISÃO DE FATURAÇÃO */}
      <ConfirmDialog
        open={pendingBillingDecision !== null}
        title={
          pendingBillingDecision?.status === "approved"
            ? "Confirmar aprovação de pagamento?"
            : "Confirmar rejeição de pagamento?"
        }
        description={
          pendingBillingDecision
            ? `Ref ${pendingBillingDecision.request.paymentRef} · Plano ${
                PLANS[pendingBillingDecision.request.plan]?.label ??
                pendingBillingDecision.request.plan
              } · ${formatKz(pendingBillingDecision.request.amountKz)}. Esta ação será registada em teu nome.`
            : undefined
        }
        variant={pendingBillingDecision?.status === "approved" ? "warning" : "danger"}
        confirmLabel={
          pendingBillingDecision?.status === "approved"
            ? "Confirmar aprovação"
            : "Confirmar rejeição"
        }
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingBillingDecision) return;
          const { request, status } = pendingBillingDecision;
          setPendingBillingDecision(null);
          void decide(request.id, status);
        }}
        onCancel={() => setPendingBillingDecision(null)}
      />

      {/* CONFIRMAÇÃO DE PROMOÇÃO A OWNER */}
      <ConfirmDialog
        open={pendingOwnerPromotion !== null}
        title="Promover membro para Owner?"
        description={
          pendingOwnerPromotion
            ? `${
                pendingOwnerPromotion.name ?? pendingOwnerPromotion.email ?? "Este membro"
              } passará a ter controlo total sobre o workspace, incluindo faturação e gestão de papéis. Confirmas esta promoção?`
            : undefined
        }
        variant="danger"
        confirmLabel="Confirmar promoção"
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingOwnerPromotion) return;
          const target = pendingOwnerPromotion;
          setPendingOwnerPromotion(null);
          void applyRoleChange(target, "owner");
        }}
        onCancel={() => setPendingOwnerPromotion(null)}
      />
    </div>
  );
}
