import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { registerSessionResetHook } from "./lib/store";
import ConfirmDialog from "./components/ConfirmDialog";
import { useToast } from "./components/ToastProvider";
import {
  generateConciergePackage,
  type ConciergePackage,
  type PackageDraft,
} from "@ghost/concierge";
import { runGate, type StoryBankItem, type ContentItem } from "@ghost/domain";
import { isConciergeAiConnected } from "./lib/conciergeEngine";
import { generateWithAiBridge } from "./lib/aiBridge";
import { refreshWorkspaceQuota } from "./lib/authService";
import { estadoGate, mensagemDeErro, rotuloGate } from "./lib/copy";
import {
  artifactToContentItem,
  hookVariationArtifacts,
  storyFromArtifact,
  type DraftArtifact,
  type DraftProvenance,
} from "./lib/conciergeFlow";
import { computeScheduledSlot, formatDate, formatWeekKey } from "./lib/dates";
import {
  Sparkles,
  Brain,
  RotateCcw,
  CalendarPlus,
  Compass,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  PenTool,
  BarChart3,
  Layers,
  FileText,
  RefreshCw,
  ArrowUp,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Library,
  ShieldCheck,
  Zap,
  Users,
  X,
} from "lucide-react";

interface ChatMessage {
  id: string;
  role: "user" | "concierge";
  timestamp: string;
  content: string;
  thoughtItems?: string[];
  draft?: DraftArtifact;
  /** Mais do que um cartão de artefacto (ex: variações de hook). */
  drafts?: DraftArtifact[];
  /** Ações rápidas clicáveis sugeridas pelo Concierge para liberdade do utilizador. */
  quickActions?: { label: string; actionText: string }[];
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
    (g) => clean === g || clean.startsWith(g + " ") || clean.endsWith(" " + g)
  );
};

/** Iniciais reais (code-review: slice(0,2) do nome dava "AN", não iniciais). */
const initialsOf = (value: string): string => {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase();
};

/**
 * Mensagem curta de erro para toasts.
 *
 * Auditoria 2026-09-18: isto devolvia `e.message` em cru, o que punha texto do
 * Supabase/PostgREST no ecrã do utilizador. Passa agora pelo glossário comum.
 */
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

