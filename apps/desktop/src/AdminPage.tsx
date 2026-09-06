import { useEffect, useState } from "react";
import { ClipboardList, CheckCircle, XCircle, Eye, Users, Shield, ShieldCheck, User } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
import {
  formatKz,
  PLANS,
  PAYMENT_METHODS,
  type BillingRequest,
  type PaymentStatus,
  type WorkspaceMember,
  type WorkspaceRole,
} from "@ghost/domain";

/**
 * Painel Admin — validação de subscrições e gestão de membros.
 *
 * Funcionalidades:
 * - Aba 1: Subscrições & Comprovativos (RBAC: só owner/approver decide).
 * - Aba 2: Membros do Workspace (gestão de papéis com self-role lock anti-rebaixamento).
 * - Feedback visual instantâneo com spinners por linha e toasts de status.
 */

const DECISION_ROLES = new Set(["owner", "approver"]);

export default function AdminPage() {
  const appState = useAppStore();
  const ws = appState.workspace;

  const [activeTab, setActiveTab] = useState<"billing" | "members">("billing");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | PaymentStatus>("all");
  const [deciding, setDeciding] = useState<Record<string, boolean>>({});
  const [updatingMember, setUpdatingMember] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ message: string; ok: boolean } | null>(null);

  // Utilizador atual e respetivo papel
  const currentUserId = appState.user?.id ?? "user-owner-default";
  // RBAC-01: papel REAL derivado da adesão ao workspace (fail-closed se não for
  // membro). Em demo, o membro seed tem userId "user-owner-default" → owner;
  // em cloud, o trigger adiciona o auth.uid() como owner → casa também.
  const userRole: WorkspaceRole | null =
    members.find((m) => m.userId === currentUserId)?.role ?? null;
  const canDecide = userRole !== null && DECISION_ROLES.has(userRole);
  const isOwner = userRole === "owner";

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [reqs, mems] = await Promise.all([
        appState.store.listBillingRequests(),
        ws ? appState.store.listWorkspaceMembers(ws.id) : Promise.resolve([]),
      ]);
      setRequests(reqs);
      setMembers(mems);
    } catch {
      showToast("Erro ao carregar dados do painel administrativo.", false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [ws?.id]);

  // Decidir pedido de upgrade
  const decide = async (id: string, status: PaymentStatus) => {
    if (!canDecide) {
      showToast("Sem permissão: apenas owner ou approver podem aprovar/rejeitar pedidos.", false);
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
      showToast(e instanceof Error ? e.message : "Erro ao decidir pedido.", false);
    } finally {
      setDeciding((prev) => ({ ...prev, [id]: false }));
    }
  };

  // Alterar papel de membro com bloqueio de auto-rebaixamento (self-role lock)
  const handleRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    if (!ws) return;
    if (!isOwner) {
      showToast("Apenas o owner do workspace pode alterar papéis de membros.", false);
      return;
    }

    // Bloqueio de auto-rebaixamento
    if (member.userId === currentUserId && newRole !== "owner") {
      showToast("Não podes alterar ou rebaixar o teu próprio papel de owner (self-role lock).", false);
      return;
    }

    setUpdatingMember((prev) => ({ ...prev, [member.id]: true }));
    try {
      const updated = await appState.store.updateWorkspaceMemberRole(ws.id, member.id, newRole, currentUserId);
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      showToast(`Papel de ${member.name ?? member.email ?? "membro"} atualizado para ${newRole}.`, true);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Erro ao alterar papel do membro.", false);
    } finally {
      setUpdatingMember((prev) => ({ ...prev, [member.id]: false }));
    }
  };

  const visible = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const pending = requests.filter((r) => r.status === "pending").length;
  const approved = requests.filter((r) => r.status === "approved").length;

  if (loading) return <LoadingState message="A carregar dados administrativos..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Painel Admin"
        subtitle="Validação de subscrições, gestão de faturamento e equipa do workspace."
      />

      {/* Toast de feedback */}
      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-center gap-2 border px-4 py-3 text-sm ${
            toast.ok
              ? "border-secondary bg-secondary/10 text-secondary"
              : "border-[#b45309] bg-[#3a2f0a] text-[#e4c56a]"
          }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={16} />
          {toast.message}
        </div>
      )}

      {/* Navegação entre Abas */}
      <div className="flex border-b border-outline-variant">
        <button
          onClick={() => setActiveTab("billing")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "billing"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={ClipboardList} size={16} />
          Subscrições & Pagamentos
          {pending > 0 && (
            <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground font-mono">
              {pending}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("members")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "members"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={Users} size={16} />
          Membros do Workspace ({members.length})
        </button>
      </div>

      {activeTab === "billing" && (
        <div className="space-y-6">
          {/* RBAC warning */}
          {!canDecide && (
            <div role="alert" className="border border-outline-variant bg-surface-container px-4 py-3 text-sm text-on-surface-variant">
              Modo leitura — apenas <strong>owner</strong> ou <strong>approver</strong> podem aprovar ou rejeitar pedidos.
            </div>
          )}

          {/* Métricas de resumo */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="mb-1 text-sm text-on-surface-variant">Pendentes</CardHeader>
              <p className="font-mono text-2xl font-bold text-primary">{pending}</p>
            </Card>
            <Card>
              <CardHeader className="mb-1 text-sm text-on-surface-variant">Aprovados</CardHeader>
              <p className="font-mono text-2xl font-bold text-secondary">{approved}</p>
            </Card>
            <Card>
              <CardHeader className="mb-1 text-sm text-on-surface-variant">Total de Pedidos</CardHeader>
              <p className="font-mono text-2xl font-bold text-on-surface">{requests.length}</p>
            </Card>
          </div>

          {/* Filtros de status */}
          <div className="flex flex-wrap gap-1">
            {(["all", "pending", "approved", "rejected"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                aria-pressed={filter === s}
                className={`px-3 py-1.5 text-sm ${
                  filter === s ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"
                }`}
              >
                {s === "all" ? "Todos" : s === "pending" ? "Pendente" : s === "approved" ? "Aprovado" : "Rejeitado"}
              </button>
            ))}
          </div>

          {/* Lista de pedidos */}
          <Card>
            <CardHeader>Pedidos ({visible.length})</CardHeader>
            {visible.length === 0 ? (
              <EmptyState message="Nenhum pedido neste estado." icon={<Icon icon={ClipboardList} />} />
            ) : (
              <ul className="divide-y">
                {visible.map((r) => (
                  <li key={r.id} className="space-y-2 py-4 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-on-surface">
                          {PLANS[r.plan]?.label ?? r.plan} · {formatKz(r.amountKz)}
                          {r.billingCycle === "annual" && (
                            <span className="ml-2 rounded bg-secondary/20 px-1.5 py-0.5 text-xs text-secondary">
                              Anual
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-on-surface-variant">
                          Ref: <span className="font-mono">{r.paymentRef}</span>
                          {" · "}
                          {PAYMENT_METHODS[r.paymentMethod]}
                          {" · "}WS {r.workspaceId.slice(0, 8)}
                        </div>
                        {r.notes && (
                          <div className="mt-1 text-xs italic text-on-surface-variant">"{r.notes}"</div>
                        )}
                        {/* Comprovativo */}
                        {r.receiptUrl && (
                          <a
                            href={r.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline"
                            aria-label="Ver comprovativo de pagamento"
                          >
                            <Icon icon={Eye} size={12} /> Ver comprovativo
                          </a>
                        )}
                        {r.decidedAt && (
                          <div className="mt-1 text-xs text-on-surface-variant">
                            Decidido em {new Date(r.decidedAt).toLocaleString("pt-PT")}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge
                          status={r.status}
                          label={r.status === "approved" ? "Aprovado" : r.status === "rejected" ? "Rejeitado" : "Pendente"}
                          colorMap={{
                            pending: "bg-primary text-primary-foreground",
                            approved: "bg-secondary text-secondary-foreground",
                            rejected: "bg-[#3a2f0a] text-[#e4c56a]",
                          }}
                        />
                        {r.status === "pending" && canDecide && (
                          <>
                            <Button
                              variant="cta"
                              onClick={() => void decide(r.id, "approved")}
                              aria-label={`Aprovar pedido ${r.paymentRef}`}
                              disabled={deciding[r.id]}
                            >
                              {deciding[r.id] ? "…" : "Aprovar"}
                            </Button>
                            <Button
                              variant="danger"
                              onClick={() => void decide(r.id, "rejected")}
                              aria-label={`Rejeitar pedido ${r.paymentRef}`}
                              disabled={deciding[r.id]}
                            >
                              {deciding[r.id] ? "…" : "Rejeitar"}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {activeTab === "members" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>Equipa & Permissões RBAC</CardHeader>
            <p className="px-6 pb-2 text-xs text-on-surface-variant">
              Os papéis determinam as permissões no workspace: <strong>owner</strong> (controlo total e faturação),{" "}
              <strong>approver</strong> (moderação e aprovação de pedidos), e <strong>member</strong> (criação e agendamento).
            </p>

            {members.length === 0 ? (
              <EmptyState message="Nenhum membro encontrado." icon={<Icon icon={Users} />} />
            ) : (
              <ul className="divide-y">
                {members.map((m) => {
                  const isSelf = m.userId === currentUserId;
                  const isUpdating = !!updatingMember[m.id];

                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-medium text-on-surface">
                          <Icon icon={m.role === "owner" ? ShieldCheck : m.role === "approver" ? Shield : User} size={16} />
                          <span>{m.name || "Sem nome"}</span>
                          {isSelf && (
                            <span className="rounded bg-primary/20 px-1.5 py-0.5 text-xs text-primary font-mono">
                              Tu
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-on-surface-variant">
                          {m.email} · Desde {new Date(m.createdAt).toLocaleDateString("pt-PT")}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        {isSelf ? (
                          <div className="flex items-center gap-1.5 text-xs text-on-surface-variant bg-surface-container px-3 py-1.5 rounded border border-outline-variant">
                            <span className="font-semibold uppercase tracking-wide">{m.role}</span>
                            <span className="text-[10px] text-primary">(self-role lock)</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <label htmlFor={`role-select-${m.id}`} className="sr-only">
                              Papel do membro
                            </label>
                            <select
                              id={`role-select-${m.id}`}
                              value={m.role}
                              disabled={isUpdating || !isOwner}
                              onChange={(e) => void handleRoleChange(m, e.target.value as WorkspaceRole)}
                              className="rounded border border-outline bg-surface px-2.5 py-1 text-xs text-on-surface focus:border-primary focus:outline-none disabled:opacity-50"
                            >
                              <option value="owner">Owner</option>
                              <option value="approver">Approver</option>
                              <option value="member">Member</option>
                            </select>
                            {isUpdating && <span className="text-xs text-primary animate-pulse">…</span>}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
