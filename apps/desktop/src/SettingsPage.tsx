import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HelpLink } from "./components/HelpLink";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CheckCircle2,
  FileText,
  FlaskConical,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  PowerOff,
  RefreshCw,
  RotateCw,
  Share2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { formatBannedFramings, parseBannedFramings } from "./stores/onboarding";
import { useToast } from "./components/ToastProvider";
import {
  buildAuthorizeRedirect,
  linkedInConnectionState,
  persistOAuthStateBeforeRedirect,
} from "./lib/linkedinConnect";
import { refreshWorkspaceQuota } from "./lib/authService";
import { disconnectChannelConnection } from "./lib/multichannelService";
import { sendLinkedInExpiryAlertEmail, sendWorkspaceInvitationEmail } from "./lib/notifications";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileStudioTab from "./components/profile-studio/ProfileStudioTab";
import VoiceIdentityDrawer, {
  type HookStyleOption,
  type VoiceDrawerSubTab,
} from "./components/profile-studio/VoiceIdentityDrawer";
import MultiChannelConnectionsPanel from "./components/settings/MultiChannelConnectionsPanel";
import WorkspaceApiKeysPanel from "./components/settings/WorkspaceApiKeysPanel";
import AccountSecurityPanel from "./components/settings/AccountSecurityPanel";
import WorkspaceAuditLogPanel from "./components/settings/WorkspaceAuditLogPanel";
import WorkspacePrivacyPanel from "./components/settings/WorkspacePrivacyPanel";
import {
  applyRedactionRules,
  CAREER_LEVEL_LABELS,
  DEFAULT_WORKSPACE_TIMEZONE,
  hasSelfReferentialRedaction,
  type EditorialDay,
  type IntegrationConnection,
  type KeywordProfile,
  type PersonaType,
  type PublishingWindow,
  type RedactionRule,
  type ReferenceDocument,
  type VoiceConfig,
  type WorkspaceEvidence,
  type WorkspaceInvitation,
  type WorkspaceMember,
  type WorkspaceRole,
} from "@ghost/domain";

type SettingsTab = "account" | "channels" | "nda" | "team" | "api";

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; icon: typeof Shield }> = [
  { id: "account", label: "Perfil & Estúdio", icon: SlidersHorizontal },
  { id: "channels", label: "Canais de Publicação", icon: Share2 },
  { id: "nda", label: "Proteção NDA", icon: Shield },
  { id: "team", label: "Equipa & Governança", icon: Users },
  { id: "api", label: "Avançado (API & Agentes)", icon: KeyRound },
];

function windowsEqual(a: readonly PublishingWindow[], b: readonly PublishingWindow[]): boolean {
  return a.length === b.length && a.every((w, i) => w.day === b[i]?.day && w.time === b[i]?.time);
}

const OAUTH_CONNECTED_MESSAGES: Record<string, string> = {
  linkedin: "Conta do LinkedIn ligada com sucesso.",
  x: "Conta do X (Twitter) ligada com sucesso.",
  threads: "Conta do Threads ligada com sucesso.",
  mastodon: "Conta do Mastodon ligada com sucesso.",
  bluesky: "Conta do Bluesky ligada com sucesso.",
  zernio: "Ligação via Zernio concluída com sucesso.",
};

const OAUTH_ERROR_LABELS: Record<string, string> = {
  access_denied: "A autorização foi cancelada antes de concluir. Podes tentar novamente quando quiseres.",
  state_mismatch: "A sessão de autorização expirou ou foi interrompida. Inicia uma nova ligação.",
  token_exchange_failed: "Não foi possível validar o acesso junto da rede social. Tenta novamente dentro de instantes.",
};

function translateOAuthError(code: string): string {
  const clean = code.trim();
  return OAUTH_ERROR_LABELS[clean.toLowerCase()] ?? `Não foi possível concluir a ligação (${clean}). Tenta novamente.`;
}

