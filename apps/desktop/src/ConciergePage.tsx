import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore, type Page } from "./lib/appState";
import { registerSessionResetHook } from "./lib/store";
import ConfirmDialog from "./components/ConfirmDialog";
import { useToast } from "./components/ToastProvider";
import {
  generateConciergePackage,
  type ConciergePackage,
  type PackageDraft,
} from "@ghost/concierge";
import { applyRedactionRules, runGate, type StoryBankItem, type ContentItem } from "@ghost/domain";
import { isConciergeAiConnected } from "./lib/conciergeEngine";
import { generateWithAiBridge } from "./lib/aiBridge";
import { refreshWorkspaceQuota } from "./lib/authService";
import { createPublishTargetsForDraft } from "./lib/composerService";
import { mensagemDeErro } from "./lib/copy";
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
  BookmarkCheck,
  Library,
  ShieldCheck,
  Zap,
  Users,
  MessageSquare,
} from "lucide-react";

type QuickActionIcon = "write" | "comment" | "audit" | "calendar" | "spark";

interface QuickActionItem {
  label: string;
  actionText: string;
  modeOverride?: ConciergeMode;
  icon?: QuickActionIcon;
}

interface ChatMessage {
  id: string;
  role: "user" | "concierge";
  timestamp: string;
  content: string;
  thoughtItems?: string[];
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
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();
  const isEngineConnected = isConciergeAiConnected(user);

  // Visualização ativa: Chat Conversacional vs Pacote Semanal em Bloco
  const [activeTab, setActiveTab] = useState<"chat" | "package">("chat");

  // Modo de operação do copiloto
  const [mode, setMode] = useState<ConciergeMode>("ghostwriting");