export default function ConciergePage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const draft = useAppStore((s) => s.draft);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();
  const isEngineConnected = isConciergeAiConnected(user);

  // Visualização ativa: Chat Conversacional vs Pacote Mensal em Bloco
  const [activeTab, setActiveTab] = useState<"chat" | "package">("chat");

  // Modo de operação do copiloto
  const [mode, setMode] = useState<"ghostwriting" | "strategy" | "audit">("ghostwriting");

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
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Época da sessão do chat: incrementada em handleResetSession, troca de workspace
  // e unmount para descartar respostas assíncronas antigas (P1-9).
  const sessionEpochRef = useRef(0);
  // Guards síncronos anti double-submit nos cards e ações (P2-7).
  const sendingRef = useRef(false);
  const insertingCalendarRef = useRef<Set<string>>(new Set());
  const openingArchitectRef = useRef(false);
  const approvingRef = useRef(false);

  // Rastro Automático (Fase 3) — modal de registo no CRM
  const [crmTraceModal, setCrmTraceModal] = useState<{
    draftHook: string;
    draftTitle: string;
  } | null>(null);
  // Timer da resposta simulada (demo): guardado para poder ser cancelado em
  // "Nova Sessão" e no unmount — sem isto, uma resposta pendente sobrescrevia
  // a sessão limpa e o contador da closure ficava obsoleto (code-review).
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      sessionEpochRef.current += 1;
      sendingRef.current = false;
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
    },
    [],
  );

  // Persistência de chat por workspace no localStorage (não se perde no F5 / refresh)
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

  // Salva no localStorage quando messages muda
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

  // Se o workspace mudar, restaura o chat respetivo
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

  // Estado do Pacote Mensal em Bloco
  const [pkg, setPkg] = useState<ConciergePackage | null>(null);
  const [pkgWorkspaceId, setPkgWorkspaceId] = useState<string | null>(null);
  const [pkgLoading, setPkgLoading] = useState(false);
  /**
   * CONC-05: progresso multi-etapa em vez do spinner binário.
   * "idle" → só exibido quando pkgLoading=false; as outras etapas mostram
   * texto contextual enquanto pkgLoading=true.
   */
  const [pkgStep, setPkgStep] = useState<
    "idle" | "checking" | "auditing" | "calendar" | "drafting" | "gating" | "done"
  >("idle");
  const [approving, setApproving] = useState(false);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [expandedPackageDrafts, setExpandedPackageDrafts] = useState<Record<string, boolean>>({});
  const [pkgApproval, setPkgApproval] = useState<{ draftsSaved: number; calendarLinked: number } | null>(null);

  // P0-6: reseta todo o estado específico de workspace sempre que ws?.id mudar.
  useEffect(() => {
    sessionEpochRef.current += 1;
    sendingRef.current = false;
    insertingCalendarRef.current.clear();
    openingArchitectRef.current = false;
    approvingRef.current = false;
    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setIsGenerating(false);
    setPkg(null);
    setPkgWorkspaceId(null);
    setPkgApproval(null);
    setPkgStep("idle");
    setPkgLoading(false);
    setStories([]);
    setSelectedStoryId("");
    setCrmTraceModal(null);
    setPausedDraft(null);
    setApproveConfirmOpen(false);
    setExpandedPackageDrafts({});
  }, [ws?.id]);

  const nowLabel = () =>
    `Hoje às ${new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;

  // Identidade real da sessão (corrige o "Luciano"/"LA" hardcoded, Bloco 1)
  const displayName = user?.name?.trim() || ws?.name?.trim() || "";
  const userInitials =
    initialsOf(user?.name ?? "") ||
    initialsOf(user?.email ?? "") ||
    "·"; // neutro quando a sessão não tem nome nem email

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
        // Bloco 6: nada de catch silencioso — o utilizador precisa de saber
        // que o contexto real falhou, senão o chat corre sem histórias.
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

  // Semana corrente — cálculo partilhado com a vista Semana do Calendário
  // (dates.ts; corrige a duplicação local auditoria 09/15, Bloco 4).
  const weekKey = formatWeekKey(new Date());

  // Gerar pacote mensal
  const generatePackage = async () => {
    if (!ws) return;
    const targetWorkspaceId = ws.id;
    setPkgLoading(true);
    setPkgStep("checking");
    try {
      // CONC-02 / P1-5: verificação de créditos ANTES da geração (fail-closed:
      // erro ao consultar saldo bloqueia a geração em vez de devolver Infinity).
      const draftCount = 5; // padrão do motor (ConciergePackageInput.draftCount ?? 5)
      const balance = await store.getCreditBalance(targetWorkspaceId);
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
      if (balance < draftCount) {
        toast.error(
          `Não tens créditos suficientes para este pacote (precisas de ${draftCount}, tens ${balance}). ` +
          "Abre Planos & Upgrade, no menu lateral, para recarregar.",
        );
        setPkg(null);
        setPkgWorkspaceId(null);
        return;
      }

      setPkgStep("auditing");
      const profile = await store.getProfile(targetWorkspaceId);
      const keywordProfile = await store.getKeywordProfile(targetWorkspaceId);

      setPkgStep("calendar");
      const currentStories = await store.listStories(targetWorkspaceId);
      const redactionRules = await store.listRedactionRules(targetWorkspaceId);
      // Fase 2: o gate de números do pacote corre com o mesmo banco que o
      // servidor usa. Uma leitura falhada degrada para [] (decisão explícita
      // "sem evidências") em vez de desligar o check por omissão.
      const evidence = await store
        .listEvidence(targetWorkspaceId)
        .then((rows) => rows.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date })))
        .catch((err) => {
          console.warn("[ConciergePage] banco de evidências indisponível no pacote:", err);
          return [];
        });

      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
      if (!profile || !keywordProfile || currentStories.length === 0) {
        setPkg(null);
        setPkgWorkspaceId(null);
        return;
      }

      setPkgStep("drafting");
      // Pequena pausa assíncrona para que o React renderize o passo "drafting"
      // antes do motor síncrono bloquear o event loop durante a geração.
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
      // O gate já foi corrido síncronamente dentro de generateConciergePackage;
      // este passo é visual para dar feedback ao utilizador do resultado.
      await new Promise<void>((r) => setTimeout(r, 80));
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;

      setPkg(result);
      setPkgWorkspaceId(targetWorkspaceId);
      setPkgApproval(null);
      setExpandedPackageDrafts({});
      setPkgStep("done");
      // NOTA RF-06: abrir o separador/regenerar NÃO regista uso — o momento
      // canónico é a aprovação única do pacote (handleApprovePackage).
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
      // Bloco 6: a geração deixa de falhar em silêncio.
      setPkg(null);
      setPkgWorkspaceId(null);
      setPkgStep("idle");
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

  // Rolar suavemente para a última mensagem
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isGenerating]);

  // Copiar rascunho
  const handleCopyDraft = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  /**
   * Constrói o ContentItem do rascunho e corre o gate EFETIVO (runGate), sem
   * persistir. Base partilhada: "Inserir no Calendário" guarda o resultado
   * (saveDraft); "Abrir no Architect" usa-o só como rascunho de trabalho
   * (Blocos 3) — persistir em cada clique duplicava conteúdo no Dashboard.
   */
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
      // `runGate` só corre o check de números quando `evidence` é definido.
      // Omiti-lo aqui (e era o que acontecia) significava que o rascunho
      // aprovado no chat COM verificação era persistido SEM ela — duas
      // verdades sobre o mesmo texto, e a persistência era a permissiva.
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

  // Inserir rascunho no Calendário Editorial — persiste o CONTEÚDO (novo
  // ContentItem ligado via contentItemId) e deriva o weekKey do scheduledFor
  // com o helper partilhado (Blocos 3+4; auditoria 09/15 pontos 4 e 10).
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
        // O domínio define "scheduled" = "conteúdo APROVADO e agendado"
        // (entities/calendar.ts). O rascunho do chat está em draft e RF-05
        // proíve aprovação implícita — a entrada nasce "draft" (posição
        // marcada, publicação bloqueada até aprovação no Dashboard).
        status: "draft",
        contentItemId: saved.item.id,
        publishedAt: null,
        publishError: null,
      });

      setScheduledId(id);
      setTimeout(() => setScheduledId(null), 3000);
      toast.success(
        "Rascunho completo guardado no Calendário (em 2 dias, 09:30). Aprova-o para libertar a publicação.",
      );
    } catch (e) {
      // Bloco 6: feedback visível; nunca mostrar "Agendado" sobre falha.
      toast.error(`Falha ao agendar no Calendário: ${errMsg(e)}`);
    } finally {
      insertingCalendarRef.current.delete(id);
    }
  };

  // "Abrir no Architect" — salva no rascunho de trabalho e navega, conforme
  // implementation_plan_corcierg.md (Bloco 3; deixou de ser copy para o
  // clipboard sem navegação). Não persiste ContentItem: o Architect trabalha
  // sobre draft e é lá que o conteúdo é guardado/aprovado.
  const handleOpenInArchitect = async (draftArtifact: DraftArtifact) => {
    if (!ws || openingArchitectRef.current) return;
    openingArchitectRef.current = true;
    try {
      const built = await buildDraftWithGate(draftArtifact);
      setDraft({ item: built.item, gate: built.gateResult });
      toast.success("Rascunho aberto no The Architect (rascunho de trabalho).");
      setPage("architect");
    } catch (e) {
      toast.error(`Não foi possível abrir no The Architect: ${errMsg(e)}`);
    } finally {
      openingArchitectRef.current = false;
    }
  };

  /**
   * "Variação de Hook" — gera variações REAIS com o motor local
   * (content-engine, estruturas de hook distintas), a partir da história
   * anexada ou, sem história, do próprio texto em ecrã. O ideal (IA real via
   * ai-gateway) fica para CONC-01; isto já não devolve canned repetido
   * (Bloco 3, auditoria 09/15 ponto 6).
   */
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
            "Motor: content-engine offline (template_offline) — IA real pendente (CONC-01).",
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

  // Enviar nova mensagem para o Concierge:
  // - Com motor IA ligado (isEngineConnected && accessToken): chama o ai-gateway via generateWithAiBridge
  // - Modo demo / sem token / offline: fallback gracioso para o catálogo determinístico local
  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isGenerating || sendingRef.current) return;
    sendingRef.current = true;
    const requestEpoch = sessionEpochRef.current;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      timestamp: nowLabel(),
      content: text,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage("");
    setIsGenerating(true);

    // Abordagem conversacional acolhedora quando o utilizador envia uma saudação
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
          content: `${greetingWord}${firstName ? `, ${firstName}` : ""}! É um prazer falar contigo.\n\nComo posso ajudar na tua presença e autoridade no LinkedIn hoje?\n\nTens total liberdade para escolher como queres avançar:`,
          thoughtItems: [
            `Identidade: ${displayName || "utilizador autenticado"}.`,
            `Contexto do workspace: ${stories.length} história(s) carregada(s) no banco.`,
            "Motor IA: ai-gateway ativo (NVIDIA Nemotron).",
          ],
          quickActions: [
            { label: "✍️ Criar novo post", actionText: "Quero criar um novo post de alto impacto para a minha rede" },
            { label: "💬 Comentários estratégicos", actionText: "Quero preparar comentários estratégicos para interagir no feed" },
            { label: "🔍 Auditar gancho", actionText: "Auditar a força do meu hook para founders e CTOs qualificados" },
            { label: "📅 Planear semana", actionText: "Sugerir 3 ângulos editoriais para a próxima semana com base no banco" },
          ],
        };

        setMessages((prev) => [...prev, welcomeReply]);
        sendingRef.current = false;
        setIsGenerating(false);
      }, 350);
      return;
    }

    // Contextualização baseada no banco e no modo
    const attachedStory = stories.find((s) => s.id === selectedStoryId);
    // Número do rascunho calculado AGORA, síncrono — dentro do setTimeout,
    // `messages` seria o snapshot obsoleto do momento do envio (code-review).
    const draftNumber = messages.filter((m) => m.draft).length + 1;

    const runCannedFallback = () => {
      if (sessionEpochRef.current !== requestEpoch) return;
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      replyTimerRef.current = setTimeout(() => {
        replyTimerRef.current = null;
        if (sessionEpochRef.current !== requestEpoch) return;
        let responseContent = "";
        let draftCard: DraftArtifact | undefined;
        const thoughts: string[] = [];

        if (mode === "audit") {
          thoughts.push("Modo Auditoria de Hook — resposta de exemplo; sem motor ligado não há análise real do teu gancho (pendente CONC-01).");
          thoughts.push("O gate editorial corre quando guardares este rascunho no Calendário ou no Editor, não nesta pré-visualização.");

          responseContent = `Auditei a estrutura de abertura proposta. O gancho tem boa carga emocional e cria curiosidade imediata, mas podemos maximizar o impacto removendo preliminares e indo direto ao conflito de decisão.\n\nAqui está a versão reestruturada de exemplo:`;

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
            viralScore: null, // FIXTURE-01: sem motor, sem número
            hook,
            body,
            cta,
            tags,
            rawText: [hook, ...body, cta, tags.join(" ")].join("\n\n"),
          };
        } else if (mode === "strategy") {
          thoughts.push("Modo Estratégia & Teses — os três ângulos abaixo são texto fixo de demonstração, não análise do teu histórico de engajamento (CONC-01).");
          thoughts.push(`Banco de Histórias real deste workspace: ${stories.length} história(s) carregada(s).`);

          responseContent = `Três ângulos editoriais de exemplo para uma semana (texto de demonstração, ainda sem motor de IA):\n\n1. **A Dor Operacional**: O custo invisível de não padronizar processos antes da primeira ronda.\n2. **A Lição Contrária**: Por que métricas de vaidade adiam decisões cruciais de produto.\n3. **O Bastidor Real**: O framework exato que usámos para acelerar a entrega sem horas extras.`;
        } else {
          // Ghostwriting
          thoughts.push(attachedStory
            ? `História anexada ao contexto: "${attachedStory.title}" — define o tema de trabalho; a prosa abaixo é o exemplo do catálogo offline até CONC-01.`
            : "Sem história anexada — resposta do catálogo de exemplos offline.");
          thoughts.push("Estrutura em três atos; o gate editorial corre quando guardares o rascunho, não nesta pré-visualização.");

          responseContent = `Aqui está um rascunho de exemplo, na estrutura em três atos que o Concierge usa:`;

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
            viralScore: null, // FIXTURE-01: sem motor, sem número
            hook,
            body,
            cta,
            tags,
            rawText: [hook, ...body, cta, tags.join(" ")].join("\n\n"),
          };
        }

        const conciergeMsg: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: "concierge",
          timestamp: nowLabel(),
          content: responseContent,
          thoughtItems: thoughts,
          draft: draftCard,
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
          const redactionText = rules
            .filter((r) => r.isActive)
            .map((r) => `${r.forbiddenTerm} → ${r.substituteTerm}`)
            .join("; ");

          const storyText = attachedStory
            ? `${attachedStory.title}\nContexto: ${attachedStory.context}\nFacto: ${attachedStory.fact}`
            : text;

          let promptTopic = text;
          if (mode === "audit") {
            promptTopic = `Audita e refina este gancho/ideia editorial para máximo impacto no LinkedIn: "${text}"`;
          } else if (mode === "strategy") {
            promptTopic = `Propõe 3 ângulos editoriais estratégicos e estruturados para o tema: "${text}"`;
          }

          // Se o banco não tem evidências numéricas, orientar o modelo a não inventar métricas (previne 422 Evidence Gate)
          if (rawEvidence.length === 0) {
            promptTopic += " [Nota editorial: sem evidências numéricas registadas no banco; foca o desenvolvimento em reflexão e conceitos práticos, sem citar estatísticas ou números inventados]";
          }

          const bridgeRes = await generateWithAiBridge({
            accessToken,
            workspaceId: targetWs.id,
            operation: "generate_content",
            variables: {
              topic: promptTopic,
              story: storyText,
              keywords: keywords.join(", "),
              redaction: redactionText || "—",
            },
          });
          if (sessionEpochRef.current !== requestEpoch) return;

          if (bridgeRes.status === "ok") {
            const rawText = bridgeRes.text.trim();
            const paragraphs = rawText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
            const hook = paragraphs[0] ?? text;
            const body = paragraphs.slice(1, -1).length > 0 ? paragraphs.slice(1, -1) : paragraphs.slice(1);
            const lastParagraph = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1] : "";
            const isCtaOrTags = lastParagraph && (lastParagraph.includes("#") || lastParagraph.includes("?"));
            const cta = isCtaOrTags ? lastParagraph : "Qual é a tua perspetiva sobre isto?";
            const tags = rawText.match(/#[a-zA-Z0-9_\u00C0-\u00FF]+/g) || ["#lideranca", "#estrategia"];

            // Proveniência REAL: este texto veio do ai-gateway e traz runId.
            // Gravá-lo como `template_offline` (o que acontecia) apagava a
            // trilha de auditoria de tudo o que a IA escreveu.
            const provenance: DraftProvenance = {
              source: "ai_generated",
              aiRunId: bridgeRes.runId,
              keywordsUsed: keywords,
              storyBankItemId: attachedStory?.id ?? null,
            };

            const candidateItem = artifactToContentItem(
              {
                title: mode === "audit" ? "Auditoria & Refinamento de Gancho" : `Rascunho Editorial #${draftNumber}`,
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

            const responseContent = mode === "audit"
              ? `Auditei a estrutura proposta com o motor de IA real. Aqui está a versão reestruturada com base na voz e diretrizes editoriais:`
              : mode === "strategy"
                ? `Aqui estão os ângulos editoriais formulados em tempo real pelo motor de IA para o teu tema:`
                : `Aqui está o rascunho gerado em tempo real pelo motor de IA (ai-gateway), calibrado para o teu perfil e audiência:`;

            const conciergeMsg: ChatMessage = {
              id: `msg-${Date.now() + 1}`,
              role: "concierge",
              timestamp: nowLabel(),
              content: responseContent,
              thoughtItems: thoughts,
              draft: {
                title: mode === "audit" ? "Auditoria & Refinamento de Gancho" : `Rascunho Editorial #${draftNumber}`,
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
                toast.info(`Proteção editorial ativa: o modelo tentou citar ${numbers} sem evidência registada. A gerar rascunho seguro.`);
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

  const handleResetSession = () => {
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
    setIsGenerating(false);
  };

  /**
   * Jornada 3 (PRD §7): "aprovação única libera o pacote para agendamento".
   * Guarda os rascunhos com gate aprovado como conteúdo `approved` e envia os
   * temas sugeridos para o Calendário real, ligando cada entrada ao rascunho
   * da mesma história (metadata storyId ↔ storyBankItemId). Bloco 2 da
   * auditoria 09/15 — regressão CO1/R4 encerrada.
   *
   * CONC-N1 / P1-5: deduz créditos no ledger ANTES de persistir/aprovar.
   * Idempotência: chave = `pkg.metadata.generatedAt + ws.id` — re-aprovação
   * do mesmo pacote não gera dupla dedução. Se a dedução falhar, a aprovação
   * é bloqueada.
   */
  const handleApprovePackage = async () => {
    if (!ws || !pkg || approvingRef.current) return;
    approvingRef.current = true;
    setApproving(true);
    try {
      const approvedDrafts = pkg.drafts.filter((d: PackageDraft) => d.gateResult.status === "approved");

      // P1-5: dedução obrigatória ANTES de guardar/aprovar rascunhos.
      // Se falhar (ex: saldo insuficiente ou erro no servidor), bloqueia a aprovação.
      if (approvedDrafts.length > 0) {
        const opId = `concierge_pkg_${ws.id}_${pkg.metadata.generatedAt}`;
        await store.deductCredits(
          ws.id,
          approvedDrafts.length,
          `concierge_package (${approvedDrafts.length} rascunhos aprovados)`,
          user?.id,
          opId,
        );
      }

      const contentIdByStory = new Map<string, string>();
      for (const d of approvedDrafts) {
        const saved = await store.saveDraft({
          item: d.item,
          gateResult: d.gateResult,
          correctionIterations: d.correctionIterations,
        });
        // RF-05: aprovação explícita do utilizador, depois do gate RF-03.
        await store.updateContentStatus(saved.item.id, "approved");
        if (d.item.storyBankItemId) {
          contentIdByStory.set(d.item.storyBankItemId, saved.item.id);
        }
      }

      let linked = 0;
      const slotsToSchedule =
        packageScheduledSlots.length === pkg.calendar.length
          ? packageScheduledSlots
          : pkg.calendar.map((entry, idx) => ({
            entry,
            slot: computeScheduledSlot(new Date(), idx + 1),
          }));
      for (const { entry, slot } of slotsToSchedule) {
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
        if (contentItemId) linked += 1;
      }

      // RF-06 no momento canónico: o uso conta quando a aprovação ÚNICA liberta
      // o pacote para agendamento — abrir o separador ou regenerar não pode
      // inflacionar a rotação de histórias (code-review spec c4).
      try {
        for (const storyId of pkg.metadata.usedStoryIds) {
          await store.registerStoryUse(storyId);
        }
        setStories(await store.listStories(ws.id));
      } catch {
        toast.error("Pacote aprovado, mas não foi possível registar o uso das histórias. Confere o Banco de Histórias.");
      }

      setPkgApproval({ draftsSaved: approvedDrafts.length, calendarLinked: linked });
      toast.success(
        `Pacote aprovado: ${approvedDrafts.length} rascunhos guardados e ${pkg.calendar.length} temas no Calendário Editorial.`,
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
    return cards.map(([cardId, draft]) => (
      <div key={cardId} className="rounded-xl border border-outline-variant bg-surface-container shadow-sm overflow-hidden">
        {/* Top Header do Artefato */}
        <div className="px-5 py-3 border-b border-outline-variant/60 bg-surface-container flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold">
              {draft.title}
            </span>
            <span className="text-on-surface-variant text-xs font-mono">· {draft.format}</span>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono text-on-surface-variant">
            <span>{draft.rawText.trim().split(/\s+/).length} palavras</span>
            <span className="inline-flex items-center gap-1 text-on-surface-variant font-medium">
              <Zap className="h-3.5 w-3.5 text-on-surface-variant" />
              Score Viral: {draft.viralScore === null ? "indisponível" : `${draft.viralScore}/100`}
            </span>
            {draft.gateStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-semibold ${draft.gateStatus === "approved"
                    ? "bg-success/15 text-success border-success/30"
                    : "bg-warning/15 text-warning border-warning/30"
                  }`}
              >
                Gate editorial: {draft.gateStatus === "approved" ? "aprovado" : "por rever"}
              </span>
            )}
          </div>
        </div>

        {/* Conteúdo do Post com Tipografia Editorial Serif */}
        <div className="p-6 font-serif text-base leading-relaxed text-on-surface space-y-3.5 select-text border-l border-primary/40 ml-4 my-2">
          <p className="font-semibold text-on-surface text-lg leading-snug">
            {draft.hook}
          </p>
          {draft.body.map((paragraph, pIdx) => (
            <p key={pIdx}>{paragraph}</p>
          ))}
          <p className="text-primary font-medium">{draft.cta}</p>

          <div className="pt-2 text-xs font-mono text-on-surface-variant tracking-wider flex flex-wrap gap-2">
            {draft.tags.map((tag) => (
              <span key={tag} className="text-on-surface-variant hover:text-primary transition-colors">
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* Barra de Ações Rápidas do Rascunho */}
        <div className="px-5 py-3 bg-surface-container/70 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => void handleInsertInCalendar(draft, cardId)}
              disabled={scheduledId === cardId}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground font-sans font-semibold text-xs hover:bg-primary-active transition-colors"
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
              onClick={() => void handleOpenInArchitect(draft)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors font-sans text-xs"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Abrir no Architect</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void handleHookVariations(draft)}
              className="inline-flex items-center gap-1 text-outline hover:text-on-surface text-xs font-sans px-2.5 py-1 rounded transition-colors"
            >
              <Sparkles className="h-3 w-3" />
              <span>Variação de Hook</span>
            </button>

            <button
              onClick={() => handleCopyDraft(draft.rawText, cardId)}
              className="text-outline hover:text-on-surface p-1.5 rounded transition-colors"
              title="Copiar texto completo"
              aria-label="Copiar texto completo do rascunho"
            >
              {copiedId === cardId ? (
                <Check className="h-4 w-4 text-success" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>

            {/* Rastro Automático — registar interacção no CRM */}
            <button
              onClick={() =>
                setCrmTraceModal({ draftHook: draft.hook, draftTitle: draft.title })
              }
              className="inline-flex items-center gap-1 text-on-surface-variant hover:text-primary text-xs font-sans px-2.5 py-1 rounded transition-colors"
              title="Registar no CRM"
            >
              <Users className="h-3 w-3" />
              <span>CRM</span>
            </button>
          </div>
        </div>
      </div>
    ));
  };

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] overflow-hidden bg-surface text-on-surface -mx-6 -my-6">
      {/* Top Context Bar */}
      <header className="h-16 shrink-0 border-b border-outline-variant px-6 flex items-center justify-between bg-surface z-20">
        <div className="flex items-center gap-3">
          <h1 className="font-serif text-xl md:text-2xl text-on-surface font-normal">
            Editorial Concierge
          </h1>
          <div className="h-4 w-px bg-outline-variant" />
          <span className="px-2.5 py-1 rounded-full bg-surface-container text-on-surface-variant text-xs font-mono font-medium border border-outline-variant/60">
            Ghostwriter
          </span>
          <span className="hidden xl:inline-block text-xs text-on-surface-variant font-sans">
            Copiloto de estratégia e ghostwriting executivo para LinkedIn
          </span>
        </div>

        {/* Right Hand Controls */}
        <div className="flex items-center gap-3">
          <div className="flex items-center bg-surface-container-lowest p-1 rounded-lg border border-outline-variant">
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === "chat"
                  ? "bg-surface-container-high text-on-surface shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
                }`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${activeTab === "chat" ? "text-primary fill-primary" : "text-primary"}`} />
              <span>Chat Copiloto</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("package")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === "package"
                  ? "bg-surface-container-high text-on-surface shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
                }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="sr-only">Pacote em Bloco</span>
              <span>Gerar semana em bloco</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetSession}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface hover:border-outline transition-all text-xs font-medium cursor-pointer"
            title="Limpar conversa e iniciar nova sessão"
            aria-label="Limpar conversa e iniciar nova sessão"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Nova Sessão</span>
          </button>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL: MODO CHAT OU MODO PACOTE EM BLOCO */}
      {activeTab === "chat" ? (
        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          {/* Conversational Chat Stream Area */}
          <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 scroll-smooth pb-44">
            <div className="max-w-4xl mx-auto flex flex-col gap-6">
              {/* FIXTURE-01 / CONC-01: aviso enquanto o concierge não tem
                  motor de IA ligado. Quando ligado, o banner de demonstração
                  não é exibido. */}
              {!isEngineConnected && (
                <div
                  role="status"
                  className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 font-mono text-xs text-warning"
                >
                  Modo demonstração: as respostas abaixo são texto de exemplo —
                  não análise dos teus dados. A ligação ao motor de IA (ai-gateway) está pendente.
                </div>
              )}

              {/* WELCOME & ORIENTATION HERO CARD */}
              <div className="bg-surface-container border border-outline-variant rounded-2xl p-6 relative overflow-hidden">
                <div className="flex items-start gap-4 mb-6 relative">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                    <Sparkles className="h-5 w-5 fill-primary text-primary" />
                  </div>
                  <div>
                    <h2 className="font-serif text-xl md:text-2xl text-on-surface font-normal leading-tight">
                      Olá{displayName ? `, ${displayName}` : ""}. Qual é a tese ou história que queres explorar hoje?
                    </h2>
                    <p className="mt-1.5 text-xs md:text-sm text-on-surface-variant leading-relaxed font-sans">
                      Conectado às tuas histórias registadas e calibrado para o teu tom de voz executivo. Pronto para destilar ideias em posts com autoridade.
                    </p>
                  </div>
                </div>

                {/* REFINED STARTER INVITATION CARDS (3-Column Grid) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 relative">
                  {/* Card 1: Ideação */}
                  <button
                    type="button"
                    onClick={() =>
                      handleSendMessage("Explorar 3 ângulos editoriais para esta semana com base nas tuas experiências recentes")
                    }
                    className="group text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-accent transition-colors duration-150 flex flex-col justify-between cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-accent font-mono text-xs uppercase tracking-wider mb-2 font-semibold">
                        <Lightbulb className="h-4 w-4" />
                        <span>Ideação</span>
                      </div>
                      <p className="text-xs text-on-surface leading-snug font-sans">
                        Explorar 3 ângulos editoriais para esta semana com base nas tuas experiências recentes
                      </p>
                    </div>
                    <div className="mt-4 flex items-center gap-1 text-xs text-on-surface-variant group-hover:text-accent transition-colors font-sans">
                      <span>Destilar ângulos</span>
                      <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>

                  {/* Card 2: Refinamento */}
                  <button
                    type="button"
                    onClick={() =>
                      handleSendMessage("Reescrever um rascunho com tom assertivo, provocador e sem lugares-comuns")
                    }
                    className="group text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-primary transition-colors duration-150 flex flex-col justify-between cursor-pointer"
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

                  {/* Card 3: Auditoria */}
                  <button
                    type="button"
                    onClick={() =>
                      handleSendMessage("Avaliar o gancho de abertura para captar a atenção de founders e C-levels")
                    }
                    className="group text-left p-4 rounded-xl bg-surface-container-high border border-outline-variant hover:border-secondary transition-colors duration-150 flex flex-col justify-between cursor-pointer"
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
                    <div className="mt-4 flex items-center gap-1 text-xs text-on-surface-variant group-hover:text-secondary transition-colors font-sans">
                      <span>Auditar gancho</span>
                      <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                </div>
              </div>

              {/* MID-SCREEN DIALOGUE CONTEXT STATE (quando conversa vazia) */}
              {messages.length === 0 && !isGenerating && (
                <div className="flex flex-col items-center justify-center py-2 space-y-4">
                  {/* Cartão de rascunho em pausa — só renderiza se existir de facto no workspace */}
                  {pausedDraft && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSendMessage(
                          `Ajuda-me a continuar e aperfeiçoar o meu rascunho em pausa: "${pausedDraft.topic || pausedDraft.structure?.hook || "Rascunho recente"}"`,
                        )
                      }
                      className="inline-flex items-center gap-2 max-w-full px-3.5 py-1.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:border-outline transition-colors cursor-pointer group text-left"
                    >
                      <Bookmark className="h-4 w-4 text-primary shrink-0" />
                      <span className="text-xs text-on-surface-variant font-sans shrink-0">
                        Continuar rascunho em pausa:
                      </span>
                      <span className="text-xs text-on-surface font-medium group-hover:text-primary transition-colors italic truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                        &quot;{pausedDraft.topic || pausedDraft.structure?.hook || pausedDraft.body.slice(0, 50) || "Rascunho recente"}&quot;
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-outline group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  )}

                  {/* Secção de prévia do Banco de Histórias */}
                  <div className="w-full bg-surface-container border border-outline-variant rounded-xl p-4 text-left transition-all">
                    <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant">
                      <div className="flex items-center gap-2 text-xs text-on-surface-variant font-sans">
                        <Library className="h-4 w-4 text-accent shrink-0" />
                        <span className="font-medium text-on-surface">
                          Do teu Banco de Histórias — prontas para destilar em post
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPage("stories")}
                        className="text-xs text-on-surface-variant hover:text-on-surface cursor-pointer transition-colors font-sans whitespace-nowrap ml-2"
                      >
                        Ver todas ({stories.length}) →
                      </button>
                    </div>

                    {stories.length === 0 ? (
                      <div className="py-3 text-center space-y-2">
                        <p className="text-xs text-on-surface-variant font-sans">
                          Ainda não tens histórias registadas no teu banco. Adiciona experiências para criar posts autênticos.
                        </p>
                        <button
                          type="button"
                          onClick={() => setPage("stories")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-high border border-outline-variant hover:border-primary text-primary text-xs font-medium transition-colors cursor-pointer"
                        >
                          <span>Adicionar histórias ao banco</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {stories.slice(0, 2).map((story, idx) => {
                          const category =
                            story.categories && story.categories[0]
                              ? story.categories[0].toUpperCase()
                              : "HISTÓRIA";
                          const isFirst = idx === 0;

                          return (
                            <button
                              key={story.id}
                              type="button"
                              disabled={isGenerating}
                              onClick={() => {
                                setSelectedStoryId(story.id);
                                handleSendMessage(
                                  `Destilar a história "${story.title}" num post executivo de alto impacto`,
                                );
                              }}
                              className="w-full text-left p-3 rounded-lg bg-surface-container-high border border-outline-variant hover:border-primary cursor-pointer transition-all duration-200 group min-w-0 disabled:opacity-50"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1.5 min-w-0">
                                <span
                                  className={`text-xs font-mono font-medium uppercase tracking-wider px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${isFirst
                                      ? "text-accent bg-accent/10 border-accent/20"
                                      : "text-secondary bg-secondary/10 border-secondary/20"
                                    }`}
                                >
                                  {category}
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

                  {/* Mensagem de estado inicial para acessibilidade / testes */}
                  <div className="rounded-xl border border-dashed border-outline-variant/60 bg-surface-container-low/40 px-4 py-3 text-center w-full">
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

                // Resposta do Concierge
                return (
                  <div key={msg.id} className="flex gap-4 items-start">
                    <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0 mt-1">
                      <Sparkles className="h-4 w-4 fill-primary text-primary" />
                    </div>

                    <div className="flex-1 space-y-4">
                      {/* Bloco Retrátil de Pensamento do Concierge */}
                      {msg.thoughtItems && msg.thoughtItems.length > 0 && (
                        <details className="group bg-surface-container-lowest/80 rounded-xl border border-outline-variant/40 overflow-hidden" open>
                          <summary className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer text-xs font-mono text-accent select-none hover:bg-surface-container/40 transition-colors">
                            <div className="flex items-center gap-2">
                              <Brain className="h-4 w-4 text-accent" />
                              <span className="font-semibold">Raciocínio Concierge &amp; Contexto Recuperado</span>
                            </div>
                            <ChevronDown className="h-4 w-4 text-outline transition-transform group-open:rotate-180" />
                          </summary>
                          <div className="px-3.5 pb-3 pt-1 text-xs text-outline font-sans border-t border-outline-variant/20 space-y-1.5 bg-surface/60">
                            {msg.thoughtItems.map((item, idx) => (
                              <div key={idx} className="flex items-start gap-2">
                                <CheckCircle2 className="h-3.5 w-3.5 text-accent shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}

                      {/* Prosa Editorial de Resposta */}
                      <div className="font-sans text-sm md:text-[15px] text-on-surface space-y-3 leading-relaxed whitespace-pre-line">
                        {msg.content}
                      </div>

                      {/* Ações Rápidas / Sugestões Interativas */}
                      {msg.quickActions && msg.quickActions.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.quickActions.map((qa, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => handleSendMessage(qa.actionText)}
                              className="text-xs px-3.5 py-2 rounded-xl bg-surface-container border border-outline-variant/60 hover:border-primary/50 hover:bg-surface-container-high text-on-surface hover:text-primary transition-all font-medium flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                            >
                              <span>{qa.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Post Draft Artifact Card(s) (Editorial Preview) */}
                      <div className="space-y-4">{draftCards(msg)}</div>
                    </div>
                  </div>
                );
              })}

              {/* Indicador de Digitação / Pensamento */}
              {isGenerating && (
                <div className="flex gap-4 items-start">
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
          </div>

          {/* Docked Bottom Floating Prompt Composer */}
          <div className="absolute bottom-0 left-0 right-0 p-4 md:p-6 bg-surface/95 border-t border-outline-variant/40 pointer-events-none z-30">
            <div className="max-w-4xl mx-auto pointer-events-auto">
              <div className="bg-surface-container border border-outline-variant rounded-2xl p-4 shadow-sm transition-all duration-200">
                {/* Mode Selector Header Bar inside Dock */}
                <div className="flex items-center justify-between pb-3 border-b border-outline-variant/60 text-xs flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("ghostwriting")}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${mode === "ghostwriting"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                        }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${mode === "ghostwriting" ? "bg-primary-foreground" : "bg-outline"}`} />
                      <span>Ghostwriting</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("strategy")}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${mode === "strategy"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                        }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${mode === "strategy" ? "bg-primary-foreground" : "bg-outline"}`} />
                      <span>Estratégia &amp; Teses</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("audit")}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${mode === "audit"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:border-outline"
                        }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${mode === "audit" ? "bg-primary-foreground" : "bg-outline"}`} />
                      <span>Auditoria de Hook</span>
                    </button>
                  </div>

                  {/* Seletor Dropdown de História Anexada */}
                  <div className="relative flex items-center">
                    <BookmarkCheck className="h-3.5 w-3.5 text-accent absolute left-2.5 pointer-events-none" />
                    <select
                      id="concierge-story-select"
                      aria-label="História anexada ao contexto"
                      value={selectedStoryId}
                      onChange={(e) => setSelectedStoryId(e.target.value)}
                      className="pl-8 pr-7 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-on-surface text-xs transition-colors appearance-none cursor-pointer focus:ring-0 focus:border-outline"
                    >
                      <option value="" className="bg-surface-container text-on-surface">
                        Tema ou História do Banco...
                      </option>
                      {stories.map((s) => (
                        <option key={s.id} value={s.id} className="bg-surface-container text-on-surface">
                          #{s.title.slice(0, 30)}…
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="h-3.5 w-3.5 text-outline absolute right-2 pointer-events-none" />
                  </div>
                </div>

                {/* Main Input Field Area */}
                <div className="relative mt-3">
                  <textarea
                    id="concierge-composer"
                    aria-label="Mensagem para o Concierge"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="w-full bg-transparent border-0 resize-none text-on-surface placeholder:text-outline/70 focus:ring-0 text-sm font-sans p-1 pr-14 leading-relaxed max-h-36"
                    placeholder="Conversa com o teu estrategista editorial (ex: 'Ajuda-me a transformar a conversa com o nosso cliente de ontem numa tese de liderança')..."
                    rows={3}
                  />

                  {/* Send Floating Trigger */}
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

                {/* Dock Micro-Footer Metadata */}
                <div className="flex items-center justify-between pt-2 mt-1 border-t border-outline-variant/30 text-xs">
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
        /* PACOTE MENSAL EM BLOCO (JORNADA 3 — REVISÃO E APROVAÇÃO EM BLOCO) */
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="font-serif text-xl font-bold text-on-surface">Pacote Editorial Mensal</h2>
              <p className="font-mono text-xs text-on-surface-variant">
                Semana de {formatDate(weekKey)}
                {pkg && (
                  <>
                    {" · "}Custo total: {pkg.metadata.draftsApproved} crédito(s)
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {/* Jornada 3: aprovação única exige confirmação explícita (RF-05) */}
              {pkg && !pkgApproval && (
                <button
                  type="button"
                  onClick={() => setApproveConfirmOpen(true)}
                  disabled={approving || pkg.metadata.draftsApproved === 0}
                  title={pkg.metadata.draftsApproved === 0 ? "Nenhum rascunho passou no gate — regenera o pacote" : undefined}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground font-sans text-xs font-semibold hover:bg-primary-active transition-colors disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {approving ? "A aprovar..." : `Aprovar pacote em bloco (${pkg.metadata.draftsApproved})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => void generatePackage()}
                disabled={pkgLoading}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant bg-surface-container text-on-surface font-sans text-xs font-semibold hover:bg-surface-container-high transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${pkgLoading ? "animate-spin" : ""}`} />
                {pkgLoading ? "A gerar pacote..." : "Regenerar Pacote"}
              </button>
            </div>
          </div>

          {pkgApproval && (
            <div role="status" className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 font-mono text-xs text-success">
              Pacote aprovado: {pkgApproval.draftsSaved} rascunhos guardados como aprovados ·{" "}
              {pkgApproval.calendarLinked} temas ligados a conteúdo no Calendário Editorial.
            </div>
          )}

          {pkgLoading && (
            <div className="flex items-center justify-center p-12 rounded-2xl bg-surface-container border border-outline-variant/30">
              <div className="flex flex-col items-center gap-4">
                <RefreshCw className="h-6 w-6 text-primary animate-spin" />
                {/* CONC-05: loading progressivo — texto contextual por etapa */}
                <div className="flex flex-col items-center gap-1">
                  <span className="font-sans text-sm text-on-surface">
                    {pkgStep === "checking" && "A verificar créditos disponíveis..."}
                    {pkgStep === "auditing" && "A auditar estratégia de posicionamento..."}
                    {pkgStep === "calendar" && "A sugerir temas para o Calendário Editorial..."}
                    {pkgStep === "drafting" && "A gerar rascunhos com o motor determinístico..."}
                    {pkgStep === "gating" && "A validar os rascunhos no gate editorial..."}
                    {(pkgStep === "done" || pkgStep === "idle") && "A finalizar pacote..."}
                  </span>
                  <div className="flex items-center gap-1.5 mt-1">
                    {(["checking", "auditing", "calendar", "drafting", "gating"] as const).map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 w-8 rounded-full transition-all duration-300 ${pkgStep === step
                            ? "bg-primary"
                            : (["checking", "auditing", "calendar", "drafting", "gating"] as const).indexOf(step) <
                              (["checking", "auditing", "calendar", "drafting", "gating"] as const).indexOf(
                                pkgStep as "checking" | "auditing" | "calendar" | "drafting" | "gating",
                              )
                              ? "bg-primary/50"
                              : "bg-outline-variant/40"
                          }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {!pkg && !pkgLoading && (
            <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/30 text-center space-y-3">
              <FileText className="h-8 w-8 text-outline mx-auto" />
              <p className="font-sans text-sm text-on-surface-variant">
                Perfil, keywords e histórias necessários. Completa o onboarding ou adiciona histórias ao banco para gerar o pacote mensal.
              </p>
            </div>
          )}

          {pkg && !pkgLoading && (
            <div className="space-y-6">
              {/* Resumo de métricas e custo do lote */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold tabular-nums text-primary">{pkg.audit.completenessScore}%</div>
                  <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">Score Auditoria</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold tabular-nums text-primary">{pkg.metadata.draftsApproved}</div>
                  <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">Rascunhos Aprovados</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold tabular-nums text-accent">{pkg.metadata.draftsFailed}</div>
                  <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">Com Falhas no Gate</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold tabular-nums text-primary">{pkg.calendar.length}</div>
                  <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">Temas no Calendário</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4 col-span-2 sm:col-span-1">
                  <div className="font-serif text-3xl font-bold tabular-nums text-on-surface" data-testid="package-credit-cost">
                    {pkg.metadata.draftsApproved}
                  </div>
                  <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">Créditos do Lote</div>
                </div>
              </div>

              {/* Auditoria da Estratégia */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6 space-y-4">
                <h3 className="font-serif text-lg font-semibold text-on-surface">Auditoria da Estratégia de Posicionamento</h3>

                {pkg.audit.weaknesses.length > 0 && (
                  <div className="rounded-xl border border-accent/30 bg-surface-container-low p-4">
                    <span className="font-mono text-xs uppercase tracking-wider text-accent font-bold block mb-1.5">
                      Lacunas Detetadas
                    </span>
                    <ul className="list-inside list-disc text-xs text-on-surface-variant space-y-1">
                      {pkg.audit.weaknesses.map((w: string, idx: number) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {pkg.audit.recommendations.length > 0 && (
                  <div className="rounded-xl border border-secondary/30 bg-surface-container-low p-4">
                    <span className="font-mono text-xs uppercase tracking-wider text-secondary font-bold block mb-1.5">
                      Recomendações Acionáveis
                    </span>
                    <ul className="list-inside list-disc text-xs text-on-surface-variant space-y-1">
                      {pkg.audit.recommendations.map((r: string, idx: number) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Calendário da Semana com datas reais de computeScheduledSlot */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6">
                <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                  <h3 className="font-serif text-lg font-semibold text-on-surface">Temas Sugeridos para o Calendário</h3>
                  {pkgApproval && (
                    <span className="font-mono text-xs uppercase tracking-wider text-success">
                      ✓ enviados para o Calendário Editorial
                    </span>
                  )}
                </div>
                <div className="divide-y divide-outline-variant/20">
                  {packageScheduledSlots.map(({ entry, slot }) => (
                    <div key={entry.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                      <span className="text-on-surface font-medium">{entry.topic}</span>
                      <span className="font-mono text-xs tabular-nums text-on-surface-variant shrink-0">
                        {formatDate(slot.scheduledFor)} · 09:30
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Rascunhos verificados no gate editorial */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6">
                <h3 className="font-serif text-lg font-semibold text-on-surface mb-4">
                  Rascunhos Gerados em Bloco ({pkg.drafts.length})
                </h3>
                {pkg.metadata.draftsApproved === 0 && (
                  <p className="font-sans text-xs text-on-surface-variant mb-3">
                    Nenhum rascunho passou no gate editorial — a aprovação em bloco só guarda conteúdo validado.
                    Regenera o pacote ou melhora o perfil/keywords.
                  </p>
                )}
                <div className="space-y-4">
                  {pkg.drafts.map((d: PackageDraft) => {
                    const approved = d.gateResult.status === "approved";
                    const isExpanded = Boolean(expandedPackageDrafts[d.item.id]);
                    const failedChecks = d.gateResult.checks.filter((c) => !c.passed && c.blocking !== false);
                    const warningChecks = d.gateResult.checks.filter((c) => !c.passed && c.blocking === false);
                    const passedCount = d.gateResult.checks.filter((c) => c.passed).length;
                    const linkedSlot = d.item.storyBankItemId
                      ? packageScheduledSlots.find((s) => s.entry.storyId === d.item.storyBankItemId)?.slot
                      : undefined;

                    return (
                      <div
                        key={d.item.id}
                        className="rounded-xl border border-outline-variant/30 bg-surface-container-low p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="min-w-0">
                            <span className="font-serif font-semibold text-on-surface block">{d.item.topic}</span>
                            {linkedSlot && (
                              <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                                Agendamento previsto: {formatDate(linkedSlot.scheduledFor)} · 09:30
                              </span>
                            )}
                          </div>
                          <span className="flex items-center gap-2">
                            {pkgApproval && approved && (
                              <span className="font-mono text-xs uppercase tracking-wider text-success">✓ guardado</span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 font-mono text-xs uppercase tracking-wider px-2 py-0.5 rounded-full font-bold ${approved
                                  ? "bg-success/15 text-success border border-success/30"
                                  : "bg-error/15 text-error border border-error/30"
                                }`}
                            >
                              {approved ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                              Gate editorial: {estadoGate(d.gateResult.status)}
                            </span>
                          </span>
                        </div>

                        <p
                          className={`font-sans text-xs text-on-surface-variant leading-relaxed whitespace-pre-line ${isExpanded ? "" : "line-clamp-3"
                            }`}
                        >
                          {d.item.body}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedPackageDrafts((prev) => ({
                                ...prev,
                                [d.item.id]: !isExpanded,
                              }))
                            }
                            className="inline-flex items-center gap-1 font-sans text-xs font-medium text-primary hover:underline cursor-pointer"
                          >
                            {isExpanded ? "Recolher texto" : "Ler texto integral"}
                          </button>

                          <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                            {passedCount}/{d.gateResult.checks.length} critérios do Gate
                          </span>
                        </div>

                        {(!approved || warningChecks.length > 0) && (
                          <ul className="space-y-1 rounded-lg border border-outline-variant/40 bg-surface p-2.5 text-xs">
                            {failedChecks.map((chk) => (
                              <li key={chk.key} className="text-error">
                                <strong>{rotuloGate(chk.key)}:</strong> {chk.message}
                              </li>
                            ))}
                            {warningChecks.map((chk) => (
                              <li key={chk.key} className="text-warning">
                                <strong>Aviso · {rotuloGate(chk.key)}:</strong> {chk.message}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirmação explícita (RF-05) antes de aprovar/agendar o lote */}
      {pkg && (
        <ConfirmDialog
          open={approveConfirmOpen}
          title="Confirmar aprovação e agendamento do lote?"
          description={
            `Vais aprovar ${pkg.metadata.draftsApproved} rascunho(s) validado(s) pelo Gate e agendar ${packageScheduledSlots.length} tema(s) no Calendário Editorial` +
            (packageScheduledSlots.length > 0
              ? ` (de ${formatDate(packageScheduledSlots[0]!.slot.scheduledFor)} a ${formatDate(packageScheduledSlots[packageScheduledSlots.length - 1]!.slot.scheduledFor)} às 09:30)`
              : "") +
            `. Custo total: ${pkg.metadata.draftsApproved} crédito(s).`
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

// -----------------------------------------------------------------------------
// CrmTraceModal — Rastro Automático (Fase 3)
// -----------------------------------------------------------------------------

interface CrmTraceModalProps {
  draftHook: string;
  draftTitle: string;
  workspaceId: string;
  onClose: () => void;
  onSaved: (type: "lead" | "contact") => void;
}

function CrmTraceModal({ draftHook, draftTitle, workspaceId, onClose, onSaved }: CrmTraceModalProps) {
  const store = useAppStore((s) => s.store);
  const toast = useToast();
  const [type, setType] = useState<"lead" | "contact">("lead");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Fechar com Escape a nível de document enquanto o modal estiver aberto
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const autoNotes = `[Gerado via Editorial Concierge]\nRascunho: "${draftTitle}"\nGancho: ${draftHook.slice(0, 200)}${draftHook.length > 200 ? "…" : ""}`;

  const handleSave = async () => {
    if (!name.trim() || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (type === "lead") {
        await store.createLead({
          workspaceId,
          name: name.trim(),
          company: company.trim() || undefined,
          linkedinUrl: linkedinUrl.trim() || undefined,
          source: "manual",
          tier: 2,
          notes: autoNotes,
        });
      } else {
        await store.upsertContact({
          id: crypto.randomUUID(),
          workspaceId,
          name: name.trim(),
          company: company.trim() || undefined,
          linkedinUrl: linkedinUrl.trim() || undefined,
          tags: ["concierge"],
          lastInteractionAt: null,
          notes: autoNotes,
        });
      }
      onSaved(type);
    } catch (e) {
      toast.error(`Não foi possível registar no CRM: ${errMsg(e)}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-trace-title"
    >
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-sm rounded-2xl border border-outline-variant/60 bg-surface-container shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-5 pt-5 pb-4 border-b border-outline-variant/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-primary/10 border border-primary/20">
              <Users className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 id="crm-trace-title" className="font-serif font-bold text-on-surface text-sm leading-tight">Registar no CRM</h2>
              <p className="font-mono text-xs text-on-surface-variant uppercase tracking-widest mt-0.5">Rastro automático do rascunho</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="shrink-0 p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 pt-4">
          <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs">
            <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant mb-1">Contexto do rascunho</p>
            <p className="font-sans text-on-surface-variant leading-snug line-clamp-2">{draftHook}</p>
          </div>
        </div>
        <div className="px-5 pt-4">
          <div className="flex rounded-xl border border-outline-variant/40 bg-surface-container p-1 gap-1">
            {(["lead", "contact"] as const).map((t) => (
              <button key={t} type="button" onClick={() => setType(t)} className={`flex-1 py-1.5 rounded-lg font-sans text-xs font-medium transition-colors ${type === t ? "bg-surface-container-high text-primary border border-outline-variant/40 shadow-sm" : "text-on-surface-variant hover:text-on-surface"}`}>
                {t === "lead" ? "Lead (Pipeline)" : "Contacto (CRM)"}
              </button>
            ))}
          </div>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div>
            <label htmlFor="crm-trace-name" className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5">Nome *</label>
            <input id="crm-trace-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do contacto" className="w-full bg-surface-container-low border border-outline-variant/60 rounded-xl px-3.5 py-2 text-on-surface placeholder:text-outline focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs" autoFocus />
          </div>
          <div>
            <label htmlFor="crm-trace-company" className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5">Empresa</label>
            <input id="crm-trace-company" type="text" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Empresa (opcional)" className="w-full bg-surface-container-low border border-outline-variant/60 rounded-xl px-3.5 py-2 text-on-surface placeholder:text-outline focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs" />
          </div>
          <div>
            <label htmlFor="crm-trace-linkedin" className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5">URL LinkedIn</label>
            <input id="crm-trace-linkedin" type="url" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://linkedin.com/in/..." className="w-full bg-surface-container-low border border-outline-variant/60 rounded-xl px-3.5 py-2 text-on-surface placeholder:text-outline focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs" />
          </div>
          <p className="font-sans text-xs text-on-surface-variant">As notas do rascunho serão registadas automaticamente como contexto.</p>
        </div>
        <div className="px-5 pb-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl font-sans text-xs font-medium text-on-surface-variant bg-surface-container-high border border-outline-variant/40 hover:bg-surface-container-highest transition-all">Cancelar</button>
          <button type="button" onClick={() => void handleSave()} disabled={!name.trim() || saving} className="flex items-center gap-1.5 px-4 py-2 rounded-xl font-sans text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary-active disabled:opacity-50 transition-colors">
            {saving ? <span>A guardar…</span> : <><Users className="h-3.5 w-3.5" /><span>Registar {type === "lead" ? "Lead" : "Contacto"}</span></>}
          </button>
        </div>
      </div>
    </div>
  );
}