function initialsOf(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GP";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function parseKeywordsInput(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const clean = part.trim();
    if (clean && !out.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  }
  return out;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export default function SettingsPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const setLinkedInStatus = useAppStore((s) => s.setLinkedInStatus);
  const setLinkedInExpiresAt = useAppStore((s) => s.setLinkedInExpiresAt);
  const settingsTargetTab = useAppStore((s) => s.settingsTargetTab);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const setSettingsDirty = useAppStore((s) => s.setSettingsDirty);
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTab>("account");
  const tabRefs = useRef<Partial<Record<SettingsTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (!settingsTargetTab) return;
    const mapped: SettingsTab = settingsTargetTab === "advanced" ? "api" : settingsTargetTab;
    setActiveTab(mapped);
    setSettingsTargetTab(null);
  }, [settingsTargetTab, setSettingsTargetTab]);

  // Drawer de Calibração (Voz & Identidade)
  const [voiceDrawerOpen, setVoiceDrawerOpen] = useState(false);
  const [voiceDrawerSubTab, setVoiceDrawerSubTab] = useState<VoiceDrawerSubTab>("identity");
  const [keywordProfileObj, setKeywordProfileObj] = useState<KeywordProfile | null>(null);

  // Conexão LinkedIn (Aba 2)
  const [linkedInConn, setLinkedInConn] = useState<IntegrationConnection | null>(null);
  const [linkedInPictureFailed, setLinkedInPictureFailed] = useState(false);
  const [userAvatarFailed, setUserAvatarFailed] = useState(false);
  const [sendingExpiryReminder, setSendingExpiryReminder] = useState(false);

  // Conta & Voz Editorial (Aba 1)
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [persona, setPersona] = useState<PersonaType>("P2");
  const [tone, setTone] = useState("");
  const [audience, setAudience] = useState("");
  const [language, setLanguage] = useState<VoiceConfig["language"]>("pt-PT");
  const [volume, setVolume] = useState<VoiceConfig["volume"]>("medium");
  const [preferredHook, setPreferredHook] = useState<"" | HookStyleOption>("");
  const [niche, setNiche] = useState("");
  const [bannedFramings, setBannedFramings] = useState("");
  const [offLimitsTopics, setOffLimitsTopics] = useState("");
  const [vocabulary, setVocabulary] = useState("");
  const [timezone, setTimezone] = useState<string>(DEFAULT_WORKSPACE_TIMEZONE);
  const [publishingWindows, setPublishingWindows] = useState<PublishingWindow[]>([]);
  const [newWindowDay, setNewWindowDay] = useState<EditorialDay>("tue");
  const [newWindowTime, setNewWindowTime] = useState("08:30");
  const [savingAccount, setSavingAccount] = useState(false);

  // Keywords (Aba 1)
  const [priorityKeywords, setPriorityKeywords] = useState("");
  const [differentiationKeywords, setDifferentiationKeywords] = useState("");
  const [savedPriorityList, setSavedPriorityList] = useState<string[]>([]);
  const [savedDiffList, setSavedDiffList] = useState<string[]>([]);
  const [savingKeywords, setSavingKeywords] = useState(false);

  // Banco de Evidências (Aba 1)
  const [evidenceList, setEvidenceList] = useState<WorkspaceEvidence[]>([]);
  const [evClaim, setEvClaim] = useState("");
  const [evNumber, setEvNumber] = useState("");
  const [evSource, setEvSource] = useState("");
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingEvidence, setSavingEvidence] = useState(false);
  const [removingEvidenceId, setRemovingEvidenceId] = useState<string | null>(null);

  // Biblioteca de Referência — Grounding IA (Aba 1, Fase 2 P2)
  const [refDocs, setRefDocs] = useState<ReferenceDocument[]>([]);
  const [refTitle, setRefTitle] = useState("");
  const [refCategory, setRefCategory] = useState<ReferenceDocument["contentType"]>("branding");
  const [refUrl, setRefUrl] = useState("");
  const [refDescription, setRefDescription] = useState("");
  const [refFormError, setRefFormError] = useState<string | null>(null);
  const [savingRef, setSavingRef] = useState(false);
  const [removingRefDocId, setRemovingRefDocId] = useState<string | null>(null);

  // Regras de Redação / NDA (Aba 3)
  const [rules, setRules] = useState<RedactionRule[]>([]);
  const [ruleForbidden, setRuleForbidden] = useState("");
  const [ruleSubstitute, setRuleSubstitute] = useState("");
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingForbidden, setEditingForbidden] = useState("");
  const [editingSubstitute, setEditingSubstitute] = useState("");
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [savingEditRuleId, setSavingEditRuleId] = useState<string | null>(null);
  const [importingBulkRules, setImportingBulkRules] = useState(false);
  const [removingRuleId, setRemovingRuleId] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkInput, setBulkInput] = useState("");
  const [ndaSimulatorInput, setNdaSimulatorInput] = useState("");

  // Status de Sincronização e Feedback OAuth (Aba 2)
  const [isSyncTesting, setIsSyncTesting] = useState(false);
  const [syncTestStatus, setSyncTestStatus] = useState<"idle" | "success" | "failed">("idle");
  const [syncTestMessage, setSyncTestMessage] = useState<string | null>(null);
  const [oauthSuccessMsg, setOauthSuccessMsg] = useState<string | null>(null);
  const [oauthErrorMsg, setOauthErrorMsg] = useState<string | null>(null);
  const [connectionsRefreshKey, setConnectionsRefreshKey] = useState(0);
  const [isConnectingLinkedIn, setIsConnectingLinkedIn] = useState(false);
  const syncResetTimerRef = useRef<number | null>(null);

  // Membros e Convites (Aba 4)
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [pendingInvitations, setPendingInvitations] = useState<WorkspaceInvitation[]>([]);
  const [loadingInvitations, setLoadingInvitations] = useState(false);
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<"admin" | "member">("member");
  const [inviteEmailError, setInviteEmailError] = useState<string | null>(null);
  const [invitingMember, setInvitingMember] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [pendingLinkedInConnect, setPendingLinkedInConnect] = useState(false);

  const [hasSecurityDraft, setHasSecurityDraft] = useState(false);
  const [hasApiKeyDraft, setHasApiKeyDraft] = useState(false);
  const securityPanelRef = useRef<HTMLDivElement | null>(null);
  const apiKeysPanelRef = useRef<HTMLDivElement | null>(null);

  const syncSecurityDraft = useCallback(() => {
    const root = securityPanelRef.current;
    if (!root) {
      setHasSecurityDraft(false);
      return;
    }
    const newPwd = root.querySelector<HTMLInputElement>("#account-new-password")?.value ?? "";
    const confirmPwd = root.querySelector<HTMLInputElement>("#account-confirm-password")?.value ?? "";
    const mfaCode = root.querySelector<HTMLInputElement>("#mfa-verify-code")?.value ?? "";
    setHasSecurityDraft(Boolean(newPwd || confirmPwd || mfaCode));
  }, []);

  const syncApiKeyDraft = useCallback(() => {
    const root = apiKeysPanelRef.current;
    if (!root) {
      setHasApiKeyDraft(false);
      return;
    }
    const keyName = root.querySelector<HTMLInputElement>("#new-api-key-name")?.value ?? "";
    setHasApiKeyDraft(Boolean(keyName.trim()));
  }, []);

  useEffect(() => {
    if (activeTab !== "team") setHasSecurityDraft(false);
    if (activeTab !== "api") setHasApiKeyDraft(false);
  }, [activeTab]);

  // Confirm Dialog — ações destrutivas
  const [pendingDestruct, setPendingDestruct] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => void;
  } | null>(null);

  const publishLinkedInBadge = useCallback(
    (conn: IntegrationConnection | null) => {
      const state = linkedInConnectionState(conn);
      setLinkedInStatus(
        state === "active"
          ? "connected"
          : state === "needs_reconnect" || state === "expiring_soon"
            ? "expired"
            : "disconnected",
      );
      setLinkedInExpiresAt(conn?.expiresAt ?? null);
    },
    [setLinkedInStatus, setLinkedInExpiresAt],
  );

  useEffect(() => {
    setLinkedInPictureFailed(false);
  }, [linkedInConn?.profileSnapshot?.picture]);

  useEffect(() => {
    setUserAvatarFailed(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    return () => {
      if (syncResetTimerRef.current !== null) {
        window.clearTimeout(syncResetTimerRef.current);
      }
      setSettingsDirty(false);
    };
  }, [setSettingsDirty]);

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
          if (!cancelled) {
            setLinkedInConn(conn);
            publishLinkedInBadge(conn);
          }
        });
      }
      window.history.replaceState({}, document.title, window.location.pathname);
      timer = setTimeout(() => {
        if (!cancelled) setOauthSuccessMsg(null);
      }, 6000);
    } else if (oauthError) {
      setActiveTab("channels");
      setOauthErrorMsg(translateOAuthError(oauthError));
      setOauthSuccessMsg(null);
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ws?.id, store, publishLinkedInBadge]);

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;

    setName(ws.name);
    setNameError(null);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    setLanguage(ws.voice.language ?? "pt-PT");
    setVolume(ws.voice.volume ?? "medium");
    setPreferredHook(ws.voice.preferredHook ?? "");
    setNiche(ws.profile?.niche ?? "");
    setBannedFramings(formatBannedFramings(ws.profile?.bannedFramings));
    setOffLimitsTopics(formatBannedFramings(ws.voice.offLimitsTopics));
    setVocabulary(formatBannedFramings(ws.profile?.vocabulary));
    setTimezone(ws.voice.timezone || DEFAULT_WORKSPACE_TIMEZONE);
    setPublishingWindows(ws.voice.publishingWindows ?? []);
    setLoadingMembers(true);
    setLoadingInvitations(true);

    void store
      .listEvidence(ws.id)
      .then((items) => {
        if (!cancelled) setEvidenceList(items);
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar as evidências."));
      });

    void store
      .listReferenceDocuments(ws.id)
      .then((docs) => {
        if (!cancelled) setRefDocs(docs);
      })
      .catch(() => {
        // Non-blocking
      });

    void store
      .listRedactionRules(ws.id)
      .then((r) => {
        if (!cancelled) setRules(r);
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar as regras NDA."));
      });

    void store
      .getKeywordProfile(ws.id)
      .then((k) => {
        if (cancelled) return;
        setKeywordProfileObj(k);
        const pList = k?.priorityKeywords ?? [];
        const dList = k?.differentiationKeywords ?? [];
        setSavedPriorityList(pList);
        setSavedDiffList(dList);
        setPriorityKeywords(pList.join(", "));
        setDifferentiationKeywords(dList.join(", "));
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Não foi possível carregar as palavras-chave."));
      });

    void store
      .getLinkedInConnection(ws.id)
      .then((conn) => {
        if (!cancelled) {
          setLinkedInConn(conn);
          publishLinkedInBadge(conn);
        }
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
          toast.error(mensagemDeErro(e, "Não foi possível carregar os membros do workspace."));
        }
      });

    void store
      .listPendingInvitations(ws.id)
      .then((inv) => {
        if (!cancelled) {
          setPendingInvitations(inv);
          setLoadingInvitations(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setLoadingInvitations(false);
          toast.error(mensagemDeErro(e, "Não foi possível carregar os convites pendentes."));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, publishLinkedInBadge]);

  const parsedBanned = useMemo(() => parseBannedFramings(bannedFramings), [bannedFramings]);
  const parsedOffLimits = useMemo(() => parseBannedFramings(offLimitsTopics), [offLimitsTopics]);
  const parsedVocabulary = useMemo(() => parseBannedFramings(vocabulary), [vocabulary]);
  const parsedPriorityKw = useMemo(() => parseKeywordsInput(priorityKeywords), [priorityKeywords]);
  const parsedDiffKw = useMemo(
    () => parseKeywordsInput(differentiationKeywords),
    [differentiationKeywords],
  );

  const hasAccountChanges = useMemo(() => {
    if (!ws) return false;
    const savedBanned = ws.profile?.bannedFramings ?? [];
    const savedOffLimits = ws.voice.offLimitsTopics ?? [];
    const savedVocabulary = ws.profile?.vocabulary ?? [];
    const savedTimezone = ws.voice.timezone || DEFAULT_WORKSPACE_TIMEZONE;
    const savedWindows = ws.voice.publishingWindows ?? [];
    return (
      name.trim() !== ws.name ||
      persona !== ws.persona ||
      tone.trim() !== ws.voice.tone ||
      audience.trim() !== ws.voice.audience ||
      language !== (ws.voice.language ?? "pt-PT") ||
      volume !== (ws.voice.volume ?? "medium") ||
      preferredHook !== (ws.voice.preferredHook ?? "") ||
      niche.trim() !== (ws.profile?.niche ?? "") ||
      timezone !== savedTimezone ||
      !windowsEqual(publishingWindows, savedWindows) ||
      !arraysEqual(parsedBanned, savedBanned) ||
      !arraysEqual(parsedOffLimits, savedOffLimits) ||
      !arraysEqual(parsedVocabulary, savedVocabulary)
    );
  }, [
    ws,
    name,
    persona,
    tone,
    audience,
    language,
    volume,
    preferredHook,
    niche,
    timezone,
    publishingWindows,
    parsedBanned,
    parsedOffLimits,
    parsedVocabulary,
  ]);

  const hasKeywordsChanges = useMemo(
    () =>
      !arraysEqual(parsedPriorityKw, savedPriorityList) ||
      !arraysEqual(parsedDiffKw, savedDiffList),
    [parsedPriorityKw, savedPriorityList, parsedDiffKw, savedDiffList],
  );

  const hasEvidenceDraft = Boolean(evClaim.trim() || evNumber.trim() || evSource.trim());
  const hasRefDocDraft = Boolean(refTitle.trim() || refUrl.trim() || refDescription.trim());
  const hasRuleDraft = Boolean(
    ruleForbidden.trim() ||
      ruleSubstitute.trim() ||
      editingRuleId !== null ||
      (bulkOpen && bulkInput.trim()),
  );
  const hasInviteDraft = Boolean(newMemberEmail.trim());

  const anyUnsavedChanges =
    hasAccountChanges ||
    hasKeywordsChanges ||
    hasEvidenceDraft ||
    hasRefDocDraft ||
    hasRuleDraft ||
    hasInviteDraft ||
    hasSecurityDraft ||
    hasApiKeyDraft;

  useEffect(() => {
    setSettingsDirty(anyUnsavedChanges);
  }, [anyUnsavedChanges, setSettingsDirty]);

  useEffect(() => {
    if (!anyUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyUnsavedChanges]);

  const ndaSimulatedOutput = useMemo(
    () => applyRedactionRules(ndaSimulatorInput, rules),
    [ndaSimulatorInput, rules],
  );

  if (!ws) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-outline-variant bg-surface-container p-8 text-center">
        <p className="font-sans text-sm text-on-surface-variant">
          Completa a configuração inicial para aceder às definições e governação.
        </p>
      </div>
    );
  }

  const roleResolved = currentUserRole !== null || Boolean(user?.demo);
  const canManageSettings =
    currentUserRole === "owner" ||
    currentUserRole === "admin" ||
    (Boolean(user?.demo) && currentUserRole === null);

  const guard = async (
    fn: () => Promise<void>,
    fallbackMsg = "Não foi possível concluir esta operação.",
  ) => {
    try {
      await fn();
    } catch (e) {
      toast.error(mensagemDeErro(e, fallbackMsg));
    }
  };

  const requestSwitchTab = (targetId: SettingsTab) => {
    if (targetId === activeTab) return;
    if ((activeTab === "team" && hasSecurityDraft) || (activeTab === "api" && hasApiKeyDraft)) {
      setPendingDestruct({
        title: "Descartar alterações não guardadas?",
        description:
          "Tens campos preenchidos neste separador que ainda não foram submetidos. Se mudares de separador, serão perdidos.",
        confirmLabel: "Mudar e descartar",
        onConfirm: () => {
          setHasSecurityDraft(false);
          setHasApiKeyDraft(false);
          setActiveTab(targetId);
        },
      });
      return;
    }
    setActiveTab(targetId);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % SETTINGS_TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = SETTINGS_TABS.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const targetTab = SETTINGS_TABS[nextIndex]!;
    requestSwitchTab(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  };

  const saveAccount = async () => {
    if (!canManageSettings || savingAccount) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setNameError("O nome do workspace é obrigatório.");
      return;
    }
    setNameError(null);
    setSavingAccount(true);
    try {
      const cleanTone = tone.trim().slice(0, 80);
      const cleanAudience = audience.trim().slice(0, 200);
      const updated = await store.updateWorkspace(ws.id, {
        name: cleanName.slice(0, 120),
        persona,
        voice: {
          tone: cleanTone || "neutro",
          audience: cleanAudience,
          language,
          volume,
          preferredHook: preferredHook || null,
          offLimitsTopics: parsedOffLimits,
          timezone: timezone.trim() || DEFAULT_WORKSPACE_TIMEZONE,
          publishingWindows,
        } satisfies Partial<VoiceConfig>,
        profile: {
          niche: niche.trim().slice(0, 200),
          audiencePriority: cleanAudience,
          bannedFramings: parsedBanned,
          vocabulary: parsedVocabulary,
        },
      });
      setWorkspace(updated);
      setName(updated.name);
      setPersona(updated.persona);
      setTone(updated.voice.tone);
      setAudience(updated.voice.audience);
      setLanguage(updated.voice.language ?? "pt-PT");
      setVolume(updated.voice.volume ?? "medium");
      setPreferredHook(updated.voice.preferredHook ?? "");
      setNiche(updated.profile?.niche ?? "");
      setBannedFramings(formatBannedFramings(updated.profile?.bannedFramings));
      setOffLimitsTopics(formatBannedFramings(updated.voice.offLimitsTopics));
      setVocabulary(formatBannedFramings(updated.profile?.vocabulary));
      setTimezone(updated.voice.timezone || DEFAULT_WORKSPACE_TIMEZONE);
      setPublishingWindows(updated.voice.publishingWindows ?? []);
      toast.success("Identidade e voz editorial guardadas.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar a identidade e voz editorial."));
    } finally {
      setSavingAccount(false);
    }
  };

  const discardAccountChanges = () => {
    setName(ws.name);
    setNameError(null);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    setLanguage(ws.voice.language ?? "pt-PT");
    setVolume(ws.voice.volume ?? "medium");
    setPreferredHook(ws.voice.preferredHook ?? "");
    setNiche(ws.profile?.niche ?? "");
    setBannedFramings(formatBannedFramings(ws.profile?.bannedFramings));
    setOffLimitsTopics(formatBannedFramings(ws.voice.offLimitsTopics));
    setVocabulary(formatBannedFramings(ws.profile?.vocabulary));
    setTimezone(ws.voice.timezone || DEFAULT_WORKSPACE_TIMEZONE);
    setPublishingWindows(ws.voice.publishingWindows ?? []);
  };

  const handleAddPublishingWindow = () => {
    if (!canManageSettings) return;
    if (!/^\d{2}:\d{2}$/.test(newWindowTime)) {
      toast.warning("Indica uma hora válida no formato HH:MM.");
      return;
    }
    if (publishingWindows.length >= 14) {
      toast.error("Limite de 14 janelas editoriais atingido.");
      return;
    }
    if (publishingWindows.some((w) => w.day === newWindowDay && w.time === newWindowTime)) {
      toast.warning("Esta janela editorial já está adicionada.");
      return;
    }
    setPublishingWindows((prev) => [...prev, { day: newWindowDay, time: newWindowTime }]);
  };

  const handleRemovePublishingWindow = (day: EditorialDay, time: string) => {
    if (!canManageSettings) return;
    setPublishingWindows((prev) => prev.filter((w) => !(w.day === day && w.time === time)));
  };

  const saveKeywords = async () => {
    if (!canManageSettings || savingKeywords) return;
    setSavingKeywords(true);
    try {
      const updated = await store.updateKeywordProfile(ws.id, {
        priorityKeywords: parsedPriorityKw,
        differentiationKeywords: parsedDiffKw,
      });
      setKeywordProfileObj(updated);
      setSavedPriorityList(updated.priorityKeywords);
      setSavedDiffList(updated.differentiationKeywords);
      setPriorityKeywords(updated.priorityKeywords.join(", "));
      setDifferentiationKeywords(updated.differentiationKeywords.join(", "));
      toast.success("Palavras-chave de posicionamento guardadas.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar as palavras-chave."));
    } finally {
      setSavingKeywords(false);
    }
  };

  const saveCalibrationAll = async () => {
    if (!canManageSettings) return;
    if (hasAccountChanges) {
      await saveAccount();
    }
    if (hasKeywordsChanges) {
      await saveKeywords();
    }
  };

  const discardCalibrationAll = () => {
    discardAccountChanges();
    setPriorityKeywords(savedPriorityList.join(", "));
    setDifferentiationKeywords(savedDiffList.join(", "));
  };

  const requestCloseVoiceDrawer = () => {
    if (hasAccountChanges || hasKeywordsChanges || hasEvidenceDraft || hasRefDocDraft) {
      setPendingDestruct({
        title: "Descartar alterações não guardadas?",
        description:
          "Tens alterações por guardar na calibração editorial. Se fechares agora sem guardar, serão descartadas.",
        confirmLabel: "Fechar e descartar",
        onConfirm: () => {
          discardCalibrationAll();
          setEvClaim("");
          setEvNumber("");
          setEvSource("");
          setRefTitle("");
          setRefUrl("");
          setRefDescription("");
          setVoiceDrawerOpen(false);
        },
      });
      return;
    }
    setVoiceDrawerOpen(false);
  };

  const handleAddEvidence = async () => {
    if (!canManageSettings || savingEvidence) return;
    if (!evClaim.trim() || !evSource.trim() || !evDate.trim()) return;
    setSavingEvidence(true);
    try {
      const created = await store.createEvidence({
        workspaceId: ws.id,
        claim: evClaim.trim(),
        number: evNumber.trim() || null,
        source: evSource.trim(),
        date: evDate.trim(),
      });
      setEvidenceList((prev) => [created, ...prev]);
      setEvClaim("");
      setEvNumber("");
      setEvSource("");
      toast.success("Facto verificado adicionado ao banco de evidências.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível adicionar a evidência."));
    } finally {
      setSavingEvidence(false);
    }
  };

  const handleRemoveEvidence = async (id: string) => {
    if (!canManageSettings || removingEvidenceId === id) return;
    setRemovingEvidenceId(id);
    try {
      await guard(async () => {
        await store.removeEvidence(id);
        setEvidenceList((prev) => prev.filter((item) => item.id !== id));
        toast.success("Evidência removida.");
      }, "Não foi possível remover esta evidência.");
    } finally {
      setRemovingEvidenceId((prev) => (prev === id ? null : prev));
    }
  };

  const handleAddReferenceDoc = async () => {
    if (!canManageSettings || savingRef) return;
    const cleanTitle = refTitle.trim();
    const cleanUrl = refUrl.trim();
    const cleanDesc = refDescription.trim();
    if (!cleanTitle) {
      setRefFormError("Indica um título para o guia de referência.");
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(cleanUrl)) {
      setRefFormError("Indica um endereço válido iniciado por https:// ou http://.");
      return;
    }
    setRefFormError(null);
    setSavingRef(true);
    try {
      const created = await store.createReferenceDocument({
        workspaceId: ws.id,
        title: cleanTitle.slice(0, 200),
        description: cleanDesc ? cleanDesc.slice(0, 1000) : undefined,
        contentType: refCategory,
        fileUrl: cleanUrl.slice(0, 2000),
      });
      setRefDocs((prev) => [created, ...prev]);
      setRefTitle("");
      setRefUrl("");
      setRefDescription("");
      toast.success("Documento de referência adicionado e ligado ao motor de IA.");
    } catch (e) {
      setRefFormError(mensagemDeErro(e, "Não foi possível adicionar este documento."));
    } finally {
      setSavingRef(false);
    }
  };

  const handleRemoveReferenceDoc = async (id: string) => {
    if (!canManageSettings || removingRefDocId === id) return;
    setRemovingRefDocId(id);
    try {
      await guard(async () => {
        await store.removeReferenceDocument(id);
        setRefDocs((prev) => prev.filter((item) => item.id !== id));
        toast.success("Documento de referência removido.");
      }, "Não foi possível remover este documento.");
    } finally {
      setRemovingRefDocId((prev) => (prev === id ? null : prev));
    }
  };

  const handleSendLinkedInExpiryReminder = async () => {
    if (sendingExpiryReminder || !linkedInConn?.expiresAt) return;
    setSendingExpiryReminder(true);
    try {
      const daysRemaining = Math.ceil((Date.parse(linkedInConn.expiresAt) - Date.now()) / 86_400_000);
      const res = await sendLinkedInExpiryAlertEmail(
        {
          workspaceName: ws.name,
          daysRemaining: Number.isNaN(daysRemaining) ? 0 : daysRemaining,
          expiresAt: linkedInConn.expiresAt,
        },
        user?.accessToken,
      );
      if (res.sent) {
        toast.success("Lembrete de renovação enviado para o teu e-mail.");
      } else {
        toast.error(mensagemDeErro(res.error, "Não foi possível enviar o lembrete por e-mail."));
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível enviar o lembrete por e-mail."));
    } finally {
      setSendingExpiryReminder(false);
    }
  };

  const validateRedactionPair = (
    forbidden: string,
    substitute: string,
    ignoreId?: string,
  ): string | null => {
    const cleanF = forbidden.trim();
    const cleanS = substitute.trim();
    if (!cleanF || !cleanS) {
      return "Preenche o termo confidencial e o substituto seguro.";
    }
    if (cleanF.length > 200 || cleanS.length > 200) {
      return "Cada campo pode ter no máximo 200 caracteres.";
    }
    if (hasSelfReferentialRedaction(cleanF, cleanS)) {
      return "O substituto seguro não pode conter o próprio termo proibido.";
    }
    const duplicate = rules.some(
      (r) => r.id !== ignoreId && r.forbiddenTerm.trim().toLowerCase() === cleanF.toLowerCase(),
    );
    if (duplicate) {
      return `Já existe uma regra ativa para "${cleanF}".`;
    }
    return null;
  };

  const addRule = async () => {
    if (!canManageSettings || savingRule) return;
    const err = validateRedactionPair(ruleForbidden, ruleSubstitute);
    if (err) {
      setRuleFormError(err);
      return;
    }
    setSavingRule(true);
    try {
      await guard(async () => {
        setRuleFormError(null);
        const r = await store.createRedactionRule({
          workspaceId: ws.id,
          forbiddenTerm: ruleForbidden.trim(),
          substituteTerm: ruleSubstitute.trim(),
        });
        setRules((prev) => [...prev, r]);
        setRuleForbidden("");
        setRuleSubstitute("");
        toast.success("Regra de confidencialidade adicionada.");
      }, "Não foi possível adicionar a regra de confidencialidade.");
    } finally {
      setSavingRule(false);
    }
  };

  const handleAddBulkRules = async () => {
    if (!canManageSettings || importingBulkRules) return;
    const lines = bulkInput
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setImportingBulkRules(true);
    try {
      await guard(async () => {
        const created: RedactionRule[] = [];
        let skipped = 0;

        for (const line of lines) {
          const sepIdx = line.indexOf("=>");
          if (sepIdx <= 0) {
            skipped += 1;
            continue;
          }
          const f = line.slice(0, sepIdx).trim();
          const s = line.slice(sepIdx + 2).trim();
          const already = [...rules, ...created].some(
            (r) => r.forbiddenTerm.trim().toLowerCase() === f.toLowerCase(),
          );
          if (!f || !s || f.length > 200 || s.length > 200 || hasSelfReferentialRedaction(f, s) || already) {
            skipped += 1;
            continue;
          }
          const r = await store.createRedactionRule({
            workspaceId: ws.id,
            forbiddenTerm: f,
            substituteTerm: s,
          });
          created.push(r);
        }

        if (created.length > 0) {
          setRules((prev) => [...prev, ...created]);
          setBulkInput("");
          setBulkOpen(false);
          toast.success(
            skipped > 0
              ? `${created.length} regra(s) adicionada(s); ${skipped} linha(s) ignorada(s) por formato inválido ou duplicado.`
              : `${created.length} regra(s) de confidencialidade adicionada(s).`,
          );
        } else {
          setRuleFormError(
            'Nenhuma linha válida encontrada. Usa o formato "Termo proibido => Substituto seguro", uma por linha.',
          );
        }
      }, "Não foi possível importar as regras.");
    } finally {
      setImportingBulkRules(false);
    }
  };

  const startEditRule = (rule: RedactionRule) => {
    setRuleFormError(null);
    setEditingRuleId(rule.id);
    setEditingForbidden(rule.forbiddenTerm);
    setEditingSubstitute(rule.substituteTerm);
  };

  const saveEditRule = async (rule: RedactionRule) => {
    if (!canManageSettings || savingEditRuleId === rule.id) return;
    const err = validateRedactionPair(editingForbidden, editingSubstitute, rule.id);
    if (err) {
      setRuleFormError(err);
      return;
    }
    setSavingEditRuleId(rule.id);
    try {
      await guard(async () => {
        setRuleFormError(null);
        const updated = await store.updateRedactionRule(rule.id, {
          forbiddenTerm: editingForbidden.trim(),
          substituteTerm: editingSubstitute.trim(),
        });
        setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
        setEditingRuleId(null);
        toast.success("Regra atualizada.");
      }, "Não foi possível atualizar a regra.");
    } finally {
      setSavingEditRuleId((prev) => (prev === rule.id ? null : prev));
    }
  };

  const toggleRule = async (rule: RedactionRule) => {
    if (!canManageSettings || togglingRuleId === rule.id) return;
    setTogglingRuleId(rule.id);
    try {
      const updated = await store.updateRedactionRule(rule.id, { isActive: !rule.isActive });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível alterar o estado da regra."));
    } finally {
      setTogglingRuleId(null);
    }
  };

  const removeRule = async (id: string) => {
    if (!canManageSettings || removingRuleId === id) return;
    setRemovingRuleId(id);
    try {
      await guard(async () => {
        await store.removeRedactionRule(id);
        setRules((prev) => prev.filter((r) => r.id !== id));
        toast.success("Regra removida.");
      }, "Não foi possível remover a regra.");
    } finally {
      setRemovingRuleId((prev) => (prev === id ? null : prev));
    }
  };

  const handleInviteMember = async () => {
    if (!canManageSettings || invitingMember) return;
    const cleanEmail = newMemberEmail.trim();
    if (!isValidEmail(cleanEmail)) {
      setInviteEmailError("Introduz um endereço de e-mail válido.");
      return;
    }
    setInviteEmailError(null);
    setInvitingMember(true);
    try {
      const result = await store.inviteMember({
        workspaceId: ws.id,
        email: cleanEmail,
        role: newMemberRole,
      });
      if (result.status === "added") {
        const refreshed = await store.listWorkspaceMembers(ws.id, { forceRefresh: true });
        setMembers(refreshed.length > 0 ? refreshed : [...members, result.member]);
        toast.success("Membro adicionado ao workspace.");
      } else {
        setPendingInvitations((prev) => [
          result.invitation,
          ...prev.filter((i) => i.id !== result.invitation.id),
        ]);
        const emailResult = await sendWorkspaceInvitationEmail(
          result.invitation.id,
          user?.accessToken,
          window.location.origin,
        );
        if (emailResult.sent) {
          toast.success(`Convite enviado por e-mail para ${result.invitation.email}.`);
        } else {
          toast.success(
            `Convite registado para ${result.invitation.email}. Quando a pessoa entrar com este e-mail, verá o convite pronto a aceitar.`,
          );
        }
      }
      setNewMemberEmail("");
      setNewMemberRole("member");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível convidar este membro."));
    } finally {
      setInvitingMember(false);
    }
  };

  const handleResendInvitation = async (inv: WorkspaceInvitation) => {
    if (!canManageSettings || resendingInviteId === inv.id) return;
    setResendingInviteId(inv.id);
    try {
      const res = await sendWorkspaceInvitationEmail(
        inv.id,
        user?.accessToken,
        window.location.origin,
      );
      if (res.sent) {
        toast.success(`E-mail de convite reenviado para ${inv.email}.`);
      } else {
        toast.info(
          `Convite continua ativo para ${inv.email}. A pessoa pode aceitá-lo ao entrar com esse e-mail.`,
        );
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível reenviar o convite."));
    } finally {
      setResendingInviteId(null);
    }
  };

  const handleRevokeInvitation = async (inv: WorkspaceInvitation) => {
    if (!canManageSettings || revokingInviteId === inv.id) return;
    setRevokingInviteId(inv.id);
    try {
      await store.revokeInvitation(inv.id);
      setPendingInvitations((prev) => prev.filter((i) => i.id !== inv.id));
      toast.success(`Convite para ${inv.email} cancelado.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível cancelar o convite."));
    } finally {
      setRevokingInviteId((prev) => (prev === inv.id ? null : prev));
    }
  };

  const handleChangeMemberRole = async (member: WorkspaceMember, nextRole: WorkspaceRole) => {
    if (!canManageSettings || member.role === nextRole || updatingRoleId === member.id) return;
    setUpdatingRoleId(member.id);
    try {
      const updated = await store.updateWorkspaceMemberRole(ws.id, member.id, nextRole, user?.id);
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      toast.success(
        `Função atualizada para ${nextRole === "admin" ? "Administrador" : "Membro"}.`,
      );
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível atualizar a função deste membro."));
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMember) => {
    if (!canManageSettings || removingMemberId === member.id) return;
    if (member.role === "owner") {
      toast.error("O proprietário da conta não pode ser removido.");
      return;
    }
    setRemovingMemberId(member.id);
    try {
      await store.removeMember(member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      toast.success("Membro removido com sucesso.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover este membro."));
    } finally {
      setRemovingMemberId((prev) => (prev === member.id ? null : prev));
    }
  };

  const connectionState = linkedInConnectionState(linkedInConn);
  const isConnected = connectionState === "active";
  const isTokenExpiringSoon = connectionState === "expiring_soon";
  const isTokenExpired = Boolean(
    linkedInConn?.expiresAt && new Date(linkedInConn.expiresAt).getTime() <= Date.now(),
  );
  const isExpired = Boolean(
    linkedInConn && (linkedInConn.status === "expired" || isTokenExpired),
  );
  const needsReconnect =
    connectionState === "needs_reconnect" || connectionState === "expiring_soon";

  const handleTestSync = async () => {
    if (syncResetTimerRef.current !== null) {
      window.clearTimeout(syncResetTimerRef.current);
      syncResetTimerRef.current = null;
    }
    setIsSyncTesting(true);
    setSyncTestStatus("idle");
    setSyncTestMessage(null);
    try {
      const conn = await store.getLinkedInConnection(ws.id);
      setLinkedInConn(conn);
      publishLinkedInBadge(conn);

      const expired = conn?.expiresAt ? new Date(conn.expiresAt).getTime() <= Date.now() : false;

      if (conn && conn.status === "connected" && !expired) {
        setSyncTestStatus("success");
        const successMsg =
          "Sessão LinkedIn válida e pronta para agendar e publicar.";
        setSyncTestMessage(successMsg);
        toast.success(successMsg);
      } else {
        setSyncTestStatus("failed");
        const failureMsg = expired || conn?.status === "expired"
          ? "A autorização do LinkedIn expirou. Clica em «Reconectar LinkedIn» para retomar a publicação."
          : "Não existe nenhuma autorização LinkedIn ativa. Liga a tua conta para publicar.";
        setSyncTestMessage(failureMsg);
        toast.error(failureMsg);
      }
      syncResetTimerRef.current = window.setTimeout(() => {
        setSyncTestStatus("idle");
      }, 5000);
    } catch (err) {
      setSyncTestStatus("failed");
      const errMsg = mensagemDeErro(
        err,
        "Não foi possível verificar o estado da ligação agora. Tenta novamente.",
      );
      setSyncTestMessage(errMsg);
      toast.error(errMsg);
      syncResetTimerRef.current = window.setTimeout(() => {
        setSyncTestStatus("idle");
      }, 5000);
    } finally {
      setIsSyncTesting(false);
    }
  };

  const proceedConnectLinkedIn = async () => {
    if (!canManageSettings || isConnectingLinkedIn) return;
    if (syncResetTimerRef.current !== null) {
      window.clearTimeout(syncResetTimerRef.current);
      syncResetTimerRef.current = null;
    }
    setSyncTestStatus("idle");
    setSyncTestMessage(null);
    setIsConnectingLinkedIn(true);
    try {
      const res = await buildAuthorizeRedirect();
      if (!res.ok) {
        toast.error(
          mensagemDeErro(res.error, "Não foi possível iniciar a ligação ao LinkedIn. Tenta novamente."),
        );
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
            "Não foi possível iniciar a ligação ao LinkedIn. Tenta novamente.",
          ),
        );
        setIsConnectingLinkedIn(false);
        return;
      }

      const pendingConn = await store.savePendingOAuthConnection(ws.id, res.state, res.verifier);
      setLinkedInConn(pendingConn);
      publishLinkedInBadge(pendingConn);
      window.location.href = res.url;
    } catch (err) {
      toast.error(
        mensagemDeErro(err, "Não foi possível iniciar a ligação ao LinkedIn. Tenta novamente."),
      );
      setIsConnectingLinkedIn(false);
    }
  };

  const handleConnectLinkedIn = async () => {
    if (!canManageSettings || isConnectingLinkedIn) return;
    if (anyUnsavedChanges) {
      toast.warning("Tens alterações por guardar nas definições deste workspace.");
      setPendingLinkedInConnect(true);
      return;
    }
    await proceedConnectLinkedIn();
  };

  const handleDisconnectLinkedIn = async () => {
    if (!canManageSettings || !linkedInConn) return;
    try {
      await disconnectChannelConnection(ws.id, linkedInConn.id);
      const updated = await store.upsertLinkedInConnection(ws.id, { status: "revoked" });
      setLinkedInConn(updated);
      publishLinkedInBadge(updated);
      setSyncTestStatus("idle");
      setSyncTestMessage(null);
      toast.success("Conta LinkedIn desligada deste workspace.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível desligar a conta LinkedIn."));
    }
  };

  const activeRulesCount = rules.filter((r) => r.isActive).length;
  const displayAvatarName = linkedInConn?.profileSnapshot?.name ?? user?.name ?? ws.name;
  const primaryPicture =
    !linkedInPictureFailed && linkedInConn?.profileSnapshot?.picture
      ? linkedInConn.profileSnapshot.picture
      : !userAvatarFailed && user?.avatarUrl
        ? user.avatarUrl
        : null;

  const readOnlyNotice = roleResolved && !canManageSettings && (
    <div
      role="status"
      data-testid="settings-member-readonly-banner"
      className="rounded-md border border-outline-variant bg-surface-container-low px-4 py-3 flex items-start gap-3 text-xs text-on-surface-variant"
    >
      <Lock className="h-4 w-4 text-outline shrink-0 mt-0.5" aria-hidden="true" />
      <p className="leading-relaxed">
        Estás em modo de consulta (<strong>Membro</strong>). Alterações à voz editorial, canais,
        regras NDA e equipa estão reservadas a proprietários e administradores deste workspace.
      </p>
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto py-4 px-2 md:px-6 space-y-6 font-sans text-on-surface pb-16">
      {/* Cabeçalho */}
      <header className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-outline-variant">
        <div>
          <h1 className="font-serif text-3xl text-on-surface font-medium tracking-tight">
            Definições &amp; Governança
          </h1>
          <p className="font-sans text-sm text-on-surface-variant mt-1.5 max-w-2xl leading-relaxed">
            Configura a voz editorial, canais de publicação, proteção de dados confidenciais e
            acessos da equipa.
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant self-start">
          <span
            className={`inline-flex rounded-full h-2 w-2 shrink-0 ${
              isConnected ? "bg-success" : isExpired ? "bg-warning" : "bg-outline"
            }`}
            aria-hidden="true"
          />
          <span className="text-xs text-on-surface-variant">
            Workspace: <strong className="text-on-surface font-medium">{ws.name}</strong>
          </span>
        </div>
      </header>

      {/* Alertas pós-ligação de canais */}
      {oauthErrorMsg && (
        <div
          role="alert"
          data-testid="oauth-error-banner"
          className="border border-error/40 bg-error/10 rounded-lg p-4 flex items-center justify-between gap-3 text-error text-sm"
        >
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{oauthErrorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setOauthErrorMsg(null)}
            aria-label="Fechar aviso de erro"
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md hover:bg-error/10 shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {oauthSuccessMsg && (
        <div
          role="status"
          data-testid="oauth-success-banner"
          className="border border-success/30 bg-success/10 rounded-lg p-4 flex items-center gap-3 text-success text-sm"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{oauthSuccessMsg}</span>
        </div>
      )}

      {/* Navegação em Separadores (WAI-ARIA APG) */}
      <div
        role="tablist"
        aria-label="Secções de definições"
        className="flex items-center gap-1 border-b border-outline-variant overflow-x-auto py-1 -my-1"
      >
        {SETTINGS_TABS.map((tab, index) => {
          const TabIcon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-controls={`settings-panel-${tab.id}`}
              onClick={() => requestSwitchTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap min-h-[42px] ${
                isActive
                  ? "border-primary text-primary font-semibold"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <TabIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.id === "nda" && activeRulesCount > 0 && (
                <span className="ml-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-mono tabular-nums text-primary">
                  {activeRulesCount}
                  <span className="sr-only">
                    {activeRulesCount === 1 ? " regra ativa" : " regras ativas"}
                  </span>
                </span>
              )}
              {tab.id === "team" && members.length > 0 && (
                <span className="ml-0.5 rounded bg-surface-container-low px-1.5 py-0.5 text-xs font-mono tabular-nums text-on-surface-variant">
                  {members.length}
                  <span className="sr-only">
                    {members.length === 1 ? " membro" : " membros"}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= ABA 1: PERFIL & ESTÚDIO ================= */}
      {activeTab === "account" && (
        <div
          id="settings-panel-account"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="settings-tab-account"
          className="space-y-6"
        >
          {readOnlyNotice}

          <ProfileStudioTab
            ws={ws}
            canManageSettings={canManageSettings}
            activeRulesCount={activeRulesCount}
            rules={rules}
            evidenceList={evidenceList}
            keywordProfile={keywordProfileObj}
            onOpenCalibrationDrawer={(subTab) => {
              setVoiceDrawerSubTab(subTab);
              setVoiceDrawerOpen(true);
            }}
            onEvidenceAnchored={(ev) => setEvidenceList((prev) => [ev, ...prev])}
          />
        </div>
      )}

      {/* ================= ABA 2: CANAIS DE PUBLICAÇÃO ================= */}
      {activeTab === "channels" && (
        <div
          id="settings-panel-channels"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="settings-tab-channels"
          className="space-y-6"
        >
          {readOnlyNotice}

          {/* Cartão Unificado LinkedIn */}
          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-5">
            <div className="flex items-start justify-between flex-wrap gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-md bg-surface-container-low flex items-center justify-center text-primary shrink-0">
                  <Share2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-serif text-xl font-medium text-on-surface">
                      LinkedIn (Canal Principal)
                    </h2>
                    {isConnected ? (
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-success/10 text-success border border-success/30">
                        Ligação ativa
                      </span>
                    ) : needsReconnect ? (
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-warning/10 text-warning border border-warning/30 inline-flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Requer reconexão
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-surface-container-low text-on-surface-variant border border-outline-variant">
                        Não ligado
                      </span>
                    )}
                    {user?.demo && (
                      <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-warning/10 text-warning border border-warning/30">
                        Modo Demonstração
                      </span>
                    )}
                  </div>
                  <p className="font-sans text-xs text-on-surface-variant mt-1">
                    Conta executiva autorizada para sincronização de perfil e publicação direta após
                    aprovação.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {isConnected && (
                  <button
                    type="button"
                    onClick={() => void handleTestSync()}
                    disabled={isSyncTesting}
                    data-testid="test-linkedin-conn-btn"
                    className={`px-3.5 min-h-[38px] rounded-md border font-sans text-xs font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 ${
                      syncTestStatus === "success"
                        ? "bg-success/10 border-success/30 text-success"
                        : syncTestStatus === "failed"
                          ? "bg-error/10 border-error/30 text-error"
                          : "bg-surface border-outline-variant text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    {syncTestStatus === "success" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                    ) : syncTestStatus === "failed" ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-error" aria-hidden="true" />
                    ) : (
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isSyncTesting ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isSyncTesting
                        ? "A verificar..."
                        : syncTestStatus === "success"
                          ? "Ligação operacional"
                          : syncTestStatus === "failed"
                            ? "Sessão expirada"
                            : "Verificar ligação"}
                    </span>
                  </button>
                )}

                {!isConnected && (
                  <button
                    type="button"
                    onClick={() => void handleConnectLinkedIn()}
                    disabled={!canManageSettings || isConnectingLinkedIn}
                    data-testid="connect-linkedin-btn"
                    className="px-4 min-h-[38px] rounded-md bg-primary text-primary-foreground hover:bg-primary-active font-sans text-xs font-medium inline-flex items-center gap-2 disabled:opacity-60 transition-colors"
                  >
                    <RotateCw
                      className={`h-3.5 w-3.5 ${isConnectingLinkedIn ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isConnectingLinkedIn
                        ? "A redirecionar..."
                        : needsReconnect
                          ? "Reconectar LinkedIn"
                          : "Ligar LinkedIn"}
                    </span>
                  </button>
                )}

                {linkedInConn && linkedInConn.status !== "revoked" && (
                  <button
                    type="button"
                    disabled={!canManageSettings}
                    onClick={() =>
                      setPendingDestruct({
                        title: "Desligar conta LinkedIn?",
                        description:
                          "As publicações agendadas no LinkedIn ficarão suspensas até voltares a autorizar a conta.",
                        confirmLabel: "Sim, desligar",
                        onConfirm: () => void handleDisconnectLinkedIn(),
                      })
                    }
                    data-testid="disconnect-linkedin-btn"
                    className="px-3.5 min-h-[38px] rounded-md border border-error/30 bg-surface text-error hover:bg-error/10 font-sans text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                  >
                    <PowerOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Desligar conta</span>
                  </button>
                )}
              </div>
            </div>

            {syncTestMessage && (
              <div
                role={syncTestStatus === "failed" ? "alert" : "status"}
                className={`border rounded-md p-3.5 flex items-center gap-3 text-xs ${
                  syncTestStatus === "success"
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-error/40 bg-error/10 text-error"
                }`}
              >
                {syncTestStatus === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-error" aria-hidden="true" />
                )}
                <span className="font-medium">{syncTestMessage}</span>
              </div>
            )}

            {needsReconnect && (
              <div
                role="status"
                data-testid="linkedin-reconnect-banner"
                className="border border-warning/40 bg-warning/10 rounded-md p-4 flex items-start gap-3 text-xs"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning mt-0.5" aria-hidden="true" />
                <div className="space-y-2 flex-1">
                  <p className="font-semibold text-on-surface">
                    {connectionState === "expiring_soon"
                      ? "A autorização do LinkedIn expira nas próximas 24 horas"
                      : isExpired
                        ? "A autorização do LinkedIn expirou"
                        : "A ligação ao LinkedIn precisa de ser renovada"}
                  </p>
                  <p className="text-on-surface-variant leading-relaxed">
                    Por política do LinkedIn, a autorização tem validade de <strong>60 dias</strong>{" "}
                    e precisa de ser confirmada periodicamente. Clica em{" "}
                    <strong>Reconectar LinkedIn</strong> acima para retomar o agendamento e a
                    publicação automática.
                  </p>
                  {!user?.demo && user?.accessToken && linkedInConn?.expiresAt && (
                    <div>
                      <button
                        type="button"
                        disabled={sendingExpiryReminder}
                        onClick={() => void handleSendLinkedInExpiryReminder()}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-60"
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {sendingExpiryReminder
                            ? "A enviar lembrete..."
                            : "Enviar lembrete por e-mail"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Resumo da Conta Ligada */}
            <div className="p-4 rounded-md bg-surface-container-low flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative shrink-0">
                  {primaryPicture ? (
                    <img
                      src={primaryPicture}
                      alt={displayAvatarName}
                      onError={() => {
                        if (
                          !linkedInPictureFailed &&
                          linkedInConn?.profileSnapshot?.picture === primaryPicture
                        ) {
                          setLinkedInPictureFailed(true);
                        } else {
                          setUserAvatarFailed(true);
                        }
                      }}
                      className="w-12 h-12 rounded-full object-cover border border-outline-variant"
                    />
                  ) : (
                    <div
                      data-testid="linkedin-avatar-fallback"
                      className="w-12 h-12 rounded-full bg-surface-container border border-outline-variant flex items-center justify-center text-primary font-serif font-bold text-base"
                    >
                      {initialsOf(displayAvatarName)}
                    </div>
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-surface-container-low ${
                      isConnected ? "bg-success" : isExpired ? "bg-warning" : "bg-outline"
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-sans text-sm font-semibold text-on-surface">
                      {displayAvatarName}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-surface-container text-primary border border-outline-variant font-medium">
                      {CAREER_LEVEL_LABELS[ws.persona]}
                    </span>
                  </div>
                  <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                    {linkedInConn?.profileSnapshot?.email ?? user?.email ?? "—"} ·{" "}
                    {isConnected
                      ? "Conta LinkedIn ligada"
                      : isExpired
                        ? "Autorização expirada"
                        : "Conta LinkedIn por ligar"}
                  </p>
                  <p
                    className="text-xs text-on-surface-variant mt-1"
                    data-testid="linkedin-snapshot-provenance"
                  >
                    {linkedInConn?.profileSnapshot
                      ? `Dados sincronizados do LinkedIn em ${new Date(
                          linkedInConn.snapshotSyncedAt ?? linkedInConn.profileSnapshot.fetchedAt,
                        ).toLocaleString("pt-PT")}`
                      : isConnected
                        ? "Liga novamente a conta caso pretendas atualizar o nome e fotografia."
                        : "Liga a tua conta do LinkedIn para importar o perfil e publicar."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-5 shrink-0">
                <div className="flex flex-col text-left md:text-right">
                  <span className="text-xs text-on-surface-variant font-medium">
                    Última ligação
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
                          ? "text-warning font-medium"
                          : "text-on-surface-variant"
                      }`}
                    >
                      {isTokenExpired
                        ? "Expirado"
                        : `Válido até ${new Date(linkedInConn.expiresAt).toLocaleDateString("pt-PT")}`}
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
                      <BadgeCheck className="h-4 w-4 text-success" aria-hidden="true" />
                      <span>Ligado</span>
                    </>
                  ) : needsReconnect ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                      <span>Requer Reconexão</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
                      <span>Desligado</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Permissões recolhidas em divulgação progressiva */}
            <details className="border-t border-outline-variant pt-3">
              <summary className="cursor-pointer text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors">
                Permissões autorizadas nesta ligação
              </summary>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                {[
                  {
                    title: "Perfil e fotografia",
                    desc: "Nome, título e imagem do perfil",
                    icon: KeyRound,
                  },
                  {
                    title: "Publicação de conteúdos",
                    desc: "Enviar artigos e partilhas aprovadas",
                    icon: FileText,
                  },
                  {
                    title: "Endereço de e-mail",
                    desc: "Confirmar titularidade da conta",
                    icon: Sparkles,
                  },
                ].map((perm) => {
                  const PermIcon = perm.icon;
                  return (
                    <div
                      key={perm.title}
                      className="p-3.5 rounded-md bg-surface-container-low flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${
                            isConnected
                              ? "bg-success/10 text-success"
                              : "bg-surface-container text-on-surface-variant"
                          }`}
                        >
                          <PermIcon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-sans text-xs font-semibold text-on-surface block">
                            {perm.title}
                          </span>
                          <span className="text-xs text-on-surface-variant block truncate">
                            {perm.desc}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium border ${
                          isConnected
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-outline-variant bg-surface text-on-surface-variant"
                        }`}
                      >
                        {isConnected ? "Ativa" : "Inativa"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </details>
          </section>

          {/* Outros Canais (X, Threads, Bluesky, Mastodon + Zernio recolhido) */}
          <MultiChannelConnectionsPanel
            workspaceId={ws.id}
            refreshTrigger={connectionsRefreshKey}
            excludeLinkedIn
            readOnly={!canManageSettings}
            onConnectionChanged={() => {
              void store.getLinkedInConnection(ws.id).then((conn) => {
                setLinkedInConn(conn);
                publishLinkedInBadge(conn);
              });
            }}
          />
        </div>
      )}

      {/* ================= ABA 3: PROTEÇÃO NDA ================= */}
      {activeTab === "nda" && (
        <div
          id="settings-panel-nda"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="settings-tab-nda"
          className="space-y-6"
        >
          {readOnlyNotice}

          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-5">
            <div className="flex items-start justify-between flex-wrap gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
                  <h2 className="font-serif text-xl font-medium text-on-surface">
                    Escudo de Confidencialidade &amp; NDA
                  </h2>
                </div>
                <p className="font-sans text-xs text-on-surface-variant mt-1 max-w-2xl leading-relaxed">
                  Nomes de clientes, empregadores ou valores confidenciais são substituídos
                  automaticamente antes de qualquer envio para a IA e verificados novamente antes da
                  entrega.
                </p>
              </div>

              <span className="px-3 py-1 rounded-md bg-primary/10 border border-primary/20 text-primary font-mono text-xs font-medium tabular-nums">
                {activeRulesCount === 1 ? "1 regra ativa" : `${activeRulesCount} regras ativas`}
              </span>
            </div>

            {ruleFormError && (
              <div
                role="alert"
                className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
              >
                {ruleFormError}
              </div>
            )}

            <div
              tabIndex={0}
              className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low"
            >
              <table className="w-full min-w-[540px] border-collapse">
                <thead>
                  <tr className="border-b border-outline-variant text-left bg-surface-container">
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant">
                      Termo confidencial
                    </th>
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant">
                      Substituto seguro
                    </th>
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant text-right">
                      Estado
                    </th>
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant text-right">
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
                        proteger nomes de clientes, empregadores e valores sensíveis.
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
                                aria-label="Editar termo confidencial"
                                maxLength={200}
                                value={editingForbidden}
                                onChange={(e) => setEditingForbidden(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void saveEditRule(rule);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setEditingRuleId(null);
                                    setRuleFormError(null);
                                  }
                                }}
                                className="w-full h-[36px] bg-surface border border-outline/40 rounded-md px-2.5 text-xs text-on-surface focus:border-primary"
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
                                maxLength={200}
                                value={editingSubstitute}
                                onChange={(e) => setEditingSubstitute(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void saveEditRule(rule);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setEditingRuleId(null);
                                    setRuleFormError(null);
                                  }
                                }}
                                className="w-full h-[36px] bg-surface border border-outline/40 rounded-md px-2.5 text-xs text-on-surface focus:border-primary"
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
                              disabled={!canManageSettings || togglingRuleId === rule.id}
                              aria-busy={togglingRuleId === rule.id}
                              aria-checked={rule.isActive}
                              aria-label={`Regra NDA: ${rule.forbiddenTerm}`}
                              onClick={() => void toggleRule(rule)}
                              className={`relative inline-flex h-7 w-12 items-center flex-shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out disabled:opacity-60 ${
                                rule.isActive
                                  ? "bg-primary border-primary"
                                  : "bg-surface-container-highest border-outline/50"
                              }`}
                              title={rule.isActive ? "Desativar regra" : "Ativar regra"}
                            >
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-surface-container shadow transition duration-200 ease-in-out ${
                                  rule.isActive ? "translate-x-6" : "translate-x-0.5"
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
                                    disabled={
                                      !canManageSettings ||
                                      savingEditRuleId === rule.id ||
                                      !editingForbidden.trim() ||
                                      !editingSubstitute.trim()
                                    }
                                    onClick={() => void saveEditRule(rule)}
                                    className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-success hover:bg-surface-container rounded-md transition-colors disabled:opacity-60"
                                    title="Gravar regra"
                                    aria-label="Gravar edição da regra"
                                  >
                                    <Check className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingEditRuleId === rule.id}
                                    onClick={() => {
                                      setEditingRuleId(null);
                                      setRuleFormError(null);
                                    }}
                                    className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-on-surface-variant hover:bg-surface-container rounded-md transition-colors disabled:opacity-60"
                                    title="Cancelar edição"
                                    aria-label="Cancelar edição da regra"
                                  >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={!canManageSettings}
                                    onClick={() => startEditRule(rule)}
                                    className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-md transition-colors disabled:opacity-60"
                                    title="Editar regra"
                                    aria-label={`Editar regra ${rule.forbiddenTerm}`}
                                  >
                                    <Pencil className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canManageSettings || removingRuleId === rule.id}
                                    onClick={() =>
                                      setPendingDestruct({
                                        title: "Remover regra NDA?",
                                        description: `A regra "${rule.forbiddenTerm}" será eliminada permanentemente.`,
                                        onConfirm: () => void removeRule(rule.id),
                                      })
                                    }
                                    className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-on-surface-variant hover:text-error hover:bg-surface-container rounded-md transition-colors disabled:opacity-60"
                                    title="Remover regra"
                                    aria-label={`Remover regra ${rule.forbiddenTerm}`}
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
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

            {/* Formulário de Adição Rápida */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void addRule();
              }}
              className="pt-2 flex flex-col md:flex-row items-end gap-3"
            >
              <div className="flex-1 w-full">
                <label
                  htmlFor="nda-forbidden-input"
                  className="block text-xs font-medium text-on-surface mb-1.5"
                >
                  Termo confidencial (ex.: nome do cliente ou empregador)
                </label>
                <input
                  id="nda-forbidden-input"
                  maxLength={200}
                  disabled={!canManageSettings}
                  value={ruleForbidden}
                  onChange={(e) => {
                    setRuleForbidden(e.target.value);
                    if (ruleFormError) setRuleFormError(null);
                  }}
                  placeholder="Ex.: ACME Corp ou 250k€"
                  className="w-full h-[38px] bg-surface border border-outline/40 rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs disabled:opacity-60"
                />
              </div>

              <div className="flex-1 w-full">
                <label
                  htmlFor="nda-substitute-input"
                  className="block text-xs font-medium text-on-surface mb-1.5"
                >
                  Substituto seguro (ex.: empresa do setor financeiro)
                </label>
                <input
                  id="nda-substitute-input"
                  maxLength={200}
                  disabled={!canManageSettings}
                  value={ruleSubstitute}
                  onChange={(e) => {
                    setRuleSubstitute(e.target.value);
                    if (ruleFormError) setRuleFormError(null);
                  }}
                  placeholder="Ex.: Empresa ibérica de pagamentos"
                  className="w-full h-[38px] bg-surface border border-outline/40 rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs disabled:opacity-60"
                />
              </div>

              <button
                type="submit"
                disabled={!canManageSettings || savingRule || !ruleForbidden.trim() || !ruleSubstitute.trim()}
                className="w-full md:w-auto px-4 h-[38px] rounded-md bg-primary text-primary-foreground font-sans text-xs font-medium hover:bg-primary-active transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{savingRule ? "A adicionar..." : "Adicionar regra"}</span>
              </button>
            </form>

            {/* Importação em lote para agências */}
            {canManageSettings && (
              <div className="border-t border-outline-variant pt-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setBulkOpen((v) => !v)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {bulkOpen
                    ? "Fechar importação em lote"
                    : "Adicionar várias regras de uma vez (colar lista)"}
                </button>

                {bulkOpen && (
                  <div className="rounded-md bg-surface-container-low p-4 space-y-3 border border-outline-variant">
                    <label
                      htmlFor="nda-bulk-textarea"
                      className="block text-xs font-medium text-on-surface"
                    >
                      Cola uma regra por linha no formato{" "}
                      <code className="font-mono">Termo confidencial =&gt; Substituto seguro</code>
                    </label>
                    <textarea
                      id="nda-bulk-textarea"
                      rows={4}
                      value={bulkInput}
                      onChange={(e) => setBulkInput(e.target.value)}
                      placeholder={"Banco Atlântico => Uma instituição financeira\nProjeto Orion => Iniciativa de transformação"}
                      className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-xs text-on-surface focus:border-primary"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={importingBulkRules || !bulkInput.trim()}
                        onClick={() => void handleAddBulkRules()}
                        className="min-h-[38px] rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-60"
                      >
                        {importingBulkRules ? "A importar..." : "Importar regras"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Micro-simulador inline de proteção NDA */}
          <section
            aria-labelledby="nda-simulator-heading"
            className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
                <h2
                  id="nda-simulator-heading"
                  className="font-serif text-lg font-medium text-on-surface"
                >
                  Testar proteção NDA
                </h2>
              </div>
              <HelpLink moduleId="settings_billing" />
            </div>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              Escreve uma frase de exemplo para confirmar em tempo real como o escudo protege os
              teus termos confidenciais antes de qualquer envio para a IA.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="nda-simulator-input"
                  className="block text-xs font-medium text-on-surface mb-1.5"
                >
                  Frase original (com dados reais)
                </label>
                <textarea
                  id="nda-simulator-input"
                  rows={3}
                  value={ndaSimulatorInput}
                  onChange={(e) => setNdaSimulatorInput(e.target.value)}
                  placeholder="Ex.: Na minha experiência na Cliente x aumentámos a margem..."
                  className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-on-surface mb-1.5">
                  Texto enviado para a IA (sanitizado)
                </span>
                <div
                  data-testid="nda-simulator-output"
                  className="min-h-[76px] rounded-md border border-outline-variant bg-surface-container-low px-3 py-2 text-xs text-on-surface whitespace-pre-wrap"
                >
                  {ndaSimulatorInput.trim()
                    ? ndaSimulatedOutput
                    : "O resultado sanitizado aparece aqui à medida que escreves."}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ================= ABA 4: EQUIPA & GOVERNANÇA ================= */}
      {activeTab === "team" && (
        <div
          id="settings-panel-team"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="settings-tab-team"
          className="space-y-6"
        >
          {readOnlyNotice}

          <section className="bg-surface-container rounded-lg border border-outline-variant p-6 flex flex-col gap-6">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Users className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
                <h2 className="font-serif text-xl font-medium text-on-surface">
                  Membros &amp; Permissões do Workspace
                </h2>
              </div>
              <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
                Convida executivos, redatores ou administradores e controla o nível de acesso ao
                workspace.
              </p>
            </div>

            <div
              tabIndex={0}
              className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low"
            >
              <table className="w-full min-w-[600px] border-collapse">
                <thead>
                  <tr className="border-b border-outline-variant text-left bg-surface-container">
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant">
                      Utilizador
                    </th>
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant">
                      Função
                    </th>
                    <th className="py-3 px-4 text-xs font-medium text-on-surface-variant text-right">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {loadingMembers ? (
                    <tr>
                      <td colSpan={3} className="py-6 text-center">
                        <div
                          role="status"
                          className="flex items-center justify-center gap-2 text-on-surface-variant text-sm"
                        >
                          <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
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
                    members.map((member) => {
                      const memberLabel = member.name || member.email || "Membro";
                      return (
                        <tr
                          key={member.id}
                          className="hover:bg-surface-container/60 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div>
                              <span className="font-medium text-on-surface text-sm">
                                {memberLabel}
                              </span>
                              {member.email && member.name && (
                                <div className="font-mono text-xs text-on-surface-variant mt-0.5">
                                  {member.email}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {member.role === "owner" || !canManageSettings ? (
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-xs font-medium border ${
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
                            ) : (
                              <select
                                aria-label={`Função de ${memberLabel}`}
                                disabled={updatingRoleId === member.id}
                                value={member.role}
                                onChange={(e) =>
                                  void handleChangeMemberRole(
                                    member,
                                    e.target.value as WorkspaceRole,
                                  )
                                }
                                className="h-[36px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                              >
                                <option value="admin">Administrador</option>
                                <option value="member">Membro</option>
                              </select>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {member.role === "owner" ? (
                              <span className="text-xs text-on-surface-variant">Titular</span>
                            ) : (
                              <button
                                type="button"
                                disabled={!canManageSettings || removingMemberId === member.id}
                                aria-label={`Remover ${memberLabel}`}
                                onClick={() =>
                                  setPendingDestruct({
                                    title: "Remover membro?",
                                    description: `${memberLabel} será removido do workspace. O acesso será revogado imediatamente.`,
                                    onConfirm: () => void handleRemoveMember(member),
                                  })
                                }
                                className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-md text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors text-xs font-medium disabled:opacity-60"
                              >
                                {removingMemberId === member.id ? "A remover..." : "Remover"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Convite com seletor de função */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleInviteMember();
              }}
              className="space-y-3 pt-1"
            >
              <div className="flex flex-col md:flex-row items-end gap-3">
                <div className="flex-1 w-full">
                  <label
                    htmlFor="invite-member-email"
                    className="block text-xs font-medium text-on-surface mb-1.5"
                  >
                    E-mail do novo membro
                  </label>
                  <input
                    id="invite-member-email"
                    type="email"
                    disabled={!canManageSettings}
                    aria-invalid={Boolean(inviteEmailError)}
                    aria-describedby={inviteEmailError ? "invite-email-error" : undefined}
                    value={newMemberEmail}
                    onChange={(e) => {
                      setNewMemberEmail(e.target.value);
                      if (inviteEmailError) setInviteEmailError(null);
                    }}
                    placeholder="colaborador@empresa.pt"
                    className="w-full h-[38px] bg-surface border border-outline/40 rounded-md px-3 text-on-surface placeholder:text-outline focus:border-primary font-sans text-xs disabled:opacity-60"
                  />
                </div>

                <div className="w-full md:w-48">
                  <label
                    htmlFor="invite-member-role"
                    className="block text-xs font-medium text-on-surface mb-1.5"
                  >
                    Função
                  </label>
                  <select
                    id="invite-member-role"
                    disabled={!canManageSettings}
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as "admin" | "member")}
                    className="w-full h-[38px] bg-surface border border-outline/40 rounded-md px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                  >
                    <option value="member">Membro</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={!canManageSettings || !newMemberEmail.trim() || invitingMember}
                  className="w-full md:w-auto px-4 h-[38px] rounded-md bg-primary text-primary-foreground font-sans text-xs font-medium hover:bg-primary-active transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>{invitingMember ? "A convidar..." : "Convidar"}</span>
                </button>
              </div>

              {inviteEmailError && (
                <p id="invite-email-error" role="alert" className="text-xs text-error">
                  {inviteEmailError}
                </p>
              )}

              <p className="text-xs text-on-surface-variant">
                <strong>Membro:</strong> escreve e agenda conteúdos editoriais.{" "}
                <strong>Administrador:</strong> gere voz, canais, regras NDA, equipa e chaves de
                integração.
              </p>
            </form>

            {/* Convites Pendentes */}
            {(loadingInvitations || pendingInvitations.length > 0) && (
              <div className="border-t border-outline-variant pt-4 space-y-3">
                <h3 className="font-sans text-sm font-semibold text-on-surface">
                  Convites pendentes
                </h3>
                {loadingInvitations ? (
                  <p role="status" className="text-xs text-on-surface-variant">
                    A carregar convites pendentes...
                  </p>
                ) : (
                  <div className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface-container-low">
                    {pendingInvitations.map((inv) => (
                      <div
                        key={inv.id}
                        data-testid={`pending-invitation-${inv.id}`}
                        className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-medium text-on-surface">{inv.email}</p>
                          <p className="text-on-surface-variant">
                            Função: {inv.role === "admin" ? "Administrador" : "Membro"} · Pendente
                            desde {new Date(inv.createdAt).toLocaleDateString("pt-PT")}
                          </p>
                        </div>
                        {canManageSettings && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={resendingInviteId === inv.id}
                              onClick={() => void handleResendInvitation(inv)}
                              className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container transition-colors disabled:opacity-60"
                            >
                              {resendingInviteId === inv.id ? "A enviar..." : "Reenviar"}
                            </button>
                            <button
                              type="button"
                              disabled={revokingInviteId === inv.id}
                              onClick={() =>
                                setPendingDestruct({
                                  title: "Cancelar convite?",
                                  description: `O convite enviado para ${inv.email} deixará de estar válido.`,
                                  confirmLabel: "Sim, cancelar convite",
                                  onConfirm: () => void handleRevokeInvitation(inv),
                                })
                              }
                              aria-label={`Cancelar convite para ${inv.email}`}
                              className="min-h-[36px] rounded-md border border-error/30 bg-surface px-3 py-1.5 text-xs font-medium text-error hover:bg-error/10 transition-colors disabled:opacity-60"
                            >
                              {revokingInviteId === inv.id ? "A cancelar..." : "Cancelar convite"}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <div
            ref={securityPanelRef}
            onInput={syncSecurityDraft}
            onChange={syncSecurityDraft}
            onSubmit={() => {
              window.setTimeout(syncSecurityDraft, 50);
              window.setTimeout(syncSecurityDraft, 250);
            }}
          >
            <AccountSecurityPanel isDemo={Boolean(user?.demo)} userProvider={user?.provider} />
          </div>

          {canManageSettings && <WorkspaceAuditLogPanel store={store} workspaceId={ws.id} />}

          <WorkspacePrivacyPanel
            workspace={ws}
            user={user}
            currentUserRole={currentUserRole}
          />
        </div>
      )}

      {/* ================= ABA 5: AVANÇADO (API & AGENTES) ================= */}
      {activeTab === "api" && (
        <div
          id="settings-panel-api"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="settings-tab-api"
          className="space-y-6"
        >
          <div
            ref={apiKeysPanelRef}
            onInput={syncApiKeyDraft}
            onChange={syncApiKeyDraft}
            onSubmit={() => {
              window.setTimeout(syncApiKeyDraft, 50);
              window.setTimeout(syncApiKeyDraft, 250);
            }}
          >
            <WorkspaceApiKeysPanel
              workspaceId={ws.id}
              userId={user?.id ?? ""}
              currentUserRole={currentUserRole}
              isDemo={Boolean(user?.demo)}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingLinkedInConnect}
        title="Sair para ligar o LinkedIn sem guardar alterações?"
        description="Tens alterações por guardar nas definições deste workspace. O redirecionamento para o LinkedIn pode descartar edições não guardadas."
        variant="warning"
        confirmLabel="Continuar para o LinkedIn"
        cancelLabel="Voltar e guardar"
        onConfirm={() => {
          setPendingLinkedInConnect(false);
          void proceedConnectLinkedIn();
        }}
        onCancel={() => setPendingLinkedInConnect(false)}
      />

      <ConfirmDialog
        open={pendingDestruct !== null}
        title={pendingDestruct?.title ?? ""}
        description={pendingDestruct?.description}
        variant="danger"
        confirmLabel={pendingDestruct?.confirmLabel ?? "Sim, remover"}
        onConfirm={() => {
          pendingDestruct?.onConfirm();
          setPendingDestruct(null);
        }}
        onCancel={() => setPendingDestruct(null)}
      />

      <VoiceIdentityDrawer
        open={voiceDrawerOpen}
        initialSubTab={voiceDrawerSubTab}
        onClose={requestCloseVoiceDrawer}
        canManageSettings={canManageSettings}
        name={name}
        setName={(v) => {
          setName(v);
          if (nameError) setNameError(null);
        }}
        nameError={nameError}
        setNameError={setNameError}
        persona={persona}
        setPersona={setPersona}
        tone={tone}
        setTone={setTone}
        audience={audience}
        setAudience={setAudience}
        language={language}
        setLanguage={setLanguage}
        volume={volume}
        setVolume={setVolume}
        preferredHook={preferredHook}
        setPreferredHook={setPreferredHook}
        niche={niche}
        setNiche={setNiche}
        bannedFramings={bannedFramings}
        setBannedFramings={setBannedFramings}
        offLimitsTopics={offLimitsTopics}
        setOffLimitsTopics={setOffLimitsTopics}
        vocabulary={vocabulary}
        setVocabulary={setVocabulary}
        timezone={timezone}
        setTimezone={setTimezone}
        publishingWindows={publishingWindows}
        setPublishingWindows={setPublishingWindows}
        newWindowDay={newWindowDay}
        setNewWindowDay={setNewWindowDay}
        newWindowTime={newWindowTime}
        setNewWindowTime={setNewWindowTime}
        onAddPublishingWindow={handleAddPublishingWindow}
        onRemovePublishingWindow={handleRemovePublishingWindow}
        priorityKeywords={priorityKeywords}
        setPriorityKeywords={setPriorityKeywords}
        differentiationKeywords={differentiationKeywords}
        setDifferentiationKeywords={setDifferentiationKeywords}
        parsedPriorityKwCount={parsedPriorityKw.length}
        refDocs={refDocs}
        refTitle={refTitle}
        setRefTitle={setRefTitle}
        refCategory={refCategory}
        setRefCategory={setRefCategory}
        refUrl={refUrl}
        setRefUrl={setRefUrl}
        refDescription={refDescription}
        setRefDescription={setRefDescription}
        refFormError={refFormError}
        savingRef={savingRef}
        removingRefDocId={removingRefDocId}
        onAddReferenceDoc={handleAddReferenceDoc}
        onRequestRemoveReferenceDoc={(doc) =>
          setPendingDestruct({
            title: "Remover documento de referência?",
            description: `O guia "${doc.title}" deixará de ser injetado nas gerações de IA deste workspace.`,
            confirmLabel: "Sim, remover",
            onConfirm: () => void handleRemoveReferenceDoc(doc.id),
          })
        }
        evidenceList={evidenceList}
        evClaim={evClaim}
        setEvClaim={setEvClaim}
        evNumber={evNumber}
        setEvNumber={setEvNumber}
        evSource={evSource}
        setEvSource={setEvSource}
        evDate={evDate}
        setEvDate={setEvDate}
        savingEvidence={savingEvidence}
        removingEvidenceId={removingEvidenceId}
        onAddEvidence={handleAddEvidence}
        onRequestRemoveEvidence={(ev) =>
          setPendingDestruct({
            title: "Remover facto verificado?",
            description: `A métrica "${ev.claim}" será removida do banco de evidências.`,
            onConfirm: () => void handleRemoveEvidence(ev.id),
          })
        }
        hasUnsavedCalibration={hasAccountChanges || hasKeywordsChanges}
        savingCalibration={savingAccount || savingKeywords}
        onSaveCalibration={saveCalibrationAll}
        onDiscardCalibration={discardCalibrationAll}
      />
    </div>
  );
}
