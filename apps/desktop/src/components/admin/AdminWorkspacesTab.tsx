import { useCallback, useEffect, useState } from "react";
import {
  Building,
  Coins,
  Cpu,
  Mail,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  CAREER_LEVEL_LABELS,
  PLANS,
  type Workspace,
  type WorkspaceInvitation,
  type WorkspaceMember,
  type WorkspaceRole,
} from "@ghost/domain";
import type { AdminWorkspaceOverview, AppStore } from "../../lib/store";
import { mensagemDeErro } from "../../lib/copy";
import { useToast } from "../ToastProvider";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import InviteMemberModal from "./InviteMemberModal";
import {
  WORKSPACE_ROLE_LABELS,
  formatDateTimePt,
  getInitials,
} from "./adminTypes";

interface AdminWorkspacesTabProps {
  workspaces: AdminWorkspaceOverview[];
  fallbackWorkspace: Workspace | null;
  selectedWorkspaceId: string | null;
  onSelectWorkspace: (workspaceId: string) => void;
  onRefreshWorkspaces: () => Promise<void>;
  store: AppStore;
  currentUserId: string;
}

export default function AdminWorkspacesTab({
  workspaces,
  fallbackWorkspace,
  selectedWorkspaceId,
  onSelectWorkspace,
  onRefreshWorkspaces,
  store,
  currentUserId,
}: AdminWorkspacesTabProps) {
  const toast = useToast();

  const [wsSearch, setWsSearch] = useState("");
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);

  const [memberSearch, setMemberSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | WorkspaceRole>("all");

  const [updatingMember, setUpdatingMember] = useState<Record<string, boolean>>({});
  const [revokingInvite, setRevokingInvite] = useState<Record<string, boolean>>({});
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviting, setInviting] = useState(false);

  const [pendingRoleChange, setPendingRoleChange] = useState<{
    member: WorkspaceMember;
    newRole: WorkspaceRole;
  } | null>(null);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<WorkspaceMember | null>(null);
  const [pendingRevokeInvitation, setPendingRevokeInvitation] =
    useState<WorkspaceInvitation | null>(null);

  // Quota / credits adjustment form
  const [quotaTokensInput, setQuotaTokensInput] = useState("");
  const [creditDeltaInput, setCreditDeltaInput] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustingQuota, setAdjustingQuota] = useState(false);

  const effectiveWorkspaceId =
    selectedWorkspaceId ?? workspaces[0]?.id ?? fallbackWorkspace?.id ?? null;

  const selectedOverview: AdminWorkspaceOverview | null =
    workspaces.find((w) => w.id === effectiveWorkspaceId) ??
    (fallbackWorkspace && fallbackWorkspace.id === effectiveWorkspaceId
      ? {
          id: fallbackWorkspace.id,
          name: fallbackWorkspace.name,
          persona: fallbackWorkspace.persona,
          ownerId: null,
          aiQuotaMonthlyTokens: fallbackWorkspace.aiQuotaMonthlyTokens,
          aiQuotaUsedTokens: fallbackWorkspace.aiQuotaUsedTokens,
          createdAt: fallbackWorkspace.createdAt,
          activePlan: "free",
          memberCount: members.length,
          pendingBillingCount: 0,
          creditBalance: 0,
        }
      : null);

  const loadWorkspaceDetails = useCallback(
    async (wsId: string, forceRefresh = false) => {
      setLoadingMembers(true);
      setMembersError(null);
      try {
        const [mems, invs] = await Promise.all([
          store.listWorkspaceMembers(wsId, { forceRefresh }),
          store.listPendingInvitations(wsId),
        ]);
        setMembers(mems);
        setInvitations(invs);
      } catch (err) {
        setMembersError(
          mensagemDeErro(err, "Não foi possível carregar os membros deste workspace."),
        );
      } finally {
        setLoadingMembers(false);
      }
    },
    [store],
  );

  useEffect(() => {
    if (!effectiveWorkspaceId) return;
    setMemberSearch("");
    setRoleFilter("all");
    void loadWorkspaceDetails(effectiveWorkspaceId, false);
  }, [effectiveWorkspaceId, loadWorkspaceDetails]);

  useEffect(() => {
    if (selectedOverview) {
      setQuotaTokensInput(String(selectedOverview.aiQuotaMonthlyTokens));
    } else {
      setQuotaTokensInput("");
    }
    setCreditDeltaInput("");
    setAdjustReason("");
  }, [effectiveWorkspaceId, selectedOverview?.aiQuotaMonthlyTokens]);

  const wsQuery = wsSearch.trim().toLowerCase();
  const filteredWorkspaces = workspaces.filter((w) => {
    if (!wsQuery) return true;
    const personaLabel = (CAREER_LEVEL_LABELS[w.persona] ?? w.persona).toLowerCase();
    const planLabel = (PLANS[w.activePlan]?.label ?? w.activePlan).toLowerCase();
    return (
      w.name.toLowerCase().includes(wsQuery) ||
      w.id.toLowerCase().includes(wsQuery) ||
      personaLabel.includes(wsQuery) ||
      planLabel.includes(wsQuery)
    );
  });

  const ownersCount = members.filter((m) => m.role === "owner").length;
  const memberQuery = memberSearch.trim().toLowerCase();
  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      !memberQuery ||
      (m.name?.toLowerCase().includes(memberQuery) ?? false) ||
      (m.email?.toLowerCase().includes(memberQuery) ?? false);
    const matchesRole = roleFilter === "all" || m.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const handleRoleSelectChange = (member: WorkspaceMember, newRole: WorkspaceRole) => {
    if (newRole === member.role) return;
    if (member.userId === currentUserId && newRole !== "owner") {
      toast.error("Não podes alterar o teu próprio papel de proprietário.");
      return;
    }
    if (member.role === "owner" && newRole !== "owner" && ownersCount <= 1) {
      toast.error("Não é possível despromover o último proprietário do workspace.");
      return;
    }
    setPendingRoleChange({ member, newRole });
  };

  const applyRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    if (!effectiveWorkspaceId) return;
    setUpdatingMember((prev) => ({ ...prev, [member.id]: true }));
    try {
      const updated = await store.updateWorkspaceMemberRole(
        effectiveWorkspaceId,
        member.id,
        newRole,
        currentUserId,
      );
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      toast.success(
        `Papel de ${member.name ?? member.email ?? "membro"} atualizado para ${WORKSPACE_ROLE_LABELS[newRole]}.`,
      );
    } catch (e) {
      toast.error(
        mensagemDeErro(e, "Não foi possível alterar o papel deste membro. Tenta outra vez."),
      );
    } finally {
      setUpdatingMember((prev) => ({ ...prev, [member.id]: false }));
    }
  };

  const handleRemoveMember = async (member: WorkspaceMember) => {
    if (!effectiveWorkspaceId) return;
    if (member.userId === currentUserId) {
      toast.error("Não podes remover-te a ti próprio do workspace.");
      return;
    }
    if (member.role === "owner" && ownersCount <= 1) {
      toast.error("Não é possível remover o último proprietário do workspace.");
      return;
    }

    setUpdatingMember((prev) => ({ ...prev, [member.id]: true }));
    try {
      await store.removeMember(member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      toast.success(
        `Membro ${member.name ?? member.email ?? "utilizador"} removido do workspace.`,
      );
      await onRefreshWorkspaces();
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover este membro."));
    } finally {
      setUpdatingMember((prev) => ({ ...prev, [member.id]: false }));
    }
  };

  const handleInviteSubmit = async (email: string, role: "member" | "admin") => {
    if (!effectiveWorkspaceId) return;
    setInviting(true);
    try {
      const result = await store.inviteMember({
        workspaceId: effectiveWorkspaceId,
        email,
        role,
      });
      if (result.status === "added") {
        setMembers((prev) =>
          prev.some((m) => m.id === result.member.id) ? prev : [...prev, result.member],
        );
        toast.success(`Membro ${email} adicionado ao workspace.`);
      } else {
        setInvitations((prev) =>
          prev.some((i) => i.id === result.invitation.id)
            ? prev
            : [result.invitation, ...prev],
        );
        toast.success(
          `Convite enviado para ${result.invitation.email}. Fica pendente até a pessoa criar conta.`,
        );
      }
      setShowInviteModal(false);
      await onRefreshWorkspaces();
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível enviar o convite."));
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvitation = async (inv: WorkspaceInvitation) => {
    setRevokingInvite((prev) => ({ ...prev, [inv.id]: true }));
    try {
      await store.revokeInvitation(inv.id);
      setInvitations((prev) => prev.filter((i) => i.id !== inv.id));
      toast.success(`Convite para ${inv.email} revogado.`);
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível revogar o convite."));
    } finally {
      setRevokingInvite((prev) => ({ ...prev, [inv.id]: false }));
    }
  };

  const handleAdjustQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveWorkspaceId || adjustingQuota) return;

    const reason = adjustReason.trim();
    if (!reason) {
      toast.error("Indica um motivo para o ajuste de quota ou créditos.");
      return;
    }

    const parsedTokens = quotaTokensInput.trim() ? Number(quotaTokensInput) : undefined;
    const parsedDelta = creditDeltaInput.trim() ? Number(creditDeltaInput) : undefined;

    if (
      (parsedTokens !== undefined && (!Number.isFinite(parsedTokens) || parsedTokens < 0)) ||
      (parsedDelta !== undefined && !Number.isFinite(parsedDelta))
    ) {
      toast.error("Verifica os valores numéricos de tokens e créditos.");
      return;
    }

    const tokensChanged =
      parsedTokens !== undefined && parsedTokens !== selectedOverview?.aiQuotaMonthlyTokens;
    const deltaChanged = parsedDelta !== undefined && parsedDelta !== 0;

    if (!tokensChanged && !deltaChanged) {
      toast.error("Altera a quota mensal de tokens ou indica um delta de créditos.");
      return;
    }

    setAdjustingQuota(true);
    try {
      await store.adjustWorkspaceQuota(effectiveWorkspaceId, {
        ...(tokensChanged ? { monthlyTokens: Math.round(parsedTokens!) } : {}),
        ...(deltaChanged ? { creditDelta: Math.round(parsedDelta!) } : {}),
        reason,
      });
      toast.success("Quota e créditos do workspace atualizados.");
      setCreditDeltaInput("");
      setAdjustReason("");
      await onRefreshWorkspaces();
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível ajustar a quota/créditos."));
    } finally {
      setAdjustingQuota(false);
    }
  };

  const activeWorkspaceName = selectedOverview?.name ?? fallbackWorkspace?.name ?? "Workspace";

  return (
    <div className="space-y-6">
      <h2 className="sr-only">Workspaces e Membros</h2>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Searchable Workspaces Directory */}
        <section
          aria-label="Lista de workspaces"
          className="lg:col-span-5 bg-surface-container border border-outline-variant rounded-md overflow-hidden"
        >
          <div className="p-4 border-b border-outline-variant bg-surface-container-low space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-sans text-sm font-semibold text-on-surface">
                Workspaces ({workspaces.length})
              </h3>
            </div>
            <div className="relative">
              <label htmlFor="admin-workspaces-search" className="sr-only">
                Pesquisar workspaces
              </label>
              <Icon
                icon={Search}
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none"
              />
              <input
                id="admin-workspaces-search"
                type="search"
                value={wsSearch}
                onChange={(e) => setWsSearch(e.target.value)}
                placeholder="Pesquisar workspace, plano ou persona..."
                className="w-full pl-9 pr-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
              />
            </div>
          </div>

          {filteredWorkspaces.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-[13px] text-on-surface-variant">
                Nenhum workspace corresponde à pesquisa.
              </p>
              {wsSearch && (
                <button
                  type="button"
                  onClick={() => setWsSearch("")}
                  className="px-3 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface"
                >
                  Limpar pesquisa
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-outline-variant max-h-[600px] overflow-y-auto">
              {filteredWorkspaces.map((w) => {
                const isSelected = w.id === effectiveWorkspaceId;
                const isUnlimited = w.activePlan === "platinum" || w.creditBalance >= 999_000;
                const planLabel = PLANS[w.activePlan]?.label ?? w.activePlan;
                const personaLabel = CAREER_LEVEL_LABELS[w.persona] ?? w.persona;

                return (
                  <li key={w.id}>
                    <button
                      type="button"
                      onClick={() => onSelectWorkspace(w.id)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full text-left p-4 transition-colors ${
                        isSelected
                          ? "bg-primary/[0.07] border-l-2 border-l-primary"
                          : "hover:bg-surface-container-low/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-on-surface truncate">
                            {w.name}
                          </p>
                          <p className="text-xs text-on-surface-variant mt-0.5">
                            {personaLabel}
                          </p>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-xs text-xs font-medium bg-surface-container-low border border-outline-variant text-on-surface">
                          {planLabel}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant font-mono tabular-nums">
                        <span>
                          Créditos: {isUnlimited ? "Ilimitado" : w.creditBalance}
                        </span>
                        <span>
                          IA: {w.aiQuotaUsedTokens.toLocaleString("pt-PT")}/
                          {w.aiQuotaMonthlyTokens.toLocaleString("pt-PT")}
                        </span>
                        <span>{w.memberCount} mem.</span>
                        {w.pendingBillingCount > 0 && (
                          <span className="text-warning font-semibold">
                            {w.pendingBillingCount} fat. pend.
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Selected Workspace Detail */}
        <div className="lg:col-span-7 space-y-6">
          {selectedOverview ? (
            <>
              {/* Workspace Summary Header */}
              <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-sm bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary shrink-0">
                      <Icon icon={Building} size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-sans text-lg font-semibold text-on-surface truncate">
                          {selectedOverview.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded-xs text-xs font-medium bg-surface-container-low border border-outline-variant text-on-surface-variant">
                          {PLANS[selectedOverview.activePlan]?.label ?? selectedOverview.activePlan}
                        </span>
                      </div>
                      <p className="text-[13px] text-on-surface-variant mt-0.5">
                        {CAREER_LEVEL_LABELS[selectedOverview.persona] ?? selectedOverview.persona} ·{" "}
                        <span className="font-mono text-xs">{selectedOverview.id.slice(0, 8)}</span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors"
                  >
                    <Icon icon={UserPlus} size={15} />
                    <span>Convidar Membro</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-outline-variant text-[13px]">
                  <div className="rounded-sm bg-surface-container-low px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <Icon icon={Coins} size={13} />
                      <span>Saldo de créditos</span>
                    </div>
                    <p className="mt-1 font-mono font-semibold text-on-surface tabular-nums">
                      {selectedOverview.activePlan === "platinum" ||
                      selectedOverview.creditBalance >= 999_000
                        ? "Ilimitado"
                        : `${selectedOverview.creditBalance} créditos`}
                    </p>
                  </div>

                  <div className="rounded-sm bg-surface-container-low px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <Icon icon={Cpu} size={13} />
                      <span>Quota mensal de IA</span>
                    </div>
                    <p className="mt-1 font-mono font-semibold text-on-surface tabular-nums">
                      {selectedOverview.aiQuotaUsedTokens.toLocaleString("pt-PT")} /{" "}
                      {selectedOverview.aiQuotaMonthlyTokens.toLocaleString("pt-PT")}
                    </p>
                  </div>

                  <div className="rounded-sm bg-surface-container-low px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <Icon icon={Users} size={13} />
                      <span>Equipa &amp; Convites</span>
                    </div>
                    <p className="mt-1 font-mono font-semibold text-on-surface tabular-nums">
                      {members.length} {members.length === 1 ? "membro" : "membros"} ·{" "}
                      {invitations.length} {invitations.length === 1 ? "convite" : "convites"}
                    </p>
                  </div>
                </div>
              </section>

              {/* Members Section */}
              <section className="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
                <div className="p-4 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative w-full sm:w-64">
                    <label htmlFor="admin-member-search" className="sr-only">
                      Filtrar membros por nome ou email
                    </label>
                    <Icon
                      icon={Search}
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none"
                    />
                    <input
                      id="admin-member-search"
                      type="search"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Filtrar por nome ou email..."
                      className="w-full pl-9 pr-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
                    />
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-[13px] overflow-x-auto">
                    {(["all", "owner", "admin", "member"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRoleFilter(r)}
                        aria-pressed={roleFilter === r}
                        className={`px-2.5 py-1 rounded-xs font-medium whitespace-nowrap transition-colors ${
                          roleFilter === r
                            ? "bg-primary text-primary-foreground"
                            : "text-on-surface-variant hover:text-on-surface"
                        }`}
                      >
                        {r === "all"
                          ? `Todos (${members.length})`
                          : r === "owner"
                            ? "Proprietários"
                            : r === "admin"
                              ? "Administradores"
                              : "Membros"}
                      </button>
                    ))}
                  </div>
                </div>

                {membersError ? (
                  <div role="alert" className="p-6 text-center space-y-3">
                    <p className="text-sm text-error">{membersError}</p>
                    <button
                      type="button"
                      onClick={() =>
                        effectiveWorkspaceId && void loadWorkspaceDetails(effectiveWorkspaceId, true)
                      }
                      className="px-4 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : loadingMembers ? (
                  <div
                    role="status"
                    aria-busy="true"
                    aria-label="A carregar membros do workspace"
                    className="p-4 space-y-3"
                  >
                    {[1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="h-12 rounded-sm bg-surface-container-low animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="py-12 px-6 text-center space-y-3">
                    <p className="text-[13px] text-on-surface-variant">
                      Nenhum membro encontrado para os filtros atuais.
                    </p>
                    {(memberSearch || roleFilter !== "all") && (
                      <button
                        type="button"
                        onClick={() => {
                          setMemberSearch("");
                          setRoleFilter("all");
                        }}
                        className="px-4 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                      >
                        Limpar filtros
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <caption className="sr-only">
                        Membros do workspace {activeWorkspaceName}
                      </caption>
                      <thead>
                        <tr className="bg-surface-container-low border-b border-outline-variant text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                          <th scope="col" className="py-3 px-4">
                            Membro
                          </th>
                          <th scope="col" className="py-3 px-4">
                            Papel
                          </th>
                          <th scope="col" className="py-3 px-4">
                            Adesão
                          </th>
                          <th scope="col" className="py-3 px-4 text-right">
                            Ações
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {filteredMembers.map((m) => {
                          const isSelf = m.userId === currentUserId;
                          const isLastOwner = m.role === "owner" && ownersCount <= 1;
                          const isUpdating = Boolean(updatingMember[m.id]);
                          const initials = getInitials(m.name, m.email);

                          return (
                            <tr
                              key={m.id}
                              className="hover:bg-surface-container-low/50 transition-colors"
                            >
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-full bg-surface-container-low text-primary border border-outline-variant flex items-center justify-center font-semibold text-xs shrink-0">
                                    {initials}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-medium text-on-surface">
                                        {m.name || m.email || "Utilizador sem nome"}
                                      </span>
                                      {isSelf && (
                                        <span className="rounded-xs bg-primary/10 text-primary px-1.5 py-0.5 text-xs font-medium">
                                          Tu
                                        </span>
                                      )}
                                      {isLastOwner && (
                                        <span className="rounded-xs bg-surface-container-low border border-outline-variant text-on-surface-variant px-1.5 py-0.5 text-xs">
                                          Último owner
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-xs text-on-surface-variant block truncate">
                                      {m.email ?? m.userId}
                                    </span>
                                  </div>
                                </div>
                              </td>

                              <td className="py-3.5 px-4">
                                {isSelf ? (
                                  <span className="inline-flex items-center gap-1.5 text-[13px] text-on-surface-variant bg-surface-container-low px-2.5 py-1 rounded-sm border border-outline-variant">
                                    <span className="font-semibold text-on-surface">
                                      {m.role}
                                    </span>
                                    <span className="text-xs text-primary">(és tu)</span>
                                  </span>
                                ) : (
                                  <>
                                    <label htmlFor={`role-select-${m.id}`} className="sr-only">
                                      Papel de {m.name ?? m.email ?? "membro"}
                                    </label>
                                    <select
                                      id={`role-select-${m.id}`}
                                      value={m.role}
                                      disabled={isUpdating}
                                      onChange={(e) =>
                                        handleRoleSelectChange(
                                          m,
                                          e.target.value as WorkspaceRole,
                                        )
                                      }
                                      className="rounded-sm border border-outline-variant bg-surface-container px-2.5 h-8 text-[13px] text-on-surface focus:border-primary disabled:opacity-50"
                                    >
                                      <option value="owner">Owner</option>
                                      <option value="admin">Admin</option>
                                      <option value="member">Member</option>
                                    </select>
                                  </>
                                )}
                              </td>

                              <td className="py-3.5 px-4 font-mono text-xs text-on-surface-variant tabular-nums">
                                {formatDateTimePt(m.createdAt)}
                              </td>

                              <td className="py-3.5 px-4 text-right">
                                <button
                                  type="button"
                                  disabled={isUpdating || isSelf || isLastOwner}
                                  onClick={() => setPendingRemoveMember(m)}
                                  title={
                                    isLastOwner
                                      ? "Não é possível remover o último proprietário"
                                      : isSelf
                                        ? "Não podes remover a tua própria conta"
                                        : "Remover membro do workspace"
                                  }
                                  aria-label={`Remover ${m.name ?? m.email ?? "membro"}`}
                                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-sm border border-error/30 bg-surface text-error hover:bg-error/10 text-[13px] font-medium transition-colors disabled:opacity-40"
                                >
                                  <Icon icon={Trash2} size={13} />
                                  <span>Remover</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Pending Invitations */}
              <section className="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
                <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon icon={Mail} size={15} className="text-on-surface-variant" />
                    <h3 className="font-sans text-sm font-semibold text-on-surface">
                      Convites Pendentes ({invitations.length})
                    </h3>
                  </div>
                </div>

                {invitations.length === 0 ? (
                  <p className="p-4 text-[13px] text-on-surface-variant">
                    Sem convites pendentes neste workspace.
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant">
                    {invitations.map((inv) => (
                      <li
                        key={inv.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                      >
                        <div>
                          <p className="font-medium text-on-surface">{inv.email}</p>
                          <p className="text-xs text-on-surface-variant">
                            Papel: <span className="font-medium">{inv.role}</span> · Enviado{" "}
                            <span className="font-mono tabular-nums">
                              {formatDateTimePt(inv.createdAt)}
                            </span>
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(revokingInvite[inv.id])}
                          onClick={() => setPendingRevokeInvitation(inv)}
                          className="self-start sm:self-auto px-3 h-8 rounded-sm border border-outline-variant bg-surface hover:bg-surface-container-low text-[13px] font-medium text-error transition-colors disabled:opacity-50"
                        >
                          {revokingInvite[inv.id] ? "A revogar..." : "Revogar"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Adjust Quota / Credits */}
              <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-outline-variant pb-3">
                  <Icon icon={SlidersHorizontal} size={16} className="text-primary" />
                  <h3 className="font-sans text-sm font-semibold text-on-surface">
                    Ajustar Quota / Créditos
                  </h3>
                </div>

                <form onSubmit={(e) => void handleAdjustQuota(e)} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="admin-adjust-monthly-tokens"
                        className="block text-[13px] font-medium text-on-surface mb-1"
                      >
                        Quota mensal de tokens IA
                      </label>
                      <input
                        id="admin-adjust-monthly-tokens"
                        type="number"
                        min={0}
                        step={1000}
                        value={quotaTokensInput}
                        onChange={(e) => setQuotaTokensInput(e.target.value)}
                        className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="admin-adjust-credit-delta"
                        className="block text-[13px] font-medium text-on-surface mb-1"
                      >
                        Delta de créditos (ex.: +50 ou -10)
                      </label>
                      <input
                        id="admin-adjust-credit-delta"
                        type="number"
                        step={1}
                        value={creditDeltaInput}
                        onChange={(e) => setCreditDeltaInput(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-adjust-reason"
                      className="block text-[13px] font-medium text-on-surface mb-1"
                    >
                      Motivo do ajuste (obrigatório)
                    </label>
                    <input
                      id="admin-adjust-reason"
                      type="text"
                      required
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value)}
                      placeholder="Ex.: Compensação de suporte técnico ou pacote corporativo."
                      className="w-full px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={adjustingQuota || !adjustReason.trim()}
                      className="px-4 h-9 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors disabled:opacity-50"
                    >
                      {adjustingQuota ? "A aplicar..." : "Aplicar ajuste"}
                    </button>
                  </div>
                </form>
              </section>
            </>
          ) : (
            <div className="bg-surface-container border border-outline-variant rounded-md p-8 text-center text-sm text-on-surface-variant">
              Seleciona um workspace à esquerda para gerir membros, convites e quotas.
            </div>
          )}
        </div>
      </div>

      {/* Modal Convidar Membro */}
      <InviteMemberModal
        open={showInviteModal}
        workspaceName={activeWorkspaceName}
        inviting={inviting}
        onClose={() => setShowInviteModal(false)}
        onSubmit={handleInviteSubmit}
      />

      {/* Confirmação de Alteração de Papel (sempre via ConfirmDialog) */}
      <ConfirmDialog
        open={pendingRoleChange !== null}
        title={
          pendingRoleChange?.newRole === "owner"
            ? "Promover membro para Proprietário?"
            : "Confirmar alteração de papel?"
        }
        description={
          pendingRoleChange
            ? `${
                pendingRoleChange.member.name ??
                pendingRoleChange.member.email ??
                "Este membro"
              } passará de ${WORKSPACE_ROLE_LABELS[pendingRoleChange.member.role] ?? pendingRoleChange.member.role} para ${
                WORKSPACE_ROLE_LABELS[pendingRoleChange.newRole] ?? pendingRoleChange.newRole
              } em ${activeWorkspaceName}.`
            : undefined
        }
        variant={pendingRoleChange?.newRole === "owner" ? "danger" : "warning"}
        confirmLabel={
          pendingRoleChange?.newRole === "owner"
            ? "Confirmar promoção"
            : "Confirmar alteração"
        }
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingRoleChange) return;
          const { member, newRole } = pendingRoleChange;
          setPendingRoleChange(null);
          void applyRoleChange(member, newRole);
        }}
        onCancel={() => setPendingRoleChange(null)}
      />

      {/* Confirmação de Remoção de Membro */}
      <ConfirmDialog
        open={pendingRemoveMember !== null}
        title="Remover membro do workspace?"
        description={
          pendingRemoveMember
            ? `${
                pendingRemoveMember.name ?? pendingRemoveMember.email ?? "Este membro"
              } perderá imediatamente o acesso ao workspace ${activeWorkspaceName}.`
            : undefined
        }
        variant="danger"
        confirmLabel="Confirmar remoção"
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingRemoveMember) return;
          const target = pendingRemoveMember;
          setPendingRemoveMember(null);
          void handleRemoveMember(target);
        }}
        onCancel={() => setPendingRemoveMember(null)}
      />

      {/* Confirmação de Revogação de Convite */}
      <ConfirmDialog
        open={pendingRevokeInvitation !== null}
        title="Revogar convite pendente?"
        description={
          pendingRevokeInvitation
            ? `O convite enviado para ${pendingRevokeInvitation.email} deixará de ser válido.`
            : undefined
        }
        variant="warning"
        confirmLabel="Revogar convite"
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingRevokeInvitation) return;
          const inv = pendingRevokeInvitation;
          setPendingRevokeInvitation(null);
          void handleRevokeInvitation(inv);
        }}
        onCancel={() => setPendingRevokeInvitation(null)}
      />
    </div>
  );
}
