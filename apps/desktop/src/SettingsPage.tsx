import { useEffect, useState } from "react";
import {
  Check,
  Pencil,
  Plus,
  Trash2,
  AlertTriangle,
  ArrowRight,
  Sparkles,
  Shield,
  Share2,
  RotateCw,
  BadgeCheck,
  Lock,
  Cpu,
  BookOpen,
  FileText,
  KeyRound,
  Eye,
  CheckCircle2,
  SlidersHorizontal,
  RefreshCw,
  Edit3,
  Users,
  X,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { formatBannedFramings, parseBannedFramings } from "./stores/onboarding";
import { useToast } from "./components/ToastProvider";
import { buildAuthorizeRedirect, linkedInConnectionState, persistOAuthStateBeforeRedirect } from "./lib/linkedinConnect";
import { refreshWorkspaceQuota } from "./lib/authService";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileCard from "./components/ProfileCard";
import ProfileEditModal from "./components/ProfileEditModal";
import MultiChannelConnectionsPanel from "./components/settings/MultiChannelConnectionsPanel";
import WorkspaceApiKeysPanel from "./components/settings/WorkspaceApiKeysPanel";
import {
  CAREER_LEVEL_LABELS,
  type IntegrationConnection,
  type PersonaType,
  type RedactionRule,
  type ReferenceDocument,
  type VoiceConfig,
  type WorkspaceMember,
} from "@ghost/domain";

type ReferenceContentType = "branding" | "seo" | "industry" | "voice";
type SettingsTab = "account" | "channels" | "api" | "nda" | "team";

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; icon: typeof Shield }> = [
  { id: "account", label: "Conta & Voz", icon: SlidersHorizontal },
  { id: "channels", label: "Canais & OAuth", icon: Share2 },
  { id: "api", label: "API & MCP", icon: KeyRound },
  { id: "nda", label: "NDA & Referências", icon: Shield },
  { id: "team", label: "Equipa", icon: Users },
];

const PERSONA_OPTIONS: Array<{ value: PersonaType; label: string }> = (
  ["P1", "P2", "P3", "P4", "P5"] as const
).map((value) => ({
  value,
  label: `${value} — ${CAREER_LEVEL_LABELS[value]}`,
}));

const DOC_TYPE_OPTIONS: Array<{ value: ReferenceContentType; label: string }> = [
  { value: "branding", label: "Branding" },
  { value: "voice", label: "Tom de Voz" },
  { value: "industry", label: "Indústria" },
  { value: "seo", label: "SEO" },
];

const OAUTH_CONNECTED_MESSAGES: Record<string, string> = {
  linkedin: "Conta do LinkedIn ligada com sucesso.",
  x: "Conta do X (Twitter) ligada com sucesso.",
  threads: "Conta do Threads ligada com sucesso.",
  mastodon: "Conta do Mastodon ligada com sucesso.",
  bluesky: "Conta do Bluesky ligada com sucesso.",
  zernio: "Ligação Zernio concluída com sucesso.",
};

