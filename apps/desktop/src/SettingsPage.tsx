import { useEffect, useState } from "react";
import {
  Check,
  Pencil,
  Plus,
  Power,
  Trash2,
  CreditCard,
  AlertTriangle,
  ArrowRight,
  Sparkles,
  Shield,
  Share2,
  RotateCw,
  BadgeCheck,
  Lock,
  Cpu,
  Radio,
  ExternalLink,
  BookOpen,
  FileText,
  KeyRound,
  Eye,
  CheckCircle2,
  SlidersHorizontal,
  RefreshCw,
  Edit3,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useOnboardingStore } from "./stores/onboarding";
import { useToast } from "./components/ToastProvider";
import { buildAuthorizeRedirect, linkedInConnectionState, persistOAuthStateBeforeRedirect } from "./lib/linkedinConnect";
import { refreshWorkspaceQuota } from "./lib/authService";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileCard from "./components/ProfileCard";
import ProfileEditModal from "./components/ProfileEditModal";
import MultiChannelConnectionsPanel from "./components/settings/MultiChannelConnectionsPanel";
import WorkspaceApiKeysPanel from "./components/settings/WorkspaceApiKeysPanel";
import type { BillingRequest, IntegrationConnection, KeywordProfile, PersonaType, RedactionRule, ReferenceDocument, VoiceConfig, WorkspaceMember, WorkspaceRole } from "@ghost/domain";

type ReferenceContentType = "branding" | "seo" | "industry" | "voice";

const OAUTH_CONNECTED_MESSAGES: Record<string, string> = {
  linkedin: "Conta do LinkedIn ligada com sucesso.",
  x: "Conta do X (Twitter) ligada com sucesso.",
  threads: "Conta do Threads ligada com sucesso.",
  mastodon: "Conta do Mastodon ligada com sucesso.",
  bluesky: "Conta do Bluesky ligada com sucesso.",
  zernio: "Ligação Zernio concluída com sucesso.",
};

