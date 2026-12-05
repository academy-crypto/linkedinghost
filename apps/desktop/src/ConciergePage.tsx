import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore, type EditorialHandoffBundle, type Page } from "./lib/appState";
import { registerSessionResetHook } from "./lib/store";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";
import ConfirmDialog from "./components/ConfirmDialog";
import { HelpLink } from "./components/HelpLink";
import { useToast } from "./components/ToastProvider";
import {
  generateConciergePackage,
  type ConciergePackage,
  type PackageDraft,
} from "@ghost/concierge";
import { applyRedactionRules, runGate, type StoryBankItem, type ContentItem } from "@ghost/domain";
import {
  CONCIERGE_FREE_MODELS,
  DEFAULT_CONCIERGE_FREE_MODEL,
  OPENROUTER_FREE_MODELS,
  TOKENHARBOR_FREE_MODELS,
  formatFriendlyModelName,
} from "@ghost/ai-gateway";
import { isConciergeAiConnected } from "./lib/conciergeEngine";
import { generateWithAiBridge } from "./lib/aiBridge";
import { refreshWorkspaceQuota } from "./lib/authService";
import { createPublishTargetsForDraft } from "./lib/composerService";
import { estadoGate, mensagemDeErro, rotuloGate, ROTULOS_ROTAS } from "./lib/copy";
import { safeScrollIntoView } from "./lib/dom";
import {
  artifactToContentItem,
  hookVariationArtifacts,
  storyFromArtifact,
  type DraftArtifact,
  type DraftProvenance,
} from "./lib/conciergeFlow";
import { computeScheduledSlot, formatDate, formatWeekKey } from "./lib/dates";
import ConciergePackageView, {
  type PackageApprovalSummary,
  type PackageErrorReason,
} from "./components/concierge/ConciergePackageView";
import CrmTraceModal from "./components/concierge/CrmTraceModal";
import {
  formatStoryOptionLabel,
  getStoryCategoryMeta,
  type ConciergeMode,
} from "./components/concierge/conciergeMeta";
import {
  Sparkles,
  Brain,
  RotateCcw,
  CalendarPlus,
  Compass,
  Copy,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  PenTool,
  BarChart3,
  Layers,
  ArrowUp,
  ArrowRight,
  Bookmark,
  Library,
  ShieldCheck,
  Users,
  MessageSquare,
  SlidersHorizontal,
  MoreHorizontal,
  X,
  Cpu,
  XCircle,
  Loader2,
  Search,
} from "lucide-react";

type QuickActionIcon = "write" | "comment" | "audit" | "calendar" | "spark";

interface QuickActionItem {
  label: string;
  actionText: string;
  modeOverride?: ConciergeMode;
  icon?: QuickActionIcon;
  navigatePage?: Page;
}

interface ChatMessage {
  id: string;
  role: "user" | "concierge";
  timestamp: string;
  content: string;
  thoughtItems?: string[];
  resolvedModel?: string;
  draft?: DraftArtifact;
  /** Mais do que um cartão de artefacto (ex: variações de hook). */
  drafts?: DraftArtifact[];
  /** Ações rápidas clicáveis sugeridas pelo Concierge. */
  quickActions?: QuickActionItem[];
}

interface SendMessageOptions {
  modeOverride?: ConciergeMode;
  storyIdOverride?: string | null;
  extraContext?: string;
}

const CONCIERGE_MODEL_STORAGE_KEY = "ghost_concierge_preferred_model";
const ALLOWED_CONCIERGE_MODEL_IDS = new Set(CONCIERGE_FREE_MODELS.map((m) => m.id));

function readStoredPreferredModel(workspaceId?: string | null): string {
  if (typeof localStorage === "undefined") return DEFAULT_CONCIERGE_FREE_MODEL;
  try {
    const keys = workspaceId
      ? [`${CONCIERGE_MODEL_STORAGE_KEY}_${workspaceId}`, CONCIERGE_MODEL_STORAGE_KEY]
      : [CONCIERGE_MODEL_STORAGE_KEY];
    for (const key of keys) {
      const candidate = localStorage.getItem(key);
      if (candidate && ALLOWED_CONCIERGE_MODEL_IDS.has(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Fallback silencioso para o modelo predefinido
  }
  return DEFAULT_CONCIERGE_FREE_MODEL;
}

/** Identifica cumprimentos ou aberturas conversacionais gerais para acolher o utilizador. */
const isGreetingMessage = (text: string): boolean => {
  const clean = text.trim().toLowerCase().replace(/[.,!?;:()]/g, "");
  const greetings = [
    "boa tarde",
    "bom dia",
    "boa noite",
    "ola",
    "olá",
    "oi",
    "hey",
    "hello",
    "hi",
    "tudo bem",
    "tudo bom",
    "como vai",
    "como estas",
    "como estás",
    "saudações",
    "saudacoes",
    "opa",
    "e aí",
    "e ai",
    "inicio",
    "início",
    "começar",
    "comecar",
    "ajuda",
  ];
  return greetings.some(
    (g) => clean === g || clean.startsWith(g + " ") || clean.endsWith(" " + g),
  );
};

/**
 * Identifica perguntas abertas e cumprimentos em conversa livre (modo predefinido),
 * distinguindo-os de pedidos explícitos de post/rascunho/hook para o LinkedIn.
 */
const isConversationalPrompt = (text: string, effectiveMode: ConciergeMode): boolean => {
  if (effectiveMode !== "ghostwriting") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/\b(escreve|redige|cria|gera|destila|reescreve|rascunho|post|publica[çc][aã]o|gancho|hook)\b/i.test(trimmed)) {
    return false;
  }
  if (isGreetingMessage(trimmed)) return true;
  if (trimmed.endsWith("?")) return true;
  return /^(como|o que|qual|quais|quem|por ?que|porque|quando|onde|podes|pode|poderias|explica|ajuda(?:-me)?|diz(?:-me)?|d[aá](?:-me)?|sugere|ser[aá] que|vale a pena|tenho uma d[uú]vida)\b/i.test(
    trimmed,
  );
};

/** Iniciais reais (code-review: slice(0,2) do nome dava "AN", não iniciais). */
const initialsOf = (value: string): string => {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase();
};

const errMsg = (e: unknown) => mensagemDeErro(e, "algo correu mal");

const CONCIERGE_CHAT_PREFIX = "ghost_concierge_chat_";

/**
 * Limpa todas as chaves `ghost_concierge_chat_*` do localStorage.
 * Registado no ciclo de logout e troca de utilizador para evitar fuga entre contas (P2-1).
 */
export function clearConciergeChatStorage(): void {
  if (typeof localStorage === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CONCIERGE_CHAT_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch (e) {
    console.warn("[ConciergePage] falha ao limpar chats na troca de sessão:", e);
  }
}

registerSessionResetHook(clearConciergeChatStorage);

function appendConciergeMessageToStorage(workspaceId: string, msg: ChatMessage): void {
  if (typeof localStorage === "undefined") return;
  const key = `${CONCIERGE_CHAT_PREFIX}${workspaceId}`;
  try {
    const raw = localStorage.getItem(key);
    const list: ChatMessage[] = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    const safeList = Array.isArray(list) ? list : [];
    if (safeList.some((m) => m.id === msg.id)) return;
    localStorage.setItem(key, JSON.stringify([...safeList, msg]));
  } catch {
    // ignore storage quota errors
  }
}

function buildStrategyQuickActions(rawText: string, topic: string): QuickActionItem[] {
  const numbered = rawText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => /^\d+[.)]\s+/.test(line))
    .slice(0, 3);

  if (numbered.length > 0) {
    return numbered.map((angle, idx) => {
      const clean = angle.replace(/^\d+[.)]\s+/, "").replace(/\*\*/g, "").trim();
      const shortLabel = clean.length > 42 ? `${clean.slice(0, 40).trimEnd()}…` : clean;
      return {
        label: `Redigir ângulo ${idx + 1}: ${shortLabel}`,
        actionText: `Transforma este ângulo num post completo para LinkedIn: "${clean}"`,
        modeOverride: "ghostwriting",
        icon: "write",
      };
    });
  }

  return [
    {
      label: "Redigir ângulo 1 em post",
      actionText: `Transforma o primeiro ângulo sobre "${topic}" num post completo para LinkedIn`,
      modeOverride: "ghostwriting",
      icon: "write",
    },
    {
      label: "Redigir ângulo 2 em post",
      actionText: `Transforma o segundo ângulo sobre "${topic}" num post completo para LinkedIn`,
      modeOverride: "ghostwriting",
      icon: "write",
    },
    {
      label: "Auditar gancho deste tema",
      actionText: `Audita um gancho de abertura direto sobre "${topic}"`,
      modeOverride: "audit",
      icon: "audit",
    },
  ];
}

/** Renderiza negrito leve (`**texto**`) em React puro sem HTML injetado. */
function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-on-surface">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderQuickActionIcon(icon?: QuickActionIcon) {
  switch (icon) {
    case "write":
      return <PenTool className="h-3.5 w-3.5 text-primary shrink-0" />;
    case "comment":
      return <MessageSquare className="h-3.5 w-3.5 text-primary shrink-0" />;
    case "audit":
      return <BarChart3 className="h-3.5 w-3.5 text-primary shrink-0" />;
    case "calendar":
      return <CalendarPlus className="h-3.5 w-3.5 text-primary shrink-0" />;
    default:
      return <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />;
  }
}

