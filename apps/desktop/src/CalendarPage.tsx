import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { suggestCalendarTopics, generateFirstDraft } from "@ghost/content-engine";
import { formatWeekKey, formatDateLocal, mondayOfWeek } from "./lib/dates";
import { generateDraftWithAI } from "./lib/generateAi";
import { PublishDialog } from "./components/PublishDialog";
import { AmbiguousPublishNotice } from "./components/AmbiguousPublishNotice";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Flame,
  Globe,
  HelpCircle,
  History,
  ImageIcon,
  List,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Repeat,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  ThumbsUp,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import type { StoryBankItem, CalendarEntry, ContentItem, ContentGateResult, ContentStatus, MediaItem } from "@ghost/domain";

type ViewMode = "month" | "week" | "list";
type StatusFilter = "all" | "scheduled" | "draft" | "approved" | "published" | "overdue" | "failed";
type PillarFilter = "all" | "thought_leadership" | "case_study" | "personal_story";

interface CalendarDayItem {
  id: string;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  title: string;
  body: string;
  status: "scheduled" | "draft" | "approved" | "published" | "overdue" | "failed";
  pillar: "thought_leadership" | "case_study" | "personal_story";
  hookScore: number;
  entry?: CalendarEntry;
  contentItem?: ContentItem;
}

