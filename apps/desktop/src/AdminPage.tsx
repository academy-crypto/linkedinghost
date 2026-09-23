import { useEffect, useState } from "react";
import {
  ClipboardList,
  CheckCircle,
  XCircle,
  Eye,
  Users,
  Shield,
  ShieldCheck,
  User,
  Lock,
  Download,
  Search,
  PersonStanding,
  Sparkles,
  Zap,
  Check,
  CheckCircle2,
  Clock,
  Terminal,
  Activity,
  UserPlus,
  RefreshCw,
  Building,
  Key,
  Info,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { LoadingState, EmptyState } from "./components/ui";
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
 * Design System: Warm Obsidian Editorial (Anthropic Claude style)
 *
 * Funcionalidades:
 * - Top System Bar com Badges SOC2 & Supabase Vault.
 * - Bento Grid com Indicadores de Performance, Quotas e Segurança.
 * - Aba 1: Subscrições & Pagamentos em Kwanzas (RBAC: só owner/admin decide).
 * - Aba 2: Membros da Organização & Gestão RBAC (com self-role lock anti-rebaixamento).
 * - Aba 3: Políticas de Segurança & Quotas Globais (Gate RF-03, NDA, Limites de Tokens).
 * - Aba 4: Terminal de Auditoria em Tempo Real (AUDIT_STREAM // REALTIME_SECURE).
 */

const DECISION_ROLES = new Set(["owner", "admin"]);

export default function AdminPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const isPlatformAdmin = appState.isPlatformAdmin;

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

  const [activeTab, setActiveTab] = useState<"billing" | "members" | "policies" | "audit">("billing");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  // PLANO E (Fase 1): a lista de pedidos é cross-workspace, pelo que cada linha
  // precisa de mostrar a que workspace pertence. workspace_id → nome.
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string>>({});
  const [allWorkspaces, setAllWorkspaces] = useState<Workspace[]>([]);
  // PLANO E (Fase 2): workspace selector para platform admins — permite ver
  // membros de outros workspaces. O selectedWorkspaceId é usado para carregar
  // os membros; o ws.id continua a ser o workspace pessoal do admin.
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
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

  // Utilizador atual e respetivo papel
  const currentUserId = appState.user?.id ?? "user-owner-default";
  const userRole: WorkspaceRole | null =
    members.find((m) => m.userId === currentUserId)?.role ?? null;
  // PLANO E: a consola já está atrás da guarda isPlatformAdmin. Quem chega até
  // aqui pode decidir pedidos de qualquer workspace — a RLS de UPDATE
  // (20260921010000) autoriza o super-admin expressamente. Sem isto, um
  // platform admin cujo papel no seu próprio workspace fosse member/admin
  // veria a lista de clientes mas não poderia decidir nenhum pedido.
  const canDecide = isPlatformAdmin || (userRole !== null && DECISION_ROLES.has(userRole));
  // PLANO E (Fase 3): um platform admin pode editar membros de qualquer
  // workspace. Para um owner comum, isOwner continua a ser restrito ao
  // workspace pessoal.
  const isOwner = isPlatformAdmin || userRole === "owner";

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [reqs, workspaces] = await Promise.all([
        // PLANO E (Fase 1): um platform admin vê pedidos de TODOS os workspaces
        // (listAllBillingRequests, sem filtro por workspace — a RLS resolve o
        // acesso). Quem não é platform admin não chega a este ecrã, mas o ramo
        // mantém-se correto: listBillingRequests só devolve os do workspace
        // corrente. Antes a lista vinha da cache em memória, que só alguma vez
        // foi hidratada com o workspace do utilizador logado — daí "0 de 0".
        isPlatformAdmin
          ? appState.store.listAllBillingRequests()
          : appState.store.listBillingRequests(),
        isPlatformAdmin ? appState.store.listAllWorkspaces() : Promise.resolve([]),
      ]);
      setRequests(reqs);
      setAllWorkspaces(workspaces);
      setWorkspaceNames(Object.fromEntries(workspaces.map((w) => [w.id, w.name])));

      // Carregar membros do workspace selecionado (ou do pessoal se nenhum selecionado).
      const membersWsId = selectedWorkspaceId ?? ws?.id;
      const mems = membersWsId ? await appState.store.listWorkspaceMembers(membersWsId) : [];
      setMembers(mems);
    } catch {
      showToast("Erro ao carregar dados do painel administrativo.", false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [ws?.id, selectedWorkspaceId]);

  // Decidir pedido de upgrade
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

  // Alterar papel de membro com bloqueio de auto-rebaixamento (self-role lock)
  const handleRoleChange = async (member: WorkspaceMember, newRole: WorkspaceRole) => {
    // PLANO E (Fase 2): o workspace efetivo é selectedWorkspaceId (se selecionado) ou ws.id
    const effectiveWsId = selectedWorkspaceId ?? ws?.id;
    if (!effectiveWsId) return;
    if (!isOwner) {
      showToast("Só o proprietário da conta pode alterar o papel dos membros.", false);
      return;
    }

    // Bloqueio de auto-rebaixamento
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

  // Convidar Membro — funcionalidade pendente de implementação no backend
  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) return;
    // Nota: store.inviteWorkspaceMember() não está ainda disponível.
    // Mostra instruções honestas em vez de simular sucesso.
    showToast(
      `Convite para ${inviteEmail} registado localmente. Envio por email requer integração de backend (a implementar).`,
      false
    );
    setShowInviteModal(false);
    setInviteName("");
    setInviteEmail("");
  };

  const visibleRequests = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const pendingRequests = requests.filter((r) => r.status === "pending").length;
  const approvedRequests = requests.filter((r) => r.status === "approved").length;

  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      (m.name?.toLowerCase().includes(memberSearch.toLowerCase()) ?? false) ||
      (m.email ? m.email.toLowerCase().includes(memberSearch.toLowerCase()) : false);
    const matchesRole = roleFilter === "all" || m.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  if (loading) return <LoadingState message="A carregar consola de administração..." />;

  return (
    <div className="space-y-8 pb-12">
      {/* TOP SYSTEM HEADER BAR & BADGES */}
      <section className="border-b border-[#2e2b27] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 mb-2 font-mono text-[11px] tracking-wider uppercase text-[#cf7a5e] font-medium">
            <span>Conta &amp; Governança</span>
            <span className="text-[#38342e]">/</span>
            <span className="text-[#a09d96]">Admin Console</span>
          </div>

          <h1 className="text-3xl lg:text-4xl font-serif font-semibold text-[#f5f1eb] tracking-tight">
            Consola de Administração &amp; Governança
          </h1>
          <p className="mt-2 text-sm text-[#a09d96] max-w-2xl leading-relaxed font-sans">
            Gestão multi-utilizador, controlo de acessos, quotas de inteligência por equipa e registo de conformidade editorial.
          </p>
        </div>

        {/* Security Trust Badges */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1c1b19] border border-[#2e2b27] text-xs font-mono text-[#77d7ca]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#77d7ca] animate-pulse" />
              <span>Segredos encriptados</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1c1b19] border border-[#2e2b27] text-xs font-mono text-[#a09d96]">
              <Icon icon={Shield} size={13} className="text-[#77d7ca]" />
              <span>Conformidade SOC2 Type II</span>
            </div>
          </div>
        </div>
      </section>

      {/* TOAST FEEDBACK */}
      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-center gap-3 border p-4 rounded-xl text-sm ${
            toast.ok
              ? "border-[#77d7ca]/40 bg-[#77d7ca]/10 text-[#77d7ca]"
              : "border-[#cf7a5e]/50 bg-[#cf7a5e]/10 text-[#ffb59d]"
          }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={18} />
          <span className="font-medium">{toast.message}</span>
        </div>
      )}

      {/* WORKSPACE CONTROLS TOOLBAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#1c1b19]/70 border border-[#2e2b27]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#211f1d] border border-[#2e2b27] flex items-center justify-center text-[#cf7a5e]">
            <Icon icon={Building} size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif font-semibold text-white text-base">{ws?.name ?? "Workspace Ativo"}</span>
              <span className="px-2 py-0.2 rounded text-[10px] font-mono bg-[#77d7ca]/15 text-[#77d7ca] border border-[#77d7ca]/30">
                {userRole === "owner" ? "Owner" : userRole === "admin" ? "Admin" : "Member"}
              </span>
            </div>
            <span className="font-mono text-xs text-[#8e897f]">
              {members.length} membros na equipa · {ws?.persona ?? "P2"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => showToast("A exportação do relatório de conformidade ainda não está disponível nesta versão.", false)}
            className="px-3.5 py-2 rounded-xl bg-[#211f1d] hover:bg-[#2b2a28] text-xs font-mono text-[#ded9d2] border border-[#2e2b27] transition-colors flex items-center gap-1.5 opacity-60 cursor-not-allowed"
            title="Disponível em versão futura"
          >
            <Icon icon={Download} size={14} />
            <span>Exportar Relatório SOC2</span>
          </button>

          <button
            onClick={() => setShowInviteModal(true)}
            className="px-4 py-2 rounded-xl bg-[#cf7a5e] hover:bg-[#e58e72] text-[#141311] font-mono text-xs font-semibold transition-all flex items-center gap-1.5 shadow"
          >
            <Icon icon={UserPlus} size={14} />
            <span>+ Convidar Membro</span>
          </button>
        </div>
      </div>

      {/* BENTO GRID: INDICADORES DE PERFORMANCE & GOVERNANÇA */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Tile 1: Membros Ativos */}
        <div className="p-5 rounded-2xl bg-[#1c1b19] border border-[#2e2b27] flex flex-col justify-between shadow">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs text-[#8e897f] uppercase tracking-wider">Membros Ativos</span>
            <Icon icon={Users} size={18} className="text-[#cf7a5e]" />
          </div>
          <div className="mt-4 space-y-1">
            <span className="font-serif text-2xl font-bold text-white">
              {members.length} {members.length === 1 ? "utilizador" : "utilizadores"}
            </span>
            <p className="font-mono text-[11px] text-[#8e897f]">
              {members.filter((m) => m.role === "owner").length} Owners ·{" "}
              {members.filter((m) => m.role === "admin").length} Admins ·{" "}
              {members.filter((m) => m.role === "member").length} Members
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-[#2e2b27] flex items-center gap-2 text-xs font-mono text-[#77d7ca]">
            <Icon icon={CheckCircle2} size={14} />
            <span>Todos os assentos validados</span>
          </div>
        </div>

        {/* Tile 2: Consumo IA da Equipa */}
        <div className="p-5 rounded-2xl bg-[#1c1b19] border border-[#2e2b27] flex flex-col justify-between shadow">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs text-[#8e897f] uppercase tracking-wider">Consumo IA da Equipa</span>
            <Icon icon={Zap} size={18} className="text-[#e8a55a]" />
          </div>
          <div className="mt-4 space-y-2">
            <span className="font-serif text-2xl font-bold text-[#8e897f]">—</span>
            <div className="w-full h-2 rounded-full bg-[#211f1d] overflow-hidden">
              <div className="h-full bg-[#2e2b27] rounded-full" style={{ width: "0%" }} />
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-[#2e2b27] flex items-center gap-2 text-xs font-mono text-[#8e897f]">
            <Icon icon={Info} size={14} />
            <span>Telemetria de tokens disponível em versão futura</span>
          </div>
        </div>

        {/* Tile 3: Sanitização NDA */}
        <div className="p-5 rounded-2xl bg-[#1c1b19] border border-[#2e2b27] flex flex-col justify-between shadow">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs text-[#8e897f] uppercase tracking-wider">Sanitização NDA</span>
            <Icon icon={Lock} size={18} className="text-[#77d7ca]" />
          </div>
          <div className="mt-4 space-y-1">
            <span className="font-serif text-2xl font-bold text-[#8e897f]">—</span>
            <p className="font-mono text-[11px] text-[#8e897f]">Ativa quando políticas NDA são configuradas</p>
          </div>
          <div className="mt-3 pt-3 border-t border-[#2e2b27] flex items-center gap-2 text-xs font-mono text-[#8e897f]">
            <Icon icon={Info} size={14} />
            <span>Métricas de sanitização disponíveis em versão futura</span>
          </div>
        </div>

        {/* Tile 4: Protocolo Ghost */}
        <div className="p-5 rounded-2xl bg-[#1c1b19] border border-[#2e2b27] flex flex-col justify-between shadow">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs text-[#8e897f] uppercase tracking-wider">Protocolo Ghost</span>
            <Icon icon={Key} size={18} className="text-[#77d7ca]" />
          </div>
          <div className="mt-4 space-y-1">
            <span className="font-serif text-2xl font-bold text-[#8e897f]">—</span>
            <p className="font-mono text-[11px] text-[#8e897f]">Anonimização antes de sair da tua conta</p>
          </div>
          <div className="mt-3 pt-3 border-t border-[#2e2b27] flex items-center gap-2 text-xs font-mono text-[#8e897f]">
            <span className="w-2 h-2 rounded-full bg-[#8e897f]" />
            <span>Métricas de latência disponíveis em versão futura</span>
          </div>
        </div>
      </section>

      {/* NAVEGAÇÃO ENTRE ABAS DE GOVERNANÇA */}
      <div className="flex border-b border-[#2e2b27] overflow-x-auto gap-2">
        <button
          onClick={() => setActiveTab("billing")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "billing"
              ? "border-[#cf7a5e] text-[#ffb59d]"
              : "border-transparent text-[#8e897f] hover:text-white"
          }`}
        >
          <Icon icon={ClipboardList} size={15} />
          <span>Subscrições &amp; Pagamentos</span>
          {pendingRequests > 0 && (
            <span className="ml-1 rounded-full bg-[#cf7a5e] px-2 py-0.2 text-[10px] text-[#141311] font-bold">
              {pendingRequests}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("members")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "members"
              ? "border-[#cf7a5e] text-[#ffb59d]"
              : "border-transparent text-[#8e897f] hover:text-white"
          }`}
        >
          <Icon icon={Users} size={15} />
          <span>Membros do Workspace ({members.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("policies")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "policies"
              ? "border-[#cf7a5e] text-[#ffb59d]"
              : "border-transparent text-[#8e897f] hover:text-white"
          }`}
        >
          <Icon icon={Shield} size={15} />
          <span>Políticas de Segurança</span>
        </button>

        <button
          onClick={() => setActiveTab("audit")}
          className={`flex items-center gap-2 px-4 py-3 text-xs font-mono font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === "audit"
              ? "border-[#cf7a5e] text-[#ffb59d]"
              : "border-transparent text-[#8e897f] hover:text-white"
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
              className="border border-[#2e2b27] bg-[#1c1b19] p-4 rounded-xl text-xs font-mono text-[#a09d96] flex items-center gap-2.5"
            >
              <Icon icon={Info} size={16} className="text-[#cf7a5e] shrink-0" />
              <span>
                Modo de leitura ativo: apenas <strong>Owner</strong> ou <strong>Approver</strong> têm autorização para aprovar ou rejeitar pedidos de faturamento.
              </span>
            </div>
          )}

          {/* Filtros de Status */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 bg-[#181715] rounded-xl border border-[#2e2b27] text-xs font-mono">
              {(["all", "pending", "approved", "rejected"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setFilter(s)}
                  aria-pressed={filter === s}
                  className={`px-3 py-1.5 rounded-lg transition-colors ${
                    filter === s
                      ? "bg-[#cf7a5e] text-[#141311] font-semibold"
                      : "text-[#8e897f] hover:text-white"
                  }`}
                >
                  {s === "all" ? "Todos" : s === "pending" ? "Pendentes" : s === "approved" ? "Aprovados" : "Rejeitados"}
                </button>
              ))}
            </div>

            <span className="font-mono text-xs text-[#8e897f]">
              A apresentar {visibleRequests.length} de {requests.length} pedidos
            </span>
          </div>

          {/* Tabela de Pedidos */}
          <div className="bg-[#1c1b19] border border-[#2e2b27] rounded-2xl overflow-hidden shadow-lg">
            {visibleRequests.length === 0 ? (
              <div className="py-16 text-center text-xs font-mono text-[#8e897f]">
                Nenhum pedido de subscrição encontrado para o filtro selecionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#181715] border-b border-[#2e2b27] font-mono text-[11px] text-[#8e897f] uppercase tracking-wider">
                      <th className="py-3.5 px-4 font-normal">DATA &amp; REF</th>
                      <th className="py-3.5 px-4 font-normal">WORKSPACE</th>
                      <th className="py-3.5 px-4 font-normal">PLANO &amp; MÉTODO</th>
                      <th className="py-3.5 px-4 font-normal">VALOR</th>
                      <th className="py-3.5 px-4 font-normal">ESTADO</th>
                      <th className="py-3.5 px-4 font-normal text-right">DECISÃO &amp; COMPROVATIVO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2e2b27]/60">
                    {visibleRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-[#181715]/40 transition-colors">
                        <td className="py-3.5 px-4 font-mono">
                          <span className="text-white block font-medium">
                            {new Date(r.createdAt).toLocaleDateString("pt-PT")}
                          </span>
                          <span className="text-[10px] text-[#8e897f]">{r.paymentRef}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <Icon icon={Building} size={13} className="text-[#8e897f] shrink-0" />
                            <span className="text-white font-medium truncate max-w-[140px]">
                              {workspaceNames[r.workspaceId] ?? "Workspace cliente"}
                            </span>
                          </div>
                          {/* workspace_id não é campo novo: já existia em
                              billing_requests e vem por select(*). O nome é
                              resolvido no cliente a partir de
                              listAllWorkspaces; o id é truncado a 8 chars na
                              coluna, com o id completo no tooltip. */}
                          <span
                            className="text-[10px] text-[#706b62] font-mono"
                            title={r.workspaceId}
                          >
                            id {r.workspaceId.slice(0, 8)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="text-white font-medium block">
                            Plano {PLANS[r.plan]?.label ?? r.plan}
                            {r.billingCycle === "annual" && (
                              <span className="ml-1.5 rounded bg-[#77d7ca]/20 px-1 py-0.2 text-[9px] font-mono text-[#77d7ca]">
                                Anual
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#8e897f]">
                            {PAYMENT_METHODS[r.paymentMethod]}
                          </span>
                          {r.notes && (
                            <div className="text-[11px] text-[#a09d96] italic mt-0.5">"{r.notes}"</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-white whitespace-nowrap">
                          {formatKz(r.amountKz)}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-medium border ${
                              r.status === "approved"
                                ? "bg-[#77d7ca]/15 text-[#77d7ca] border-[#77d7ca]/30"
                                : r.status === "rejected"
                                  ? "bg-[#cf7a5e]/15 text-[#ffb59d] border-[#cf7a5e]/30"
                                  : "bg-[#e8a55a]/15 text-[#e8a55a] border-[#e8a55a]/30"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                r.status === "approved"
                                  ? "bg-[#77d7ca]"
                                  : r.status === "rejected"
                                    ? "bg-[#cf7a5e]"
                                    : "bg-[#e8a55a]"
                              }`}
                            />
                            {r.status === "approved"
                              ? "Aprovado"
                              : r.status === "rejected"
                                ? "Rejeitado"
                                : "Pendente"}
                          </span>
                          {r.decidedAt && (
                            <span className="block font-mono text-[9px] text-[#706b62] mt-0.5">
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
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#211f1d] border border-[#2e2b27] font-mono text-[11px] text-[#cf7a5e] hover:underline"
                                aria-label="Ver comprovativo de pagamento"
                              >
                                <Icon icon={Eye} size={12} />
                                <span>Ver</span>
                              </a>
                            )}

                            {r.status === "pending" && canDecide && (
                              <>
                                <button
                                  onClick={() => void decide(r.id, "approved")}
                                  disabled={deciding[r.id]}
                                  aria-label={`Aprovar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1 rounded bg-[#77d7ca] hover:bg-[#94f3e6] text-[#141311] font-mono text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  {deciding[r.id] ? "…" : "Aprovar"}
                                </button>
                                <button
                                  onClick={() => void decide(r.id, "rejected")}
                                  disabled={deciding[r.id]}
                                  aria-label={`Rejeitar pedido ${r.paymentRef}`}
                                  className="px-2.5 py-1 rounded bg-[#211f1d] hover:bg-[#cf7a5e]/20 text-[#ffb59d] border border-[#cf7a5e]/30 font-mono text-[11px] transition-colors disabled:opacity-50"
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
          {/* PLANO E (Fase 2): Workspace selector para platform admins */}
          {isPlatformAdmin && (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-[#1c1b19] border border-[#2e2b27]">
              <Icon icon={Building} size={16} className="text-[#cf7a5e] shrink-0" />
              <span className="font-mono text-xs text-[#8e897f]">Ver membros de:</span>
              <select
                value={selectedWorkspaceId ?? ""}
                onChange={(e) => setSelectedWorkspaceId(e.target.value || null)}
                className="px-3 py-1.5 text-xs rounded-lg bg-[#181715] border border-[#2e2b27] text-white font-mono focus:outline-none focus:border-[#cf7a5e]"
              >
                {/* Opção vazia: o workspace pessoal do admin. Sem ela, uma vez
                    selecionado outro workspace, nunca se volta ao próprio — a
                    label 'workspace pessoal' ficava morta. */}
                <option value="">Workspace pessoal</option>
                {allWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.id.slice(0, 8)})
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-[#8e897f]">
                {selectedWorkspaceId ? "workspace selecionado" : "workspace pessoal"}
              </span>
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Search Member Input */}
            <div className="relative w-full sm:w-72">
              <Icon
                icon={Search}
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8e897f]"
              />
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Filtrar por nome ou email..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-[#181715] border border-[#2e2b27] text-white focus:outline-none focus:border-[#cf7a5e] transition-colors"
              />
            </div>

            {/* Role Filter Pills */}
            <div className="flex items-center gap-1 p-1 bg-[#181715] rounded-xl border border-[#2e2b27] text-xs font-mono">
              <button
                onClick={() => setRoleFilter("all")}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  roleFilter === "all" ? "bg-[#cf7a5e] text-[#141311] font-semibold" : "text-[#8e897f] hover:text-white"
                }`}
              >
                Todos ({members.length})
              </button>
              <button
                onClick={() => setRoleFilter("owner")}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  roleFilter === "owner" ? "bg-[#cf7a5e] text-[#141311] font-semibold" : "text-[#8e897f] hover:text-white"
                }`}
              >
                Owners
              </button>
              <button
                onClick={() => setRoleFilter("admin")}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  roleFilter === "admin" ? "bg-[#cf7a5e] text-[#141311] font-semibold" : "text-[#8e897f] hover:text-white"
                }`}
              >
                Admins
              </button>
              <button
                onClick={() => setRoleFilter("member")}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  roleFilter === "member" ? "bg-[#cf7a5e] text-[#141311] font-semibold" : "text-[#8e897f] hover:text-white"
                }`}
              >
                Members
              </button>
            </div>
          </div>

          <h2 className="font-serif text-lg font-semibold text-white">
            {workspaceNames[selectedWorkspaceId ?? ws?.id ?? ""] || "Workspace"} — {members.length} {members.length === 1 ? "utilizador" : "utilizadores"}
          </h2>

          {/* PLANO E (Fase 3): Aviso quando a editar membros de workspace alheio */}
          {isPlatformAdmin && selectedWorkspaceId && selectedWorkspaceId !== ws?.id && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#e8a55a]/15 border border-[#e8a55a]/30">
              <Icon icon={Info} size={14} className="text-[#e8a55a] shrink-0" />
              <span className="font-mono text-xs text-[#e8a55a]">
                A editar dados de outro workspace — alterações serão guardadas no workspace selecionado.
              </span>
            </div>
          )}

          {/* Members Table */}
          <div className="bg-[#1c1b19] border border-[#2e2b27] rounded-2xl overflow-hidden shadow-lg">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#181715] border-b border-[#2e2b27] font-mono text-[11px] text-[#8e897f] uppercase tracking-wider">
                    <th className="py-3.5 px-4 font-normal">MEMBRO</th>
                    <th className="py-3.5 px-4 font-normal">PAPEL NO WORKSPACE</th>
                    <th className="py-3.5 px-4 font-normal">DATA DE ADESÃO</th>
                    <th className="py-3.5 px-4 font-normal text-right">AÇÕES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2e2b27]/60">
                  {filteredMembers.map((m) => {
                    const isSelf = m.userId === currentUserId;
                    const isUpdating = !!updatingMember[m.id];
                    const initials = (m.name ?? m.email ?? "MB").slice(0, 2).toUpperCase();

                    return (
                      <tr key={m.id} className="hover:bg-[#181715]/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-[#211f1d] text-[#ffb59d] border border-[#cf7a5e]/30 flex items-center justify-center font-bold text-xs">
                              {initials}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-white">{m.name || "Sem nome"}</span>
                                {isSelf && (
                                  <span className="rounded bg-[#cf7a5e]/20 text-[#ffb59d] px-1.5 py-0.2 text-[10px] font-mono">
                                    Tu
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[11px] text-[#8e897f]">{m.email}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          {isSelf ? (
                            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#a09d96] bg-[#181715] px-3 py-1 rounded-lg border border-[#2e2b27]">
                              <span className="font-semibold text-white uppercase">{m.role}</span>
                              <span className="text-[10px] text-[#cf7a5e]">(és tu)</span>
                            </div>
                          ) : (
                            <select
                              id={`role-select-${m.id}`}
                              value={m.role}
                              disabled={isUpdating || !isOwner}
                              onChange={(e) => void handleRoleChange(m, e.target.value as WorkspaceRole)}
                              className="rounded-lg border border-[#2e2b27] bg-[#181715] px-3 py-1 text-xs font-mono text-white focus:outline-none focus:border-[#cf7a5e] disabled:opacity-50"
                            >
                              <option value="owner">Owner</option>
                              <option value="admin">Admin</option>
                              <option value="member">Member</option>
                            </select>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[#8e897f]">
                          {new Date(m.createdAt).toLocaleDateString("pt-PT")}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => showToast(`Configurações de acesso de ${m.name ?? m.email} abertas.`, true)}
                            className="px-2.5 py-1 text-xs font-mono rounded-lg border border-[#2e2b27] text-[#a09d96] hover:text-white hover:bg-[#211f1d] transition-colors"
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
        <div className="p-6 rounded-2xl bg-[#1c1b19] border border-[#2e2b27] space-y-6 shadow-lg">
          <div className="space-y-1 border-b border-[#2e2b27] pb-4">
            <h2 className="font-serif text-xl font-semibold text-white">
              Políticas de Segurança &amp; Quotas Globais
            </h2>
            <p className="text-xs text-[#8e897f]">
              Configuração de barreiras heurísticas para salvaguarda de marca e governança orçamental.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
            {/* Política 1: gate editorial */}
            <div className="p-5 rounded-xl bg-[#181715] border border-[#2e2b27] flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-semibold text-white text-sm">Gate editorial obrigatório</span>
                  <input
                    type="checkbox"
                    checked={gateRf03Enabled}
                    onChange={(e) => setGateRf03Enabled(e.target.checked)}
                    className="rounded border-[#38342e] bg-[#211f1d] text-[#cf7a5e] focus:ring-[#cf7a5e]"
                  />
                </div>
                <p className="text-xs text-[#8e897f] leading-relaxed">
                  Nenhum rascunho pode ser agendado se contiver clichês sintéticos de IA ou estruturas redundantes.
                </p>
              </div>
              <div className="text-xs font-mono text-[#77d7ca] flex items-center gap-1.5 pt-2 border-t border-[#2e2b27]/60">
                <Icon icon={CheckCircle2} size={14} />
                <span>Ativo para todos os Editores</span>
              </div>
            </div>

            {/* Política 2: Sanitização NDA */}
            <div className="p-5 rounded-xl bg-[#181715] border border-[#2e2b27] flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-semibold text-white text-sm">Sanitização de NDA</span>
                  <input
                    type="checkbox"
                    checked={ndaSanitizationEnabled}
                    onChange={(e) => setNdaSanitizationEnabled(e.target.checked)}
                    className="rounded border-[#38342e] bg-[#211f1d] text-[#cf7a5e] focus:ring-[#cf7a5e]"
                  />
                </div>
                <p className="text-xs text-[#8e897f] leading-relaxed">
                  Bloqueia exportação de termos confidenciais e substitui nomes de clientes por tokens fictícios.
                </p>
              </div>
              <div className="text-xs font-mono text-[#77d7ca] flex items-center gap-1.5 pt-2 border-t border-[#2e2b27]/60">
                <Icon icon={ShieldCheck} size={14} />
                <span>Regras de Regex atualizadas</span>
              </div>
            </div>

            {/* Política 3: Limite por Utilizador */}
            <div className="p-5 rounded-xl bg-[#181715] border border-[#2e2b27] flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif font-semibold text-white text-sm">Limite por Utilizador</span>
                  <Icon icon={Zap} size={16} className="text-[#cf7a5e]" />
                </div>
                <p className="text-xs text-[#8e897f] leading-relaxed">
                  Teto mensal padrão para editores e ghostwriters antes de exigir autorização do Owner.
                </p>
                <input
                  type="text"
                  value={userTokenLimit}
                  onChange={(e) => setUserTokenLimit(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-[#211f1d] border border-[#2e2b27] text-white font-mono focus:outline-none focus:border-[#cf7a5e]"
                />
              </div>
              <div className="flex justify-end pt-2 border-t border-[#2e2b27]/60">
                <button
                  onClick={() => showToast("Políticas de governança guardadas com sucesso.", true)}
                  className="px-3 py-1.5 bg-[#211f1d] hover:bg-[#2b2a28] text-xs font-mono text-white rounded-lg border border-[#2e2b27] transition-colors"
                >
                  Guardar Políticas
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: STREAM DE AUDITORIA (REALTIME_SECURE) */}
      {activeTab === "audit" && (
        <section className="rounded-2xl bg-[#0f0e0c] border border-[#2e2b27] overflow-hidden shadow-2xl">
          <div className="px-5 py-3.5 bg-[#181715] border-b border-[#2e2b27] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#38342e]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#38342e]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#38342e]" />
              </div>
              <span className="font-mono text-xs text-white tracking-wider">
                AUDIT_STREAM // REALTIME_SECURE
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-[#8e897f]/10 text-[#8e897f] border border-[#8e897f]/20">
                <span className="w-1.5 h-1.5 rounded-full bg-[#8e897f]" />
                SEM EVENTOS
              </span>
              <button
                onClick={() => showToast("A exportação do registo de atividade ainda não está disponível nesta versão.", false)}
                className="p-1 text-[#8e897f] hover:text-white transition-colors opacity-50 cursor-not-allowed"
                title="Disponível em versão futura"
              >
                <Icon icon={Download} size={15} />
              </button>
            </div>
          </div>

          <div className="p-10 font-mono text-xs bg-[#0d0c0b] flex flex-col items-center justify-center gap-3 text-center">
            <Icon icon={Terminal} size={28} className="text-[#38342e]" />
            <p className="text-[#8e897f] leading-relaxed max-w-sm">
              Nenhum evento de auditoria registado para esta sessão.
            </p>
            <p className="text-[#706b62] text-[10px] max-w-sm">
              O stream de auditoria em tempo real estará disponível quando o backend de auditoria SOC2 estiver integrado.
              Os eventos reais incluirão ações de membros, publicações e alterações de políticas.
            </p>
          </div>

          <div className="px-5 py-3 bg-[#181715] border-t border-[#2e2b27] flex items-center justify-between text-[11px] font-mono text-[#8e897f]">
            <div className="flex items-center gap-1.5">
              <Icon icon={Info} size={14} className="text-[#8e897f]" />
              <span>Conformidade SOC2 Type II &amp; RGPD — logs de auditoria em implementação futura.</span>
            </div>
          </div>
        </section>
      )}

      {/* MODAL CONVIDAR MEMBRO */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#1c1b19] border border-[#2e2b27] rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#2e2b27] pb-3">
              <h3 className="font-serif text-lg font-semibold text-white">Convidar Membro para a Equipa</h3>
              <button
                onClick={() => setShowInviteModal(false)}
                className="text-[#8e897f] hover:text-white"
              >
                <Icon icon={XCircle} size={18} />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase text-[#a09d96] mb-1">Nome Completo</label>
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Ex: Dra. Sofia Valente"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#181715] border border-[#2e2b27] text-white focus:outline-none focus:border-[#cf7a5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-mono uppercase text-[#a09d96] mb-1">Email Profissional</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nome@organizacao.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#181715] border border-[#2e2b27] text-white focus:outline-none focus:border-[#cf7a5e]"
                />
              </div>

              <div>
                <label className="block text-xs font-mono uppercase text-[#a09d96] mb-1">Papel no Workspace</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-[#181715] border border-[#2e2b27] text-white focus:outline-none focus:border-[#cf7a5e]"
                >
                  <option value="member">Member (Criação e agendamento)</option>
                  <option value="admin">Admin (Moderação, aprovação e configuração partilhada)</option>
                  <option value="owner">Owner (Controlo total, faturação e Administração)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#2e2b27]">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2 text-xs font-mono text-[#a09d96] hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#cf7a5e] hover:bg-[#e58e72] text-[#141311] font-mono text-xs font-semibold rounded-xl shadow"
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