  // Histórias disponíveis no banco
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState<string>("");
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
    setCrmTraceModal(null);
    setPausedDraft(null);
    setApproveConfirmOpen(false);
    setResetConfirmOpen(false);
  }, [ws?.id]);

  const nowLabel = () =>
    `Hoje às ${new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;

  const displayName = user?.name?.trim() || ws?.name?.trim() || "";
  const userInitials =
    initialsOf(user?.name ?? "") ||
    initialsOf(user?.email ?? "") ||
    "·";

  // Carrega histórias reais do workspace
  useEffect(() => {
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

  // Gerar pacote semanal em bloco
  const generatePackage = async () => {
    if (!ws) return;
    const targetWorkspaceId = ws.id;
    setPkgLoading(true);
    setPkgErrorReason(null);
    setPkgStep("checking");
    try {
      const profile = await store.getProfile(targetWorkspaceId);
      const keywordProfile = await store.getKeywordProfile(targetWorkspaceId);
      const currentStories = await store.listStories(targetWorkspaceId);
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      if (!profile || !keywordProfile || currentStories.length === 0) {
        setPkg(null);
        setPkgWorkspaceId(null);
        setPkgErrorReason("missing_setup");
        return;
      }

      // Exigir créditos apenas pelo número real de rascunhos que o lote pode gerar (até 5)
      const expectedDraftCount = Math.min(5, currentStories.length);
      let balance: number;
      try {
        balance = await store.getCreditBalance(targetWorkspaceId);
      } catch (balanceErr) {
        if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
        setPkg(null);
        setPkgWorkspaceId(null);
        setPkgErrorReason("load_error");
        toast.error(`Não foi possível consultar os créditos: ${errMsg(balanceErr)}`);
        return;
      }
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      if (balance < expectedDraftCount) {
        toast.error(
          `Não tens créditos suficientes para este pacote (precisas de ${expectedDraftCount}, tens ${balance}). Abre Planos & Subscrição para recarregar.`,
        );
        setPkg(null);
        setPkgWorkspaceId(null);
        setPkgErrorReason("insufficient_credits");
        return;
      }

      setPkgStep("auditing");
      // Sincroniza auditoria com Dashboard e Progresso para evitar divergência de score
      void store.auditProfile(profile).catch(() => {});

      setPkgStep("calendar");
      const redactionRules = await store.listRedactionRules(targetWorkspaceId);
      const evidence = await store
        .listEvidence(targetWorkspaceId)
        .then((rows) => rows.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date })))
        .catch((err) => {
          console.warn("[ConciergePage] banco de evidências indisponível no pacote:", err);
          return [];
        });
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      setPkgStep("drafting");
      await new Promise<void>((r) => setTimeout(r, 0));
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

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

      setPkgStep("gating");
      await new Promise<void>((r) => setTimeout(r, 80));
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      const initialSelection: Record<string, boolean> = {};
      for (const d of result.drafts) {
        initialSelection[d.item.id] = d.gateResult.status === "approved";
      }

      setPkg(result);
      setPkgWorkspaceId(targetWorkspaceId);
      setSelectedPackageDraftIds(initialSelection);
      setPkgApproval(null);
      setPkgErrorReason(null);
      setPkgStep("done");
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
      setPkg(null);
      setPkgWorkspaceId(null);
      setPkgStep("idle");
      setPkgErrorReason("load_error");
      toast.error(`Não foi possível gerar o pacote: ${errMsg(e)}`);
    } finally {
      if (useAppStore.getState().workspace?.id === targetWorkspaceId) {
        setPkgLoading(false);
      }
    }
  };

  useEffect(() => {
    if (activeTab === "package" && ws?.id && (!pkg || pkgWorkspaceId !== ws.id)) {
      void generatePackage();
    }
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
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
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
      toast.success(
        destination === "composer"
          ? "Rascunho aberto no Compositor Multi-Canal."
          : "Rascunho aberto no The Architect (rascunho de trabalho).",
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
    toast.success(
      destination === "composer"
        ? "Rascunho do pacote aberto no Compositor Multi-Canal."
        : "Rascunho do pacote aberto no The Architect.",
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
          content: `Gerei três variações de gancho com o motor local determinístico, a partir ${attached ? `da história "${attached.title}"` : "do próprio rascunho"}: estruturas Número & Resultado, Pergunta Provocatória e Contradição.`,
          thoughtItems: [
            attached
              ? `História anexada: "${attached.title}".`
              : "Sem história anexada: usei o texto do próprio rascunho como matéria-prima.",
            "Motor: content-engine local (template_offline).",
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

    if (isGreetingMessage(text)) {
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      replyTimerRef.current = setTimeout(() => {
        replyTimerRef.current = null;
        if (sessionEpochRef.current !== requestEpoch) return;
        const firstName = displayName ? displayName.split(" ")[0] : "";
        const cleanLower = text.trim().toLowerCase();
        const greetingWord = cleanLower.includes("bom dia")
          ? "Bom dia"
          : cleanLower.includes("boa noite")
            ? "Boa noite"
            : "Boa tarde";

        const welcomeReply: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "concierge",
          timestamp: nowLabel(),
          content: `${greetingWord}${firstName ? `, ${firstName}` : ""}! Estou pronto para trabalhar contigo na tua presença e autoridade editorial.\n\nEscolhe como queres avançar:`,
          thoughtItems: [
            `Identidade: ${displayName || "utilizador autenticado"}.`,
            `Contexto do workspace: ${stories.length} história(s) carregada(s) no banco.`,
            isEngineConnected
              ? "Motor IA: ai-gateway ativo."
              : "Modo demonstração local (sem ligação ativa ao ai-gateway).",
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
          thoughts.push("Modo Auditoria de Hook — resposta de exemplo (sem motor de IA ligado).");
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
          thoughts.push("Modo Estratégia & Teses — proposta offline baseada na estrutura do workspace.");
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
              : "Sem história anexada — resposta do catálogo de exemplos offline.",
          );
          if (options?.extraContext) {
            thoughts.push("Contexto incluído: texto do rascunho em pausa do workspace.");
          }
          thoughts.push("Estrutura em três atos; o gate editorial corre ao guardar ou abrir no Compositor/Architect.");

          responseContent =
            attachedStory
              ? `Aqui está um rascunho estruturado com referência à história "${attachedStory.title}" (exemplo offline):`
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
      void (async () => {
        try {
          const [kw, rules, rawEvidence] = await Promise.all([
            store.getKeywordProfile(targetWs.id),
            store.listRedactionRules(targetWs.id),
            store.listEvidence(targetWs.id).catch(() => []),
          ]);
          if (sessionEpochRef.current !== requestEpoch) return;

          const keywords = kw?.priorityKeywords?.length
            ? kw.priorityKeywords
            : ["liderança", "estratégia"];
          const activeRules = rules.filter((r) => r.isActive);

          const baseStoryText = attachedStory
            ? `${attachedStory.title}\nContexto: ${attachedStory.context}\nFacto: ${attachedStory.fact}`
            : text;

          const contextParts = [baseStoryText];
          if (options?.extraContext) {
            contextParts.push(`Rascunho atual:\n${options.extraContext}`);
          }
          if (recentHistory) {
            contextParts.push(`Contexto recente da conversa: ${recentHistory}`);
          }
          // NDA pré-envio no cliente: termos confidenciais não viajam em claro para o servidor
          const storyText = applyRedactionRules(contextParts.join("\n\n"), activeRules);

          let promptTopic = applyRedactionRules(text, activeRules);
          if (effectiveMode === "audit") {
            promptTopic = `Audita e refina este gancho/ideia editorial para máximo impacto no LinkedIn: "${promptTopic}"`;
          } else if (effectiveMode === "strategy") {
            promptTopic = `Propõe 3 ângulos editoriais estratégicos e estruturados para o tema: "${promptTopic}"`;
          }

          if (rawEvidence.length === 0) {
            promptTopic +=
              " [Nota editorial: sem evidências numéricas registadas no banco; foca o desenvolvimento em reflexão e conceitos práticos, sem citar estatísticas ou números inventados]";
          }

          const bridgeRes = await generateWithAiBridge({
            accessToken,
            workspaceId: targetWs.id,
            operation: "generate_content",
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
          if (sessionEpochRef.current !== requestEpoch) return;

          if (bridgeRes.status === "ok") {
            const rawText = bridgeRes.text.trim();

            if (effectiveMode === "strategy") {
              const thoughts: string[] = [
                `Motor IA: ai-gateway ativo (${bridgeRes.model || "NVIDIA Nemotron"}; runId: ${bridgeRes.runId.slice(0, 8)}…).`,
                attachedStory
                  ? `História contextualizada: "${attachedStory.title}".`
                  : "Análise estratégica calibrada para a tua voz e posicionamento.",
              ];

              const conciergeMsg: ChatMessage = {
                id: `msg-${Date.now() + 1}`,
                role: "concierge",
                timestamp: nowLabel(),
                content: rawText,
                thoughtItems: thoughts,
                quickActions: buildStrategyQuickActions(rawText, attachedStory?.title ?? text),
              };

              void refreshWorkspaceQuota(targetWs.id);
              setMessages((prev) => [...prev, conciergeMsg]);
              sendingRef.current = false;
              setIsGenerating(false);
              return;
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
                format: "LinkedIn Post (ai-gateway)",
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
              `Motor IA: ai-gateway ativo (${bridgeRes.model || "NVIDIA Nemotron"}; runId: ${bridgeRes.runId.slice(0, 8)}…).`,
              attachedStory
                ? `História contextualizada: "${attachedStory.title}".`
                : "Contextualizado a partir da tese e voz da marca.",
              `Gate editorial: ${gateResult.status === "approved" ? "Aprovado ✓" : "Com observações"} (${passedChecks}/${totalChecks} critérios cumpridos).`,
            ];

            const responseContent =
              effectiveMode === "audit"
                ? "Auditei a estrutura proposta com o motor de IA real. Aqui está a versão reestruturada com base na voz e diretrizes editoriais:"
                : "Aqui está o rascunho gerado em tempo real pelo motor de IA (ai-gateway), calibrado para o teu perfil e audiência:";

            const conciergeMsg: ChatMessage = {
              id: `msg-${Date.now() + 1}`,
              role: "concierge",
              timestamp: nowLabel(),
              content: responseContent,
              thoughtItems: thoughts,
              draft: {
                title: effectiveMode === "audit" ? "Auditoria & Refinamento de Gancho" : `Rascunho Editorial #${draftNumber}`,
                format: "LinkedIn Post (ai-gateway)",
                viralScore: calculatedScore,
                gateStatus: gateResult.status,
                hook,
                body: body.length > 0 ? body : [hook],
                cta,
                tags,
                rawText,
                provenance,
              },
            };

            setMessages((prev) => [...prev, conciergeMsg]);
            sendingRef.current = false;
            setIsGenerating(false);
            return;
          } else {
            console.warn("[ConciergePage] ai-gateway retornou status não-ok:", bridgeRes);
            if (bridgeRes.status === "error") {
              if (bridgeRes.code === "unsupported_evidence") {
                const numbers = bridgeRes.unsupportedNumbers?.join(", ") || "métricas não verificadas";
                toast.info(
                  `Proteção editorial ativa: o modelo tentou citar ${numbers} sem evidência registada. A gerar rascunho seguro.`,
                );
              } else {
                toast.error(`ai-gateway: ${bridgeRes.message}`);
              }
            }
          }
        } catch (err) {
          if (sessionEpochRef.current !== requestEpoch) return;
          console.warn("[ConciergePage] erro ao chamar ai-gateway:", err);
          toast.error(`Não foi possível falar com a IA: ${errMsg(err)}`);
        }

        if (sessionEpochRef.current !== requestEpoch) return;
        runCannedFallback();
      })();
      return;
    }

    runCannedFallback();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
        await store.upsertCalendarEntry({
          id: entry.id,
          workspaceId: ws.id,
          scheduledFor: slot.scheduledFor,
          weekKey: slot.weekKey,
          topic: entry.topic,
          status: contentItemId ? "scheduled" : "draft",
          contentItemId,
          publishedAt: null,
          publishError: null,
        });

        if (contentItemId) {
          linked += 1;
          scheduledByStory.set(entry.storyId!, slot.scheduledFor);
          try {
            const res = await createPublishTargetsForDraft(ws.id, {
              contentItemId,
              calendarEntryId: entry.id,
              platforms: ["linkedin"],
              scheduledFor: slot.scheduledFor,
              gatePassed: true,
            });
            targetsCreated += res.created;
          } catch (targetErr) {
            console.warn("[ConciergePage] falha ao criar PublishTarget do lote:", targetErr);
          }
        }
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
        } catch (targetErr) {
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
      toast.success(
        `Pacote aprovado: ${selectedApprovedDrafts.length} rascunhos guardados e ${linked} tema(s) agendados no Calendário.`,
      );
    } catch (e) {
      toast.error(`Falha ao aprovar o pacote: ${errMsg(e)}`);
    } finally {
      approvingRef.current = false;
      setApproving(false);
    }
  };

  const draftCards = (msg: ChatMessage) => {
    const cards = [
      ...(msg.draft ? [[msg.id, msg.draft] as const] : []),
      ...(msg.drafts ?? []).map((d, i) => [`${msg.id}-${i + 1}`, d] as const),
    ];
    return cards.map(([cardId, cardDraft]) => (
      <div
        key={cardId}
        className="rounded-xl border border-outline-variant bg-surface-container shadow-sm overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-outline-variant/60 bg-surface-container flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold">
              {cardDraft.title}
            </span>
            <span className="text-on-surface-variant text-xs font-mono">· {cardDraft.format}</span>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono text-on-surface-variant">
            <span>{cardDraft.rawText.trim().split(/\s+/).length} palavras</span>
            <span className="inline-flex items-center gap-1 text-on-surface-variant font-medium">
              <Zap className="h-3.5 w-3.5 text-on-surface-variant" />
              Score Viral: {cardDraft.viralScore === null ? "indisponível" : `${cardDraft.viralScore}/100`}
            </span>
            {cardDraft.gateStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-semibold ${
                  cardDraft.gateStatus === "approved"
                    ? "bg-success/15 text-success border-success/30"
                    : "bg-warning/15 text-on-surface border-warning/40"
                }`}
              >
                Gate editorial: {cardDraft.gateStatus === "approved" ? "aprovado" : "por rever"}
              </span>
            )}
          </div>
        </div>

        <div className="p-6 font-serif text-base leading-relaxed text-on-surface space-y-3.5 select-text border-l border-primary/40 ml-4 my-2">
          <p className="font-semibold text-on-surface text-lg leading-snug">{cardDraft.hook}</p>
          {cardDraft.body.map((paragraph, pIdx) => (
            <p key={pIdx}>{paragraph}</p>
          ))}
          <p className="text-primary font-medium">{cardDraft.cta}</p>

          <div className="pt-2 text-xs font-mono text-on-surface-variant tracking-wider flex flex-wrap gap-2">
            {cardDraft.tags.map((tag) => (
              <span key={tag} className="text-on-surface-variant hover:text-primary transition-colors">
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 bg-surface-container-low/70 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleInsertInCalendar(cardDraft, cardId)}
              disabled={scheduledId === cardId}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground font-sans font-semibold text-xs hover:bg-primary-active transition-colors cursor-pointer disabled:opacity-60"
            >
              {scheduledId === cardId ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Agendado no Calendário!</span>
                </>
              ) : (
                <>
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>Inserir no Calendário Editorial</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleOpenInRoute(cardDraft, "composer")}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:border-primary hover:bg-surface-container-high transition-colors font-sans text-xs font-medium cursor-pointer"
            >
              <PenTool className="h-3.5 w-3.5 text-primary" />
              <span>Abrir no Compositor</span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenInRoute(cardDraft, "architect")}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors font-sans text-xs cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Abrir no Architect</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleHookVariations(cardDraft)}
              className="min-h-[36px] inline-flex items-center gap-1 text-on-surface-variant hover:text-on-surface text-xs font-sans px-2.5 py-1.5 rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>Variação de Hook</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopyDraft(cardDraft.rawText, cardId)}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface p-1.5 rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
              title="Copiar texto completo"
              aria-label="Copiar texto completo do rascunho"
            >
              {copiedId === cardId ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setCrmTraceModal({ draftHook: cardDraft.hook, draftTitle: cardDraft.title })}
              className="min-h-[36px] inline-flex items-center gap-1 text-on-surface-variant hover:text-primary text-xs font-sans px-2.5 py-1.5 rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
              title="Registar no CRM"
            >
              <Users className="h-3.5 w-3.5" />
              <span>CRM</span>
            </button>
          </div>
        </div>
      </div>
    ));
  };

  return (
    <div className="flex flex-col gap-5 min-h-[calc(100dvh-7rem)] lg:min-h-[calc(100dvh-3.5rem)] bg-surface text-on-surface">
      {/* Cabeçalho alinhado ao shell principal (sem scroll duplo nem recorte superior) */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-outline-variant/60">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h1 className="font-serif text-2xl font-bold text-on-surface tracking-tight">
            Editorial Concierge
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-xs font-mono font-medium border border-outline-variant/60">
            Ghostwriter
          </span>
          <p className="text-xs sm:text-sm text-on-surface-variant font-sans w-full sm:w-auto">
            Copiloto de estratégia e ghostwriting executivo para LinkedIn
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div
            role="tablist"
            aria-label="Modos do Editorial Concierge"
            className="flex items-center bg-surface-container-lowest p-1 rounded-xl border border-outline-variant gap-1"
          >
            <button
              id="concierge-tab-chat"
              type="button"
              role="tab"
              aria-selected={activeTab === "chat"}
              aria-controls="concierge-panel-chat"
              onClick={() => setActiveTab("chat")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "chat"
                  ? "bg-surface-container-high text-on-surface shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
              }`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${activeTab === "chat" ? "text-primary fill-primary" : "text-primary"}`} />
              <span>Chat Copiloto</span>
            </button>
            <button
              id="concierge-tab-package"
              type="button"
              role="tab"
              aria-selected={activeTab === "package"}
              aria-controls="concierge-panel-package"
              onClick={() => setActiveTab("package")}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "package"
                  ? "bg-surface-container-high text-on-surface shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="sr-only">Pacote em Bloco</span>
              <span>Gerar semana em bloco</span>
            </button>
          </div>

          {activeTab === "chat" && (
            <button
              type="button"
              onClick={handleRequestResetSession}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container text-on-surface hover:border-outline transition-all text-xs font-medium cursor-pointer"
              title="Limpar conversa e iniciar nova sessão"
              aria-label="Limpar conversa e iniciar nova sessão"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Nova Sessão</span>
            </button>
          )}
        </div>
      </header>

      {activeTab === "chat" ? (
        <div
          id="concierge-panel-chat"
          role="tabpanel"
          aria-labelledby="concierge-tab-chat"
          className="flex-1 flex flex-col justify-between gap-6"
        >
          <div className="max-w-4xl w-full mx-auto flex flex-col gap-6">
            {!isEngineConnected && (
              <div
                role="status"
                className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 font-mono text-xs text-on-surface"
              >
                <strong className="font-semibold">Modo demonstração:</strong> as respostas abaixo são texto de
                exemplo — não análise dos teus dados. A ligação ao motor de IA (ai-gateway) está pendente.
              </div>
            )}

            {/* Boas-vindas & pontos de partida */}
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-6">
              <div className="flex items-start gap-4 mb-6">
                <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                  <Sparkles className="h-5 w-5 fill-primary text-primary" />
                </div>
                <div>
                  <h2 className="font-serif text-xl md:text-2xl text-on-surface font-normal leading-tight">
                    Olá{displayName ? `, ${displayName}` : ""}. Qual é a tese ou história que queres explorar hoje?
                  </h2>
                  <p className="mt-1.5 text-xs md:text-sm text-on-surface-variant leading-relaxed font-sans">
                    Conectado às tuas histórias registadas e calibrado para o teu tom de voz executivo. Pronto para
                    destilar ideias em posts com autoridade.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode("strategy");
                    handleSendMessage(
                      "Explorar 3 ângulos editoriais para esta semana com base nas tuas experiências recentes",
                      { modeOverride: "strategy" },
                    );
                  }}
                  className="group min-h-[36px] text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary transition-colors duration-150 flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-secondary font-mono text-xs uppercase tracking-wider mb-2 font-semibold">
                      <Lightbulb className="h-4 w-4" />
                      <span>Ideação</span>
                    </div>
                    <p className="text-xs text-on-surface leading-snug font-sans">
                      Explorar 3 ângulos editoriais para esta semana com base nas tuas experiências recentes
                    </p>
                  </div>
                  <div className="mt-4 flex items-center gap-1 text-xs text-on-surface-variant group-hover:text-primary transition-colors font-sans">
                    <span>Destilar ângulos</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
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
                  className="group min-h-[36px] text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary transition-colors duration-150 flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-primary font-mono text-xs uppercase tracking-wider mb-2 font-semibold">
                      <PenTool className="h-4 w-4" />
                      <span>Refinamento</span>
                    </div>
                    <p className="text-xs text-on-surface leading-snug font-sans">
                      Reescrever um rascunho com tom assertivo, provocador e sem lugares-comuns
                      <span className="sr-only"> — Reescrever o rascunho com tom mais afirmativo</span>
                    </p>
                  </div>
                  <div className="mt-4 flex items-center gap-1 text-xs text-on-surface-variant group-hover:text-primary transition-colors font-sans">
                    <span>Aperfeiçoar tom</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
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
                  className="group min-h-[36px] text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary transition-colors duration-150 flex flex-col justify-between cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-secondary font-mono text-xs uppercase tracking-wider mb-2 font-semibold">
                      <BarChart3 className="h-4 w-4" />
                      <span>Auditoria</span>
                    </div>
                    <p className="text-xs text-on-surface leading-snug font-sans">
                      Avaliar o gancho de abertura para captar a atenção de founders e C-levels
                    </p>
                  </div>
                  <div className="mt-4 flex items-center gap-1 text-xs text-on-surface-variant group-hover:text-primary transition-colors font-sans">
                    <span>Auditar gancho</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              </div>
            </div>

            {messages.length === 0 && !isGenerating && (
              <div className="flex flex-col items-center justify-center py-1 space-y-4">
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
                    <span className="text-xs text-on-surface font-medium group-hover:text-primary transition-colors italic truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                      &quot;
                      {pausedDraft.topic ||
                        pausedDraft.structure?.hook ||
                        pausedDraft.body.slice(0, 50) ||
                        "Rascunho recente"}
                      &quot;
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-on-surface-variant group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </button>
                )}

                <div className="w-full bg-surface-container border border-outline-variant rounded-xl p-4 text-left">
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant/60">
                    <div className="flex items-center gap-2 text-xs text-on-surface font-sans">
                      <Library className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-medium">
                        Do teu Banco de Histórias — prontas para destilar em post
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPage("stories")}
                      className="min-h-[36px] px-2 text-xs text-on-surface-variant hover:text-on-surface cursor-pointer transition-colors font-sans whitespace-nowrap ml-2 rounded-lg"
                    >
                      Ver todas ({stories.length}) →
                    </button>
                  </div>

                  {stories.length === 0 ? (
                    <div className="py-3 text-center space-y-2.5">
                      <p className="text-xs text-on-surface-variant font-sans">
                        Ainda não tens histórias registadas no teu banco. Adiciona experiências para criar posts
                        autênticos.
                      </p>
                      <button
                        type="button"
                        onClick={() => setPage("stories")}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container-high border border-outline-variant hover:border-primary text-primary text-xs font-medium transition-colors cursor-pointer"
                      >
                        <span>Adicionar histórias ao banco</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {stories.slice(0, 2).map((story) => {
                        const catMeta = getStoryCategoryMeta(story.categories?.[0]);
                        return (
                          <button
                            key={story.id}
                            type="button"
                            disabled={isGenerating}
                            onClick={() => {
                              setSelectedStoryId(story.id);
                              setMode("ghostwriting");
                              handleSendMessage(
                                `Destilar a história "${story.title}" num post executivo de alto impacto`,
                                { modeOverride: "ghostwriting", storyIdOverride: story.id },
                              );
                            }}
                            className="w-full min-h-[36px] text-left p-3.5 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary cursor-pointer transition-colors group min-w-0 disabled:opacity-50"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5 min-w-0">
                              <span
                                className={`text-xs font-mono font-medium uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${catMeta.badgeClass}`}
                              >
                                {catMeta.label}
                              </span>
                              <span className="text-xs text-on-surface-variant group-hover:text-primary flex items-center gap-0.5 font-medium whitespace-nowrap shrink-0 transition-colors">
                                Destilar{" "}
                                <ArrowRight className="h-3 w-3 group-hover:translate-x-0.5 transition-transform" />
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

                <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-3 text-center w-full">
                  <p className="font-sans text-xs text-on-surface-variant">
                    Ainda não há conversa. Começa com um dos pontos de partida acima — ou escreve no campo em baixo.
                  </p>
                </div>
              </div>
            )}

            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end gap-3 max-w-2xl ml-auto">
                    <div className="flex flex-col items-end">
                      <div className="bg-surface-container-high border border-outline-variant text-on-surface p-4 rounded-2xl rounded-tr-sm shadow-sm">
                        <p className="font-sans text-sm md:text-[15px] leading-relaxed">{msg.content}</p>
                      </div>
                      <span className="font-mono text-on-surface-variant text-xs mt-1.5 mr-1">{msg.timestamp}</span>
                    </div>
                    <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0 text-xs font-semibold text-primary">
                      {userInitials}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex gap-4 items-start">
                  <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0 mt-1">
                    <Sparkles className="h-4 w-4 fill-primary text-primary" />
                  </div>

                  <div className="flex-1 space-y-4 min-w-0">
                    {msg.thoughtItems && msg.thoughtItems.length > 0 && (
                      <details className="group bg-surface-container-lowest rounded-xl border border-outline-variant/60 overflow-hidden">
                        <summary className="min-h-[36px] flex items-center justify-between px-3.5 py-2 cursor-pointer text-xs font-mono text-on-surface select-none hover:bg-surface-container/60 transition-colors">
                          <div className="flex items-center gap-2">
                            <Brain className="h-4 w-4 text-primary" />
                            <span className="font-semibold">Raciocínio Concierge &amp; Contexto Recuperado</span>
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

                    <div className="font-sans text-sm md:text-[15px] text-on-surface space-y-3 leading-relaxed whitespace-pre-line">
                      {msg.content}
                    </div>

                    {msg.quickActions && msg.quickActions.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {msg.quickActions.map((qa, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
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
              <div className="flex gap-4 items-start" aria-live="polite" aria-label="A pensar na resposta">
                <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                  <Sparkles className="h-4 w-4 fill-primary text-primary" />
                </div>
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-1/3 bg-surface-container-high rounded" />
                  <div className="h-4 w-2/3 bg-surface-container rounded" />
                </div>
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Sticky Composer com fundo 100% opaco (sem vazamento de texto por trás) */}
          <div className="sticky bottom-0 z-20 bg-surface pt-3 pb-1 border-t border-outline-variant/60">
            <div className="max-w-4xl mx-auto">
              <div className="bg-surface-container border border-outline-variant rounded-2xl p-4 shadow-sm">
                <div className="flex items-center justify-between pb-3 border-b border-outline-variant/60 text-xs flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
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
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          mode === "ghostwriting" ? "bg-primary-foreground" : "bg-outline"
                        }`}
                      />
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
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          mode === "strategy" ? "bg-primary-foreground" : "bg-outline"
                        }`}
                      />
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
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          mode === "audit" ? "bg-primary-foreground" : "bg-outline"
                        }`}
                      />
                      <span>Auditoria de Hook</span>
                    </button>
                  </div>

                  <div className="relative flex items-center">
                    <BookmarkCheck className="h-3.5 w-3.5 text-primary absolute left-2.5 pointer-events-none" />
                    <select
                      id="concierge-story-select"
                      aria-label="História anexada ao contexto"
                      value={selectedStoryId}
                      onChange={(e) => setSelectedStoryId(e.target.value)}
                      className="min-h-[36px] pl-8 pr-7 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface text-xs transition-colors appearance-none cursor-pointer focus:ring-0 focus:border-primary"
                    >
                      <option value="" className="bg-surface-container text-on-surface">
                        Tema ou História do Banco...
                      </option>
                      {stories.map((s) => (
                        <option key={s.id} value={s.id} className="bg-surface-container text-on-surface">
                          {formatStoryOptionLabel(s.title)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="h-3.5 w-3.5 text-on-surface-variant absolute right-2 pointer-events-none" />
                  </div>
                </div>

                <div className="relative mt-3">
                  <textarea
                    id="concierge-composer"
                    aria-label="Mensagem para o Concierge"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="w-full bg-transparent border-0 resize-none text-on-surface placeholder:text-on-surface-variant/80 focus:ring-0 text-sm font-sans p-1 pr-14 leading-relaxed max-h-36"
                    placeholder="Conversa com o teu estrategista editorial (ex: 'Ajuda-me a transformar a conversa com o nosso cliente de ontem numa tese de liderança')..."
                    rows={3}
                  />

                  <button
                    type="button"
                    aria-label="Enviar mensagem"
                    onClick={() => handleSendMessage()}
                    disabled={!inputMessage.trim() || isGenerating}
                    className="absolute bottom-1 right-1 w-10 h-10 rounded-full bg-primary hover:bg-primary-active disabled:opacity-40 disabled:hover:bg-primary text-primary-foreground flex items-center justify-center transition-all shadow-sm active:scale-95 group cursor-pointer"
                  >
                    <ArrowUp className="h-5 w-5 group-hover:-translate-y-0.5 transition-transform" />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 mt-1 border-t border-outline-variant/40 text-xs">
                  <div className="flex items-center gap-1.5 text-on-surface-variant">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Calibrado com o teu tom de voz e evidências do workspace</span>
                  </div>
                  <div className="text-on-surface-variant text-xs font-normal hidden sm:inline">
                    Shift + Enter para nova linha
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          id="concierge-panel-package"
          role="tabpanel"
          aria-labelledby="concierge-tab-package"
          className="flex-1"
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
          />
        </div>
      )}

      {/* Confirmação explícita (RF-05) antes de aprovar/agendar o lote */}
      {pkg && (
        <ConfirmDialog
          open={approveConfirmOpen}
          title="Confirmar aprovação e agendamento do lote?"
          description={
            `Vais aprovar ${selectedApprovedCount} rascunho(s) validado(s) pelo Gate e agendar os temas correspondentes no Calendário Editorial` +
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