export default function CalendarPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const user = appState.user;
  const toast = useToast();
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("month");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedPillar, setSelectedPillar] = useState<PillarFilter>("all");
  const [useAI, setUseAI] = useState(true);

  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [contentIndex, setContentIndex] = useState<Record<string, ContentItem>>({});
  const [suggestions, setSuggestions] = useState<{ topic: string; storyId: string | null }[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drawer de inspeção
  const [selectedPost, setSelectedPost] = useState<CalendarDayItem | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [publishingItem, setPublishingItem] = useState<ContentItem | null>(null);

  /**
   * Uma entrada está em estado INCERTO quando a última tentativa (do cron ou da
   * app) não conseguiu confirmar se o post saiu. A entrada continua `scheduled`
   * com o erro preenchido — ver `finish_calendar_publish`.
   *
   * Fase 1: o ciclo de publicação passou a correr server-side, e é ele que produz
   * a esmagadora maioria destes casos (timeout do LinkedIn depois de o pedido ter
   * saído). Sem este painel o utilizador via uma entrada que falhava todas as
   * horas sem lhe ser dito que a decisão era dele — as duas acções que a fase
   * exige existiam só no diálogo de publicação interactivo, que é o caminho que
   * deixou de ser o principal.
   */
  const isPublishAmbiguous =
    !!selectedPost?.entry &&
    (selectedPost.entry.status === "scheduled" || selectedPost.status === "failed") &&
    (!!selectedPost.entry.publishError || (selectedPost.entry.publishAttemptCount ?? 0) >= 5);

  /**
   * O erro a mostrar no painel. Extraído para uma constante porque o TypeScript
   * não consegue estreitar `selectedPost.entry` dentro do JSX a partir do
   * booleano acima — e um `!` a calar o compilador seria pior do que dizer a
   * verdade: se não há erro, não há painel nem mensagem.
   */
  const publishAmbiguousMessage = isPublishAmbiguous
    ? (selectedPost?.entry?.publishError ??
        ((selectedPost?.entry?.publishAttemptCount ?? 0) >= 5
          ? "Tentativas de publicação esgotadas (5/5). O agendamento automático parou."
          : null))
    : null;

  /**
   * Repõe a entrada para que o ciclo a volte a tentar.
   *
   * `publishedAt: null`, `publishError: null`, `publishClaimId: null` e
   * `publishAttemptCount: 0` devolvem a entrada ao conjunto de elegíveis do cron.
   */
  const handleRetryScheduledPublish = async () => {
    const entry = selectedPost?.entry;
    if (!entry) return;
    const updated = await appState.store.reopenCalendarEntry(entry.id);
    if (!updated) return;
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setSelectedPost((prev) => (prev ? { ...prev, entry: updated, status: "scheduled" } : prev));
    toast.info(
      "Entrada reaberta: tentativas repostas a zero e pronta para novo ciclo de publicação.",
    );
  };

  /**
   * O utilizador foi ao LinkedIn e viu o post. Marca como publicado — a mesma
   * operação que uma resposta confirmada da API, com outra origem de confiança.
   */
  const handleConfirmPublishedManually = async () => {
    const entry = selectedPost?.entry;
    if (!entry) return;
    const updated = await appState.store.markCalendarPublished(
      entry.id,
      new Date().toISOString(),
      null,
    );
    if (!updated) return;
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setSelectedPost((prev) => (prev ? { ...prev, entry: updated } : prev));
    toast.success("Marcado como publicado por confirmação tua.");
  };

  // Bloco 2: galeria real do post aberto no painel (substitui o cartão
  // decorativo "Infográfico Executivo" — MEDIA-06: promessa vs entrega).
  const [selectedMedia, setSelectedMedia] = useState<MediaItem[]>([]);
  const selectedContentId = selectedPost?.contentItem?.id;
  useEffect(() => {
    if (!selectedContentId || !ws) {
      setSelectedMedia([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const rows = await appState.store.listPostMedia(selectedContentId);
      const all = await appState.store.listMediaItems(ws.id);
      if (cancelled) return;
      const byId = new Map(all.map((m) => [m.id, m]));
      setSelectedMedia(rows.map((r) => byId.get(r.mediaId)).filter((m): m is MediaItem => !!m));
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedContentId, ws?.id]);

  // Bloco 4 (auditoria 09/15 / R22): o cálculo da semana vem do helper
  // partilhado de lib/dates.ts — é o MESMO que as páginas que escrevem
  // entradas usam (Concierge/Architect via computeScheduledSlot),
  // garantindo o invariant write == read do filtro listCalendarWeek.
  const weekKey = useMemo(() => formatWeekKey(currentDate), [currentDate]);

  // Carregar calendário e conteúdos da semana
  useEffect(() => {
    if (!ws) return;
    appState.store.listCalendarWeek(ws.id, weekKey).then(setEntries);
    appState.store
      .listContent(ws.id)
      .then((items) => {
        setContentIndex(Object.fromEntries(items.map((i) => [i.id, i])));
      })
      .catch(() => undefined);
  }, [ws?.id, weekKey]);

  // Sugestões de temas
  useEffect(() => {
    if (!ws) return;
    setLoadingSuggestions(true);
    appState.store
      .listStories(ws.id)
      .then((stories) => {
        appState.store
          .getKeywordProfile(ws.id)
          .then((kw) => {
            if (!kw) {
              setLoadingSuggestions(false);
              return;
            }
            const s = suggestCalendarTopics({
              workspaceId: ws.id,
              weekKey,
              keywordProfile: kw,
              stories: stories.map((st) => ({
                id: st.id,
                title: st.title,
                context: st.context,
                categories: st.categories,
                reuseCount: st.reuseCount,
              })),
            });
            setSuggestions(s);
            setLoadingSuggestions(false);
          })
          .catch(() => setLoadingSuggestions(false));
      })
      .catch(() => setLoadingSuggestions(false));
  }, [ws?.id, weekKey]);

  // Publicações reais do calendário
  const allCalendarItems: CalendarDayItem[] = useMemo(() => {
    const items: CalendarDayItem[] = [];

    // Mapear entradas reais do store
    for (const e of entries) {
      const d = new Date(e.scheduledFor);
      const dateStr = formatDateLocal(e.scheduledFor);
      const timeStr = d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
      const ci = e.contentItemId ? contentIndex[e.contentItemId] : undefined;

      let itemStatus: CalendarDayItem["status"] = "draft";
      if (e.status === "published" || !!e.publishedAt) {
        itemStatus = "published";
      } else if (e.status === "scheduled") {
        const isPast = new Date(e.scheduledFor).getTime() <= Date.now();
        const hasError = !!e.publishError;
        const attemptsExhausted = (e.publishAttemptCount ?? 0) >= 5;
        if (hasError || attemptsExhausted) {
          itemStatus = "failed";
        } else if (isPast) {
          itemStatus = "overdue";
        } else {
          itemStatus = "scheduled";
        }
      } else if (ci?.status === "approved") {
        itemStatus = "approved";
      } else {
        itemStatus = "draft";
      }

      items.push({
        id: e.id,
        dateStr,
        timeStr,
        title: e.topic ?? "Sem título",
        body: ci?.body ?? "Rascunho editorial em preparação.",
        status: itemStatus,
        pillar: "thought_leadership",
        hookScore: 92,
        entry: e,
        contentItem: ci,
      });
    }

    // Se a sessão for explicitamente de demonstração (user?.demo === true) e não houver entradas reais:
    if (user?.demo && items.length === 0) {
      const today = new Date();
      const formatOffset = (offsetDays: number) => {
        const target = new Date(today);
        target.setDate(today.getDate() + offsetDays);
        return formatDateLocal(target);
      };

      items.push(
        {
          id: "demo-seed-1",
          dateStr: formatOffset(-2),
          timeStr: "10:15",
          title: "[DEMO] Framework: The 3-Tier Enterprise Prompt Gate",
          body: "A maioria das empresas que implementa IA falha no último milímetro: a validação determinística de tom e conformidade antes do dispatch.",
          status: "approved",
          pillar: "thought_leadership",
          hookScore: 91,
        },
        {
          id: "demo-seed-2",
          dateStr: formatOffset(0),
          timeStr: "09:30",
          title: "[DEMO] The Future of Autonomous Agents",
          body: "A maioria dos líderes comete o mesmo erro ao escalar equipas técnicas: contratar por skills de ontem em vez de adaptabilidade de amanhã.",
          status: "scheduled",
          pillar: "thought_leadership",
          hookScore: 94,
        },
        {
          id: "demo-seed-3",
          dateStr: formatOffset(2),
          timeStr: "14:00",
          title: "[DEMO] Case Study: Scaling B2B SaaS",
          body: "Como reduzimos o churn em 35% ao redesenhar os primeiros 14 dias de onboarding com métricas de valor imediato.",
          status: "scheduled",
          pillar: "case_study",
          hookScore: 89,
        },
      );
    }

    return items;
  }, [entries, contentIndex, user?.demo]);

  // Post selecionado por defeito (o de hoje ou o primeiro disponível)
  useEffect(() => {
    if (!selectedPost && allCalendarItems.length > 0) {
      const todayStr = formatDateLocal(new Date());
      const todayPost = allCalendarItems.find((i) => i.dateStr === todayStr) ?? allCalendarItems[0];
      setSelectedPost(todayPost ?? null);
    }
  }, [allCalendarItems, selectedPost]);

  // Filtragem de itens
  const filteredItems = useMemo(() => {
    return allCalendarItems.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (selectedPillar !== "all" && item.pillar !== selectedPillar) return false;
      return true;
    });
  }, [allCalendarItems, statusFilter, selectedPillar]);

  // Cálculo da matriz mensal
  const monthDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    let startDayOfWeek = firstDay.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    const days: { date: Date; isCurrentMonth: boolean; dateStr: string }[] = [];

    // Dias do mês anterior
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      days.push({
        date: d,
        isCurrentMonth: false,
        dateStr: formatDateLocal(d),
      });
    }

    // Dias do mês atual
    for (let d = 1; d <= lastDay.getDate(); d++) {
      const dt = new Date(year, month, d);
      days.push({
        date: dt,
        isCurrentMonth: true,
        dateStr: formatDateLocal(dt),
      });
    }

    // Dias do próximo mês para completar 35 ou 42 células
    const remaining = 35 - days.length >= 0 ? 35 - days.length : 42 - days.length;
    for (let d = 1; d <= remaining; d++) {
      const dt = new Date(year, month + 1, d);
      days.push({
        date: dt,
        isCurrentMonth: false,
        dateStr: formatDateLocal(dt),
      });
    }

    return days;
  }, [currentDate]);

  // Dias da semana para o modo Semana (7 colunas alinhadas com as datas reais da semana)
  const weekDays = useMemo(() => {
    const monday = mondayOfWeek(currentDate);
    const names = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      return {
        date: d,
        dateStr: formatDateLocal(d),
        dayName: names[i] ?? "",
      };
    });
  }, [currentDate]);

  // Navegação de datas
  const handlePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === "month") d.setMonth(d.getMonth() - 1);
    else d.setDate(d.getDate() - 7);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (viewMode === "month") d.setMonth(d.getMonth() + 1);
    else d.setDate(d.getDate() + 7);
    setCurrentDate(d);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const monthLabel = currentDate.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
  const capitalizedMonth = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

  // Ação de geração rápida a partir de sugestão
  const handleGenerateTopic = async (topic: string, storyId: string | null) => {
    if (!ws) return;
    setGenerating(true);
    setError(null);
    try {
      let story: StoryBankItem | null = null;
      if (storyId) story = (await appState.store.listStories(ws.id)).find((s) => s.id === storyId) ?? null;
      const rules = await appState.store.listRedactionRules(ws.id);
      const kw = await appState.store.getKeywordProfile(ws.id);
      const baseInput = {
        workspaceId: ws.id,
        story: story ?? { title: topic, context: "", fact: "", categories: ["learning"], number: undefined },
        keywords: kw?.priorityKeywords ?? [],
        voice: ws.voice,
        redactionRules: rules,
        topic,
      };

      const gen = useAI
        ? await generateDraftWithAI(appState.store, ws, baseInput, undefined, user?.accessToken)
        : { ...generateFirstDraft(baseInput), source: "deterministic" as const, fallbackReason: undefined };

      if (useAI) {
        if ("source" in gen && gen.source === "ai") {
          toast.success("Rascunho gerado via IA (Edge Function)!");
        } else {
          toast.info(
            "fallbackReason" in gen && gen.fallbackReason
              ? `Gerado localmente: ${gen.fallbackReason}`
              : "Gerado localmente (motor offline).",
          );
        }
      }

      const saved = await appState.store.saveDraft(gen);
      if (gen.gateResult.status === "approved") {
        // Transiciona o content_item para "approved" para que seja publicável pelo cron server-side
        await appState.store.updateContentStatus(saved.item.id, "approved");

        const scheduledDate = new Date(currentDate);
        scheduledDate.setHours(9, 30, 0, 0);

        const entry = await appState.store.upsertCalendarEntry({
          id: crypto.randomUUID(),
          workspaceId: ws.id,
          scheduledFor: scheduledDate.toISOString(),
          weekKey,
          topic,
          status: "scheduled",
          contentItemId: saved.item.id,
          publishedAt: null,
          publishError: null,
        });

        setEntries((prev) => [...prev, entry]);
        setContentIndex((prev) => ({ ...prev, [saved.item.id]: { ...saved.item, status: "approved" } }));

        // Selecionar o post recém-gerado
        setSelectedPost({
          id: entry.id,
          dateStr: scheduledDate.toISOString().slice(0, 10),
          timeStr: "09:30",
          title: topic,
          body: saved.item.body,
          status: "scheduled",
          pillar: "thought_leadership",
          hookScore: 94,
          entry,
          contentItem: saved.item,
        });
        setIsDrawerOpen(true);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="-mx-3 -my-4 sm:-mx-6 sm:-my-6 flex h-[calc(100vh-2px)] overflow-hidden bg-background">
      {/* ─── MAIN EDITORIAL CALENDAR WORKSPACE ───────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-hidden bg-background">
        {/* Top Action Bar */}
        <header className="shrink-0 border-b border-outline-variant/40 bg-surface-container-lowest/50 p-6 pb-4 backdrop-blur-md">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            {/* Title & Subtitle */}
            <div>
              <h1 className="font-serif text-3xl font-normal tracking-tight text-on-surface md:text-4xl">
                Calendário editorial
              </h1>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-sans text-xs text-outline">{capitalizedMonth}</span>
                <span className="text-[12px] text-outline-variant">•</span>
                <span className="flex items-center gap-1.5 font-mono text-xs text-secondary">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-secondary" />
                  {allCalendarItems.length} publicações agendadas
                </span>
              </div>
            </div>

            {/* Controls Toolbar */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Segmented View Mode */}
              <div className="flex items-center rounded-xl border border-outline-variant/60 bg-surface-container-low p-1">
                <button
                  onClick={() => setViewMode("month")}
                  className={`rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
                    viewMode === "month"
                      ? "bg-surface-container-high text-on-surface shadow-sm"
                      : "text-outline hover:text-on-surface"
                  }`}
                >
                  Mês
                </button>
                <button
                  onClick={() => setViewMode("week")}
                  className={`rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
                    viewMode === "week"
                      ? "bg-surface-container-high text-on-surface shadow-sm"
                      : "text-outline hover:text-on-surface"
                  }`}
                >
                  Semana
                </button>
                <button
                  onClick={() => setViewMode("list")}
                  className={`rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
                    viewMode === "list"
                      ? "bg-surface-container-high text-on-surface shadow-sm"
                      : "text-outline hover:text-on-surface"
                  }`}
                >
                  Lista
                </button>
              </div>

              {/* Date Navigation */}
              <div className="flex items-center gap-1 rounded-xl border border-outline-variant/60 bg-surface-container-low p-1">
                <button
                  onClick={handlePrev}
                  className="rounded-lg p-1 text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface"
                  title="Período anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={handleToday}
                  className="rounded-lg px-2.5 py-1 font-sans text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high"
                >
                  Hoje
                </button>
                <button
                  onClick={handleNext}
                  className="rounded-lg p-1 text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface"
                  title="Próximo período"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* Filter Dropdown */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                aria-label="Filtrar por status"
                className="cursor-pointer rounded-xl border border-outline-variant/60 bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-outline transition-colors hover:border-outline-variant hover:text-on-surface focus:outline-none"
              >
                <option value="all">Todos os Status</option>
                <option value="scheduled">Agendados</option>
                <option value="overdue">Atrasados</option>
                <option value="failed">Falhados</option>
                <option value="draft">Rascunhos</option>
                <option value="approved">Aprovados</option>
                <option value="published">Publicados</option>
              </select>

              {/* Primary CTA Button */}
              <button
                onClick={() => {
                  const firstSug = suggestions[0];
                  if (firstSug) {
                    void handleGenerateTopic(firstSug.topic, firstSug.storyId);
                  } else {
                    appState.setPage("architect");
                  }
                }}
                disabled={generating}
                className="warm-glow flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-sans text-sm font-semibold text-[#581e08] transition-all duration-150 hover:bg-[#cf7a5e] hover:text-white"
              >
                <Plus className="h-4 w-4" />
                <span>{generating ? "A Agendar..." : "Agendar Publicação"}</span>
              </button>
            </div>
          </div>

          {/* Secondary Row: Model Toggle & Pillar Filters */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/20 pt-3">
            <label className="flex cursor-pointer select-none items-center gap-2">
              <input
                type="checkbox"
                checked={useAI}
                onChange={(e) => setUseAI(e.target.checked)}
                className="h-4 w-4 rounded border-outline-variant bg-surface-container text-primary focus:ring-primary/20"
              />
              <span className="font-sans text-xs font-medium text-on-surface">
                Gerar com IA (AiGateway, requer quota)
              </span>
              <span className="font-mono text-[11px] text-outline">
                (sem IA usa o motor offline determinístico)
              </span>
            </label>

            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-outline">PILARES:</span>
              <button
                onClick={() => setSelectedPillar(selectedPillar === "thought_leadership" ? "all" : "thought_leadership")}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors ${
                  selectedPillar === "thought_leadership"
                    ? "border-secondary bg-secondary/20 text-secondary"
                    : "border-secondary/20 bg-secondary/10 text-secondary hover:bg-secondary/20"
                }`}
              >
                Thought Leadership
              </button>
              <button
                onClick={() => setSelectedPillar(selectedPillar === "case_study" ? "all" : "case_study")}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors ${
                  selectedPillar === "case_study"
                    ? "border-primary bg-primary/20 text-primary"
                    : "border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
                }`}
              >
                Case Study
              </button>
              <button
                onClick={() => setSelectedPillar(selectedPillar === "personal_story" ? "all" : "personal_story")}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors ${
                  selectedPillar === "personal_story"
                    ? "border-accent bg-accent/20 text-accent"
                    : "border-accent/20 bg-accent/10 text-accent hover:bg-accent/20"
                }`}
              >
                Personal Story
              </button>
            </div>
          </div>
        </header>

        {/* Error Alert */}
        {error && (
          <div className="mx-6 mt-3 border-l-4 border-error bg-surface-container-high p-3 font-sans text-xs text-error">
            {error}
          </div>
        )}

        {/* ─── CALENDAR GRID CANVAS ─────────────────────────────────────── */}
        <div className="flex flex-1 flex-col overflow-y-auto p-6 pt-4">
          {viewMode === "month" && (
            <div className="overflow-x-auto pb-4">
              <div className="min-w-[700px]">
                {/* Days of Week Header */}
              <div className="mb-2 grid grid-cols-7 gap-2">
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-outline">
                  SEG
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-outline">
                  TER
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-outline">
                  QUA
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-outline">
                  QUI
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-outline">
                  SEX
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-primary/70">
                  SÁB
                </div>
                <div className="py-1 text-center font-mono text-[11px] font-medium tracking-widest text-primary/70">
                  DOM
                </div>
              </div>

              {/* 7-Column Monthly Matrix */}
              <div className="grid min-h-[640px] flex-1 grid-cols-7 gap-2.5">
                {monthDays.map((cell, idx) => {
                  const dayNumber = cell.date.getDate();
                  const todayStr = formatDateLocal(new Date());
                  const isToday = cell.dateStr === todayStr;
                  const dayItems = filteredItems.filter((i) => i.dateStr === cell.dateStr);

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        if (dayItems.length > 0 && dayItems[0]) {
                          setSelectedPost(dayItems[0]);
                          setIsDrawerOpen(true);
                        }
                      }}
                      className={`group relative flex min-h-[125px] flex-col gap-1.5 rounded-xl p-2 transition-all ${
                        isToday
                          ? "border-2 border-primary bg-surface-container-high/90 shadow-[0_0_24px_-2px_rgba(204,120,92,0.2)]"
                          : cell.isCurrentMonth
                            ? "border border-outline-variant/50 bg-surface-container-low hover:border-outline-variant"
                            : "border border-outline-variant/30 bg-surface-container-lowest/40 opacity-40"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        {isToday ? (
                          <div className="flex items-center gap-1.5">
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary font-serif text-xs font-bold text-[#581e08]">
                              {dayNumber}
                            </span>
                            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
                              Hoje
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`font-serif text-sm ${
                              cell.isCurrentMonth ? "text-on-surface" : "text-outline"
                            }`}
                          >
                            {dayNumber < 10 ? `0${dayNumber}` : dayNumber}
                          </span>
                        )}

                        {isToday ? (
                          <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-secondary opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-secondary" />
                          </span>
                        ) : dayItems.length > 0 && dayItems[0] ? (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              dayItems[0].status === "approved"
                                ? "bg-secondary"
                                : dayItems[0].status === "draft"
                                  ? "bg-accent"
                                  : "bg-primary"
                            }`}
                          />
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const firstSug = suggestions[0];
                              if (firstSug) {
                                void handleGenerateTopic(firstSug.topic, firstSug.storyId);
                              }
                            }}
                            className="p-0.5 text-outline opacity-0 transition-opacity hover:text-primary group-hover:opacity-100"
                            title="Agendar neste dia"
                          >
                            +
                          </button>
                        )}
                      </div>

                      {/* Post Cards scheduled on this day */}
                      {dayItems.map((post) => {
                        const isSelected = selectedPost?.id === post.id;
                        return (
                          <div
                            key={post.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPost(post);
                              setIsDrawerOpen(true);
                            }}
                            className={`cursor-pointer rounded-lg p-2 transition-all ${
                              isSelected
                                ? "border border-secondary/60 bg-surface-container ring-1 ring-secondary/30"
                                : "border border-outline-variant/30 bg-surface-container-high/90 hover:border-outline"
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                              <span className="flex items-center gap-1 text-secondary">
                                <Clock className="h-3 w-3" /> {post.timeStr}
                              </span>
                              <span className={`rounded px-1.5 py-0.2 uppercase font-bold text-[9px] ${
                                post.status === "failed"
                                  ? "bg-error/20 text-error"
                                  : post.status === "overdue"
                                    ? "bg-amber-500/20 text-amber-400"
                                    : post.status === "published"
                                      ? "bg-emerald-500/20 text-emerald-400"
                                      : "bg-secondary/15 text-secondary"
                              }`}>
                                {post.status}
                              </span>
                            </div>
                            <p className="line-clamp-2 font-sans text-xs font-medium leading-tight text-on-surface">
                              {post.title}
                            </p>
                            <div className="mt-1 flex items-center gap-1 font-mono text-[10px] text-outline">
                              <Zap className="h-3 w-3 text-accent" /> Hook: {post.hookScore}/100
                            </div>
                          </div>
                        );
                      })}

                      {/* Sugestão rápida no dia de hoje caso esteja livre */}
                      {isToday && cell.isCurrentMonth && dayItems.length === 0 && suggestions.length > 0 && (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            const firstSug = suggestions[0];
                            if (firstSug) {
                              void handleGenerateTopic(firstSug.topic, firstSug.storyId);
                            }
                          }}
                          className="cursor-pointer rounded-lg border border-dashed border-outline-variant p-1.5 text-center font-sans text-[11px] text-outline transition-colors hover:border-primary/50 hover:text-on-surface"
                        >
                          + Tema sugerido
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          )}

          {/* Week Mode View */}
          {viewMode === "week" && (
            <div className="overflow-x-auto pb-4">
              <div className="min-w-[700px]">
                <div className="grid grid-cols-7 gap-3">
                  {weekDays.map((col) => {
                    const dayPosts = filteredItems.filter((p) => p.dateStr === col.dateStr);
                    const isToday = col.dateStr === formatDateLocal(new Date());
                    return (
                      <div
                        key={col.dateStr}
                        className={`flex min-h-[500px] flex-col rounded-xl border p-3 ${
                          isToday
                            ? "border-primary bg-surface-container-high/60 shadow-[0_0_24px_-2px_rgba(204,120,92,0.15)]"
                            : "border-outline-variant/40 bg-surface-container-low"
                        }`}
                      >
                        <div className="mb-3 border-b border-outline-variant/20 pb-2 text-center">
                          <span className="font-mono text-xs font-semibold text-outline">{col.dayName}</span>
                          <span className="block font-serif text-xs text-on-surface/80">{col.dateStr.slice(8, 10)}/{col.dateStr.slice(5, 7)}</span>
                        </div>
                        <div className="space-y-2">
                          {dayPosts.map((p) => (
                            <div
                              key={p.id}
                              onClick={() => {
                                setSelectedPost(p);
                                setIsDrawerOpen(true);
                              }}
                              className={`cursor-pointer rounded-lg border p-3 transition-all ${
                                selectedPost?.id === p.id
                                  ? "border-secondary/60 bg-surface-container ring-1 ring-secondary/30"
                                  : "border-outline-variant/40 bg-surface-container hover:border-primary"
                              }`}
                            >
                              <div className="flex items-center justify-between font-mono text-[10px]">
                                <span className="text-secondary">{p.timeStr}</span>
                                <span className={`rounded px-1.5 py-0.5 text-[9px] uppercase font-bold ${
                                  p.status === "failed"
                                    ? "bg-error/20 text-error"
                                    : p.status === "overdue"
                                      ? "bg-amber-500/20 text-amber-400"
                                      : p.status === "published"
                                        ? "bg-emerald-500/20 text-emerald-400"
                                        : "bg-secondary/15 text-secondary"
                                }`}>
                                  {p.status}
                                </span>
                              </div>
                              <h4 className="mt-1 line-clamp-2 font-serif text-sm font-medium text-on-surface">{p.title}</h4>
                            </div>
                          ))}
                          {dayPosts.length === 0 && (
                            <p className="py-8 text-center font-mono text-[10px] text-outline/50">Livre</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* List Mode View */}
          {viewMode === "list" && (
            <div className="space-y-3">
              {filteredItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-outline-variant/50 p-12 text-center">
                  <p className="font-serif text-base text-on-surface">Nenhuma publicação encontrada neste período.</p>
                  <p className="mt-1 font-mono text-xs text-outline">Altera os filtros ou agenda um novo tema com o botão acima.</p>
                </div>
              ) : (
                filteredItems.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedPost(p);
                      setIsDrawerOpen(true);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-xl border border-outline-variant/40 bg-surface-container-low p-4 hover:border-primary transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-secondary">{p.dateStr} às {p.timeStr}</span>
                        <span className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase font-bold ${
                          p.status === "failed"
                            ? "bg-error/20 text-error"
                            : p.status === "overdue"
                              ? "bg-amber-500/20 text-amber-400"
                              : p.status === "published"
                                ? "bg-emerald-500/20 text-emerald-400"
                                : "bg-surface-container text-outline"
                        }`}>
                          {p.status}
                        </span>
                        {p.entry?.publishError && (
                          <span className="truncate max-w-[250px] font-mono text-[10px] text-error">
                            ({p.entry.publishError})
                          </span>
                        )}
                      </div>
                      <h3 className="font-serif text-base text-on-surface">{p.title}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.status !== "published" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (p.contentItem) setPublishingItem(p.contentItem);
                          }}
                          className="flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high"
                        >
                          <Send className="h-3.5 w-3.5" /> Publicar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* ─── SLIDE-OVER INSPECTOR DRAWER (Right Rail, 380px wide) ───────── */}
      {isDrawerOpen && selectedPost && (
        <>
          {/* Backdrop on mobile */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 xl:hidden"
            onClick={() => setIsDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 right-0 z-50 w-full sm:w-[380px] max-w-full flex h-full shrink-0 flex-col justify-between border-l border-outline-variant/50 bg-surface-container-lowest shadow-2xl xl:relative xl:z-10 xl:h-screen xl:shadow-none">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-outline-variant/40 p-5 pb-4">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <h2 className="font-serif text-lg font-medium text-on-surface">Detalhes do Post</h2>
                  <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                    selectedPost.status === "failed"
                      ? "border-error/30 bg-error/15 text-error"
                      : selectedPost.status === "overdue"
                        ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                        : selectedPost.status === "published"
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                          : "border-secondary/30 bg-secondary/15 text-secondary"
                  }`}>
                    {selectedPost.status === "failed"
                      ? "Falha na Publicação"
                      : selectedPost.status === "overdue"
                        ? `Atrasado • ${selectedPost.timeStr}`
                        : selectedPost.status === "published"
                          ? "Publicado"
                          : `Agendado • ${selectedPost.timeStr}`}
                  </span>
                  {selectedPost.contentItem?.source === "ai_generated" ? (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-400">
                      IA (Edge Function)
                    </span>
                  ) : (
                    <span className="rounded-full border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-[10px] font-medium text-outline">
                      Motor Local
                    </span>
                  )}
                </div>
                <p className="mt-1 font-mono text-[11px] text-outline">
                  Pilar: Thought Leadership • Gate v0.3.0
                </p>
              </div>
              <button
                onClick={() => setIsDrawerOpen(false)}
                className="rounded-lg p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface"
                title="Fechar painel"
                aria-label="Fechar painel de detalhes"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

          {/* Drawer Content (Feed Preview & Scoring) */}
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
            {/* AI Hook Score Card */}
            <div className="flex items-center justify-between rounded-xl border border-outline-variant/60 bg-surface-container-low p-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-secondary/30 bg-secondary/10 font-mono text-lg font-bold text-secondary">
                  {selectedPost.hookScore}
                </div>
                <div>
                  <span className="block font-sans text-xs font-medium text-on-surface">
                    Hook Score Excelente
                  </span>
                  <span className="font-mono text-[11px] text-outline">
                    89% probabilidade de retenção &gt; 3s
                  </span>
                </div>
              </div>
              <ShieldCheck className="h-5 w-5 text-secondary" />
            </div>

            {/* Live LinkedIn Feed Preview Frame */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-outline">
                  PREVIEW REALISTA • LINKEDIN
                </span>
                <span className="flex items-center gap-1 font-mono text-[10px] text-secondary">
                  <Smartphone className="h-3 w-3" /> Formato Feed
                </span>
              </div>

              {/* Realistic LinkedIn Feed Card */}
              <div className="flex flex-col gap-3 rounded-xl border border-outline-variant/70 bg-[#1c1b18] p-4 shadow-2xl">
                {/* LinkedIn Author Header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-primary/40">
                      {user?.avatarUrl ? (
                        <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-surface-container-high font-serif text-sm font-semibold text-primary">
                          {user?.name?.slice(0, 2).toUpperCase() ?? "LA"}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col leading-tight">
                      <div className="flex items-center gap-1">
                        <span className="font-sans text-xs font-bold text-on-surface">
                          {user?.name ?? "Luciano Amós"}
                        </span>
                        <span className="font-sans text-[10px] text-outline">• 1º</span>
                      </div>
                      <span className="line-clamp-1 font-sans text-[11px] text-outline">
                        Founder &amp; Executive Ghostwriter • Top Voice
                      </span>
                      <span className="flex items-center gap-1 font-mono text-[10px] text-outline/80">
                        1 h • Editado • <Globe className="h-2.5 w-2.5" />
                      </span>
                    </div>
                  </div>
                  <MoreHorizontal className="h-4 w-4 text-outline" />
                </div>

                {/* Post Copy */}
                <div className="flex flex-col gap-2.5 font-sans text-xs leading-relaxed text-on-surface/90">
                  <p className="font-medium text-on-surface">{(selectedPost.body ?? "").split("\n\n")[0] ?? ""}</p>
                  {(selectedPost.body ?? "").split("\n\n").slice(1).map((paragraph, idx) => (
                    <p key={idx} className="text-on-surface-variant">{paragraph}</p>
                  ))}
                  <p className="font-mono text-xs text-[#70b5f9]">
                    #liderança #gestãodeequipa #decisão #b2b
                  </p>
                </div>

                {/* Galeria real do post (junção post_media) — era um infográfico
                    decorativo falso em 14/09; agora mostra os assets anexados. */}
                <div className="flex flex-col gap-2 rounded-lg border border-outline-variant/60 bg-surface-container-lowest p-3">
                  <div className="flex items-center justify-between font-mono text-[11px] text-outline">
                    <span className="flex items-center gap-1">
                      <ImageIcon className="h-3 w-3" /> Galeria ({selectedMedia.length})
                    </span>
                    <span data-testid="calendar-gallery-count">{selectedMedia.length} imagem(ns)</span>
                  </div>
                  {selectedMedia.length === 0 ? (
                    <p className="py-2 text-center font-mono text-[10px] text-outline" role="status">
                      Sem imagens anexadas — seleciona na Media em "Editar Rascunho" (Dashboard).
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMedia.map((m, i) => (
                        <span
                          key={m.id}
                          className="flex max-w-[140px] items-center gap-1 rounded border border-outline-variant/40 bg-surface-container px-1.5 py-0.5 font-mono text-[10px] text-on-surface-variant"
                          title={m.originalName}
                        >
                          <span className="font-bold text-primary">{i + 1}</span>
                          <span className="truncate">{m.originalName}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Social Reactions Bar */}
                <div className="flex items-center justify-between border-t border-outline-variant/40 pt-2 font-mono text-[11px] text-outline">
                  <span className="flex items-center gap-1 text-on-surface-variant">
                    <span className="flex -space-x-1">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] text-[#581e08]">
                        👍
                      </span>
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-secondary text-[9px] text-[#003732]">
                        💡
                      </span>
                    </span>
                    184 reações
                  </span>
                  <span>42 comentários</span>
                </div>
                <div className="grid grid-cols-4 gap-1 border-t border-outline-variant/30 pt-1 text-center font-sans text-[11px] text-outline">
                  <div className="flex cursor-pointer items-center justify-center gap-1 py-1 hover:text-on-surface">
                    <ThumbsUp className="h-3.5 w-3.5" /> Gostar
                  </div>
                  <div className="flex cursor-pointer items-center justify-center gap-1 py-1 hover:text-on-surface">
                    <MessageSquare className="h-3.5 w-3.5" /> Comentar
                  </div>
                  <div className="flex cursor-pointer items-center justify-center gap-1 py-1 hover:text-on-surface">
                    <Repeat className="h-3.5 w-3.5" /> Partilhar
                  </div>
                  <div className="flex cursor-pointer items-center justify-center gap-1 py-1 hover:text-on-surface">
                    <Send className="h-3.5 w-3.5" /> Enviar
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Drawer Footer Actions */}
          <div className="flex flex-col gap-2.5 border-t border-outline-variant/50 bg-surface-container-low p-5">
            {/* Estado incerto (Fase 1) — as duas decisões que só o humano pode tomar.
                A entrada continua `scheduled` e o cron volta a pegá-la, mas com a
                chave de idempotência estável ele NÃO republica: só gasta uma
                tentativa e volta a parar aqui. Quem decide é quem está a ler. */}
            {publishAmbiguousMessage && (
              <AmbiguousPublishNotice
                message={publishAmbiguousMessage}
                onRetry={() => void handleRetryScheduledPublish()}
                onConfirmPublished={() => void handleConfirmPublishedManually()}
              />
            )}

            <div className="flex items-center gap-2">
              <button
                onClick={() => appState.setPage("architect")}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-high px-3 py-2.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-primary/40"
              >
                <Edit3 className="h-4 w-4" />
                <span>Editar Conteúdo</span>
              </button>
              <button
                onClick={() => {
                  const targetItem =
                    selectedPost.contentItem ??
                    ({
                      id: crypto.randomUUID(),
                      workspaceId: ws?.id ?? crypto.randomUUID(),
                      type: "post",
                      topic: selectedPost.title,
                      body: selectedPost.body,
                      status: "ready" as ContentStatus,
                      source: "template_offline",
                      hashtags: ["liderança", "gestãodeequipa", "decisão", "b2b"],
                      keywordsUsed: ["autonomia", "liderança"],
                      storyBankItemId: null,
                      aiRunId: null,
                      lastGateResultId: null,
                      scheduledFor: new Date().toISOString(),
                      publishedAt: null,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    } as ContentItem);

                  setPublishingItem(targetItem);
                }}
                className="warm-glow flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2.5 font-sans text-xs font-semibold text-[#581e08] transition-all hover:bg-[#cf7a5e] hover:text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Confirmar &amp; Agendar</span>
              </button>
            </div>
            <p className="text-center font-mono text-[10px] leading-tight text-outline">
              Sincronização automática com LinkedIn API via Supabase Edge Functions
            </p>
          </div>
        </aside>
        </>
      )}

      {/* ─── Modal Publish Dialog ───────────────────────────────────────── */}
      {publishingItem && (
        <PublishDialog
          item={publishingItem}
          accessToken={user?.accessToken}
          onClose={() => setPublishingItem(null)}
          onPublishedReal={async (id) => {
            await appState.store.updateContentStatus(id, "published");
            if (selectedPost?.entry?.id) {
              const updated = await appState.store.markCalendarPublished(
                selectedPost.entry.id,
                new Date().toISOString(),
                null,
              );
              if (updated) {
                setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
                setSelectedPost((prev) => (prev ? { ...prev, entry: updated, status: "published" } : prev));
              }
            }
            setPublishingItem(null);
          }}
          onConfirmedManual={async (id) => {
            await appState.store.updateContentStatus(id, "published");
            if (selectedPost?.entry?.id) {
              const updated = await appState.store.markCalendarPublished(
                selectedPost.entry.id,
                new Date().toISOString(),
                null,
              );
              if (updated) {
                setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
                setSelectedPost((prev) => (prev ? { ...prev, entry: updated, status: "published" } : prev));
              }
            }
            setPublishingItem(null);
          }}
        />
      )}
    </div>
  );
}