export default function SettingsPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTab>("account");

  // Conexão LinkedIn Real (RF-01 / Fase 1)
  const [linkedInConn, setLinkedInConn] = useState<IntegrationConnection | null>(null);

  // Conta & Voz Editorial (campos visíveis e editáveis na aba Conta & Voz)
  const [name, setName] = useState("");
  const [persona, setPersona] = useState<PersonaType>("P2");
  const [tone, setTone] = useState("");
  const [audience, setAudience] = useState("");
  const [niche, setNiche] = useState("");
  const [bannedFramings, setBannedFramings] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);

  // Regras de Redação / NDA
  const [rules, setRules] = useState<RedactionRule[]>([]);
  const [ruleForbidden, setRuleForbidden] = useState("");
  const [ruleSubstitute, setRuleSubstitute] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingForbidden, setEditingForbidden] = useState("");
  const [editingSubstitute, setEditingSubstitute] = useState("");

  // Keywords
  const [priorityKeywords, setPriorityKeywords] = useState("");
  const [differentiationKeywords, setDifferentiationKeywords] = useState("");
  const [savingKeywords, setSavingKeywords] = useState(false);

  // Biblioteca de Referência
  const [docs, setDocs] = useState<ReferenceDocument[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docType, setDocType] = useState<ReferenceContentType>("branding");

  // Quota & Saldo
  const [creditBalance, setCreditBalance] = useState<number>(0);

  // Status de Sincronização e Feedback OAuth
  const [isSyncTesting, setIsSyncTesting] = useState(false);
  const [syncTestStatus, setSyncTestStatus] = useState<"idle" | "success" | "failed">("idle");
  const [syncTestMessage, setSyncTestMessage] = useState<string | null>(null);
  const [oauthSuccessMsg, setOauthSuccessMsg] = useState<string | null>(null);
  const [oauthErrorMsg, setOauthErrorMsg] = useState<string | null>(null);
  const [connectionsRefreshKey, setConnectionsRefreshKey] = useState(0);
  const [isConnectingLinkedIn, setIsConnectingLinkedIn] = useState(false);

  // Membros do Workspace
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [invitingMember, setInvitingMember] = useState(false);

  // Confirm Dialog — ações destrutivas
  const [pendingDestruct, setPendingDestruct] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  // Modais de Perfil Profissional
  const [profileCardOpen, setProfileCardOpen] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    const searchParams = new URLSearchParams(window.location.search);
    const connected = searchParams.get("connected")?.trim().toLowerCase() ?? "";
    const oauthError = searchParams.get("oauth_error")?.trim() ?? "";
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connectedMsg = connected ? OAUTH_CONNECTED_MESSAGES[connected] : undefined;
    if (connectedMsg) {
      setActiveTab("channels");
      setOauthSuccessMsg(connectedMsg);
      setOauthErrorMsg(null);
      setConnectionsRefreshKey((k) => k + 1);
      if (connected === "linkedin") {
        void store.getLinkedInConnection(ws.id).then((conn) => {
          if (!cancelled) setLinkedInConn(conn);
        });
      }
      window.history.replaceState({}, document.title, window.location.pathname);
      timer = setTimeout(() => {
        if (!cancelled) setOauthSuccessMsg(null);
      }, 6000);
    } else if (oauthError) {
      setActiveTab("channels");
      setOauthErrorMsg(`Falha na autorização OAuth: ${oauthError}`);
      setOauthSuccessMsg(null);
      window.history.replaceState({}, document.title, window.location.pathname);
      timer = setTimeout(() => {
        if (!cancelled) setOauthErrorMsg(null);
      }, 8000);
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ws?.id, store]);

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;

    setName(ws.name);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    setNiche(ws.profile?.niche ?? "");
    setBannedFramings(formatBannedFramings(ws.profile?.bannedFramings));
    setLoadingMembers(true);

    void store
      .listRedactionRules(ws.id)
      .then((r) => {
        if (!cancelled) setRules(r);
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar regras NDA."));
      });

    void store
      .getKeywordProfile(ws.id)
      .then((k) => {
        if (cancelled) return;
        setPriorityKeywords((k?.priorityKeywords ?? []).join(", "));
        setDifferentiationKeywords((k?.differentiationKeywords ?? []).join(", "));
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar keywords."));
      });

    void store
      .listReferenceDocuments(ws.id)
      .then((d) => {
        if (!cancelled) setDocs(d);
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar documentos de referência."));
      });

    void store
      .getCreditBalance(ws.id)
      .then((b) => {
        if (!cancelled) setCreditBalance(b);
      })
      .catch(() => {
        // Quota info is non-blocking
      });

    void store
      .getLinkedInConnection(ws.id)
      .then((conn) => {
        if (!cancelled) setLinkedInConn(conn);
      })
      .catch(() => {
        // Non-blocking
      });

    void refreshWorkspaceQuota(ws.id);

    void store
      .listWorkspaceMembers(ws.id)
      .then((m) => {
        if (!cancelled) {
          setMembers(m);
          setLoadingMembers(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setLoadingMembers(false);
          toast.error(mensagemDeErro(e, "Não foi possível carregar membros do workspace."));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  if (!ws) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-outline-variant bg-surface-container p-8 text-center">
        <p className="font-sans text-sm text-on-surface-variant">
          Completa o onboarding para aceder às definições e governação.
        </p>
      </div>
    );
  }

  const guard = async (fn: () => Promise<void>, fallbackMsg = "Não foi possível concluir esta operação.") => {
    try {
      await fn();
    } catch (e) {
      toast.error(mensagemDeErro(e, fallbackMsg));
    }
  };

  const parsedBanned = parseBannedFramings(bannedFramings);
  const savedBanned = ws.profile?.bannedFramings ?? [];
  const bannedChanged =
    parsedBanned.length !== savedBanned.length ||
    parsedBanned.some((item, idx) => item !== savedBanned[idx]);

  const hasAccountChanges =
    name.trim() !== ws.name ||
    persona !== ws.persona ||
    tone.trim() !== ws.voice.tone ||
    audience.trim() !== ws.voice.audience ||
    niche.trim() !== (ws.profile?.niche ?? "") ||
    bannedChanged;

  const saveAccount = async () => {
    setSavingAccount(true);
    try {
      const updated = await store.updateWorkspace(ws.id, {
        name: name.trim() || ws.name,
        persona,
        voice: {
          tone: tone.trim() || ws.voice.tone,
          audience: audience.trim() || ws.voice.audience,
        } satisfies Partial<VoiceConfig>,
        profile: {
          niche: niche.trim(),
          audiencePriority: audience.trim() || ws.voice.audience,
          bannedFramings: parseBannedFramings(bannedFramings),
        },
      });
      setWorkspace(updated);
      setName(updated.name);
      setPersona(updated.persona);
      setTone(updated.voice.tone);
      setAudience(updated.voice.audience);
      setNiche(updated.profile?.niche ?? "");
      setBannedFramings(formatBannedFramings(updated.profile?.bannedFramings));
      toast.success("Definições de conta e voz guardadas.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar as definições da conta."));
    } finally {
      setSavingAccount(false);
    }
  };

  const discardAccountChanges = () => {
    setName(ws.name);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    setNiche(ws.profile?.niche ?? "");
    setBannedFramings(formatBannedFramings(ws.profile?.bannedFramings));
  };

  const addRule = () =>
    guard(async () => {
      if (!ruleForbidden.trim() || !ruleSubstitute.trim()) return;
      const r = await store.createRedactionRule({
        workspaceId: ws.id,
        forbiddenTerm: ruleForbidden.trim(),
        substituteTerm: ruleSubstitute.trim(),
      });
      setRules((prev) => [...prev, r]);
      setRuleForbidden("");
      setRuleSubstitute("");
      toast.success("Regra NDA adicionada.");
    }, "Não foi possível adicionar a regra NDA.");

  const startEditRule = (rule: RedactionRule) => {
    setEditingRuleId(rule.id);
    setEditingForbidden(rule.forbiddenTerm);
    setEditingSubstitute(rule.substituteTerm);
  };

  const saveEditRule = (rule: RedactionRule) =>
    guard(async () => {
      if (!editingForbidden.trim() || !editingSubstitute.trim()) return;
      const updated = await store.updateRedactionRule(rule.id, {
        forbiddenTerm: editingForbidden.trim(),
        substituteTerm: editingSubstitute.trim(),
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
      setEditingRuleId(null);
      toast.success("Regra NDA atualizada.");
    }, "Não foi possível atualizar a regra NDA.");

  const toggleRule = (rule: RedactionRule) =>
    guard(async () => {
      const updated = await store.updateRedactionRule(rule.id, { isActive: !rule.isActive });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    }, "Não foi possível alterar o estado da regra NDA.");

  const removeRule = (id: string) =>
    guard(async () => {
      await store.removeRedactionRule(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
      toast.success("Regra NDA removida.");
    }, "Não foi possível remover a regra NDA.");

  const saveKeywords = async () => {
    setSavingKeywords(true);
    try {
      await store.updateKeywordProfile(ws.id, {
        priorityKeywords: priorityKeywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
        differentiationKeywords: differentiationKeywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      });
      toast.success("Keywords de posicionamento guardadas.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar as keywords."));
    } finally {
      setSavingKeywords(false);
    }
  };

  const addDoc = () =>
    guard(async () => {
      if (!docTitle.trim() || !docUrl.trim()) return;
      const d = await store.createReferenceDocument({
        workspaceId: ws.id,
        title: docTitle.trim(),
        contentType: docType,
        fileUrl: docUrl.trim(),
      });
      setDocs((prev) => [...prev, d]);
      setDocTitle("");
      setDocUrl("");
      setDocType("branding");
      toast.success("Documento de referência adicionado.");
    }, "Não foi possível adicionar o documento.");

  const removeDoc = (id: string) =>
    guard(async () => {
      await store.removeReferenceDocument(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      toast.success("Documento de referência removido.");
    }, "Não foi possível remover o documento.");

  const handleInviteMember = async () => {
    if (!newMemberEmail.trim() || invitingMember) return;
    setInvitingMember(true);
    try {
      const result = await store.inviteMember({
        workspaceId: ws.id,
        email: newMemberEmail,
        role: "member",
      });
      if (result.status === "added") {
        setMembers((prev) => [...prev, result.member]);
        toast.success("Membro adicionado.");
      } else {
        toast.success(
          `Convite enviado para ${result.invitation.email}. Fica pendente até a pessoa criar conta.`,
        );
      }
      setNewMemberEmail("");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível convidar este membro."));
    } finally {
      setInvitingMember(false);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMember) => {
    if (member.role === "owner") {
      toast.error("O proprietário da conta não pode ser removido.");
      return;
    }
    try {
      await store.removeMember(member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      toast.success("Membro removido com sucesso.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover este membro."));
    }
  };

  const connectionState = linkedInConnectionState(linkedInConn);
  const isConnected = connectionState === "active";
  const isTokenExpiringSoon = connectionState === "expiring_soon";
  const isTokenExpired = Boolean(
    linkedInConn?.expiresAt && new Date(linkedInConn.expiresAt).getTime() <= Date.now(),
  );
  const isExpired = Boolean(linkedInConn && linkedInConn.status === "connected" && isTokenExpired);
  const needsReconnect =
    connectionState === "needs_reconnect" || connectionState === "expiring_soon";

  const handleTestSync = async () => {
    setIsSyncTesting(true);
    setSyncTestStatus("idle");
    setSyncTestMessage(null);
    try {
      const conn = await store.getLinkedInConnection(ws.id);
      setLinkedInConn(conn);

      const expired = conn?.expiresAt ? new Date(conn.expiresAt).getTime() <= Date.now() : false;

      if (conn && conn.status === "connected" && !expired) {
        setSyncTestStatus("success");
        const successMsg =
          "Conexão bem-sucedida! A conta LinkedIn está conectada e os tokens estão operacionais.";
        setSyncTestMessage(successMsg);
        toast.success(successMsg);
        setTimeout(() => {
          setSyncTestStatus("idle");
        }, 5000);
      } else {
        setSyncTestStatus("failed");
        const failureMsg =
          !conn || conn.status !== "connected"
            ? "Não há nenhuma conta do LinkedIn ligada, ou a autorização foi retirada. Liga a conta para continuar."
            : "A autorização do LinkedIn caducou. Liga a conta outra vez para retomar a publicação.";
        setSyncTestMessage(failureMsg);
        toast.error(failureMsg);
      }
    } catch (err) {
      setSyncTestStatus("failed");
      const errMsg = mensagemDeErro(
        err,
        "Não foi possível contactar o LinkedIn agora. Tenta outra vez dentro de instantes.",
      );
      setSyncTestMessage(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSyncTesting(false);
    }
  };

  const handleConnectLinkedIn = async () => {
    setIsConnectingLinkedIn(true);
    try {
      const res = await buildAuthorizeRedirect();
      if (!res.ok) {
        toast.error(res.error);
        setIsConnectingLinkedIn(false);
        return;
      }

      const persistRes = await persistOAuthStateBeforeRedirect({
        workspaceId: ws.id,
        state: res.state,
        verifier: res.verifier,
      });

      if (!persistRes.ok) {
        toast.error(
          mensagemDeErro(
            persistRes.error,
            "Não foi possível iniciar a ligação ao LinkedIn. Tenta outra vez.",
          ),
        );
        setIsConnectingLinkedIn(false);
        return;
      }

      const pendingConn = await store.savePendingOAuthConnection(ws.id, res.state, res.verifier);
      setLinkedInConn(pendingConn);
      window.location.href = res.url;
    } catch (err) {
      toast.error(
        mensagemDeErro(err, "Não foi possível iniciar a ligação ao LinkedIn. Tenta outra vez."),
      );
      setIsConnectingLinkedIn(false);
    }
  };

  const activeRulesCount = rules.filter((r) => r.isActive).length;

  return (
    <div className="max-w-5xl mx-auto py-4 px-2 md:px-6 space-y-6 font-sans text-on-surface pb-12">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-6 border-b border-outline-variant">
        <div>
          <h1 className="font-serif text-3xl text-on-surface font-medium tracking-tight">
            Definições &amp; Governança
          </h1>
          <p className="font-sans text-sm text-on-surface-variant mt-1.5 max-w-2xl leading-relaxed">
            Gere a voz editorial, conectividade OAuth, chaves API/MCP, salvaguardas NDA e membros do workspace.
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant self-start">
          <span className="inline-flex rounded-full h-2 w-2 bg-success shrink-0" />
          <span className="font-mono text-xs text-on-surface-variant">
            Workspace: <strong className="text-on-surface font-medium">{ws.name}</strong>
          </span>
        </div>
      </header>

      {/* Alertas pós-OAuth (sempre visíveis acima das abas) */}
      {oauthErrorMsg && (
        <div
          role="alert"
          data-testid="oauth-error-banner"
          className="border border-error/30 bg-error/10 rounded-lg p-4 flex items-center gap-3 text-error text-sm"
        >
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{oauthErrorMsg}</span>
        </div>
      )}

      {oauthSuccessMsg && (
        <div
          role="status"
          data-testid="oauth-success-banner"
          className="border border-success/30 bg-success/10 rounded-lg p-4 flex items-center gap-3 text-success text-sm"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{oauthSuccessMsg}</span>
        </div>
      )}

      {/* Navegação em Separadores */}
      <div
        role="tablist"
        aria-label="Secções de definições"
        className="flex items-center gap-1 border-b border-outline-variant overflow-x-auto"
      >
        {SETTINGS_TABS.map((tab) => {
          const TabIcon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`settings-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap min-h-[40px] ${
                isActive
                  ? "border-primary text-primary font-semibold"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <TabIcon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.id === "nda" && activeRulesCount > 0 && (
                <span className="ml-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-mono tabular-nums text-primary">
                  {activeRulesCount}
                </span>
              )}
              {tab.id === "team" && members.length > 0 && (
                <span className="ml-0.5 rounded bg-surface-container-low px-1.5 py-0.5 text-xs font-mono tabular-nums text-on-surface-variant">
                  {members.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= ABA 1: CONTA & VOZ ================= */}
      {activeTab === "account" && (
        <div
          id="settings-panel-account"
          role="tabpanel"
          aria-labelledby="settings-tab-account"
          className="space-y-6"
        >
          {/* Perfil Profissional */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-md bg-surface-container-low flex items-center justify-center text-primary shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-serif text-xl font-medium text-on-surface">
                    Perfil Profissional
                  </h2>
                  <p className="font-sans text-xs text-on-surface-variant mt-0.5 leading-relaxed max-w-xl">
                    A tua headline, About, indústria, localização, experiência e competências — a
                    base que a auditoria e os geradores de IA usam.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setProfileCardOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-outline-variant bg-surface px-4 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Ver perfil profissional
                </button>
                <button
                  type="button"
                  onClick={() => setProfileEditOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-primary px-4 py-2 font-sans text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Editar perfil
                </button>
              </div>
            </div>
          </section>

          {/* Identidade & Voz Editorial (apenas campos visíveis e editáveis) */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-5">
            <div className="border-b border-outline-variant pb-4">
              <h2 className="font-serif text-xl font-medium text-on-surface">
                Identidade do Workspace &amp; Voz Editorial
              </h2>
              <p className="font-sans text-xs text-on-surface-variant mt-1">
                Estes parâmetros definem o tom, o público-alvo e a persona aplicados na geração de rascunhos.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-workspace-name"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Nome do Workspace
                </label>
                <input
                  id="settings-workspace-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-sm text-on-surface focus:border-primary transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-workspace-persona"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Persona Editorial
                </label>
                <select
                  id="settings-workspace-persona"
                  value={persona}
                  onChange={(e) => setPersona(e.target.value as PersonaType)}
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-sm text-on-surface focus:border-primary transition-colors"
                >
                  {PERSONA_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-voice-tone"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Tom de Voz
                </label>
                <input
                  id="settings-voice-tone"
                  type="text"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  placeholder="Ex: Direto, sóbrio e baseado em evidência"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-voice-audience"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Público-Alvo
                </label>
                <input
                  id="settings-voice-audience"
                  type="text"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  placeholder="Ex: Fundadores, CTOs e diretores de engenharia"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="settings-profile-niche"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Área / Tema principal
                </label>
                <input
                  id="settings-profile-niche"
                  type="text"
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  maxLength={200}
                  placeholder="Ex: Cibersegurança, FinTech B2B, Engenharia de Produto"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="settings-profile-banned-framings"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Expressões a evitar (uma por linha)
                </label>
                <textarea
                  id="settings-profile-banned-framings"
                  rows={3}
                  value={bannedFramings}
                  onChange={(e) => setBannedFramings(e.target.value)}
                  placeholder={"Ex: Tenho o prazer de anunciar\nNeste post vou partilhar 5 lições"}
                  className="w-full bg-surface border border-outline-variant rounded-md px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-outline-variant flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={discardAccountChanges}
                disabled={!hasAccountChanges || savingAccount}
                className="px-4 min-h-[44px] rounded-md bg-surface border border-outline-variant text-on-surface hover:bg-surface-container-low text-xs font-medium transition-colors disabled:opacity-40"
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={() => void saveAccount()}
                disabled={!hasAccountChanges || savingAccount}
                className="px-4 min-h-[44px] rounded-md bg-primary text-primary-foreground hover:bg-primary-active text-xs font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${savingAccount ? "animate-spin" : ""}`} aria-hidden="true" />
                <span>{savingAccount ? "A guardar..." : "Guardar Conta & Voz"}</span>
              </button>
            </div>
          </section>

          {/* Quota Mensal & Privacidade de Inferência */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-primary shrink-0" />
              <h2 className="font-serif text-xl font-medium text-on-surface">
                Quota de IA &amp; Privacidade em Trânsito
              </h2>
            </div>

            <div className="p-4 rounded-md bg-surface-container-low space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant font-medium">
                  Quota Mensal de Tokens
                </span>
                <span className="font-mono text-xs text-on-surface tabular-nums">
                  <strong>{(ws.aiQuotaUsedTokens ?? 0).toLocaleString()}</strong> /{" "}
                  {(ws.aiQuotaMonthlyTokens ?? 100000).toLocaleString()} tokens
                </span>
              </div>

              <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                <div
                  className="bg-primary h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        ((ws.aiQuotaUsedTokens ?? 0) / (ws.aiQuotaMonthlyTokens ?? 100000)) * 100,
                      ),
                    )}%`,
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-on-surface-variant tabular-nums">
                <span>
                  Resta:{" "}
                  {Math.max(
                    0,
                    (ws.aiQuotaMonthlyTokens ?? 100000) - (ws.aiQuotaUsedTokens ?? 0),
                  ).toLocaleString()}{" "}
                  tokens · Saldo: <strong className="text-on-surface">{creditBalance} créditos</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPage("billing")}
                  className="font-sans text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
                >
                  <span>Gerir Subscrição &amp; Faturação</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-md bg-surface-container-low flex items-center gap-3">
              <Lock className="h-4 w-4 text-success shrink-0" />
              <p className="font-mono text-xs text-on-surface-variant leading-relaxed">
                Tudo o que envias para a IA viaja encriptado e passa pelas tuas regras NDA antes de
                sair. Quando o provedor de IA está indisponível, o motor determinístico local atua
                automaticamente como reserva.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* ================= ABA 2: CANAIS & OAUTH ================= */}
      {activeTab === "channels" && (
        <div
          id="settings-panel-channels"
          role="tabpanel"
          aria-labelledby="settings-tab-channels"
          className="space-y-6"
        >
          {/* Conexão LinkedIn & Identidade Executiva */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-md bg-surface-container-low flex items-center justify-center text-primary shrink-0">
                  <Share2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-serif text-xl font-medium text-on-surface">
                      Conexão LinkedIn &amp; Identidade Executiva
                    </h2>
                    {isConnected ? (
                      <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-success/10 text-success border border-success/30">
                        Ligação ativa
                      </span>
                    ) : needsReconnect ? (
                      <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-warning/10 text-warning border border-warning/30 inline-flex items-center gap-1">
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
                    Identidade oficial via OpenID Connect e publicação via w_member_social.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleTestSync()}
                  disabled={isSyncTesting}
                  data-testid="test-linkedin-conn-btn"
                  className={`px-3.5 h-9 rounded-md border font-sans text-xs font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-50 ${
                    syncTestStatus === "success"
                      ? "bg-success/10 border-success/30 text-success"
                      : syncTestStatus === "failed"
                        ? "bg-error/10 border-error/30 text-error"
                        : "bg-surface border-outline-variant text-on-surface hover:bg-surface-container-low"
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

                {!isConnected && (
                  <button
                    type="button"
                    onClick={() => void handleConnectLinkedIn()}
                    disabled={isConnectingLinkedIn}
                    data-testid="connect-linkedin-btn"
                    className={`px-4 h-9 rounded-md font-sans text-xs font-medium inline-flex items-center gap-2 disabled:opacity-60 transition-colors ${
                      needsReconnect
                        ? "bg-warning/10 border border-warning/30 text-warning hover:bg-warning/20"
                        : "bg-primary text-primary-foreground hover:bg-primary-active"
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
                className={`border rounded-md p-3.5 flex items-center gap-3 text-xs ${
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

            {needsReconnect && (
              <div className="border border-warning/30 bg-warning/10 rounded-md p-4 flex items-start gap-3 text-xs">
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
                    O token de acesso do LinkedIn tem duração de <strong>60 dias</strong> e não é
                    renovável automaticamente neste plano de acesso (Open Permissions).{" "}
                    {connectionState === "needs_reconnect" &&
                    !isExpired &&
                    linkedInConn?.status === "connected"
                      ? "Esta ligação não tem data de validade registada, por isso não é possível garantir que o token ainda serve. "
                      : ""}
                    Clica em <strong>Reconectar LinkedIn</strong> acima para retomar a publicação
                    agendada.
                  </p>
                </div>
              </div>
            )}

            {/* Connected Profile Summary */}
            <div className="p-4 rounded-md bg-surface-container-low flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {linkedInConn?.profileSnapshot?.picture ?? user?.avatarUrl ? (
                    <img
                      src={linkedInConn?.profileSnapshot?.picture ?? user?.avatarUrl}
                      alt={linkedInConn?.profileSnapshot?.name ?? user?.name ?? "Avatar"}
                      className="w-12 h-12 rounded-full object-cover border border-outline-variant"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-surface-container border border-outline-variant flex items-center justify-center text-primary font-serif font-bold text-base">
                      {user?.name ? user.name.slice(0, 2).toUpperCase() : "GP"}
                    </div>
                  )}
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-surface-container-low ${
                      isConnected ? "bg-success" : "bg-outline"
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-sans text-sm font-semibold text-on-surface">
                      {linkedInConn?.profileSnapshot?.name ?? user?.name ?? ws.name}
                    </span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-container text-primary border border-outline-variant font-medium">
                      Persona {ws.persona}
                    </span>
                  </div>
                  <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                    {linkedInConn?.profileSnapshot?.email ?? user?.email ?? "—"}{" "}
                    {isConnected ? "· Conta LinkedIn vinculada" : "· Sem conta LinkedIn vinculada"}
                  </p>
                  <p
                    className="font-mono text-xs text-on-surface-variant mt-1"
                    data-testid="linkedin-snapshot-provenance"
                  >
                    {linkedInConn?.profileSnapshot
                      ? `Dados oficiais do LinkedIn · obtidos em ${new Date(
                          linkedInConn.snapshotSyncedAt ?? linkedInConn.profileSnapshot.fetchedAt,
                        ).toLocaleString("pt-PT")}`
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
                  <span className="font-mono text-xs text-on-surface font-medium tabular-nums">
                    {linkedInConn?.connectedAt
                      ? new Date(linkedInConn.connectedAt).toLocaleDateString("pt-PT")
                      : "—"}
                  </span>
                  {linkedInConn?.expiresAt && (
                    <span
                      className={`font-mono text-xs mt-0.5 tabular-nums ${
                        isTokenExpired || isTokenExpiringSoon
                          ? "text-warning"
                          : "text-on-surface-variant"
                      }`}
                    >
                      {isTokenExpired
                        ? "Expirado"
                        : `Expira ${new Date(linkedInConn.expiresAt).toLocaleDateString("pt-PT")}`}
                    </span>
                  )}
                </div>
                <div
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-sans text-xs font-semibold ${
                    isConnected
                      ? "bg-surface-container text-success border-success/30"
                      : needsReconnect
                        ? "bg-warning/10 text-warning border-warning/30"
                        : "bg-surface-container text-on-surface-variant border-outline-variant"
                  }`}
                >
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

            {/* Permissões OAuth */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-md bg-surface-container-low flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center ${
                      isConnected
                        ? "bg-success/10 text-success"
                        : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="font-sans text-xs font-semibold text-on-surface block">
                      Read Profile &amp; Bio
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant">openid, profile</span>
                  </div>
                </div>
                <CheckCircle2
                  className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`}
                />
              </div>

              <div className="p-3.5 rounded-md bg-surface-container-low flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center ${
                      isConnected
                        ? "bg-success/10 text-success"
                        : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="font-sans text-xs font-semibold text-on-surface block">
                      Post Articles &amp; Shares
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant">w_member_social</span>
                  </div>
                </div>
                <CheckCircle2
                  className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`}
                />
              </div>

              <div className="p-3.5 rounded-md bg-surface-container-low flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center ${
                      isConnected
                        ? "bg-success/10 text-success"
                        : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="font-sans text-xs font-semibold text-on-surface block">
                      Member Email
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant">email</span>
                  </div>
                </div>
                <CheckCircle2
                  className={`h-4 w-4 ${isConnected ? "text-success" : "text-outline-variant"}`}
                />
              </div>
            </div>
          </section>

          {/* Ligações Multi-Canal (X, Threads, Bluesky, Mastodon, Zernio) */}
          <MultiChannelConnectionsPanel workspaceId={ws.id} refreshTrigger={connectionsRefreshKey} />
        </div>
      )}

      {/* ================= ABA 3: API & MCP ================= */}
      {activeTab === "api" && (
        <div
          id="settings-panel-api"
          role="tabpanel"
          aria-labelledby="settings-tab-api"
          className="space-y-6"
        >
          <WorkspaceApiKeysPanel
            workspaceId={ws.id}
            userId={user?.id ?? ""}
            currentUserRole={currentUserRole}
          />
        </div>
      )}

      {/* ================= ABA 4: NDA & REFERÊNCIAS ================= */}
      {activeTab === "nda" && (
        <div
          id="settings-panel-nda"
          role="tabpanel"
          aria-labelledby="settings-tab-nda"
          className="space-y-6"
        >
          {/* Regras de Proteção de Dados & NDA */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-6">
            <div className="flex items-start justify-between flex-wrap gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-primary shrink-0" />
                  <h2 className="font-serif text-xl font-medium text-on-surface">
                    Regras de Proteção de Dados &amp; NDA (Sanitização Automática)
                  </h2>
                </div>
                <p className="font-sans text-xs text-on-surface-variant mt-1 max-w-2xl leading-relaxed">
                  O motor de IA sanitiza termos sensíveis, nomes de clientes e métricas
                  confidenciais antes de qualquer inferência em nuvem ou geração de rascunhos.
                </p>
              </div>

              <span className="px-3 py-1 rounded-md bg-primary/10 border border-primary/20 text-primary font-mono text-xs font-medium tabular-nums">
                {activeRulesCount} Regras Ativas no Parser
              </span>
            </div>

            <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low">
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
                    <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant text-right">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {rules.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 text-center text-xs font-sans text-on-surface-variant"
                      >
                        Ainda não tens regras de confidencialidade. Adiciona uma abaixo para
                        proteger nomes de clientes, números e marcas.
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
                                aria-label="Editar termo proibido"
                                value={editingForbidden}
                                onChange={(e) => setEditingForbidden(e.target.value)}
                                className="w-full h-8 bg-surface border border-outline-variant rounded-md px-2.5 text-xs text-on-surface focus:border-primary"
                              />
                            ) : (
                              <span className="inline-block px-2.5 py-1 rounded bg-surface border border-outline-variant font-mono text-xs text-error font-medium">
                                {rule.forbiddenTerm}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4">
                            {isEditing ? (
                              <input
                                aria-label="Editar substituto seguro"
                                value={editingSubstitute}
                                onChange={(e) => setEditingSubstitute(e.target.value)}
                                className="w-full h-8 bg-surface border border-outline-variant rounded-md px-2.5 text-xs text-on-surface focus:border-primary"
                              />
                            ) : (
                              <span className="inline-block px-2.5 py-1 rounded bg-surface border border-outline-variant font-sans text-xs text-success font-medium">
                                {rule.substituteTerm}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={rule.isActive}
                              aria-label={`${rule.isActive ? "Desativar" : "Ativar"} regra ${rule.forbiddenTerm}`}
                              onClick={() => void toggleRule(rule)}
                              className={`relative inline-flex h-7 w-12 items-center flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                                rule.isActive ? "bg-primary" : "bg-surface-container-highest"
                              }`}
                              title={rule.isActive ? "Desativar regra" : "Ativar regra"}
                            >
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                                  rule.isActive ? "translate-x-5" : "translate-x-0.5"
                                }`}
                              />
                            </button>
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void saveEditRule(rule)}
                                    className="inline-flex items-center justify-center w-8 h-8 text-success hover:bg-surface-container rounded-md transition-colors"
                                    title="Gravar regra"
                                    aria-label="Gravar edição da regra"
                                  >
                                    <Check className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingRuleId(null)}
                                    className="inline-flex items-center justify-center w-8 h-8 text-on-surface-variant hover:bg-surface-container rounded-md transition-colors"
                                    title="Cancelar edição"
                                    aria-label="Cancelar edição da regra"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditRule(rule)}
                                    className="inline-flex items-center justify-center w-8 h-8 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-md transition-colors"
                                    title="Editar regra"
                                    aria-label={`Editar regra ${rule.forbiddenTerm}`}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingDestruct({
                                        title: "Remover regra NDA?",
                                        description: `A regra "${rule.forbiddenTerm}" será eliminada permanentemente.`,
                                        onConfirm: () => void removeRule(rule.id),
                                      })
                                    }
                                    className="inline-flex items-center justify-center w-8 h-8 text-on-surface-variant hover:text-error hover:bg-surface-container rounded-md transition-colors"
                                    title="Remover regra"
                                    aria-label={`Remover regra ${rule.forbiddenTerm}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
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
                <label
                  htmlFor="nda-forbidden-input"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Termo Proibido (ex: Nome do cliente)
                </label>
                <input
                  id="nda-forbidden-input"
                  value={ruleForbidden}
                  onChange={(e) => setRuleForbidden(e.target.value)}
                  placeholder="ex: ACME Corp ou 250k€"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs"
                />
              </div>

              <div className="flex-1 w-full">
                <label
                  htmlFor="nda-substitute-input"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Substituto Seguro (ex: Fintech B2B)
                </label>
                <input
                  id="nda-substitute-input"
                  value={ruleSubstitute}
                  onChange={(e) => setRuleSubstitute(e.target.value)}
                  placeholder="ex: Empresa ibérica de pagamentos"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs"
                />
              </div>

              <button
                type="button"
                onClick={() => void addRule()}
                disabled={!ruleForbidden.trim() || !ruleSubstitute.trim()}
                className="w-full md:w-auto px-4 h-[38px] rounded-md bg-primary text-primary-foreground font-sans text-xs font-medium hover:bg-primary-active transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 shrink-0"
              >
                <Plus className="h-4 w-4" />
                Adicionar Regra
              </button>
            </div>
          </section>

          {/* Keywords & Biblioteca de Referência */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <KeyRound className="h-4 w-4 text-primary shrink-0" />
                  <h2 className="font-serif text-lg font-medium text-on-surface">
                    Keywords de Posicionamento
                  </h2>
                </div>
                <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
                  Termos monitorizados para reforçar a tua autoridade nos posts e usados nos
                  critérios do gate editorial.
                </p>

                <div className="space-y-3 mt-4">
                  <div>
                    <label
                      htmlFor="priority-keywords-input"
                      className="block font-mono text-xs uppercase text-on-surface-variant mb-1 font-medium"
                    >
                      Keywords Prioritárias (separadas por vírgula)
                    </label>
                    <input
                      id="priority-keywords-input"
                      value={priorityKeywords}
                      onChange={(e) => setPriorityKeywords(e.target.value)}
                      placeholder="liderança, engenharia, inovação"
                      className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-xs text-on-surface focus:border-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="diff-keywords-input"
                      className="block font-mono text-xs uppercase text-on-surface-variant mb-1 font-medium"
                    >
                      Keywords de Diferenciação
                    </label>
                    <input
                      id="diff-keywords-input"
                      value={differentiationKeywords}
                      onChange={(e) => setDifferentiationKeywords(e.target.value)}
                      placeholder="scale-up, finops, dívida técnica"
                      className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-xs text-on-surface focus:border-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => void saveKeywords()}
                  disabled={savingKeywords}
                  className="px-4 h-9 rounded-md bg-primary text-primary-foreground hover:bg-primary-active font-sans text-xs font-medium transition-colors disabled:opacity-50"
                >
                  {savingKeywords ? "A guardar..." : "Guardar Keywords"}
                </button>
              </div>
            </section>

            {/* Biblioteca de Referência */}
            <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <BookOpen className="h-4 w-4 text-primary shrink-0" />
                  <h2 className="font-serif text-lg font-medium text-on-surface">
                    Biblioteca de Referência
                  </h2>
                </div>
                <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
                  Guias de tom de voz e manuais anexados para grounding dos rascunhos.
                </p>

                <div className="space-y-2 mt-4 max-h-40 overflow-y-auto pr-1">
                  {docs.length === 0 ? (
                    <p className="text-xs text-on-surface-variant italic">
                      Nenhum documento de referência anexado.
                    </p>
                  ) : (
                    docs.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between p-2.5 rounded-md bg-surface-container-low text-xs"
                      >
                        <div className="truncate mr-2">
                          <span className="font-medium text-on-surface block truncate">
                            {d.title}
                          </span>
                          <span className="font-mono text-xs text-on-surface-variant uppercase">
                            {d.contentType}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDestruct({
                              title: "Remover documento de referência?",
                              description: `O documento "${d.title}" será removido permanentemente da biblioteca.`,
                              onConfirm: () => void removeDoc(d.id),
                            })
                          }
                          className="inline-flex items-center justify-center w-8 h-8 text-on-surface-variant hover:text-error hover:bg-surface-container rounded-md transition-colors shrink-0"
                          title="Remover documento"
                          aria-label={`Remover documento ${d.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Formulário Adicionar Documento */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4 pt-3 border-t border-outline-variant">
                  <div>
                    <label
                      htmlFor="ref-doc-title"
                      className="block font-mono text-xs uppercase text-on-surface-variant mb-1"
                    >
                      Título
                    </label>
                    <input
                      id="ref-doc-title"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Título do guia"
                      className="w-full h-9 bg-surface border border-outline-variant rounded-md px-2.5 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ref-doc-type"
                      className="block font-mono text-xs uppercase text-on-surface-variant mb-1"
                    >
                      Categoria
                    </label>
                    <select
                      id="ref-doc-type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as ReferenceContentType)}
                      className="w-full h-9 bg-surface border border-outline-variant rounded-md px-2.5 text-xs text-on-surface focus:border-primary"
                    >
                      {DOC_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="ref-doc-url"
                      className="block font-mono text-xs uppercase text-on-surface-variant mb-1"
                    >
                      URL de referência
                    </label>
                    <input
                      id="ref-doc-url"
                      type="url"
                      value={docUrl}
                      onChange={(e) => setDocUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full h-9 bg-surface border border-outline-variant rounded-md px-2.5 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => void addDoc()}
                  disabled={!docTitle.trim() || !docUrl.trim()}
                  className="px-4 h-9 rounded-md bg-surface border border-outline-variant text-on-surface hover:bg-surface-container-low font-sans text-xs font-medium transition-colors disabled:opacity-40"
                >
                  Adicionar Documento
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ================= ABA 5: EQUIPA ================= */}
      {activeTab === "team" && (
        <div
          id="settings-panel-team"
          role="tabpanel"
          aria-labelledby="settings-tab-team"
          className="space-y-6"
        >
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-6">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Users className="h-5 w-5 text-primary shrink-0" />
                <h2 className="font-serif text-xl font-medium text-on-surface">
                  Gestão de Membros do Workspace
                </h2>
              </div>
              <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
                Convida colaboradores e gere os acessos ao workspace editorial.
              </p>
            </div>

            <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low">
              <table className="w-full min-w-[600px] border-collapse">
                <thead>
                  <tr className="border-b border-outline-variant text-left bg-surface-container">
                    <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                      Utilizador
                    </th>
                    <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                      Função
                    </th>
                    <th className="py-3 px-4 font-mono text-xs uppercase tracking-wider text-on-surface-variant text-right">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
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
                      <td
                        colSpan={3}
                        className="py-6 text-center text-xs font-sans text-on-surface-variant"
                      >
                        Nenhum membro registado neste workspace.
                      </td>
                    </tr>
                  ) : (
                    members.map((member) => (
                      <tr
                        key={member.id}
                        className="hover:bg-surface-container/60 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div>
                            <span className="font-medium text-on-surface text-sm">
                              {member.name || member.email || "Membro"}
                            </span>
                            {member.email && (
                              <div className="font-mono text-xs text-on-surface-variant mt-0.5">
                                {member.email}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-mono font-medium border ${
                              member.role === "owner"
                                ? "bg-success/10 text-success border-success/30"
                                : member.role === "admin"
                                  ? "bg-primary/10 text-primary border-primary/30"
                                  : "bg-surface-container text-on-surface-variant border-outline-variant"
                            }`}
                          >
                            {member.role === "owner"
                              ? "Proprietário"
                              : member.role === "admin"
                                ? "Administrador"
                                : "Membro"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {member.role === "owner" ? (
                            <span className="text-xs text-on-surface-variant">Não aplicável</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDestruct({
                                  title: "Remover membro?",
                                  description: `${
                                    member.name || member.email
                                  } será removido do workspace. O acesso será revogado imediatamente.`,
                                  onConfirm: () => void handleRemoveMember(member),
                                })
                              }
                              className="inline-flex items-center justify-center min-h-[32px] px-2.5 rounded-md text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors text-xs font-medium"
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
                <label
                  htmlFor="invite-member-email"
                  className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5 font-medium"
                >
                  Email do Novo Membro
                </label>
                <input
                  id="invite-member-email"
                  type="email"
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  placeholder="email@exemplo.com"
                  className="w-full h-[38px] bg-surface border border-outline-variant rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleInviteMember()}
                disabled={!newMemberEmail.trim() || invitingMember}
                className="w-full md:w-auto px-4 h-[38px] rounded-md bg-primary text-primary-foreground font-sans text-xs font-medium hover:bg-primary-active transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>{invitingMember ? "A convidar..." : "Convidar"}</span>
              </button>
            </div>
          </section>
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

      <ProfileCard open={profileCardOpen} onClose={() => setProfileCardOpen(false)} />
      <ProfileEditModal open={profileEditOpen} onClose={() => setProfileEditOpen(false)} />
    </div>
  );
}