export default function SettingsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const user = appState.user;

  // Conexão LinkedIn Real (RF-01 / Fase 1)
  const [linkedInConn, setLinkedInConn] = useState<IntegrationConnection | null>(null);
  const [loadingConn, setLoadingConn] = useState(true);

  // T6.2.1 — Conta e Persona
  const [name, setName] = useState("");
  const [persona, setPersona] = useState<PersonaType>("P2");
  const [tone, setTone] = useState("");
  const [audience, setAudience] = useState("");
  const [savedAccount, setSavedAccount] = useState(false);

  // T6.2.2 — Regras de Redação / NDA
  const [rules, setRules] = useState<RedactionRule[]>([]);
  const [ruleForbidden, setRuleForbidden] = useState("");
  const [ruleSubstitute, setRuleSubstitute] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingForbidden, setEditingForbidden] = useState("");
  const [editingSubstitute, setEditingSubstitute] = useState("");

  // T6.2.3 — Keywords
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [priorityKeywords, setPriorityKeywords] = useState("");
  const [differentiationKeywords, setDifferentiationKeywords] = useState("");
  const [savedKeywords, setSavedKeywords] = useState(false);

  // T6.2.4 — Biblioteca de Referência
  const [docs, setDocs] = useState<ReferenceDocument[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docType, setDocType] = useState<ReferenceContentType>("branding");

  // Motor de IA & Provedores de Inferência
  const [selectedModel, setSelectedModel] = useState<"anthropic" | "local">("anthropic");

  // Subscrição & Faturação
  const [billingRequests, setBillingRequests] = useState<BillingRequest[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(10);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancellationDone, setCancellationDone] = useState(false);

  const toast = useToast();

  // Status de Sincronização e Feedback
  const [isSyncTesting, setIsSyncTesting] = useState(false);
  const [syncTestSuccess, setSyncTestSuccess] = useState(false);
  const [syncTestStatus, setSyncTestStatus] = useState<"idle" | "success" | "failed">("idle");
  const [syncTestMessage, setSyncTestMessage] = useState<string | null>(null);
  const [globalSaved, setGlobalSaved] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oauthSuccessMsg, setOauthSuccessMsg] = useState<string | null>(null);
  const [oauthErrorMsg, setOauthErrorMsg] = useState<string | null>(null);
  const [connectionsRefreshKey, setConnectionsRefreshKey] = useState(0);

  // Membros do Workspace
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Confirm Dialog — ações destrutivas
  const [pendingDestruct, setPendingDestruct] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  // Pré-visualização do cartão de perfil (modal)
  const [profileCardOpen, setProfileCardOpen] = useState(false);
  // Modal "Atualizar perfil profissional"
  const [profileEditOpen, setProfileEditOpen] = useState(false);

  useEffect(() => {
    if (!ws) return;
    const searchParams = new URLSearchParams(window.location.search);
    const connected = searchParams.get("connected")?.trim().toLowerCase() ?? "";
    const oauthError = searchParams.get("oauth_error")?.trim() ?? "";
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connectedMsg = connected ? OAUTH_CONNECTED_MESSAGES[connected] : undefined;
    if (connectedMsg) {
      setOauthSuccessMsg(connectedMsg);
      setOauthErrorMsg(null);
      setConnectionsRefreshKey((k) => k + 1);
      if (connected === "linkedin") {
        void appState.store.getLinkedInConnection(ws.id).then(setLinkedInConn);
      }
      window.history.replaceState({}, document.title, window.location.pathname);
      timer = setTimeout(() => setOauthSuccessMsg(null), 6000);
    } else if (oauthError) {
      setOauthErrorMsg(`Falha na autorização OAuth: ${oauthError}`);
      setOauthSuccessMsg(null);
      window.history.replaceState({}, document.title, window.location.pathname);
      timer = setTimeout(() => setOauthErrorMsg(null), 8000);
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [ws?.id]);

  useEffect(() => {
    if (!ws) return;
    setName(ws.name);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    void appState.store.listRedactionRules(ws.id).then(setRules);
    void appState.store.getKeywordProfile(ws.id).then((k) => {
      setKeywordProfile(k);
      setPriorityKeywords((k?.priorityKeywords ?? []).join(", "));
      setDifferentiationKeywords((k?.differentiationKeywords ?? []).join(", "));
    });
    void appState.store.listReferenceDocuments(ws.id).then(setDocs);
    void appState.store.listBillingRequests(ws.id).then(setBillingRequests);
    void appState.store.getCreditBalance(ws.id).then(setCreditBalance);
    void appState.store.getLinkedInConnection(ws.id).then((conn) => {
      setLinkedInConn(conn);
      setLoadingConn(false);
    });
    void refreshWorkspaceQuota(ws.id);
    void appState.store.listWorkspaceMembers(ws.id).then((m) => {
      setMembers(m);
      setLoadingMembers(false);
    });
  }, [ws?.id]);

  if (!ws) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-outline-variant/30 bg-surface-container p-8 text-center">
        <p className="font-sans text-sm text-outline">Completa o onboarding para aceder às definições e governação.</p>
      </div>
    );
  }

  const guard = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const [savingAccount, setSavingAccount] = useState(false);

  const saveAccount = async () => {
    setSavingAccount(true);
    try {
      const updated = await appState.store.updateWorkspace(ws.id, {
        name: name.trim() || ws.name,
        persona,
        voice: {
          tone: tone.trim() || ws.voice.tone,
          audience: audience.trim() || ws.voice.audience,
        } satisfies Partial<VoiceConfig>,
      });
      appState.setWorkspace(updated);
      setSavedAccount(true);
      setTimeout(() => setSavedAccount(false), 2500);
    } finally {
      setSavingAccount(false);
    }
  };

  const saveAllSettings = async () => {
    setSavingSettings(true);
    try {
      // 1. Grava conta
      const updatedWs = await appState.store.updateWorkspace(ws.id, {
        name: name.trim() || ws.name,
        persona,
        voice: {
          tone: tone.trim() || ws.voice.tone,
          audience: audience.trim() || ws.voice.audience,
        } satisfies Partial<VoiceConfig>,
      });
      appState.setWorkspace(updatedWs);

      // 2. Grava keywords
      const updatedKw = await appState.store.updateKeywordProfile(ws.id, {
        priorityKeywords: priorityKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        differentiationKeywords: differentiationKeywords.split(",").map((k) => k.trim()).filter(Boolean),
      });
      setKeywordProfile(updatedKw);

      setGlobalSaved(true);
      setTimeout(() => setGlobalSaved(false), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  const addRule = () =>
    guard(async () => {
      if (!ruleForbidden.trim() || !ruleSubstitute.trim()) return;
      const r = await appState.store.createRedactionRule({
        workspaceId: ws.id,
        forbiddenTerm: ruleForbidden.trim(),
        substituteTerm: ruleSubstitute.trim(),
      });
      setRules((prev) => [...prev, r]);
      setRuleForbidden("");
      setRuleSubstitute("");
    });

  const startEditRule = (rule: RedactionRule) => {
    setEditingRuleId(rule.id);
    setEditingForbidden(rule.forbiddenTerm);
    setEditingSubstitute(rule.substituteTerm);
  };

  const saveEditRule = (rule: RedactionRule) =>
    guard(async () => {
      if (!editingForbidden.trim() || !editingSubstitute.trim()) return;
      const updated = await appState.store.updateRedactionRule(rule.id, {
        forbiddenTerm: editingForbidden.trim(),
        substituteTerm: editingSubstitute.trim(),
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
      setEditingRuleId(null);
    });

  const toggleRule = (rule: RedactionRule) =>
    guard(async () => {
      const updated = await appState.store.updateRedactionRule(rule.id, { isActive: !rule.isActive });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    });

  const removeRule = (id: string) =>
    guard(async () => {
      await appState.store.removeRedactionRule(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
    });

  const saveKeywords = () =>
    guard(async () => {
      const updated = await appState.store.updateKeywordProfile(ws.id, {
        priorityKeywords: priorityKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        differentiationKeywords: differentiationKeywords.split(",").map((k) => k.trim()).filter(Boolean),
      });
      setKeywordProfile(updated);
      setSavedKeywords(true);
      setTimeout(() => setSavedKeywords(false), 2500);
    });

  const addDoc = () =>
    guard(async () => {
      if (!docTitle.trim() || !docUrl.trim()) return;
      const d = await appState.store.createReferenceDocument({
        workspaceId: ws.id,
        title: docTitle.trim(),
        contentType: docType,
        fileUrl: docUrl.trim(),
      });
      setDocs((prev) => [...prev, d]);
      setDocTitle("");
      setDocUrl("");
      setDocType("branding");
    });

  const removeDoc = (id: string) =>
    guard(async () => {
      await appState.store.removeReferenceDocument(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
    });

  const handleRecalibrateOnboarding = async () => {
    if (!ws) return;
    const firstRule = rules[0];
    // A headline vive no `Profile`, não no `Workspace`: sem a ir buscar, o
    // wizard abria com o campo vazio e a pessoa escrevia por cima do que já
    // tinha — ou, pior, a gravação seguinte apagava-o.
    const perfil = await appState.store.getProfile(ws.id).catch(() => null);
    useOnboardingStore.getState().preloadFromWorkspace(ws, {
      redactionForbidden: firstRule?.forbiddenTerm,
      redactionSubstitute: firstRule?.substituteTerm,
      headline: perfil?.headline ?? "",
    });
    appState.setPage("onboarding");
  };

  const handleInviteMember = async () => {
    if (!ws || !newMemberEmail.trim()) return;
    setInviteError(null);
    try {
      // AUDITORIA 2026-09-20 — OUTBOX-02, fecho definitivo. Isto construía um
      // membro FALSO localmente — `userId: crypto.randomUUID()` — em vez de
      // usar o resultado real de `inviteMember`. Era a mesma doença do bug
      // que motivou esta correcção, só que na UI em vez de no store: inventar
      // uma identidade em vez de esperar pela que o servidor resolveu.
      //
      // Agora `inviteMember` devolve o que aconteceu de verdade: 'added' (a
      // conta já existia, o user_id é real) ou 'pending' (ainda não há conta
      // — não é um membro, e não deve aparecer na lista como se fosse).
      const result = await appState.store.inviteMember({
        workspaceId: ws.id,
        email: newMemberEmail,
        role: "member",
      });
      if (result.status === "added") {
        setMembers([...members, result.member]);
        toast.success("Membro adicionado.");
      } else {
        // Convite pendente: não é membro, não entra em `members`. A UI de
        // convites pendentes fica para uma passagem seguinte (ver relatório);
        // por agora, ao menos deixa de mentir dizendo que já é membro.
        toast.success(`Convite enviado para ${result.invitation.email}. Fica pendente até a pessoa criar conta.`);
      }
      setNewMemberEmail("");
    } catch (e) {
      setInviteError((e as Error).message);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMember) => {
    if (!ws) return;
    if (member.role === "owner") {
      setError("O proprietário da conta não pode ser removido.");
      return;
    }
    try {
      await appState.store.removeMember(member.id);
      setMembers(members.filter((m) => m.id !== member.id));
      toast.success("Membro removido com sucesso!");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleUpdateMemberRole = async (_member: WorkspaceMember, _newRole: WorkspaceRole) => {
    if (!ws) return;
    try {
      // Placeholder for future role update functionality
      setError("Ainda não é possível mudar o papel de um membro por aqui.");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // A decisão vive em `linkedInConnectionState` (ver a justificação lá): trata
  // `expires_at` ausente como desconhecido, não como válido, e conta as últimas
  // 24h como já a precisar de acção.
  const connectionState = linkedInConnectionState(linkedInConn);
  const isConnected = connectionState === "active";
  const isTokenExpiringSoon = connectionState === "expiring_soon";
  const isTokenExpired = Boolean(
    linkedInConn?.expiresAt && new Date(linkedInConn.expiresAt).getTime() <= Date.now(),
  );
  /** 'expired' = ligação existiu (status connected) mas o token de 60 dias expirou */
  const isExpired = Boolean(linkedInConn && linkedInConn.status === "connected" && isTokenExpired);
  /** 'needsReconnect' = qualquer razão para pedir ao utilizador que reconecte */
  const needsReconnect =
    connectionState === "needs_reconnect" || connectionState === "expiring_soon";

  const handleTestSync = async () => {
    if (!ws) return;
    setIsSyncTesting(true);
    setSyncTestStatus("idle");
    setSyncTestMessage(null);
    setError(null);
    try {
      const conn = await appState.store.getLinkedInConnection(ws.id);
      setLinkedInConn(conn);
      
      const isExpired = conn?.expiresAt ? new Date(conn.expiresAt).getTime() <= Date.now() : false;

      if (conn && conn.status === "connected" && !isExpired) {
        setSyncTestStatus("success");
        setSyncTestSuccess(true);
        const successMsg = "Conexão bem-sucedida! A conta LinkedIn está conectada e os tokens estão operacionais.";
        setSyncTestMessage(successMsg);
        toast.success(successMsg);
        setTimeout(() => {
          setSyncTestSuccess(false);
          setSyncTestStatus("idle");
        }, 5000);
      } else {
        setSyncTestStatus("failed");
        setSyncTestSuccess(false);
        const failureMsg = !conn || conn.status !== "connected"
          ? "Não há nenhuma conta do LinkedIn ligada, ou a autorização foi retirada. Liga a conta para continuar."
          : "A autorização do LinkedIn caducou. Liga a conta outra vez para retomar a publicação.";
        setSyncTestMessage(failureMsg);
        toast.error(failureMsg);
      }
    } catch (err) {
      setSyncTestStatus("failed");
      setSyncTestSuccess(false);
      const errMsg = mensagemDeErro(err, "Não foi possível contactar o LinkedIn agora. Tenta outra vez dentro de instantes.");
      setSyncTestMessage(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSyncTesting(false);
    }
  };

  const [isConnectingLinkedIn, setIsConnectingLinkedIn] = useState(false);

  const handleConnectLinkedIn = async () => {
    if (!ws) return;
    setIsConnectingLinkedIn(true);
    setError(null);
    try {
      const res = await buildAuthorizeRedirect();
      if (!res.ok) {
        setError(res.error);
        setIsConnectingLinkedIn(false);
        return;
      }

      // Fase 2.2: Gravar oauth_state e code_verifier em integration_connections
      // antes do redirecionamento para o LinkedIn.
      const persistRes = await persistOAuthStateBeforeRedirect({
        workspaceId: ws.id,
        state: res.state,
        verifier: res.verifier,
      });

      if (!persistRes.ok) {
        setError(mensagemDeErro(persistRes.error, "Não foi possível iniciar a ligação ao LinkedIn. Tenta outra vez."));
        setIsConnectingLinkedIn(false);
        return;
      }

      // Atualiza também o store em memória e o estado da página
      const pendingConn = await appState.store.savePendingOAuthConnection(ws.id, res.state, res.verifier);
      setLinkedInConn(pendingConn);

      // Redireciona o utilizador para o fluxo de autorização OAuth PKCE do LinkedIn
      window.location.href = res.url;
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível iniciar a ligação ao LinkedIn. Tenta outra vez."));
      setIsConnectingLinkedIn(false);
    }
  };

  const activeRulesCount = rules.filter((r) => r.isActive).length;

  return (
    <div className="max-w-5xl mx-auto py-4 px-2 md:px-6 space-y-8 font-sans text-on-surface">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-6 border-b border-outline-variant/40">
        <div>
          <h1 className="font-serif text-3xl md:text-4xl text-on-surface font-semibold tracking-tight">
            Definições &amp; Governança
          </h1>
          <p className="font-sans text-sm md:text-base text-on-surface-variant mt-1.5 max-w-2xl leading-relaxed">
            Gere a conectividade OAuth, salvaguardas de confidencialidade/NDA, quotas de inteligência e recalibração editorial da tua persona.
          </p>
        </div>
        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-container border border-outline-variant self-start">
          <span className="relative flex h-2 w-2">
            <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
          </span>
          <span className="font-mono text-xs text-success font-medium">
            Definições sincronizadas e guardadas em segurança
          </span>
        </div>
      </header>

      {/* Alerta de erro caso ocorra */}
      {error && (
        <div className="border border-error/30 bg-error/10 rounded-xl p-4 flex items-center gap-3 text-error text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Alerta de erro pós-OAuth */}
      {oauthErrorMsg && (
        <div
          role="alert"
          data-testid="oauth-error-banner"
          className="border border-error/30 bg-error/10 rounded-xl p-4 flex items-center gap-3 text-error text-sm"
        >
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{oauthErrorMsg}</span>
        </div>
      )}

      {/* Alerta de sucesso pós-OAuth */}
      {oauthSuccessMsg && (
        <div
          role="status"
          data-testid="oauth-success-banner"
          className="border border-success/30 bg-success/10 rounded-xl p-4 flex items-center gap-3 text-success text-sm"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{oauthSuccessMsg}</span>
        </div>
      )}

      {/* ================= SECTION 0: PERFIL PROFISSIONAL ================= */}
      <section className="bg-surface-container rounded-2xl border border-outline-variant p-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-serif text-xl font-medium text-on-surface">Perfil Profissional</h2>
              <p className="font-sans text-xs text-on-surface-variant mt-0.5 leading-relaxed max-w-xl">
                A tua headline, About, indústria, localização, experiência e competências — a base
                que a auditoria e os geradores de IA usam.
              </p>
            </div>
          </div>
          {/* Dois botões lado a lado: ver (só leitura) e editar (modal). */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setProfileCardOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-high px-4 py-2 font-sans text-xs font-semibold text-on-surface hover:border-primary/40 hover:text-primary transition-colors"
            >
              <Eye className="h-3.5 w-3.5" />
              Ver perfil profissional
            </button>
            <button
              type="button"
              onClick={() => setProfileEditOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Editar perfil
            </button>
          </div>
        </div>
      </section>

      {/* ================= SECTION 1: CONEXÃO LINKEDIN & IDENTIDADE EXECUTIVA ================= */}
      <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col gap-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="font-serif text-xl font-medium text-on-surface">Conexão LinkedIn &amp; Identidade Executiva</h2>
                {isConnected ? (
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-success/10 text-success border border-success/30">
                    Ligação ativa
                  </span>
                ) : needsReconnect ? (
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-warning/10 text-warning border border-warning/30 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    Requer reautenticação
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-surface-container-low text-on-surface-variant border border-outline-variant">
                    Não ligado
                  </span>
                )}
                {isTokenExpiringSoon && !isTokenExpired && (
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-warning/10 text-warning border border-warning/30">
                    Expira em breve
                  </span>
                )}
                {user?.demo && (
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-warning/10 text-warning border border-warning/30">
                    Modo Demo
                  </span>
                )}
              </div>
              <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                Identidade oficial via OpenID Connect e publicação via w_member_social. Ligações e métricas
                nativas não são expostas pela API oficial do LinkedIn.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => void handleTestSync()}
              disabled={isSyncTesting}
              data-testid="test-linkedin-conn-btn"
              className={`px-3.5 py-2 rounded-xl border font-sans text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                syncTestStatus === "success"
                  ? "bg-success/10 border-success/30 text-success"
                  : syncTestStatus === "failed"
                  ? "bg-error/10 border-error/30 text-error"
                  : "bg-surface-container-high border-outline-variant text-on-surface hover:bg-surface-container-highest hover:border-primary/40"
              }`}
            >
              {syncTestStatus === "success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              ) : syncTestStatus === "failed" ? (
                <AlertTriangle className="h-3.5 w-3.5 text-error" />
              ) : (
                <RefreshCw className={`h-3.5 w-3.5 text-success ${isSyncTesting ? "animate-spin" : ""}`} />
              )}
              {isSyncTesting
                ? "A testar..."
                : syncTestStatus === "success"
                ? "Conexão Bem-sucedida!"
                : syncTestStatus === "failed"
                ? "Conexão Falhou!"
                : "Testar Conexão"}
            </button>

            {(!isConnected) && (
              <button
                onClick={() => void handleConnectLinkedIn()}
                disabled={isConnectingLinkedIn}
                data-testid="connect-linkedin-btn"
                className={`px-4 py-2 rounded-xl font-sans text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors ${
                  needsReconnect
                    ? "bg-warning/10 border border-warning/30 text-warning hover:bg-warning/20"
                    : "bg-primary text-primary-foreground hover:bg-primary-active shadow-sm"
                }`}
              >
                <RotateCw className={`h-3.5 w-3.5 ${isConnectingLinkedIn ? "animate-spin" : ""}`} />
                {isConnectingLinkedIn
                  ? "A redirecionar..."
                  : needsReconnect
                  ? "Reconectar LinkedIn"
                  : "Conectar LinkedIn"}
              </button>
            )}
          </div>
        </div>

        {syncTestMessage && (
          <div
            className={`border rounded-xl p-3.5 flex items-center gap-3 text-xs transition-colors ${
              syncTestStatus === "success"
                ? "border-success/30 bg-success/10 text-success"
                : "border-error/30 bg-error/10 text-error"
            }`}
          >
            {syncTestStatus === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-error" />
            )}
            <span className="font-medium">{syncTestMessage}</span>
          </div>
        )}

        {/* Aviso de reautenticação necessária */}
        {needsReconnect && (
          <div className="border border-warning/30 bg-warning/10 rounded-xl p-4 flex items-start gap-3 text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning mt-0.5" />
            <div>
              <p className="font-semibold text-warning mb-1">
                {connectionState === "expiring_soon"
                  ? "Token LinkedIn expira nas próximas 24h — reautenticação necessária"
                  : isExpired
                    ? "Token LinkedIn expirado — reautenticação necessária"
                    : "Estado do token LinkedIn por confirmar — reautenticação necessária"}
              </p>
              <p className="text-on-surface-variant leading-relaxed">
                O token de acesso do LinkedIn tem duração de <strong>60 dias</strong> e não é renovável
                automaticamente neste plano de acesso (Open Permissions).{" "}
                {connectionState === "needs_reconnect" && !isExpired && linkedInConn?.status === "connected"
                  ? "Esta ligação não tem data de validade registada, por isso não é possível garantir que o token ainda serve. "
                  : ""}
                Clica em <strong>Reconectar LinkedIn</strong> acima para retomar a publicação agendada.
              </p>
            </div>
          </div>
        )}

        {/* Connected Profile Card Sub-pane */}
        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative">
              {(linkedInConn?.profileSnapshot?.picture ?? user?.avatarUrl) ? (
                <img
                  src={linkedInConn?.profileSnapshot?.picture ?? user?.avatarUrl}
                  alt={linkedInConn?.profileSnapshot?.name ?? user?.name ?? "Avatar"}
                  className="w-12 h-12 rounded-full object-cover border border-outline-variant ring-2 ring-primary/20"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary font-serif font-bold text-base">
                  {user?.name ? user.name.slice(0, 2).toUpperCase() : "GP"}
                </div>
              )}
              <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-surface-container-low ${isConnected ? "bg-success" : "bg-outline"}`} />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="font-sans text-sm font-semibold text-on-surface">
                  {linkedInConn?.profileSnapshot?.name ?? user?.name ?? ws.name}
                </span>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-container-high text-primary border border-outline-variant font-medium">
                  Persona {ws.persona}
                </span>
              </div>
              <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                {linkedInConn?.profileSnapshot?.email ?? user?.email ?? "—"}{" "}
                {isConnected ? "· Conta LinkedIn vinculada" : "· Sem conta LinkedIn vinculada"}
              </p>
              {/* LINK-01: proveniência explícita da identidade mostrada — nunca
                  "dados do LinkedIn" sem origem; indisponível é o estado honesto. */}
              <p className="font-mono text-xs text-on-surface-variant mt-1" data-testid="linkedin-snapshot-provenance">
                {linkedInConn?.profileSnapshot
                  ? `Dados oficiais do LinkedIn · obtidos em ${new Date(linkedInConn.snapshotSyncedAt ?? linkedInConn.profileSnapshot.fetchedAt).toLocaleString("pt-PT")}`
                  : isConnected
                    ? "Ainda não recebemos os dados oficiais do LinkedIn. Liga a conta outra vez para os obter."
                    : "Sem dados oficiais — liga a tua conta do LinkedIn."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-6 text-right">
            <div className="flex flex-col text-left md:text-right">
              <span className="font-mono text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                Última Atualização
              </span>
              <span className="font-mono text-xs text-on-surface font-medium">
                {linkedInConn?.connectedAt ? new Date(linkedInConn.connectedAt).toLocaleDateString("pt-PT") : "—"}
              </span>
              {linkedInConn?.expiresAt && (
                <span className={`font-mono text-xs mt-0.5 ${
                  isTokenExpired || isTokenExpiringSoon ? "text-warning" : "text-on-surface-variant"
                }`}>
                  {isTokenExpired
                    ? "⚠ Expirado"
                    : `Expira ${new Date(linkedInConn.expiresAt).toLocaleDateString("pt-PT")}`}
                </span>
              )}
            </div>
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-sans text-xs font-semibold ${
              isConnected
                ? "bg-surface-container text-success border-success/30"
                : needsReconnect
                ? "bg-warning/10 text-warning border-warning/30"
                : "bg-surface-container-high text-on-surface-variant border-outline-variant"
            }`}>
              {isConnected ? (
                <>
                  <BadgeCheck className="h-4 w-4 text-success" />
                  Sessão Ativa
                </>
              ) : needsReconnect ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  Requer Reautenticação
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 text-on-surface-variant" />
                  Não Ligado
                </>
              )}
            </div>
          </div>
        </div>

        {/* Webhook Permissions Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
          <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isConnected ? "bg-success/10 text-success" : "bg-surface-container text-on-surface-variant"}`}>
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <span className="font-sans text-xs font-semibold text-on-surface block">Read Profile &amp; Bio</span>
                <span className="font-mono text-xs text-on-surface-variant">openid, profile</span>
              </div>
            </div>
            <CheckCircle2 className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`} />
          </div>

          <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isConnected ? "bg-success/10 text-success" : "bg-surface-container text-on-surface-variant"}`}>
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <span className="font-sans text-xs font-semibold text-on-surface block">Post Articles &amp; Shares</span>
                <span className="font-mono text-xs text-on-surface-variant">w_member_social</span>
              </div>
            </div>
            <CheckCircle2 className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`} />
          </div>

          <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isConnected ? "bg-success/10 text-success" : "bg-surface-container text-on-surface-variant"}`}>
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <span className="font-sans text-xs font-semibold text-on-surface block">Member Email</span>
                <span className="font-mono text-xs text-on-surface-variant">email</span>
              </div>
            </div>
            <CheckCircle2 className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`} />
          </div>
        </div>
      </section>

      {/* ================= SECTION 1B: LIGAÇÕES MULTI-CANAL & CHAVES API / MCP ================= */}
      <MultiChannelConnectionsPanel workspaceId={ws.id} refreshTrigger={connectionsRefreshKey} />

      <WorkspaceApiKeysPanel
        workspaceId={ws.id}
        userId={user?.id ?? ""}
        currentUserRole={appState.currentUserRole}
      />

      {/* ================= SECTION 2: REGRAS DE PROTEÇÃO DE DADOS & NDA ================= */}
      <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col gap-6">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              <h2 className="font-serif text-xl font-medium text-on-surface">
                Regras de Proteção de Dados &amp; NDA (Sanitização Automática)
              </h2>
            </div>
            <p className="font-sans text-xs md:text-sm text-on-surface-variant mt-1 max-w-2xl leading-relaxed">
              O motor de IA sanitiza termos sensíveis, nomes de clientes e métricas confidenciais antes de qualquer inferência em nuvem ou geração de rascunhos.
            </p>
          </div>

          <span className="px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary font-mono text-xs font-medium">
            {activeRulesCount} Regras Ativas no Parser
          </span>
        </div>

        {/* Tabela de Sanitização */}
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-low">
          <table className="w-full min-w-[500px] border-collapse">
            <thead>
              <tr className="border-b border-outline-variant text-left bg-surface-container">
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                  Termo Proibido (Input)
                </th>
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                  Substituto Seguro (Output IA)
                </th>
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant text-right">
                  Estado
                </th>
                <th className="py-3 px-4 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {rules.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-xs font-sans text-on-surface-variant">
                    Ainda não tens regras de confidencialidade. Adiciona uma abaixo para proteger nomes de clientes, números e marcas.
                  </td>
                </tr>
              ) : (
                rules.map((rule) => {
                  const isEditing = editingRuleId === rule.id;
                  return (
                    <tr key={rule.id} className="hover:bg-surface-container/60 transition-colors">
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            value={editingForbidden}
                            onChange={(e) => setEditingForbidden(e.target.value)}
                            className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1 text-xs text-on-surface"
                          />
                        ) : (
                          <span className="inline-block px-2.5 py-1 rounded-md bg-surface-container-lowest border border-outline-variant font-mono text-xs text-error font-medium">
                            {rule.forbiddenTerm}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            value={editingSubstitute}
                            onChange={(e) => setEditingSubstitute(e.target.value)}
                            className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1 text-xs text-on-surface"
                          />
                        ) : (
                          <span className="inline-block px-2.5 py-1 rounded-md bg-surface-container-low border border-outline-variant font-sans text-xs text-success font-medium">
                            {rule.substituteTerm}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleRule(rule)}
                          className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            rule.isActive ? "bg-primary" : "bg-surface-container-highest"
                          }`}
                          title={rule.isActive ? "Desativar regra" : "Ativar regra"}
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              rule.isActive ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                onClick={() => void saveEditRule(rule)}
                                className="p-1 text-success hover:bg-surface-container rounded"
                                title="Gravar"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => setEditingRuleId(null)}
                                className="p-1 text-on-surface-variant hover:bg-surface-container rounded"
                                title="Cancelar"
                              >
                                ✕
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => startEditRule(rule)}
                                className="p-1 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded transition-colors"
                                title="Editar"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  setPendingDestruct({
                                    title: "Remover regra NDA?",
                                    description: `A regra "${rule.forbiddenTerm}" será eliminada permanentemente.`,
                                    onConfirm: () => void removeRule(rule.id),
                                  })
                                }
                                className="p-1 text-on-surface-variant hover:text-error hover:bg-surface-container rounded transition-colors"
                                title="Remover"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Formulário Inline de Adição Rápida */}
        <div className="pt-2 flex flex-col md:flex-row items-end gap-3">
          <div className="flex-1 w-full">
            <label className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-semibold">
              Termo Proibido (ex: Nome do cliente)
            </label>
            <input
              value={ruleForbidden}
              onChange={(e) => setRuleForbidden(e.target.value)}
              placeholder="ex: ACME Corp ou 250k€"
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
            />
          </div>

          <div className="flex-1 w-full">
            <label className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-semibold">
              Substituto Seguro (ex: Fintech B2B)
            </label>
            <input
              value={ruleSubstitute}
              onChange={(e) => setRuleSubstitute(e.target.value)}
              placeholder="ex: Unicórnio ibérico de pagamentos"
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
            />
          </div>

          <button
            onClick={() => void addRule()}
            disabled={!ruleForbidden.trim() || !ruleSubstitute.trim()}
            className="w-full md:w-auto px-4 py-2 rounded-xl bg-primary text-primary-foreground font-sans text-xs font-semibold hover:bg-primary-active transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Adicionar Regra
          </button>
        </div>
      </section>

      {/* ================= SECTION 3: RECALIBRAÇÃO DO CICLO EDITORIAL ================= */}
      <section className="rounded-2xl border border-outline-variant bg-surface-container p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-primary" />
            <h2 className="font-serif text-xl font-medium text-on-surface">
              Recalibrar Onboarding &amp; Persona Editorial
            </h2>
          </div>
          <p className="font-sans text-xs md:text-sm text-on-surface-variant leading-relaxed">
            Mudaste de tese profissional, mercado-alvo ou pretendes afinar o teu tom de voz e história âncora? Executa a recalibração guiada sem perder o histórico do Banco de Histórias.
          </p>
          <div className="flex items-center flex-wrap gap-2 pt-1">
            <span className="px-2.5 py-1 rounded-md bg-surface-container-low border border-outline-variant font-mono text-xs text-on-surface">
              Persona: <strong className="text-primary font-medium">{ws.persona}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-surface-container-low border border-outline-variant font-mono text-xs text-on-surface">
              Tom: <strong className="text-success font-medium">{ws.voice.tone || "Afirmativo & Confiante"}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-surface-container-low border border-outline-variant font-mono text-xs text-on-surface-variant">
              Audiência: <strong className="text-on-surface">{ws.voice.audience || "Executivos & Founders"}</strong>
            </span>
          </div>
        </div>

        <button
          onClick={handleRecalibrateOnboarding}
          className="px-5 py-3 rounded-xl bg-surface-container-high border border-primary/40 text-primary font-sans text-xs font-semibold hover:bg-primary hover:text-primary-foreground transition-colors flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Recalibrar Onboarding &amp; Persona →</span>
        </button>
      </section>

      {/* ================= SECTION 4: MOTOR DE IA & PROVEDORES DE INFERÊNCIA ================= */}
      <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col gap-6">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="h-5 w-5 text-primary" />
            <h2 className="font-serif text-xl font-medium text-on-surface">
              Motor de IA &amp; Provedores de Inferência
            </h2>
          </div>
          <p className="font-sans text-xs md:text-sm text-on-surface-variant mt-1 leading-relaxed">
            Controla o pipeline de raciocínio, consumo de contexto e gateway de privacidade em trânsito.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Coluna A: Quota & Consumo Mensal */}
          <div className="p-5 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
                  Quota Mensal de Tokens
                </span>
                <span className="px-2 py-0.5 rounded bg-surface-container-high text-xs font-mono text-primary font-medium">
                  Plano {ws.persona} Pro
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-3xl text-on-surface font-semibold tabular-nums">
                  {(ws.aiQuotaUsedTokens ?? 0).toLocaleString()}
                </span>
                <span className="font-sans text-xs text-on-surface-variant">
                  / {(ws.aiQuotaMonthlyTokens ?? 100000).toLocaleString()} tokens
                </span>
              </div>

              {/* Barra de Progresso */}
              <div className="w-full bg-surface-container-highest h-2 rounded-full mt-3 overflow-hidden">
                <div
                  className="bg-primary h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.round(((ws.aiQuotaUsedTokens ?? 0) / (ws.aiQuotaMonthlyTokens ?? 100000)) * 100))}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-outline-variant">
              <div className="flex items-center justify-between text-xs font-mono text-on-surface-variant tabular-nums">
                <span>Resta: {Math.max(0, (ws.aiQuotaMonthlyTokens ?? 100000) - (ws.aiQuotaUsedTokens ?? 0)).toLocaleString()} tokens</span>
                <span>Saldo: <strong className="text-primary">{creditBalance} créditos</strong></span>
              </div>
              <button
                onClick={() => appState.setPage("billing")}
                className="font-sans text-xs font-semibold text-primary hover:text-primary-active flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                Gerir Subscrição &amp; Faturação
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Coluna B: Seletor de Modelo */}
          <div className="space-y-3">
            {/* Opção A: Anthropic Claude */}
            <div
              onClick={() => setSelectedModel("anthropic")}
              className={`p-4 rounded-xl border-2 transition-colors cursor-pointer ${
                selectedModel === "anthropic"
                  ? "bg-surface-container-low border-primary"
                  : "bg-surface-container-low/60 border-outline-variant hover:border-outline"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <span className="font-sans text-xs font-semibold text-on-surface">
                    Claude 3.7 Sonnet (Anthropic Enterprise)
                  </span>
                </div>
                {selectedModel === "anthropic" ? (
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                ) : (
                  <div className="w-4 h-4 rounded-full border border-outline" />
                )}
              </div>
              <p className="font-sans text-xs text-on-surface-variant mt-2 leading-relaxed">
                AI Gateway dedicada com zero-data retention, ultra-baixa latência e raciocínio avançado para hooks executivos de alto impacto.
              </p>
              <div className="flex items-center gap-3 mt-3">
                <span className="font-mono text-xs text-success font-semibold">Latência: ~480ms</span>
                <span className="font-mono text-xs text-on-surface-variant">Zero Training Clause: Ativa</span>
              </div>
            </div>

            {/* Opção B: Motor Local */}
            <div
              onClick={() => setSelectedModel("local")}
              className={`p-4 rounded-xl border transition-colors cursor-pointer ${
                selectedModel === "local"
                  ? "bg-surface-container-low border-primary"
                  : "bg-surface-container-low/40 border-outline-variant hover:border-outline opacity-80 hover:opacity-100"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-on-surface-variant" />
                  <span className="font-sans text-xs font-semibold text-on-surface">
                    Motor Local Offline (Determinístico P2)
                  </span>
                </div>
                {selectedModel === "local" ? (
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                ) : (
                  <div className="w-4 h-4 rounded-full border border-outline" />
                )}
              </div>
              <p className="font-sans text-xs text-on-surface-variant mt-1.5 leading-relaxed">
                Motor de reserva: escreve sem IA e sem enviar nada para fora, quando preferes trabalhar offline.
              </p>
            </div>
          </div>
        </div>

        {/* Disclaimer Footer */}
        <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant flex items-center gap-3">
          <Lock className="h-4 w-4 text-success shrink-0" />
          <p className="font-mono text-xs text-on-surface-variant leading-relaxed">
            Tudo o que envias para a IA viaja encriptado e passa pelas tuas regras de confidencialidade antes de sair. Nada do teu conteúdo é usado para treinar modelos.
          </p>
        </div>
      </section>

      {/* ================= SECTION 5: KEYWORDS DE SEO & BIBLIOTECA DE REFERÊNCIA ================= */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Keywords de Posicionamento */}
        <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <KeyRound className="h-4 w-4 text-primary" />
              <h3 className="font-serif text-lg font-medium text-on-surface">Keywords de Posicionamento</h3>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              Termos monitorizados para reforçar a tua autoridade nos posts e usados nos critérios do gate editorial.
            </p>

            <div className="space-y-3 mt-4">
              <div>
                <label className="block font-mono text-xs uppercase text-on-surface-variant mb-1 font-semibold">
                  Keywords Prioritárias (separadas por vírgula)
                </label>
                <input
                  value={priorityKeywords}
                  onChange={(e) => setPriorityKeywords(e.target.value)}
                  placeholder="liderança, engenharia, inovação"
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block font-mono text-xs uppercase text-on-surface-variant mb-1 font-semibold">
                  Keywords de Diferenciação
                </label>
                <input
                  value={differentiationKeywords}
                  onChange={(e) => setDifferentiationKeywords(e.target.value)}
                  placeholder="scale-up, finops, dívida técnica"
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between border-t border-outline-variant">
            {savedKeywords && (
              <span className="font-mono text-xs text-success flex items-center gap-1">
                <Check className="h-3.5 w-3.5" /> Guardado
              </span>
            )}
            <button
              onClick={() => void saveKeywords()}
              className="ml-auto px-4 py-2 rounded-xl bg-surface-container-high border border-outline-variant text-on-surface hover:border-primary/40 font-sans text-xs font-semibold transition-colors cursor-pointer"
            >
              Guardar Keywords
            </button>
          </div>
        </section>

        {/* Biblioteca de Referência */}
        <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <BookOpen className="h-4 w-4 text-primary" />
              <h3 className="font-serif text-lg font-medium text-on-surface">Biblioteca de Referência</h3>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              Guias de tom de voz e manuais anexados para grounding dos rascunhos.
            </p>

            {/* Lista de Docs */}
            <div className="space-y-2 mt-4 max-h-36 overflow-y-auto pr-1">
              {docs.length === 0 ? (
                <p className="text-xs text-on-surface-variant italic">Nenhum documento de referência anexado.</p>
              ) : (
                docs.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs"
                  >
                    <div className="truncate mr-2">
                      <span className="font-medium text-on-surface block truncate">{d.title}</span>
                      <span className="font-mono text-xs text-on-surface-variant uppercase">{d.contentType}</span>
                    </div>
                    <button
                      onClick={() =>
                        setPendingDestruct({
                          title: "Remover documento de referência?",
                          description: `O documento "${d.title}" será removido permanentemente da biblioteca.`,
                          onConfirm: () => void removeDoc(d.id),
                        })
                      }
                      className="text-on-surface-variant hover:text-error transition-colors p-1"
                      title="Remover"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Input Adicionar Doc */}
            <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-outline-variant">
              <input
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Título do guia"
                className="bg-surface-container-low border border-outline-variant rounded-lg px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant"
              />
              <input
                value={docUrl}
                onChange={(e) => setDocUrl(e.target.value)}
                placeholder="URL de referência"
                className="bg-surface-container-low border border-outline-variant rounded-lg px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              onClick={() => void addDoc()}
              disabled={!docTitle.trim() || !docUrl.trim()}
              className="px-4 py-2 rounded-xl bg-surface-container-high border border-outline-variant text-on-surface hover:border-primary/40 font-sans text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
            >
              Adicionar Documento
            </button>
          </div>
        </section>
      </div>

      {/* ================= SECTION 6: GESTÃO DE MEMBROS DO WORKSPACE ================= */}
      <section className="bg-surface-container rounded-2xl border border-outline-variant p-6 flex flex-col gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Shield className="h-5 w-5 text-primary" />
            <h2 className="font-serif text-xl font-medium text-on-surface">Gestão de Membros do Workspace</h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
            Invita colaboradores, altera funções e gere permissões de acesso ao workspace.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-low">
          <table className="w-full min-w-[600px] border-collapse">
            <thead>
              <tr className="border-b border-outline-variant text-left bg-surface-container">
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">Utilizador</th>
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">Função</th>
                <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {loadingMembers ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center">
                    <div className="flex items-center justify-center gap-2 text-on-surface-variant text-sm">
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>A carregar membros...</span>
                    </div>
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-xs font-sans text-on-surface-variant">
                    Nenhum membro registado neste workspace.
                  </td>
                </tr>
              ) : (
                members.map((member) => (
                  <tr key={member.id} className="hover:bg-surface-container/60 transition-colors">
                    <td className="py-3 px-4">
                      <div>
                        <span className="font-medium text-on-surface text-sm">{member.name}</span>
                        {member.email && (
                          <div className="font-mono text-xs text-on-surface-variant mt-0.5">{member.email}</div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-xs font-mono font-medium border ${
                        member.role === "owner"
                          ? "bg-success/10 text-success border-success/30"
                          : "bg-surface-container-high text-on-surface-variant border-outline-variant"
                      }`}>
                        {member.role === "owner" ? "Proprietário" : "Membro"}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {member.role === "owner" ? (
                        <span className="text-xs text-on-surface-variant">Não aplicável</span>
                      ) : (
                        <button
                          onClick={() =>
                            setPendingDestruct({
                              title: "Remover membro?",
                              description: `${member.name || member.email} será removido do workspace. O acesso será revogado imediatamente.`,
                              onConfirm: () => void handleRemoveMember(member),
                            })
                          }
                          className="text-on-surface-variant hover:text-error transition-colors text-sm"
                          title="Remover membro"
                        >
                          Remover
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pt-2 flex flex-col md:flex-row items-end gap-3">
          <div className="flex-1 w-full">
            <label className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-semibold">
              Email do Novo Membro
            </label>
            <input
              value={newMemberEmail}
              onChange={(e) => setNewMemberEmail(e.target.value)}
              placeholder="email@exemplo.com"
              className="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
            />
          </div>

          <button
            onClick={() => void handleInviteMember()}
            disabled={!newMemberEmail.trim()}
            className="w-full md:w-auto px-4 py-2 rounded-xl bg-primary text-primary-foreground font-sans text-xs font-semibold hover:bg-primary-active transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Convidar
          </button>
        </div>

        {inviteError && (
          <div className="border border-warning/30 bg-warning/10 rounded-xl p-3.5 flex items-center gap-2 text-warning text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{inviteError}</span>
          </div>
        )}
      </section>

      {/* ================= BARRA INFERIOR FIXA DE GOVERNANÇA ================= */}
      <div className="pt-4 pb-12 flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant">
        <button
          onClick={() => {
            setName(ws.name);
            setTone(ws.voice.tone);
            setAudience(ws.voice.audience);
          }}
          className="font-sans text-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
        >
          Restaurar Parâmetros Iniciais
        </button>

        <div className="flex items-center gap-3">
          {globalSaved && (
            <span className="font-mono text-xs text-success flex items-center gap-1">
              <CheckCircle2 className="h-4 w-4" /> Alterações Gravadas com Sucesso!
            </span>
          )}

          <button
            onClick={() => {
              setName(ws.name);
              setPersona(ws.persona);
            }}
            className="px-4 py-2 rounded-xl bg-surface-container-high border border-outline-variant text-on-surface hover:bg-surface-container-highest font-sans text-xs font-semibold transition-colors cursor-pointer"
          >
            Descartar
          </button>

          <button
            onClick={() => void saveAllSettings()}
            disabled={savingSettings}
            className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-sans text-xs font-semibold hover:bg-primary-active transition-colors flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${savingSettings ? "animate-spin" : ""}`} />
            {savingSettings ? "A guardar..." : "Guardar Alterações de Governança"}
          </button>
        </div>
      </div>

      {/* Modal Acessível de Confirmação de Cancelamento */}
      {cancelModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4"
        >
          <div className="w-full max-w-md border border-outline-variant rounded-2xl bg-surface-container p-6 space-y-4 shadow-lg">
            <div className="flex items-center gap-2.5 text-warning">
              <AlertTriangle className="h-6 w-6" />
              <h3 id="cancel-title" className="font-serif text-lg font-semibold text-on-surface">
                Confirmar Cancelamento
              </h3>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              Tens a certeza de que desejas cancelar a tua subscrição? O teu acesso continuará ativo até ao final do ciclo corrente e voltarás ao plano standard gratuito.
            </p>
            {cancellationDone && (
              <p className="font-mono text-xs text-success font-medium">
                Subscrição cancelada com sucesso. A conta regressou ao plano standard.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setCancelModalOpen(false);
                  setCancellationDone(false);
                }}
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant font-sans text-xs text-on-surface hover:bg-surface-container-high transition-colors"
              >
                Voltar
              </button>
              {!cancellationDone ? (
                <button
                  onClick={() => {
                    setCancellationDone(true);
                    setTimeout(() => {
                      setCancelModalOpen(false);
                      setCancellationDone(false);
                    }, 2000);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-error text-primary-foreground font-sans text-xs font-semibold hover:bg-error/90 transition-colors"
                >
                  Sim, Cancelar Subscrição
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={pendingDestruct !== null}
        title={pendingDestruct?.title ?? ""}
        description={pendingDestruct?.description}
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => {
          pendingDestruct?.onConfirm();
          setPendingDestruct(null);
        }}
        onCancel={() => setPendingDestruct(null)}
      />

      {/* Pré-visualização do perfil (leitura). "Editar Perfil" abre o modal
          de edição por cima do cartão — o formulário já não vive nesta
          página. */}
      <ProfileCard open={profileCardOpen} onClose={() => setProfileCardOpen(false)} />
      <ProfileEditModal open={profileEditOpen} onClose={() => setProfileEditOpen(false)} />
    </div>
  );
}