export default function ConciergePage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const draft = useAppStore((s) => s.draft);
  const handoffBundle = useAppStore((s) => s.handoffBundle);
  const setDraft = useAppStore((s) => s.setDraft);
  const setHandoffBundle = useAppStore((s) => s.setHandoffBundle);
  const setPage = useAppStore((s) => s.setPage);
  const conciergeTargetTab = useAppStore((s) => s.conciergeTargetTab);
  const setConciergeTargetTab = useAppStore((s) => s.setConciergeTargetTab);
  const bgAiTasks = useBackgroundTasksStore((s) => s.aiTasks);
  const toast = useToast();
  const isEngineConnected = isConciergeAiConnected(user);
  const preservedHandoffRef = useRef<EditorialHandoffBundle | null>(null);

  // Visualização ativa: Chat Conversacional vs Pacote Semanal em Bloco (P4/P5 abrem em pacote por defeito)
  const [activeTab, setActiveTab] = useState<"chat" | "package">(() => {
    const state = useAppStore.getState();
    if (state.conciergeTargetTab) return state.conciergeTargetTab;
    const p = state.workspace?.persona;
    return p === "P4" || p === "P5" ? "package" : "chat";
  });
  const chatTabRef = useRef<HTMLButtonElement>(null);
  const packageTabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (conciergeTargetTab) {
      setActiveTab(conciergeTargetTab);
      setConciergeTargetTab(null);
    }
  }, [conciergeTargetTab, setConciergeTargetTab]);

  // Painel Avançado colapsável & menu secundário dos cartões
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [openMenuCardId, setOpenMenuCardId] = useState<string | null>(null);
  const [expandedGateCardId, setExpandedGateCardId] = useState<string | null>(null);
  const [dynamicGateChecks, setDynamicGateChecks] = useState<
    Record<string, NonNullable<DraftArtifact["gateChecks"]>>
  >({});

  // Modo de operação do copiloto
  const [mode, setMode] = useState<ConciergeMode>("ghostwriting");

  // Modelo OpenRouter preferido (por defeito Gemma 4 31B gratuito)
  const [preferredModel, setPreferredModel] = useState<string>(() =>
    readStoredPreferredModel(useAppStore.getState().workspace?.id),
  );

  // Histórias disponíveis no banco
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState<string>("");
  const [storySearch, setStorySearch] = useState<string>("");
  // Rascunho em pausa real do workspace
  const [pausedDraft, setPausedDraft] = useState<ContentItem | null>(null);

  // Estado do chat
  const [inputMessage, setInputMessage] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [scheduledId, setScheduledId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Época da sessão do chat: incrementada em reset, troca de workspace e unmount (P1-9).
  const sessionEpochRef = useRef(0);
  // Guards síncronos anti double-submit nos cards e ações (P2-7).
  const sendingRef = useRef(false);
  const insertingCalendarRef = useRef<Set<string>>(new Set());
  const openingRouteRef = useRef(false);
  const approvingRef = useRef(false);

  // Rastro Automático (Fase 3) — modal de registo no CRM
  const [crmTraceModal, setCrmTraceModal] = useState<{
    draftHook: string;
    draftTitle: string;
  } | null>(null);

  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      sessionEpochRef.current += 1;
      sendingRef.current = false;
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
    },
    [],
  );

  // Persistência de chat por workspace no localStorage
  const storageKey = ws?.id ? `${CONCIERGE_CHAT_PREFIX}${ws.id}` : null;

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const activeWs = useAppStore.getState().workspace;
      const key = activeWs?.id ? `${CONCIERGE_CHAT_PREFIX}${activeWs.id}` : null;
      const saved = key ? localStorage.getItem(key) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn("[ConciergePage] chat guardado ilegível — a começar vazio:", e);
    }
    return [];
  });

  useEffect(() => {
    if (!storageKey) return;
    try {
      if (messages.length > 0) {
        localStorage.setItem(storageKey, JSON.stringify(messages));
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch (e) {
      console.warn("[ConciergePage] Falha ao persistir chat:", e);
    }
  }, [messages, storageKey]);

  useEffect(() => {
    if (!storageKey) {
      setMessages([]);
      return;
    }
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setMessages(parsed);
          return;
        }
      }
    } catch (e) {
      console.warn("[ConciergePage] chat deste workspace ilegível — a repor vazio:", e);
    }
    setMessages([]);
  }, [storageKey]);

  // Estado do Pacote Semanal em Bloco
  const [pkg, setPkg] = useState<ConciergePackage | null>(null);
  const [pkgWorkspaceId, setPkgWorkspaceId] = useState<string | null>(null);
  const [pkgLoading, setPkgLoading] = useState(false);
  const [pkgErrorReason, setPkgErrorReason] = useState<PackageErrorReason>(null);
  const [pkgStep, setPkgStep] = useState<
    "idle" | "checking" | "auditing" | "calendar" | "drafting" | "gating" | "done"
  >("idle");
  const [selectedPackageDraftIds, setSelectedPackageDraftIds] = useState<Record<string, boolean>>({});
  const [approving, setApproving] = useState(false);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [pkgApproval, setPkgApproval] = useState<PackageApprovalSummary | null>(null);

  // Persistir seleção de modelo OpenRouter
  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    if (!ALLOWED_CONCIERGE_MODEL_IDS.has(preferredModel)) return;
    try {
      localStorage.setItem(CONCIERGE_MODEL_STORAGE_KEY, preferredModel);
      if (ws?.id) {
        localStorage.setItem(`${CONCIERGE_MODEL_STORAGE_KEY}_${ws.id}`, preferredModel);
      }
    } catch {
      // Ignora erro de quota no localStorage
    }
  }, [preferredModel, ws?.id]);

  // Fechar menu secundário ou painel Avançado com Escape / clique exterior
  useEffect(() => {
    if (!openMenuCardId && !advancedOpen) return;
    const handleDocKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (openMenuCardId) {
        setOpenMenuCardId(null);
        return;
      }
      if (advancedOpen) {
        setAdvancedOpen(false);
      }
    };
    const handleDocMouseDown = (e: MouseEvent) => {
      if (!openMenuCardId) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(`[data-card-menu-root="${openMenuCardId}"]`)) return;
      setOpenMenuCardId(null);
    };
    document.addEventListener("keydown", handleDocKeyDown);
    document.addEventListener("mousedown", handleDocMouseDown);
    return () => {
      document.removeEventListener("keydown", handleDocKeyDown);
      document.removeEventListener("mousedown", handleDocMouseDown);
    };
  }, [openMenuCardId, advancedOpen]);

  // P0-6: reseta estado específico do workspace sempre que ws?.id mudar.
  useEffect(() => {
    sessionEpochRef.current += 1;
    sendingRef.current = false;
    insertingCalendarRef.current.clear();
    openingRouteRef.current = false;
    approvingRef.current = false;
    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setIsGenerating(false);
    setPkg(null);
    setPkgWorkspaceId(null);
    setPkgErrorReason(null);
    setPkgApproval(null);
    setSelectedPackageDraftIds({});
    setPkgStep("idle");
    setPkgLoading(false);
    setStories([]);
    setSelectedStoryId("");
    setPreferredModel(readStoredPreferredModel(ws?.id));
    setAdvancedOpen(false);
    setOpenMenuCardId(null);
    setExpandedGateCardId(null);
    setDynamicGateChecks({});
    setCrmTraceModal(null);
    setPausedDraft(null);
    setApproveConfirmOpen(false);
    setResetConfirmOpen(false);
    preservedHandoffRef.current = null;
  }, [ws?.id]);

  // Preserva pacote multi-canal vindo do Compositor/Arquiteto
  useEffect(() => {
    if (handoffBundle && ws?.id && handoffBundle.workspaceId === ws.id) {
      preservedHandoffRef.current = handoffBundle;
      setHandoffBundle(null);
    }
  }, [handoffBundle, ws?.id, setHandoffBundle]);

  // Sincroniza tarefas de IA concluídas em segundo plano ao regressar ao Concierge
  useEffect(() => {
    if (!ws?.id) return;
    const tasks = Object.values(bgAiTasks).filter(
      (t) => t.workspaceId === ws.id && t.targetPage === "concierge" && !t.consumed,
    );
    if (tasks.some((t) => t.kind === "concierge_chat" && t.status === "running")) {
      setIsGenerating(true);
    }
    if (tasks.some((t) => t.kind === "concierge_package" && t.status === "running")) {
      setPkgLoading(true);
    }

    for (const task of tasks) {
      if (task.status === "done") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        if (task.kind === "concierge_chat") {
          const msg = task.result as ChatMessage | undefined;
          if (msg) {
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          }
          sendingRef.current = false;
          setIsGenerating(false);
        } else if (task.kind === "concierge_package" && task.result) {
          const raw = task.result as
            | { kind?: string; result?: ConciergePackage }
            | ConciergePackage;
          const resolvedPkg =
            raw && typeof raw === "object" && "kind" in raw
              ? raw.kind === "ok"
                ? raw.result
                : undefined
              : (raw as ConciergePackage);
          if (resolvedPkg && Array.isArray(resolvedPkg.drafts)) {
            const initialSelection: Record<string, boolean> = {};
            for (const d of resolvedPkg.drafts) {
              initialSelection[d.item.id] = d.gateResult.status === "approved";
            }
            setPkg(resolvedPkg);
            setPkgWorkspaceId(ws.id);
            setSelectedPackageDraftIds(initialSelection);
            setPkgApproval(null);
            setPkgErrorReason(null);
            setPkgStep("done");
          }
          setPkgLoading(false);
        }
      } else if (task.status === "error") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        if (task.kind === "concierge_chat") {
          sendingRef.current = false;
          setIsGenerating(false);
        } else if (task.kind === "concierge_package") {
          setPkgLoading(false);
        }
        toast.error(errMsg(task.error));
      }
    }
  }, [bgAiTasks, ws?.id]);

  const nowLabel = () =>
    `Hoje às ${new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;

  const displayName = user?.name?.trim() || ws?.name?.trim() || "";
  const userInitials =
    initialsOf(user?.name ?? "") ||
    initialsOf(user?.email ?? "") ||
    "·";

  // Carrega histórias reais do workspace
  useEffect(() => {
    setStorySearch("");
    if (!ws) return;
    let cancelled = false;
    void (async () => {
      try {
        const list = await store.listStories(ws.id);
        if (cancelled) return;
        setStories(list);
        if (list.length > 0) {
          const first = list[0];
          if (first) {
            setSelectedStoryId((prev) => prev || first.id);
          }
        }
      } catch (e) {
        if (cancelled) return;
        toast.error(`Não foi possível carregar o Banco de Histórias: ${errMsg(e)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  // Carrega rascunho em pausa real do workspace (se existir)
  useEffect(() => {
    if (!ws) {
      setPausedDraft(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const drafts = await store.listContent(ws.id, "draft");
        if (cancelled) return;
        if (drafts.length > 0 && drafts[0]) {
          setPausedDraft(drafts[0]);
        } else if (
          draft &&
          draft.item.workspaceId === ws.id &&
          draft.item.status === "draft"
        ) {
          setPausedDraft(draft.item);
        } else {
          setPausedDraft(null);
        }
      } catch {
        if (!cancelled) setPausedDraft(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, draft, store]);

  const weekKey = formatWeekKey(new Date());

  // Gerar pacote semanal em bloco (executa em segundo plano mesmo ao trocar de rota)
  const generatePackage = async () => {
    if (!ws) return;
    const targetWorkspaceId = ws.id;
    const mountedEpoch = sessionEpochRef.current;
    const isStillActiveView = () =>
      useAppStore.getState().workspace?.id === targetWorkspaceId &&
      sessionEpochRef.current === mountedEpoch;

    setPkgLoading(true);
    setPkgErrorReason(null);
    setPkgStep("checking");
    const pkgTaskId = `concierge_package-${Date.now()}`;
    try {
      const outcome = await useBackgroundTasksStore.getState().runAiTask({
        id: pkgTaskId,
        workspaceId: targetWorkspaceId,
        kind: "concierge_package",
        targetPage: "concierge",
        label: "A gerar pacote semanal",
        runner: async () => {
          const profile = await store.getProfile(targetWorkspaceId);
          const keywordProfile = await store.getKeywordProfile(targetWorkspaceId);
          const currentStories = await store.listStories(targetWorkspaceId);
          if (useAppStore.getState().workspace?.id !== targetWorkspaceId) {
            return { kind: "aborted" as const };
          }

          if (!profile || !keywordProfile || currentStories.length === 0) {
            return { kind: "missing_setup" as const };
          }

          // Exigir créditos apenas pelo número real de rascunhos que o lote pode gerar (até 5)
          const expectedDraftCount = Math.min(5, currentStories.length);
          let balance: number;
          try {
            balance = await store.getCreditBalance(targetWorkspaceId);
          } catch (balanceErr) {
            return { kind: "balance_error" as const, error: balanceErr };
          }
          if (useAppStore.getState().workspace?.id !== targetWorkspaceId) {
            return { kind: "aborted" as const };
          }

          if (balance < expectedDraftCount) {
            return { kind: "insufficient_credits" as const, expectedDraftCount, balance };
          }

          if (isStillActiveView()) setPkgStep("auditing");
          // Sincroniza auditoria com Dashboard e Progresso para evitar divergência de score
          void store.auditProfile(profile).catch(() => {});

          if (isStillActiveView()) setPkgStep("calendar");
          const redactionRules = await store.listRedactionRules(targetWorkspaceId);
          const evidence = await store
            .listEvidence(targetWorkspaceId)
            .then((rows) =>
              rows.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date })),
            )
            .catch((err) => {
              console.warn("[ConciergePage] banco de evidências indisponível no pacote:", err);
              return [];
            });
          if (useAppStore.getState().workspace?.id !== targetWorkspaceId) {
            return { kind: "aborted" as const };
          }

          if (isStillActiveView()) setPkgStep("drafting");
          await new Promise<void>((r) => setTimeout(r, 0));
          if (useAppStore.getState().workspace?.id !== targetWorkspaceId) {
            return { kind: "aborted" as const };
          }

          const result = generateConciergePackage({
            workspaceId: targetWorkspaceId,
            profile,
            keywordProfile,
            stories: currentStories.map((s) => ({
              id: s.id,
              title: s.title,
              context: s.context,
              fact: s.fact,
              number: s.number,
              categories: s.categories,
              reuseCount: s.reuseCount,
            })),
            voice: ws.voice,
            redactionRules: redactionRules.map((r) => ({
              forbiddenTerm: r.forbiddenTerm,
              substituteTerm: r.substituteTerm,
              isActive: r.isActive,
            })),
            weekKey,
            evidence,
          });

          if (isStillActiveView()) setPkgStep("gating");
          await new Promise<void>((r) => setTimeout(r, 80));
          return { kind: "ok" as const, result };
        },
      });

      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      if (outcome.kind === "aborted") return;
      if (outcome.kind === "missing_setup") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(pkgTaskId);
        if (isStillActiveView()) {
          setPkg(null);
          setPkgWorkspaceId(null);
          setPkgErrorReason("missing_setup");
        }
        return;
      }
      if (outcome.kind === "balance_error") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(pkgTaskId);
        if (isStillActiveView()) {
          setPkg(null);
          setPkgWorkspaceId(null);
          setPkgErrorReason("load_error");
          toast.error(`Não foi possível consultar os créditos: ${errMsg(outcome.error)}`);
        }
        return;
      }
      if (outcome.kind === "insufficient_credits") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(pkgTaskId);
        if (isStillActiveView()) {
          toast.error(
            `Não tens créditos suficientes para este pacote (precisas de ${outcome.expectedDraftCount}, tens ${outcome.balance}). Abre Planos & Subscrição para recarregar.`,
          );
          setPkg(null);
          setPkgWorkspaceId(null);
          setPkgErrorReason("insufficient_credits");
        }
        return;
      }

      if (!isStillActiveView()) {
        // Deixa a tarefa em segundo plano por consumir para hidratação automática ao regressar
        return;
      }

      useBackgroundTasksStore.getState().markAiTaskConsumed(pkgTaskId);
      const initialSelection: Record<string, boolean> = {};
      for (const d of outcome.result.drafts) {
        initialSelection[d.item.id] = d.gateResult.status === "approved";
      }

      setPkg(outcome.result);
      setPkgWorkspaceId(targetWorkspaceId);
      setSelectedPackageDraftIds(initialSelection);
      setPkgApproval(null);
      setPkgErrorReason(null);
      setPkgStep("done");
    } catch (e) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(pkgTaskId);
      if (!isStillActiveView()) return;
      setPkg(null);
      setPkgWorkspaceId(null);
      setPkgStep("idle");
      setPkgErrorReason("load_error");
      toast.error(`Não foi possível gerar o pacote: ${errMsg(e)}`);
    } finally {
      if (isStillActiveView()) {
        setPkgLoading(false);
      }
    }
  };

  useEffect(() => {
    if (activeTab !== "package" || !ws?.id) return;
    if (pkg && pkgWorkspaceId === ws.id) return;
    const activePkgTask = Object.values(useBackgroundTasksStore.getState().aiTasks).some(
      (t) =>
        t.workspaceId === ws.id &&
        t.kind === "concierge_package" &&
        t.status === "running",
    );
    if (activePkgTask) {
      setPkgLoading(true);
      return;
    }
    void generatePackage();
  }, [activeTab, ws?.id, pkgWorkspaceId]);

  const packageScheduledSlots = useMemo(() => {
    if (!pkg) return [];
    const baseDate = new Date();
    return pkg.calendar.map((entry, idx) => ({
      entry,
      slot: computeScheduledSlot(baseDate, idx + 1),
    }));
  }, [pkg]);

  const selectedApprovedDrafts = useMemo(() => {
    if (!pkg) return [];
    return pkg.drafts.filter(
      (d) => d.gateResult.status === "approved" && Boolean(selectedPackageDraftIds[d.item.id]),
    );
  }, [pkg, selectedPackageDraftIds]);

  const selectedApprovedCount = selectedApprovedDrafts.length;

  useEffect(() => {
    safeScrollIntoView(chatBottomRef.current, { block: "end" });
  }, [messages, isGenerating]);

  const handleCopyDraft = (text: string, id: string) => {
    void Promise.resolve(navigator.clipboard?.writeText(text))
      .then(() => {
        setCopiedId(id);
        toast.success("Texto copiado para a área de transferência.");
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedId(null), 2500);
      })
      .catch(() => {
        toast.error("Não foi possível copiar o texto automaticamente.");
      });
  };

  const buildDraftWithGate = async (draftArtifact: DraftArtifact) => {
    if (!ws) throw new Error("sem workspace ativo");
    const item = artifactToContentItem(draftArtifact, ws.id);
    const [kw, rules, rawEvidence] = await Promise.all([
      store.getKeywordProfile(ws.id),
      store.listRedactionRules(ws.id),
      store.listEvidence(ws.id).catch((err) => {
        console.warn("[ConciergePage] banco de evidências indisponível no gate:", err);
        return [];
      }),
    ]);
    const gateResult = runGate({
      content: item,
      keywordProfile: { priorityKeywords: kw?.priorityKeywords ?? [] },
      redactionRules: rules,
      language: ws.voice.language ?? "pt-PT",
      evidence: rawEvidence.map((e) => ({
        claim: e.claim,
        number: e.number,
        source: e.source,
        date: e.date,
      })),
    });
    return { item, gateResult };
  };

  const persistArtifactDraft = async (draftArtifact: DraftArtifact) => {
    const { item, gateResult } = await buildDraftWithGate(draftArtifact);
    return store.saveDraft({ item, gateResult, correctionIterations: 0 });
  };

  const handleInsertInCalendar = async (draftArtifact: DraftArtifact, id: string) => {
    if (!ws || insertingCalendarRef.current.has(id)) return;
    insertingCalendarRef.current.add(id);
    try {
      const saved = await persistArtifactDraft(draftArtifact);
      const slot = computeScheduledSlot(new Date(), 2);

      await store.upsertCalendarEntry({
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        scheduledFor: slot.scheduledFor,
        weekKey: slot.weekKey,
        topic: saved.item.topic,
        status: "draft",
        contentItemId: saved.item.id,
        publishedAt: null,
        publishError: null,
      });

      setScheduledId(id);
      if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
      scheduleTimerRef.current = setTimeout(() => setScheduledId(null), 3000);
      toast.success(
        "Rascunho completo guardado no Calendário (em 2 dias, 09:30). Aprova-o para libertar a publicação.",
      );
    } catch (e) {
      toast.error(`Falha ao agendar no Calendário: ${errMsg(e)}`);
    } finally {
      insertingCalendarRef.current.delete(id);
    }
  };

  const handleOpenInRoute = async (draftArtifact: DraftArtifact, destination: "composer" | "architect") => {
    if (!ws || openingRouteRef.current) return;
    openingRouteRef.current = true;
    try {
      const built = await buildDraftWithGate(draftArtifact);
      setDraft({ item: built.item, gate: built.gateResult });
      const baseBundle = preservedHandoffRef.current;
      setHandoffBundle({
        workspaceId: ws.id,
        itemId: built.item.id,
        topic: built.item.topic || baseBundle?.topic || "",
        baseText: built.item.body,
        overrides: baseBundle?.overrides ?? {},
        enabledPlatforms: baseBundle?.enabledPlatforms ?? ["linkedin"],
        mediaItems: baseBundle?.mediaItems ?? [],
        scheduleAt: baseBundle?.scheduleAt ?? "",
        selectedStoryId: built.item.storyBankItemId ?? baseBundle?.selectedStoryId ?? null,
      });
      toast.success(
        destination === "composer"
          ? "Rascunho aberto no Compositor Multi-Canal."
          : `Rascunho aberto no ${ROTULOS_ROTAS.architect} (rascunho de trabalho).`,
      );
      setPage(destination);
    } catch (e) {
      toast.error(`Não foi possível abrir o rascunho: ${errMsg(e)}`);
    } finally {
      openingRouteRef.current = false;
    }
  };

  const handleOpenPackageDraft = (draftPkg: PackageDraft, destination: "composer" | "architect") => {
    if (!ws) return;
    setDraft({ item: draftPkg.item, gate: draftPkg.gateResult });
    const baseBundle = preservedHandoffRef.current;
    setHandoffBundle({
      workspaceId: ws.id,
      itemId: draftPkg.item.id,
      topic: draftPkg.item.topic || baseBundle?.topic || "",
      baseText: draftPkg.item.body,
      overrides: baseBundle?.overrides ?? {},
      enabledPlatforms: baseBundle?.enabledPlatforms ?? ["linkedin"],
      mediaItems: baseBundle?.mediaItems ?? [],
      scheduleAt: baseBundle?.scheduleAt ?? "",
      selectedStoryId: draftPkg.item.storyBankItemId ?? baseBundle?.selectedStoryId ?? null,
    });
    toast.success(
      destination === "composer"
        ? "Rascunho do pacote aberto no Compositor Multi-Canal."
        : `Rascunho do pacote aberto no ${ROTULOS_ROTAS.architect}.`,
    );
    setPage(destination);
  };

  const handleHookVariations = async (source: DraftArtifact) => {
    if (!ws || isGenerating || sendingRef.current) return;
    sendingRef.current = true;
    const requestEpoch = sessionEpochRef.current;
    const attached = stories.find((s) => s.id === selectedStoryId);

    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        role: "user",
        timestamp: nowLabel(),
        content: `Gerar variações de gancho para: "${source.hook}"`,
      },
    ]);
    setInputMessage("");
    setIsGenerating(true);

    try {
      const kw = await store.getKeywordProfile(ws.id);
      const rules = await store.listRedactionRules(ws.id);
      const variationEvidence = await store
        .listEvidence(ws.id)
        .then((rows) => rows.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date })))
        .catch((err) => {
          console.warn("[ConciergePage] banco de evidências indisponível nas variações:", err);
          return [];
        });
      if (sessionEpochRef.current !== requestEpoch) return;

      const priority = kw?.priorityKeywords ?? [];
      const keywords = [...priority, ...(kw?.differentiationKeywords ?? [])].slice(0, 6);
      const variations = hookVariationArtifacts({
        workspaceId: ws.id,
        story: attached
          ? {
              title: attached.title,
              context: attached.context,
              fact: attached.fact,
              number: attached.number,
              categories: attached.categories,
            }
          : storyFromArtifact(source),
        keywords: keywords.length ? keywords : ["liderança", "estratégia"],
        voice: ws.voice,
        redactionRules: rules,
        evidence: variationEvidence,
      });
      const approvedCount = variations.filter((v) => v.gateStatus === "approved").length;

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now() + 1}`,
          role: "concierge",
          timestamp: nowLabel(),
          content: `Gerei três variações de gancho a partir ${attached ? `da história "${attached.title}"` : "do próprio rascunho"}: Número & Resultado, Pergunta Provocatória e Contradição.`,
          thoughtItems: [
            attached
              ? `História anexada: "${attached.title}".`
              : "Sem história anexada: usei o texto do próprio rascunho como matéria-prima.",
            "Estruturas aplicadas: Número & Resultado, Pergunta Provocatória e Contradição.",
            `Gate editorial aplicado a cada variação: ${approvedCount}/3 aprovadas — o estado real está assinalado em cada cartão.`,
          ],
          drafts: variations,
        },
      ]);
    } catch (e) {
      if (sessionEpochRef.current !== requestEpoch) return;
      toast.error(`Não foi possível gerar variações: ${errMsg(e)}`);
    } finally {
      if (sessionEpochRef.current === requestEpoch) {
        sendingRef.current = false;
        setIsGenerating(false);
      }
    }
  };

  const handleSendMessage = (textToSend?: string, options?: SendMessageOptions) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isGenerating || sendingRef.current) return;
    sendingRef.current = true;
    const requestEpoch = sessionEpochRef.current;

    const effectiveMode = options?.modeOverride ?? mode;
    const effectiveStoryId = options?.storyIdOverride !== undefined ? options.storyIdOverride : selectedStoryId;
    const recentHistory = messages
      .slice(-2)
      .map((m) => `${m.role === "user" ? "Utilizador" : "Concierge"}: ${m.content.slice(0, 180)}`)
      .join(" | ");

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      timestamp: nowLabel(),
      content: text,
    };

    const draftNumber = messages.filter((m) => m.draft).length + 1;
    setMessages((prev) => [...prev, userMsg]);
    setInputMessage("");
    setIsGenerating(true);

    const isFreeChat = isConversationalPrompt(text, effectiveMode);

    if (!isEngineConnected && isGreetingMessage(text)) {
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      replyTimerRef.current = setTimeout(() => {
        replyTimerRef.current = null;
        if (sessionEpochRef.current !== requestEpoch) return;
        const firstName = displayName ? displayName.split(" ")[0] : "";
        const cleanLower = text.trim().toLowerCase();
        const hour = new Date().getHours();
        const greetingWord = cleanLower.includes("bom dia")
          ? "Bom dia"
          : cleanLower.includes("boa noite")
            ? "Boa noite"
            : cleanLower.includes("boa tarde")
              ? "Boa tarde"
              : hour < 12
                ? "Bom dia"
                : hour < 19
                  ? "Boa tarde"
                  : "Boa noite";

        const welcomeReply: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "concierge",
          timestamp: nowLabel(),
          content: `${greetingWord}${firstName ? `, ${firstName}` : ""}! Estou pronto para trabalhar contigo na tua presença e autoridade editorial.\n\nEscolhe como queres avançar:`,
          thoughtItems: [
            `Identidade: ${displayName || "utilizador autenticado"}.`,
            `Contexto do workspace: ${stories.length} história(s) carregada(s) no banco.`,
            "Modo demonstração local (exemplos interativos).",
          ],
          quickActions: [
            {
              label: "Criar novo post",
              actionText: "Quero criar um novo post de alto impacto para a minha rede",
              modeOverride: "ghostwriting",
              icon: "write",
            },
            {
              label: "Comentários estratégicos",
              actionText: "Quero preparar comentários estratégicos para interagir no feed",
              modeOverride: "ghostwriting",
              icon: "comment",
            },
            {
              label: "Auditar gancho",
              actionText: "Auditar a força do meu hook para founders e CTOs qualificados",
              modeOverride: "audit",
              icon: "audit",
            },
            {
              label: "Planear semana",
              actionText: "Sugerir 3 ângulos editoriais para a próxima semana com base no banco",
              modeOverride: "strategy",
              icon: "calendar",
            },
          ],
        };

        setMessages((prev) => [...prev, welcomeReply]);
        sendingRef.current = false;
        setIsGenerating(false);
      }, 350);
      return;
    }

    const attachedStory = stories.find((s) => s.id === effectiveStoryId);

    const runCannedFallback = () => {
      if (sessionEpochRef.current !== requestEpoch) return;
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      replyTimerRef.current = setTimeout(() => {
        replyTimerRef.current = null;
        if (sessionEpochRef.current !== requestEpoch) return;
        let responseContent = "";
        let draftCard: DraftArtifact | undefined;
        let strategyActions: QuickActionItem[] | undefined;
        const thoughts: string[] = [];

        if (effectiveMode === "audit") {
          thoughts.push("Modo Auditoria de Hook — exemplo local (liga a IA para análise em tempo real).");
          thoughts.push("O gate editorial completo corre quando guardares este rascunho no Calendário ou Editor.");

          responseContent =
            "Auditei a estrutura de abertura proposta. O gancho cria curiosidade inicial, mas ganha mais força ao eliminar preliminares e ir direto ao conflito de decisão.\n\nAqui está a versão reestruturada de exemplo:";

          const hook = "O erro mais comum ao escalar: confundir faturação bruta com direção estratégica.";
          const body = [
            "Quando começámos, cada pedido de cliente parecia uma validação inegável.",
            "Nem todo o dinheiro é dinheiro bom: clientes desalinhados consomem o suporte de que a equipa precisa para o produto.",
            "Com critérios rígidos de não-aceitação perdem-se leads no topo do funil, mas ganha-se foco no roadmap.",
          ];
          const cta = "Qual foi o cliente que vos ensinou a dizer 'não'?";
          const tags = ["#estrategia", "#founders", "#escala", "#saas"];
          draftCard = {
            title: "Auditoria & Refinamento de Gancho",
            format: "Gancho Editorial de Alto Dwell Time",
            viralScore: null,
            hook,
            body,
            cta,
            tags,
            rawText: [hook, ...body, cta, tags.join(" ")].join("\n\n"),
          };
        } else if (effectiveMode === "strategy") {
          thoughts.push("Modo Estratégia & Teses — proposta local baseada no teu workspace.");
          thoughts.push(`Banco de Histórias real deste workspace: ${stories.length} história(s) carregada(s).`);

          responseContent =
            `Três ângulos editoriais para explorar "${attachedStory ? attachedStory.title : text}":\n\n` +
            `1. **A Dor Operacional**: O custo invisível de adiar decisões estruturais na operação diária.\n` +
            `2. **A Lição Contrária**: Por que métricas de vaidade atrasam o crescimento real da equipa.\n` +
            `3. **O Bastidor Real**: O critério prático que aplicámos para transformar um bloqueio em resultado.\n\n` +
            `Escolhe um ângulo abaixo para eu o redigir como rascunho pronto:`;

          strategyActions = [
            {
              label: "Redigir ângulo 1: A Dor Operacional",
              actionText: `Transforma o ângulo "A Dor Operacional" (${attachedStory ? attachedStory.title : text}) num post em três atos`,
              modeOverride: "ghostwriting",
              icon: "write",
            },
            {
              label: "Redigir ângulo 2: A Lição Contrária",
              actionText: `Transforma o ângulo "A Lição Contrária" (${attachedStory ? attachedStory.title : text}) num post em três atos`,
              modeOverride: "ghostwriting",
              icon: "write",
            },
            {
              label: "Redigir ângulo 3: O Bastidor Real",
              actionText: `Transforma o ângulo "O Bastidor Real" (${attachedStory ? attachedStory.title : text}) num post em três atos`,
              modeOverride: "ghostwriting",
              icon: "write",
            },
          ];
        } else {
          thoughts.push(
            attachedStory
              ? `História anexada ao contexto: "${attachedStory.title}".`
              : "Sem história anexada — exemplo editorial local.",
          );
          if (options?.extraContext) {
            thoughts.push("Contexto incluído: texto do rascunho em pausa do workspace.");
          }
          thoughts.push(`Estrutura em três atos; o gate editorial corre ao guardar ou abrir no Compositor/${ROTULOS_ROTAS.architect}.`);

          responseContent =
            attachedStory
              ? `Aqui está um rascunho estruturado com referência à história "${attachedStory.title}" (exemplo local):`
              : "Aqui está um rascunho de exemplo, na estrutura em três atos que o Concierge usa:";

          const hook = "A maior mentira que contam aos líderes técnicos é que equipas seniores precisam de menos contexto.";
          const body = [
            "Na verdade, engenheiros seniores são os que mais sofrem quando a liderança comunica apenas o 'o quê' em vez do 'porquê'.",
            "Sem contexto profundo sobre o modelo de negócio, até o melhor desenvolvedor constrói a solução certa para o problema errado.",
            "Quando a liderança partilha as métricas do negócio com a engenharia, as propostas técnicas começam a chegar com justificação de impacto.",
          ];
          const cta = "Como partilhas os números da empresa com a tua equipa técnica?";
          const tags = ["#lideranca", "#engenharia", "#cultura", "#scaleup"];
          draftCard = {
            title: `Rascunho Editorial #${draftNumber}`,
            format: "LinkedIn Post",
            viralScore: null,
            hook,
            body,
            cta,
            tags,
            rawText: [hook, ...body, cta, tags.join(" ")].join("\n\n"),
            provenance: attachedStory
              ? {
                  source: "template_offline",
                  aiRunId: null,
                  storyBankItemId: attachedStory.id,
                }
              : undefined,
          };
        }

        const conciergeMsg: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "concierge",
          timestamp: nowLabel(),
          content: responseContent,
          thoughtItems: thoughts,
          draft: draftCard,
          quickActions: strategyActions,
        };

        setMessages((prev) => [...prev, conciergeMsg]);
        sendingRef.current = false;
        setIsGenerating(false);
      }, 1200);
    };

    if (isEngineConnected && ws && user?.accessToken) {
      const accessToken = user.accessToken;
      const targetWs = ws;
      const taskId = `concierge_chat-${Date.now()}`;
      const deliverConciergeReply = (msg: ChatMessage) => {
        if (useAppStore.getState().workspace?.id !== targetWs.id) return;
        if (sessionEpochRef.current === requestEpoch) {
          useBackgroundTasksStore.getState().markAiTaskConsumed(taskId);
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          sendingRef.current = false;
          setIsGenerating(false);
        } else {
          appendConciergeMessageToStorage(targetWs.id, msg);
        }
      };

      void useBackgroundTasksStore
        .getState()
        .runAiTask<ChatMessage | null>({
          id: taskId,
          workspaceId: targetWs.id,
          kind: "concierge_chat",
          targetPage: "concierge",
          label: "Resposta do Concierge",
          runner: async () => {
            const [kw, rules, rawEvidence] = await Promise.all([
              store.getKeywordProfile(targetWs.id),
              store.listRedactionRules(targetWs.id),
              store.listEvidence(targetWs.id).catch(() => []),
            ]);
            if (useAppStore.getState().workspace?.id !== targetWs.id) return null;

            const keywords = kw?.priorityKeywords?.length
              ? kw.priorityKeywords
              : ["liderança", "estratégia"];
            const activeRules = rules.filter((r) => r.isActive);

            const baseStoryText = (
              attachedStory
                ? `${attachedStory.title}\nContexto: ${attachedStory.context}\nFacto: ${attachedStory.fact}`
                : text
            ).slice(0, 11_000);

            const contextParts = [baseStoryText];
            if (options?.extraContext) {
              contextParts.push(`Rascunho atual:\n${options.extraContext}`);
            }
            if (recentHistory) {
              contextParts.push(`Contexto recente da conversa: ${recentHistory}`);
            }
            // NDA pré-envio no cliente: termos confidenciais não viajam em claro para o servidor
            const storyText = applyRedactionRules(contextParts.join("\n\n"), activeRules).slice(0, 11_500);

            const cleanInputTopic = applyRedactionRules(text, activeRules);
            const condensedTopic =
              !attachedStory && cleanInputTopic.length > 600
                ? `${cleanInputTopic.slice(0, 420).trimEnd()}… [texto de referência completo incluído em História]`
                : cleanInputTopic;

            let promptTopic = condensedTopic;
            if (effectiveMode === "audit") {
              promptTopic = `Audita e refina este gancho/ideia editorial para máximo impacto no LinkedIn: "${condensedTopic}"`;
            } else if (effectiveMode === "strategy") {
              promptTopic = `Propõe 3 ângulos editoriais estratégicos e estruturados para o tema: "${condensedTopic}"`;
            } else if (isFreeChat) {
              promptTopic = `[Conversa livre no Concierge — responde diretamente ao utilizador em português europeu de forma natural, clara e útil, sem forçar formato de post LinkedIn nem hashtags]: "${condensedTopic}"`;
            }

            if (rawEvidence.length === 0) {
              promptTopic +=
                " [Nota editorial: sem evidências numéricas registadas no banco; foca o desenvolvimento em reflexão e conceitos práticos, sem citar estatísticas ou números inventados]";
            }

            promptTopic = promptTopic.slice(0, 7_800);

            const bridgeRes = await generateWithAiBridge({
              accessToken,
              workspaceId: targetWs.id,
              operation: "generate_content",
              preferredModel,
              variables: {
                topic: promptTopic,
                story: storyText,
                keywords: keywords.join(", "),
                redaction:
                  activeRules.length > 0
                    ? `${activeRules.length} regra(s) NDA aplicadas no cliente`
                    : "—",
              },
            });
            if (useAppStore.getState().workspace?.id !== targetWs.id) return null;

            if (bridgeRes.status === "ok") {
              const rawText = bridgeRes.text.trim();
              const resolvedModelName = formatFriendlyModelName(
                bridgeRes.resolvedModel || bridgeRes.model || preferredModel,
              );

              if (isFreeChat) {
                const thoughts: string[] = [
                  `Modelo utilizado: ${resolvedModelName}${bridgeRes.fallbackUsed ? " (alternativa automática)" : ""}.`,
                  attachedStory
                    ? `História contextualizada: "${attachedStory.title}".`
                    : "Conversa livre calibrada para o teu perfil editorial.",
                ];

                const conciergeMsg: ChatMessage = {
                  id: `msg-${Date.now() + 1}`,
                  role: "concierge",
                  timestamp: nowLabel(),
                  content: rawText,
                  resolvedModel: resolvedModelName,
                  thoughtItems: thoughts,
                };

                void refreshWorkspaceQuota(targetWs.id);
                return conciergeMsg;
              }

              if (effectiveMode === "strategy") {
                const thoughts: string[] = [
                  `Modelo utilizado: ${resolvedModelName}${bridgeRes.fallbackUsed ? " (alternativa automática)" : ""}.`,
                  attachedStory
                    ? `História contextualizada: "${attachedStory.title}".`
                    : "Análise estratégica calibrada para a tua voz e posicionamento.",
                ];

                const conciergeMsg: ChatMessage = {
                  id: `msg-${Date.now() + 1}`,
                  role: "concierge",
                  timestamp: nowLabel(),
                  content: rawText,
                  resolvedModel: resolvedModelName,
                  thoughtItems: thoughts,
                  quickActions: buildStrategyQuickActions(rawText, attachedStory?.title ?? text),
                };

                void refreshWorkspaceQuota(targetWs.id);
                return conciergeMsg;
              }

              const paragraphs = rawText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
              const hook = paragraphs[0] ?? text;
              const body = paragraphs.slice(1, -1).length > 0 ? paragraphs.slice(1, -1) : paragraphs.slice(1);
              const lastParagraph = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1] : "";
              const isCtaOrTags = lastParagraph && (lastParagraph.includes("#") || lastParagraph.includes("?"));
              const cta = isCtaOrTags ? lastParagraph : "Qual é a tua perspetiva sobre isto?";
              const tags = rawText.match(/#[a-zA-Z0-9_\u00C0-\u00FF]+/g) || ["#lideranca", "#estrategia"];

              const provenance: DraftProvenance = {
                source: "ai_generated",
                aiRunId: bridgeRes.runId,
                keywordsUsed: keywords,
                storyBankItemId: attachedStory?.id ?? null,
              };

              const candidateItem = artifactToContentItem(
                {
                  title: effectiveMode === "audit" ? "Auditoria & Refinamento de Gancho" : `Rascunho Editorial #${draftNumber}`,
                  format: "Post para LinkedIn",
                  viralScore: 85,
                  hook,
                  body: body.length > 0 ? body : [hook],
                  cta,
                  tags,
                  rawText,
                  provenance,
                },
                targetWs.id,
              );

              const gateResult = runGate({
                content: candidateItem,
                keywordProfile: { priorityKeywords: keywords },
                redactionRules: rules.filter((r) => r.isActive),
                language: targetWs.voice.language ?? "pt-PT",
                evidence: rawEvidence.map((e) => ({
                  claim: e.claim,
                  number: e.number,
                  source: e.source,
                  date: e.date,
                })),
              });

              void refreshWorkspaceQuota(targetWs.id);

              const passedChecks = gateResult.checks.filter((c) => c.passed).length;
              const totalChecks = gateResult.checks.length;
              const calculatedScore = Math.round((passedChecks / Math.max(1, totalChecks)) * 100);

              const thoughts: string[] = [
                `Modelo utilizado: ${resolvedModelName}${bridgeRes.fallbackUsed ? " (alternativa automática)" : ""}.`,
                attachedStory
                  ? `História contextualizada: "${attachedStory.title}".`
                  : "Contextualizado a partir da tese e voz da marca.",
                `Gate editorial: ${estadoGate(gateResult.status)} (${passedChecks}/${totalChecks} critérios cumpridos).`,
              ];

              const responseContent =
                effectiveMode === "audit"
                  ? "Auditei a abertura proposta. Aqui está uma versão reestruturada para captar atenção logo nas primeiras linhas:"
                  : "Aqui está um rascunho alinhado com o teu perfil e audiência:";

              const conciergeMsg: ChatMessage = {
                id: `msg-${Date.now() + 1}`,
                role: "concierge",
                timestamp: nowLabel(),
                content: responseContent,
                resolvedModel: resolvedModelName,
                thoughtItems: thoughts,
                draft: {
                  title: effectiveMode === "audit" ? "Auditoria & Refinamento de Gancho" : `Rascunho Editorial #${draftNumber}`,
                  format: "Post para LinkedIn",
                  viralScore: calculatedScore,
                  gateStatus: gateResult.status,
                  gateChecks: gateResult.checks,
                  modelLabel: resolvedModelName,
                  hook,
                  body: body.length > 0 ? body : [hook],
                  cta,
                  tags,
                  rawText,
                  provenance,
                },
              };

              return conciergeMsg;
            }

            console.warn("[ConciergePage] falha na geração:", bridgeRes);
            let errorExplanation =
              "Não foi possível obter resposta da IA neste momento. Podes tentar novamente ou selecionar outro modelo em Avançado.";
            let errorActions: QuickActionItem[] = [
              {
                label: "Tentar novamente",
                actionText: text,
                modeOverride: effectiveMode,
                icon: "spark",
              },
            ];
            if (bridgeRes.status === "error") {
              if (bridgeRes.code === "unsupported_evidence") {
                const numbers = bridgeRes.unsupportedNumbers?.join(", ") || "métricas não verificadas";
                errorExplanation = `A proteção editorial bloqueou esta resposta porque o modelo citou números sem evidência registada (${numbers}). Regista esses números no Banco de Evidências ou gera sem métricas.`;
                if (sessionEpochRef.current === requestEpoch) toast.info(errorExplanation);
                errorActions = [
                  {
                    label: "Gerar sem números",
                    actionText: `${text}\n\n[Reescreve de forma 100% qualitativa, sem citar quaisquer números, anos de experiência, percentagens ou estatísticas.]`,
                    modeOverride: effectiveMode,
                    icon: "spark",
                  },
                  {
                    label: "Abrir Banco de Evidências",
                    actionText: "",
                    navigatePage: "settings",
                    icon: "audit",
                  },
                ];
              } else if (bridgeRes.code === "quota") {
                errorExplanation =
                  "Os créditos ou o limite de utilização de IA deste workspace estão esgotados. Consulta Planos & Subscrição ou tenta novamente mais tarde.";
                if (sessionEpochRef.current === requestEpoch) toast.error(errorExplanation);
              } else {
                const friendlyMsg = errMsg(bridgeRes.message);
                errorExplanation = `Não foi possível obter resposta da IA agora (${friendlyMsg}). Podes tentar novamente ou escolher outro modelo em Avançado.`;
                if (sessionEpochRef.current === requestEpoch) {
                  toast.error(`Não foi possível gerar agora: ${friendlyMsg}`);
                }
              }
            }
            return {
              id: `msg-${Date.now() + 1}`,
              role: "concierge",
              timestamp: nowLabel(),
              content: errorExplanation,
              quickActions: errorActions,
            } satisfies ChatMessage;
          },
        })
        .then((msg) => {
          if (msg) deliverConciergeReply(msg);
        })
        .catch((err) => {
          if (useAppStore.getState().workspace?.id !== targetWs.id) return;
          console.warn("[ConciergePage] erro ao chamar ai-gateway:", err);
          const friendly = errMsg(err);
          if (sessionEpochRef.current === requestEpoch) {
            toast.error(`Não foi possível falar com a IA: ${friendly}`);
          }
          deliverConciergeReply({
            id: `msg-${Date.now() + 1}`,
            role: "concierge",
            timestamp: nowLabel(),
            content: `Ocorreu uma falha na ligação ao assistente editorial (${friendly}). Tenta novamente ou escolhe outro modelo em Avançado.`,
            quickActions: [
              {
                label: "Tentar novamente",
                actionText: text,
                modeOverride: effectiveMode,
                icon: "spark",
              },
            ],
          });
        });
      return;
    }

    runCannedFallback();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const executeResetSession = () => {
    sessionEpochRef.current += 1;
    sendingRef.current = false;
    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setMessages([]);
    if (storageKey) {
      try {
        localStorage.removeItem(storageKey);
      } catch (e) {
        console.warn("[ConciergePage] falha ao limpar o chat guardado:", e);
      }
    }
    setResetConfirmOpen(false);
    setIsGenerating(false);
  };

  const handleRequestResetSession = () => {
    if (messages.length > 0) {
      setResetConfirmOpen(true);
      return;
    }
    executeResetSession();
  };

  const handleApprovePackage = async () => {
    if (!ws || !pkg || approvingRef.current || selectedApprovedDrafts.length === 0) return;
    approvingRef.current = true;
    setApproving(true);
    try {
      const opId = `concierge_pkg_${ws.id}_${pkg.metadata.generatedAt}`;
      await store.deductCredits(
        ws.id,
        selectedApprovedDrafts.length,
        `concierge_package (${selectedApprovedDrafts.length} rascunhos aprovados)`,
        user?.id,
        opId,
      );

      const contentIdByStory = new Map<string, string>();
      const scheduledByStory = new Map<string, string>();
      const usedStoryIds: string[] = [];

      for (const d of selectedApprovedDrafts) {
        const saved = await store.saveDraft({
          item: d.item,
          gateResult: d.gateResult,
          correctionIterations: d.correctionIterations,
        });
        await store.updateContentStatus(saved.item.id, "approved");
        if (d.item.storyBankItemId) {
          contentIdByStory.set(d.item.storyBankItemId, saved.item.id);
          usedStoryIds.push(d.item.storyBankItemId);
        }
      }

      let linked = 0;
      let targetsCreated = 0;
      let targetFailures = 0;
      let missingLinkedInConnection = false;
      const slotsToSchedule =
        packageScheduledSlots.length === pkg.calendar.length
          ? packageScheduledSlots
          : pkg.calendar.map((entry, idx) => ({
              entry,
              slot: computeScheduledSlot(new Date(), idx + 1),
            }));

      for (const { entry, slot } of slotsToSchedule) {
        // Se o tema pertence a uma história de um rascunho explicitamente desmarcado, não agenda
        const belongsToExcludedStory = Boolean(entry.storyId) && !contentIdByStory.has(entry.storyId!);
        if (belongsToExcludedStory) continue;

        const contentItemId = entry.storyId ? contentIdByStory.get(entry.storyId) ?? null : null;
        let canScheduleEntry = false;

        if (contentItemId) {
          try {
            const res = await createPublishTargetsForDraft(ws.id, {
              contentItemId,
              calendarEntryId: entry.id,
              platforms: ["linkedin"],
              scheduledFor: slot.scheduledFor,
              gatePassed: true,
            });
            targetsCreated += res.created;
            if (res.mode === "cloud" && res.created === 0 && res.missingPlatforms.length > 0) {
              missingLinkedInConnection = true;
            } else {
              canScheduleEntry = true;
              linked += 1;
              scheduledByStory.set(entry.storyId!, slot.scheduledFor);
            }
          } catch (targetErr) {
            targetFailures += 1;
            console.warn("[ConciergePage] falha ao criar PublishTarget do lote:", targetErr);
          }
        }

        await store.upsertCalendarEntry({
          id: entry.id,
          workspaceId: ws.id,
          scheduledFor: slot.scheduledFor,
          weekKey: slot.weekKey,
          topic: entry.topic,
          status: canScheduleEntry ? "scheduled" : "draft",
          contentItemId,
          publishedAt: null,
          publishError:
            contentItemId && !canScheduleEntry
              ? "Sem alvo de publicação criado — verifica a ligação LinkedIn."
              : null,
        });
      }

      // Garante fila também para rascunhos selecionados que não tinham tema correspondente no top-3 do calendário
      for (const d of selectedApprovedDrafts) {
        if (!d.item.storyBankItemId) continue;
        if (scheduledByStory.has(d.item.storyBankItemId)) continue;
        const contentItemId = contentIdByStory.get(d.item.storyBankItemId);
        if (!contentItemId) continue;
        try {
          const res = await createPublishTargetsForDraft(ws.id, {
            contentItemId,
            platforms: ["linkedin"],
            gatePassed: true,
          });
          targetsCreated += res.created;
          if (res.mode === "cloud" && res.created === 0 && res.missingPlatforms.length > 0) {
            missingLinkedInConnection = true;
          }
        } catch (targetErr) {
          targetFailures += 1;
          console.warn("[ConciergePage] falha ao criar PublishTarget pendente do lote:", targetErr);
        }
      }

      try {
        for (const storyId of usedStoryIds) {
          await store.registerStoryUse(storyId);
        }
        setStories(await store.listStories(ws.id));
      } catch {
        toast.error(
          "Pacote aprovado, mas não foi possível registar o uso das histórias. Confere o Banco de Histórias.",
        );
      }

      setPkgApproval({
        draftsSaved: selectedApprovedDrafts.length,
        calendarLinked: linked,
        targetsCreated,
      });
      if (targetFailures > 0 || missingLinkedInConnection) {
        toast.warning(
          `Rascunhos guardados (${selectedApprovedDrafts.length}), mas não foi possível colocar todos na fila automática de publicação (${targetsCreated} alvo(s) criado(s)). Confere a ligação LinkedIn nas Definições.`,
        );
      } else {
        toast.success(
          `Pacote aprovado: ${selectedApprovedDrafts.length} rascunhos guardados e ${linked} tema(s) agendados no Calendário.`,
        );
      }
    } catch (e) {
      toast.error(`Falha ao aprovar o pacote: ${errMsg(e)}`);
    } finally {
      approvingRef.current = false;
      setApproving(false);
    }
  };

  const selectedStoryObj = useMemo(
    () => stories.find((s) => s.id === selectedStoryId) ?? null,
    [stories, selectedStoryId],
  );
  const filteredStories = useMemo(() => {
    const q = storySearch.trim().toLowerCase();
    if (!q) return stories;
    return stories.filter((s) => {
      const catLabel = getStoryCategoryMeta(s.categories?.[0]).label.toLowerCase();
      return (
        s.title.toLowerCase().includes(q) ||
        s.context.toLowerCase().includes(q) ||
        s.fact.toLowerCase().includes(q) ||
        (s.categories ?? []).some((c) => c.toLowerCase().includes(q)) ||
        catLabel.includes(q)
      );
    });
  }, [stories, storySearch]);
  const selectStories = useMemo(() => {
    if (!selectedStoryObj || filteredStories.some((s) => s.id === selectedStoryObj.id)) {
      return filteredStories;
    }
    return [selectedStoryObj, ...filteredStories];
  }, [filteredStories, selectedStoryObj]);
  const hasCachedPackage = Boolean(pkg && pkgWorkspaceId === ws?.id);

  const handleHeaderTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: "chat" | "package",
  ) => {
    let next: "chat" | "package" | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      next = current === "chat" ? "package" : "chat";
    } else if (e.key === "Home") {
      next = "chat";
    } else if (e.key === "End") {
      next = "package";
    }
    if (!next) return;
    e.preventDefault();
    setActiveTab(next);
    if (next === "chat") {
      chatTabRef.current?.focus();
    } else {
      packageTabRef.current?.focus();
    }
  };
  const selectedModelMeta = useMemo(
    () => CONCIERGE_FREE_MODELS.find((m) => m.id === preferredModel) ?? CONCIERGE_FREE_MODELS[0],
    [preferredModel],
  );

  const handleToggleGateChecks = (cardDraft: DraftArtifact, cardId: string) => {
    setOpenMenuCardId(null);
    if (expandedGateCardId === cardId) {
      setExpandedGateCardId(null);
      return;
    }
    setExpandedGateCardId(cardId);
    if (!cardDraft.gateChecks && !dynamicGateChecks[cardId] && ws) {
      void buildDraftWithGate(cardDraft)
        .then(({ gateResult }) => {
          setDynamicGateChecks((prev) => ({ ...prev, [cardId]: gateResult.checks }));
        })
        .catch(() => {
          // Mantém secção silenciosa se falhar leitura
        });
    }
  };

  const draftCards = (msg: ChatMessage) => {
    const cards = [
      ...(msg.draft ? [[msg.id, msg.draft] as const] : []),
      ...(msg.drafts ?? []).map((d, i) => [`${msg.id}-${i + 1}`, d] as const),
    ];
    return cards.map(([cardId, cardDraft]) => {
      const wordsCount = cardDraft.rawText.trim().split(/\s+/).filter(Boolean).length;
      const modelLabel = cardDraft.modelLabel || msg.resolvedModel;
      const gateChecks = cardDraft.gateChecks ?? dynamicGateChecks[cardId];
      const isMenuOpen = openMenuCardId === cardId;
      const isGateExpanded = expandedGateCardId === cardId;

      return (
        <div
          key={cardId}
          className="rounded-2xl border border-outline-variant bg-surface-container shadow-sm"
        >
          <div className="rounded-t-2xl px-5 py-3.5 border-b border-outline-variant/60 bg-surface-container flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
              <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold">
                {cardDraft.title}
              </span>
              <span className="text-on-surface-variant text-xs font-sans">· {cardDraft.format}</span>
              {modelLabel && (
                <span className="text-on-surface-variant text-xs font-sans">· {modelLabel}</span>
              )}
            </div>
            <div className="flex items-center gap-2.5 text-xs font-mono text-on-surface-variant">
              <span>{wordsCount} palavras</span>
              {cardDraft.viralScore !== null && (
                <span className="text-on-surface-variant font-medium">
                  {cardDraft.viralScore}% editorial
                </span>
              )}
              {cardDraft.gateStatus && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-sans font-medium ${
                    cardDraft.gateStatus === "approved"
                      ? "bg-success/15 text-success border-success/30"
                      : "bg-warning/15 text-on-surface border-warning/40"
                  }`}
                >
                  Gate editorial: {estadoGate(cardDraft.gateStatus)}
                </span>
              )}
            </div>
          </div>

          <div className="px-5 py-5">
            <div className="font-serif text-base leading-relaxed text-on-surface space-y-3.5 select-text border-l-2 border-primary/35 pl-4">
              <p className="font-semibold text-on-surface text-lg leading-snug">
                {renderFormattedText(cardDraft.hook)}
              </p>
              {cardDraft.body.map((paragraph, pIdx) => (
                <p key={pIdx}>{renderFormattedText(paragraph)}</p>
              ))}
              <p className="text-primary font-medium">{renderFormattedText(cardDraft.cta)}</p>

              <div className="pt-1 text-xs font-mono text-on-surface-variant tracking-wider flex flex-wrap gap-2">
                {cardDraft.tags.map((tag) => (
                  <span key={tag} className="text-on-surface-variant">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {isGateExpanded && (
            <div className="mx-5 mb-4 p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/60 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-on-surface font-sans">
                  Critérios do Gate editorial
                </span>
                <button
                  type="button"
                  onClick={() => setExpandedGateCardId(null)}
                  className="text-on-surface-variant hover:text-on-surface font-sans cursor-pointer"
                >
                  Fechar
                </button>
              </div>
              {gateChecks ? (
                <ul className="space-y-1.5">
                  {gateChecks.map((chk) => (
                    <li key={chk.key} className="flex items-start gap-2 text-on-surface-variant font-sans">
                      {chk.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
                      )}
                      <span>
                        <strong className="font-medium text-on-surface">{rotuloGate(chk.key)}:</strong>{" "}
                        {chk.message}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-on-surface-variant font-sans">A avaliar critérios editoriais…</p>
              )}
            </div>
          )}

          <div className="rounded-b-2xl px-5 py-3 bg-surface-container-low/70 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenInRoute(cardDraft, "composer")}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-sans font-semibold text-xs hover:bg-primary-active transition-colors cursor-pointer"
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>Abrir no Compositor</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyDraft(cardDraft.rawText, cardId)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:border-outline hover:bg-surface-container-high transition-colors font-sans text-xs font-medium cursor-pointer"
                title="Copiar texto completo"
                aria-label="Copiar texto completo do rascunho"
              >
                {copiedId === cardId ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-success" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            <div className="relative" data-card-menu-root={cardId}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                onClick={() => setOpenMenuCardId((prev) => (prev === cardId ? null : cardId))}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors font-sans text-xs font-medium cursor-pointer"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                <span>Mais ações</span>
              </button>

              {isMenuOpen && (
                <div
                  role="menu"
                  aria-label="Mais ações do rascunho"
                  className="absolute right-0 bottom-full mb-2 w-60 rounded-xl border border-outline-variant bg-surface-container shadow-lg py-1.5 z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={scheduledId === cardId}
                    onClick={() => {
                      setOpenMenuCardId(null);
                      void handleInsertInCalendar(cardDraft, cardId);
                    }}
                    className="w-full min-h-[36px] px-3.5 py-2 text-left text-xs font-sans text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {scheduledId === cardId ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success shrink-0" />
                        <span>Agendado no Calendário!</span>
                      </>
                    ) : (
                      <>
                        <CalendarPlus className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span>Inserir no Calendário Editorial</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuCardId(null);
                      void handleHookVariations(cardDraft);
                    }}
                    className="w-full min-h-[36px] px-3.5 py-2 text-left text-xs font-sans text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Variação de Hook</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleToggleGateChecks(cardDraft, cardId)}
                    className="w-full min-h-[36px] px-3.5 py-2 text-left text-xs font-sans text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>{isGateExpanded ? "Ocultar critérios do Gate" : "Ver critérios do Gate"}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuCardId(null);
                      void handleOpenInRoute(cardDraft, "architect");
                    }}
                    className="w-full min-h-[36px] px-3.5 py-2 text-left text-xs font-sans text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5 shrink-0" />
                    <span>Abrir no {ROTULOS_ROTAS.architect}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuCardId(null);
                      setCrmTraceModal({ draftHook: cardDraft.hook, draftTitle: cardDraft.title });
                    }}
                    className="w-full min-h-[36px] px-3.5 py-2 text-left text-xs font-sans text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    <span>Registar no CRM</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    });
  };

  return (
    <div className="flex flex-col gap-5 min-h-[calc(100dvh-7rem)] lg:min-h-[calc(100dvh-3.5rem)] bg-surface text-on-surface">
      {/* Cabeçalho minimalista alinhado à largura editorial */}
      <header
        className={`${
          activeTab === "chat" ? "max-w-[740px]" : "max-w-5xl"
        } w-full mx-auto flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-outline-variant/60`}
      >
        <div className="min-w-0">
          <h1 className="font-serif text-2xl font-bold text-on-surface tracking-tight">
            Editorial Concierge
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-on-surface-variant font-sans">
            O teu estrategista e ghostwriter executivo
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <HelpLink moduleId="concierge" />
          <div
            role="tablist"
            aria-label="Vistas do Modo Concierge"
            className="inline-flex items-center rounded-xl border border-outline-variant bg-surface-container-low p-1 gap-1"
          >
            <button
              ref={chatTabRef}
              id="concierge-tab-chat"
              type="button"
              role="tab"
              aria-selected={activeTab === "chat"}
              aria-controls="concierge-panel-chat"
              tabIndex={activeTab === "chat" ? 0 : -1}
              onClick={() => setActiveTab("chat")}
              onKeyDown={(e) => handleHeaderTabKeyDown(e, "chat")}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-sans font-medium transition-colors cursor-pointer ${
                activeTab === "chat"
                  ? "bg-surface text-on-surface border border-outline-variant/80"
                  : "text-on-surface-variant hover:text-on-surface border border-transparent"
              }`}
            >
              Conversa
            </button>
            <button
              ref={packageTabRef}
              id="concierge-tab-package"
              type="button"
              role="tab"
              aria-selected={activeTab === "package"}
              aria-controls="concierge-panel-package"
              tabIndex={activeTab === "package" ? 0 : -1}
              onClick={() => setActiveTab("package")}
              onKeyDown={(e) => handleHeaderTabKeyDown(e, "package")}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-sans font-medium transition-colors cursor-pointer ${
                activeTab === "package"
                  ? "bg-surface text-on-surface border border-outline-variant/80"
                  : "text-on-surface-variant hover:text-on-surface border border-transparent"
              }`}
            >
              <span>Pacote Semanal</span>
              {hasCachedPackage && (
                <span
                  data-testid="concierge-package-cached-badge"
                  title="Pacote semanal pronto em cache"
                  className="font-mono text-xs tabular-nums px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant"
                >
                  {pkg?.drafts.length ?? 0}
                </span>
              )}
            </button>
          </div>

          {activeTab === "chat" && (
            <>
              <button
                type="button"
                aria-expanded={advancedOpen}
                aria-controls="concierge-advanced-panel"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  advancedOpen
                    ? "bg-surface-container-high border-primary/50 text-on-surface"
                    : "bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                <span>Avançado</span>
              </button>

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleRequestResetSession}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors text-xs font-medium cursor-pointer"
                  title="Limpar conversa e iniciar nova sessão"
                  aria-label="Limpar conversa e iniciar nova sessão"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Nova conversa</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {activeTab === "chat" ? (
        <div
          id="concierge-panel-chat"
          role="tabpanel"
          aria-labelledby="concierge-tab-chat"
          className="flex-1 flex flex-col justify-between gap-5 max-w-[740px] w-full mx-auto"
        >
          {advancedOpen && (
            <section
              id="concierge-advanced-panel"
              aria-label="Configurações avançadas do Concierge"
              className="rounded-2xl border border-outline-variant bg-surface-container p-5 shadow-sm space-y-5"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline-variant/60">
                <div>
                  <h2 className="text-sm font-semibold text-on-surface font-sans">
                    Configurações editoriais
                  </h2>
                  <p className="text-xs text-on-surface-variant font-sans">
                    Ajusta o modo de escrita, modelo de IA, história de contexto ou geração semanal.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar painel avançado"
                  onClick={() => setAdvancedOpen(false)}
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 1. Modo de escrita */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-on-surface font-sans">Modo de escrita</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={mode === "ghostwriting"}
                    onClick={() => setMode("ghostwriting")}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      mode === "ghostwriting"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                    }`}
                  >
                    <span>Ghostwriting</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "strategy"}
                    onClick={() => setMode("strategy")}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      mode === "strategy"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                    }`}
                  >
                    <span>Estratégia &amp; Teses</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "audit"}
                    onClick={() => setMode("audit")}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      mode === "audit"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                    }`}
                  >
                    <span>Auditoria de Hook</span>
                  </button>
                </div>
              </div>

              {/* 2. Modelo de IA (OpenRouter gratuito) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="concierge-model-select" className="text-xs font-medium text-on-surface font-sans">
                    Modelo de IA
                  </label>
                  {!isEngineConnected && (
                    <span className="text-xs text-on-surface-variant font-sans">
                      Disponível com ligação à IA ativa
                    </span>
                  )}
                </div>
                <select
                  id="concierge-model-select"
                  aria-label="Modelo de IA"
                  value={preferredModel}
                  onChange={(e) => setPreferredModel(e.target.value)}
                  disabled={!isEngineConnected}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs font-sans focus:border-primary disabled:opacity-60 cursor-pointer"
                >
                  <optgroup label="Motor Editorial · Rápido" className="bg-surface-container text-on-surface">
                    {TOKENHARBOR_FREE_MODELS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-surface-container text-on-surface">
                        {opt.label} · {opt.tag} ({opt.contextLabel})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Motor Editorial · Alternativo" className="bg-surface-container text-on-surface">
                    {OPENROUTER_FREE_MODELS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-surface-container text-on-surface">
                        {opt.label} · {opt.tag} ({opt.contextLabel})
                      </option>
                    ))}
                  </optgroup>
                </select>
                {selectedModelMeta && (
                  <p className="text-xs text-on-surface-variant font-sans">{selectedModelMeta.description}</p>
                )}
              </div>

              {/* 3. Banco de Histórias */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="concierge-story-select" className="text-xs font-medium text-on-surface font-sans flex items-center gap-1.5">
                    <Library className="h-3.5 w-3.5 text-primary" />
                    <span>História do Banco em contexto</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setPage("stories")}
                    className="text-xs text-primary hover:underline font-sans cursor-pointer"
                  >
                    Ver todas ({stories.length}) →
                  </button>
                </div>

                {stories.length > 0 && (
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-on-surface-variant pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={storySearch}
                      onChange={(e) => setStorySearch(e.target.value)}
                      aria-label="Filtrar histórias do banco"
                      placeholder="Filtrar histórias por título ou tema..."
                      className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs font-sans placeholder:text-on-surface-variant/80 focus:border-primary transition-colors"
                    />
                  </div>
                )}

                <select
                  id="concierge-story-select"
                  aria-label="História anexada ao contexto"
                  value={selectedStoryId}
                  onChange={(e) => setSelectedStoryId(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs font-sans focus:border-primary cursor-pointer"
                >
                  <option value="" className="bg-surface-container text-on-surface">
                    Sem história anexada...
                  </option>
                  {selectStories.map((s) => (
                    <option key={s.id} value={s.id} className="bg-surface-container text-on-surface">
                      {formatStoryOptionLabel(s.title)}
                    </option>
                  ))}
                </select>

                {stories.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-low px-3.5 py-2.5 text-xs">
                    <span className="text-on-surface-variant font-sans">
                      Ainda não tens histórias registadas neste workspace.
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage("stories")}
                      className="text-primary font-medium hover:underline shrink-0 cursor-pointer"
                    >
                      Adicionar histórias ao banco
                    </button>
                  </div>
                ) : filteredStories.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-low px-3.5 py-2.5 text-xs">
                    <span className="text-on-surface-variant font-sans">
                      Nenhuma história corresponde ao filtro &ldquo;{storySearch.trim()}&rdquo;.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStorySearch("")}
                      className="text-primary font-medium hover:underline shrink-0 cursor-pointer"
                    >
                      Limpar filtro
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredStories.slice(0, storySearch.trim() ? 8 : 4).map((story) => {
                      const catMeta = getStoryCategoryMeta(story.categories?.[0]);
                      return (
                        <button
                          key={story.id}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => {
                            setSelectedStoryId(story.id);
                            setMode("ghostwriting");
                            setAdvancedOpen(false);
                            handleSendMessage(
                              `Destilar a história "${story.title}" num post executivo de alto impacto`,
                              { modeOverride: "ghostwriting", storyIdOverride: story.id },
                            );
                          }}
                          className="w-full min-h-[36px] text-left p-3 rounded-xl bg-surface-container-low border border-outline-variant hover:border-primary cursor-pointer transition-colors group min-w-0 disabled:opacity-50"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`text-xs font-mono font-medium uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap ${catMeta.badgeClass}`}
                            >
                              {catMeta.label}
                            </span>
                            <span className="text-xs text-on-surface-variant group-hover:text-primary inline-flex items-center gap-0.5 font-medium whitespace-nowrap">
                              Destilar <ArrowRight className="h-3 w-3" />
                            </span>
                          </div>
                          <p className="text-xs text-on-surface font-normal leading-snug line-clamp-2">
                            {story.title}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4. Produção em lote */}
              <div className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-on-surface-variant font-sans">
                  Precisas de preparar vários posts de uma vez?
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAdvancedOpen(false);
                    setActiveTab("package");
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-medium text-on-surface transition-colors cursor-pointer"
                >
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  <span>Gerar semana em bloco</span>
                </button>
              </div>
            </section>
          )}

          <div className="flex-1 flex flex-col gap-5">
            {!isEngineConnected && (
              <div
                role="status"
                className="inline-flex items-center gap-2 self-start rounded-lg border border-outline-variant/60 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface-variant font-sans"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-on-surface-variant/70 shrink-0" aria-hidden="true" />
                <span>
                  Modo demonstração · respostas de exemplo (liga a tua conta para IA em tempo real).
                </span>
              </div>
            )}

            {messages.length === 0 && !isGenerating ? (
              <div className="my-auto py-8 flex flex-col items-center text-center gap-5">
                <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary">
                  <Sparkles className="h-5 w-5 fill-primary text-primary" />
                </div>

                <div className="space-y-2 max-w-lg">
                  <h2 className="font-serif text-2xl sm:text-3xl text-on-surface font-normal leading-tight">
                    Olá{displayName ? `, ${displayName}` : ""}. O que vamos escrever hoje?
                  </h2>
                  <p className="text-sm text-on-surface-variant font-sans leading-relaxed">
                    Conversa naturalmente sobre uma ideia ou história — ou começa por uma sugestão abaixo.
                  </p>
                </div>

                {pausedDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("ghostwriting");
                      handleSendMessage(
                        `Ajuda-me a continuar e aperfeiçoar o meu rascunho em pausa: "${pausedDraft.topic || pausedDraft.structure?.hook || "Rascunho recente"}"`,
                        {
                          modeOverride: "ghostwriting",
                          extraContext: pausedDraft.body.slice(0, 2500),
                        },
                      );
                    }}
                    className="min-h-[36px] inline-flex items-center gap-2 max-w-full px-4 py-1.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:border-primary transition-colors cursor-pointer group text-left"
                  >
                    <Bookmark className="h-4 w-4 text-primary shrink-0" />
                    <span className="text-xs text-on-surface-variant font-sans shrink-0">
                      Continuar rascunho em pausa:
                    </span>
                    <span className="text-xs text-on-surface font-medium group-hover:text-primary transition-colors italic truncate max-w-[200px] sm:max-w-xs">
                      &quot;
                      {pausedDraft.topic ||
                        pausedDraft.structure?.hook ||
                        pausedDraft.body.slice(0, 50) ||
                        "Rascunho recente"}
                      &quot;
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-on-surface-variant shrink-0" />
                  </button>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("strategy");
                      handleSendMessage(
                        "Explorar 3 ângulos editoriais para esta semana com base nas tuas experiências recentes",
                        { modeOverride: "strategy" },
                      );
                    }}
                    className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-surface-container border border-outline-variant hover:border-primary hover:bg-surface-container-high text-xs font-sans font-medium text-on-surface transition-colors cursor-pointer"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-secondary shrink-0" />
                    <span>Ideação · Explorar 3 ângulos</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const targetMode = mode === "audit" ? "audit" : "ghostwriting";
                      setMode(targetMode);
                      handleSendMessage(
                        "Reescrever um rascunho com tom assertivo, provocador e sem lugares-comuns",
                        { modeOverride: targetMode },
                      );
                    }}
                    className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-surface-container border border-outline-variant hover:border-primary hover:bg-surface-container-high text-xs font-sans font-medium text-on-surface transition-colors cursor-pointer"
                  >
                    <PenTool className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Refinamento · Aperfeiçoar rascunho</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode("audit");
                      handleSendMessage(
                        "Avaliar o gancho de abertura para captar a atenção de founders e C-levels",
                        { modeOverride: "audit" },
                      );
                    }}
                    className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-surface-container border border-outline-variant hover:border-primary hover:bg-surface-container-high text-xs font-sans font-medium text-on-surface transition-colors cursor-pointer"
                  >
                    <BarChart3 className="h-3.5 w-3.5 text-secondary shrink-0" />
                    <span>Auditoria · Avaliar o gancho de abertura</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {messages.map((msg) => {
                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="flex justify-end gap-3 max-w-2xl ml-auto">
                        <div className="flex flex-col items-end">
                          <div className="bg-surface-container-high border border-outline-variant text-on-surface px-4 py-3 rounded-2xl rounded-tr-sm shadow-sm">
                            <p className="font-sans text-sm md:text-[15px] leading-relaxed">{msg.content}</p>
                          </div>
                          <span className="font-mono text-on-surface-variant text-xs mt-1.5 mr-1">
                            {msg.timestamp}
                          </span>
                        </div>
                        <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0 text-xs font-semibold text-primary">
                          {userInitials}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="flex gap-3.5 items-start">
                      <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0 mt-1">
                        <Sparkles className="h-4 w-4 fill-primary text-primary" />
                      </div>

                      <div className="flex-1 space-y-4 min-w-0">
                        <div className="font-sans text-sm md:text-[15px] text-on-surface space-y-3 leading-relaxed whitespace-pre-line">
                          {renderFormattedText(msg.content)}
                        </div>

                        {msg.thoughtItems && msg.thoughtItems.length > 0 && (
                          <details className="group bg-surface-container-lowest rounded-xl border border-outline-variant/60 overflow-hidden">
                            <summary className="min-h-[36px] flex items-center justify-between px-3.5 py-2 cursor-pointer text-xs font-sans text-on-surface-variant select-none hover:text-on-surface hover:bg-surface-container/50 transition-colors">
                              <div className="flex items-center gap-2">
                                <Brain className="h-3.5 w-3.5 text-primary" />
                                <span className="font-medium">Ver contexto usado</span>
                              </div>
                              <ChevronDown className="h-4 w-4 text-on-surface-variant transition-transform group-open:rotate-180" />
                            </summary>
                            <div className="px-3.5 pb-3 pt-2 text-xs text-on-surface-variant font-sans border-t border-outline-variant/40 space-y-1.5 bg-surface">
                              {msg.thoughtItems.map((item, idx) => (
                                <div key={idx} className="flex items-start gap-2">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                                  <span>{item}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        {msg.quickActions && msg.quickActions.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {msg.quickActions.map((qa, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => {
                                  if (qa.navigatePage) {
                                    setPage(qa.navigatePage);
                                    return;
                                  }
                                  if (qa.modeOverride) setMode(qa.modeOverride);
                                  handleSendMessage(qa.actionText, { modeOverride: qa.modeOverride });
                                }}
                                className="min-h-[36px] text-xs px-3.5 py-2 rounded-xl bg-surface-container border border-outline-variant hover:border-primary hover:bg-surface-container-high text-on-surface hover:text-primary transition-all font-medium inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                              >
                                {renderQuickActionIcon(qa.icon)}
                                <span>{qa.label}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="space-y-4">{draftCards(msg)}</div>
                      </div>
                    </div>
                  );
                })}

                {isGenerating && (
                  <div
                    role="status"
                    aria-live="polite"
                    aria-label="A pensar na resposta"
                    className="flex gap-3.5 items-start"
                  >
                    <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                      <Loader2 className="h-4 w-4 text-primary animate-spin" />
                    </div>
                    <div className="flex-1 space-y-2 pt-0.5">
                      <div className="flex items-center gap-2 text-xs font-medium text-on-surface font-sans">
                        <span>
                          {isEngineConnected
                            ? `A pensar com ${formatFriendlyModelName(preferredModel)}…`
                            : "A preparar resposta de exemplo…"}
                        </span>
                      </div>
                      <p className="text-xs text-on-surface-variant font-sans">
                        A analisar o teu contexto editorial…
                      </p>
                      <div className="space-y-1.5 pt-1" aria-hidden="true">
                        <div className="h-3 w-1/3 bg-surface-container-high rounded" />
                        <div className="h-3 w-2/3 bg-surface-container rounded" />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={chatBottomRef} />
              </div>
            )}
          </div>

          {/* Composer fixo e limpo */}
          <div className="sticky bottom-0 z-20 bg-surface pt-3 pb-1 border-t border-outline-variant/60">
            <div className="bg-surface-container border border-outline-variant rounded-md p-3.5 focus-within:border-primary transition-colors">
              {(mode !== "ghostwriting" || selectedStoryObj) && (
                <div className="flex flex-wrap items-center gap-2 pb-2.5 mb-2 border-b border-outline-variant/50 text-xs">
                  {mode !== "ghostwriting" && (
                    <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-primary font-medium">
                      <span>{mode === "strategy" ? "Modo: Estratégia & Teses" : "Modo: Auditoria de Hook"}</span>
                      <button
                        type="button"
                        aria-label="Repor modo predefinido"
                        onClick={() => setMode("ghostwriting")}
                        className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:text-on-surface cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}

                  {selectedStoryObj && (
                    <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-surface-container-high border border-outline-variant text-on-surface max-w-full">
                      <span className="truncate max-w-[260px]">
                        História: {selectedStoryObj.title}
                      </span>
                      <button
                        type="button"
                        aria-label="Remover história do contexto"
                        onClick={() => setSelectedStoryId("")}
                        className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
              )}

              <div className="relative">
                <textarea
                  id="concierge-composer"
                  aria-label="Mensagem para o Concierge"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="w-full bg-transparent border-0 resize-none text-on-surface placeholder:text-on-surface-variant/80 focus:ring-0 text-sm font-sans p-1 pr-14 leading-relaxed max-h-36"
                  placeholder="Escreve uma ideia, uma conversa recente ou cola um rascunho..."
                  rows={2}
                />

                <button
                  type="button"
                  aria-label="Enviar mensagem"
                  onClick={() => handleSendMessage()}
                  disabled={!inputMessage.trim() || isGenerating}
                  className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-primary hover:bg-primary-active disabled:opacity-40 disabled:hover:bg-primary text-primary-foreground flex items-center justify-center transition-all shadow-sm active:scale-95 group cursor-pointer"
                >
                  {isGenerating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4 group-hover:-translate-y-0.5 transition-transform" />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between pt-2 mt-1 border-t border-outline-variant/40 text-xs text-on-surface-variant">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    aria-label="Alterar modelo de IA"
                    onClick={() => setAdvancedOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer font-sans"
                  >
                    <Cpu className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>{formatFriendlyModelName(preferredModel)}</span>
                  </button>
                  <span className="hidden sm:inline-flex items-center gap-1 text-on-surface-variant">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Calibrado com a tua voz editorial</span>
                  </span>
                </div>
                <span className="text-xs font-normal hidden sm:inline">
                  Shift + Enter · nova linha
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          id="concierge-panel-package"
          role="tabpanel"
          aria-labelledby="concierge-tab-package"
          className="flex-1 max-w-5xl w-full mx-auto"
        >
          <ConciergePackageView
            weekKey={weekKey}
            pkg={pkg}
            pkgLoading={pkgLoading}
            pkgStep={pkgStep}
            pkgErrorReason={pkgErrorReason}
            approving={approving}
            pkgApproval={pkgApproval}
            packageScheduledSlots={packageScheduledSlots}
            selectedDraftIds={selectedPackageDraftIds}
            onToggleDraftSelection={(draftId) =>
              setSelectedPackageDraftIds((prev) => ({
                ...prev,
                [draftId]: !prev[draftId],
              }))
            }
            onRequestApprove={() => setApproveConfirmOpen(true)}
            onRegenerate={() => void generatePackage()}
            onOpenDraftInComposer={(draftPkg) => handleOpenPackageDraft(draftPkg, "composer")}
            onOpenDraftInArchitect={(draftPkg) => handleOpenPackageDraft(draftPkg, "architect")}
            onNavigate={(dest: Page) => setPage(dest)}
            onBackToChat={() => setActiveTab("chat")}
          />
        </div>
      )}

      {/* Confirmação explícita (RF-05) antes de aprovar/agendar o lote */}
      {pkg && (
        <ConfirmDialog
          open={approveConfirmOpen}
          title="Confirmar aprovação e agendamento do lote?"
          description={
            `Workspace: ${ws?.name ?? "Ativo"}. Vais aprovar ${selectedApprovedCount} rascunho(s) validado(s) pelo Gate e agendar os temas correspondentes no Calendário Editorial` +
            (packageScheduledSlots.length > 0
              ? ` (de ${formatDate(packageScheduledSlots[0]!.slot.scheduledFor)} a ${formatDate(packageScheduledSlots[packageScheduledSlots.length - 1]!.slot.scheduledFor)} às 09:30)`
              : "") +
            `. Custo total: ${selectedApprovedCount} crédito(s).`
          }
          variant="warning"
          confirmLabel="Confirmar e agendar lote"
          cancelLabel="Rever"
          onConfirm={() => {
            setApproveConfirmOpen(false);
            void handleApprovePackage();
          }}
          onCancel={() => setApproveConfirmOpen(false)}
        />
      )}

      {/* Confirmação antes de apagar conversa atual */}
      <ConfirmDialog
        open={resetConfirmOpen}
        title="Limpar conversa atual?"
        description="As mensagens e rascunhos desta conversa no Concierge serão removidos da sessão atual. Rascunhos já guardados no Calendário ou Fila mantêm-se intactos."
        variant="warning"
        confirmLabel="Limpar conversa"
        cancelLabel="Manter conversa"
        onConfirm={executeResetSession}
        onCancel={() => setResetConfirmOpen(false)}
      />

      {/* Rastro Automático — Modal de registo no CRM */}
      {crmTraceModal && ws && (
        <CrmTraceModal
          draftHook={crmTraceModal.draftHook}
          draftTitle={crmTraceModal.draftTitle}
          workspaceId={ws.id}
          onClose={() => setCrmTraceModal(null)}
          onSaved={(type) => {
            setCrmTraceModal(null);
            toast.success(
              type === "lead"
                ? "Lead registado no pipeline! Acede à Rede Executiva para acompanhar."
                : "Contacto registado no CRM! Acede aos Contactos para ver o perfil.",
            );
          }}
        />
      )}
    </div>
  );
}
