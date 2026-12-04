import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { suggestCalendarTopics } from "@ghost/content-engine";
import { buildLocalWeekDays, formatDateLocal, formatWeekKeyLocal, weekKeyFromDateStr } from "./lib/dates";
import { generateDraftWithAI } from "./lib/generateAi";
import { mensagemDeErro, ROTULOS_ROTAS } from "./lib/copy";
import { PublishDialog } from "./components/PublishDialog";
import { AmbiguousPublishNotice } from "./components/AmbiguousPublishNotice";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  ImageIcon,
  MessageSquare,
  Plus,
  Repeat,
  Send,
  Smartphone,
  Sparkles,
  ThumbsUp,
  X,
} from "lucide-react";
import type { StoryBankItem, CalendarEntry, ContentItem, MediaItem } from "@ghost/domain";

// ─── Tipos e constantes ───────────────────────────────────────────────────────

type ViewMode = "month" | "week" | "list";
type ItemStatus = "scheduled" | "draft" | "approved" | "published" | "overdue" | "failed";
type StatusFilter = "all" | "attention" | ItemStatus;

interface CalendarDayItem {
  id: string;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  title: string;
  body: string;
  status: ItemStatus;
  entry: CalendarEntry;
  contentItem?: ContentItem;
}

const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: "month", label: "Mês" },
  { id: "week", label: "Semana" },
  { id: "list", label: "Lista" },
];

const WEEKDAYS_SHORT = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const WEEKDAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

const MAX_PER_DAY = 2; // cartões visíveis por célula no mês
const MAX_ATTEMPTS = 5; // tentativas de publicação antes de parar
const SLOT_HOUR = 9;
const SLOT_MINUTE = 30;

/** Uma única fonte de verdade para rótulo e cores de cada estado. */
const STATUS_META: Record<ItemStatus, { label: string; chip: string; dot: string }> = {
  scheduled: { label: "Agendado", chip: "border-secondary/30 bg-secondary/10 text-secondary", dot: "bg-secondary" },
  approved: { label: "Aprovado", chip: "border-primary/30 bg-primary/10 text-primary", dot: "bg-primary" },
  draft: { label: "Rascunho", chip: "border-outline-variant bg-surface-container text-on-surface-variant", dot: "bg-outline" },
  published: { label: "Publicado", chip: "border-success/30 bg-success/10 text-success", dot: "bg-success" },
  overdue: { label: "Atrasado", chip: "border-warning/30 bg-warning/10 text-warning", dot: "bg-warning" },
  failed: { label: "Falhou", chip: "border-error/30 bg-error/10 text-error", dot: "bg-error" },
};

const FILTER_ORDER: ItemStatus[] = ["scheduled", "overdue", "failed", "draft", "approved", "published"];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function deriveStatus(e: CalendarEntry, ci?: ContentItem): ItemStatus {
  if (e.status === "published" || !!e.publishedAt) return "published";
  if (e.status === "scheduled") {
    if (e.publishError || (e.publishAttemptCount ?? 0) >= MAX_ATTEMPTS) return "failed";
    return new Date(e.scheduledFor).getTime() <= Date.now() ? "overdue" : "scheduled";
  }
  return ci?.status === "approved" ? "approved" : "draft";
}

function matchesFilter(status: ItemStatus, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "attention") return status === "overdue" || status === "failed";
  return status === filter;
}

/** Horário padrão de agendamento num dado dia (hora local). */
function slotForDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), SLOT_HOUR, SLOT_MINUTE, 0, 0);
}

/** Próximo horário livre: hoje às 09:30 se ainda não passou, senão amanhã. */
function nextSlot(): Date {
  const d = slotForDay(new Date());
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d;
}

const formatSlot = (d: Date) =>
  `${d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;

// ─── Componentes pequenos ─────────────────────────────────────────────────────

function StatusChip({ status }: { status: ItemStatus }) {
  const meta = STATUS_META[status];
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-xs font-medium ${meta.chip}`}>
      {meta.label}
    </span>
  );
}

function PostCard({
  post,
  selected,
  onOpen,
}: {
  post: CalendarDayItem;
  selected: boolean;
  onOpen: (p: CalendarDayItem) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(post);
      }}
      className={`w-full rounded-lg border p-2 text-left transition-all ${selected
          ? "border-secondary/60 bg-surface-container ring-1 ring-secondary/30"
          : "border-outline-variant/30 bg-surface-container-high/90 hover:border-primary/60"
        }`}
    >
      <div className="mb-1 flex items-center justify-between gap-1 font-mono text-xs tabular-nums">
        <span className="flex items-center gap-1 whitespace-nowrap text-secondary">
          <Clock className="h-3 w-3 shrink-0" /> {post.timeStr}
        </span>
        <StatusChip status={post.status} />
      </div>
      <p className="line-clamp-2 font-sans text-xs font-medium leading-tight text-on-surface">{post.title}</p>
    </button>
  );
}

// ─── Painel lateral de detalhes ───────────────────────────────────────────────

function getDrawerFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "textarea:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

function useIsMobileDrawer(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1280 : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsMobile(window.innerWidth < 1280);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return isMobile;
}

function PostDrawer({
  post,
  busy = false,
  paused = false,
  onClose,
  onPublish,
  onRetry,
  onConfirmPublished,
  onEdit,
  onAnalytics,
}: {
  post: CalendarDayItem;
  busy?: boolean;
  paused?: boolean;
  onClose: () => void;
  onPublish: (p: CalendarDayItem) => void;
  onRetry: (entry: CalendarEntry) => void;
  onConfirmPublished: (entry: CalendarEntry) => void;
  onEdit: () => void;
  onAnalytics: () => void;
}) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const toast = useToast();
  const [media, setMedia] = useState<MediaItem[]>([]);
  const contentId = post.contentItem?.id;

  const isMobileDrawer = useIsMobileDrawer();
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Foco inicial e reposição de foco quando em modo drawer mobile (< xl)
  useEffect(() => {
    if (!isMobileDrawer) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      (closeButtonRef.current ?? drawerRef.current)?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isMobileDrawer, post.id]);

  // Escape e focus trap Tab/Shift+Tab no drawer mobile (pausado quando PublishDialog está aberto)
  useEffect(() => {
    if (!isMobileDrawer || paused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !drawerRef.current) return;

      const focusables = getDrawerFocusableElements(drawerRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !drawerRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !drawerRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isMobileDrawer, paused]);

  // Galeria real do post (junção post_media).
  useEffect(() => {
    if (!contentId || !ws) {
      setMedia([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const rows = await store.listPostMedia(contentId);
        const all = await store.listMediaItems(ws.id);
        if (cancelled) return;
        const byId = new Map(all.map((m) => [m.id, m]));
        setMedia(rows.map((r) => byId.get(r.mediaId)).filter((m): m is MediaItem => !!m));
      } catch {
        if (!cancelled) setMedia([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contentId, ws?.id, store]);

  /**
   * Estado INCERTO: a última tentativa (cron ou app) não confirmou se o post saiu.
   * A entrada continua `scheduled` com erro preenchido (ver `finish_calendar_publish`).
   * Só o humano decide entre repor a fila e confirmar que já saiu.
   */
  const { entry } = post;
  const attempts = entry.publishAttemptCount ?? 0;
  const isAmbiguous =
    (entry.status === "scheduled" || post.status === "failed") && (!!entry.publishError || attempts >= MAX_ATTEMPTS);
  const ambiguousMessage = isAmbiguous
    ? (entry.publishError
        ? mensagemDeErro(entry.publishError, "Falha na publicação automática. Confirma o estado antes de repetir.")
        : attempts >= MAX_ATTEMPTS
          ? `Tentativas de publicação esgotadas (${MAX_ATTEMPTS}/${MAX_ATTEMPTS}). O agendamento automático parou.`
          : null)
    : null;

  const paragraphs = post.body.split("\n\n").filter(Boolean);
  const hashtags = (post.contentItem?.hashtags ?? []).map((h) => (h.startsWith("#") ? h : `#${h}`));
  const when = new Date(entry.scheduledFor).toLocaleDateString("pt-PT", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const hasApprovedGate = Boolean(post.contentItem?.lastGateResultId);
  const isUnvalidatedDraft = post.status === "draft" && !hasApprovedGate;
  const canPublish = !!post.contentItem && post.status !== "published" && !isUnvalidatedDraft;

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(post.body);
      toast.success("Texto copiado.");
    } catch {
      toast.error("Não foi possível copiar o texto.");
    }
  };

  return (
    <>
      {/* Fundo escuro em ecrãs pequenos */}
      <div
        className="fixed inset-0 z-40 bg-black/50 xl:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        tabIndex={isMobileDrawer ? -1 : undefined}
        role={isMobileDrawer ? "dialog" : undefined}
        aria-modal={isMobileDrawer ? "true" : undefined}
        aria-label="Detalhes do post"
        className="fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-full shrink-0 flex-col justify-between border-l border-outline-variant/60 bg-surface-container-lowest shadow-lg sm:w-[380px] xl:sticky xl:top-6 xl:z-10 xl:h-[calc(100vh-3rem)] xl:overflow-hidden xl:rounded-2xl xl:border xl:border-outline-variant xl:shadow-none focus:outline-none"
      >
        <div className="flex items-start justify-between border-b border-outline-variant/40 p-5 pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-lg font-medium text-on-surface">Detalhes do post</h2>
              <StatusChip status={post.status} />
              {post.contentItem && (
                <span className="rounded-full border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-xs font-medium text-on-surface-variant">
                  {post.contentItem.source === "ai_generated" ? "Gerado com IA" : "Motor local"}
                </span>
              )}
            </div>
            <p className="mt-1 font-sans text-xs capitalize text-on-surface-variant">
              {when} · {post.timeStr}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
            title="Fechar painel (Esc)"
            aria-label="Fechar painel de detalhes"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Pré-visualização</span>
            <span className="flex items-center gap-1 font-mono text-xs text-secondary">
              <Smartphone className="h-3 w-3" /> Formato feed
            </span>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-outline-variant/70 bg-surface-container p-4">
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-primary/40">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-surface-container-high font-serif text-sm font-semibold text-primary">
                    {user?.name?.slice(0, 2).toUpperCase() ?? "EU"}
                  </div>
                )}
              </div>
              <span className="font-sans text-xs font-bold text-on-surface">{user?.name ?? "O teu nome"}</span>
            </div>

            {paragraphs.length === 0 ? (
              <p className="py-4 text-center font-sans text-xs text-on-surface-variant">
                Este agendamento ainda não tem texto associado.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5 font-sans text-xs leading-relaxed">
                <p className="font-medium text-on-surface">{paragraphs[0]}</p>
                {paragraphs.slice(1).map((p, i) => (
                  <p key={i} className="text-on-surface-variant">
                    {p}
                  </p>
                ))}
                {hashtags.length > 0 && <p className="font-mono text-xs text-primary">{hashtags.join(" ")}</p>}
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-lg border border-outline-variant/60 bg-surface-container-lowest p-3">
              <div className="flex items-center justify-between font-mono text-xs text-on-surface-variant">
                <span className="flex items-center gap-1">
                  <ImageIcon className="h-3 w-3" /> Galeria ({media.length})
                </span>
                <span data-testid="calendar-gallery-count">{media.length} imagem(ns)</span>
              </div>
              {media.length === 0 ? (
                <p className="py-1 text-center font-mono text-xs text-on-surface-variant" role="status">
                  Sem imagens anexadas. Anexa no Compositor ou seleciona a partir do Acervo Editorial.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {media.map((m, i) => (
                    <span
                      key={m.id}
                      className="flex max-w-[140px] items-center gap-1 rounded border border-outline-variant/40 bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant"
                      title={m.originalName}
                    >
                      <span className="font-bold text-primary">{i + 1}</span>
                      <span className="truncate">{m.originalName}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Barra de ações do LinkedIn: só ilustra o feed, não é interativa. */}
            <div
              className="grid grid-cols-4 gap-1 border-t border-outline-variant/30 pt-1 text-center font-sans text-xs text-on-surface-variant"
              aria-hidden="true"
            >
              <div className="flex items-center justify-center gap-1 py-1">
                <ThumbsUp className="h-3.5 w-3.5" /> Gostar
              </div>
              <div className="flex items-center justify-center gap-1 py-1">
                <MessageSquare className="h-3.5 w-3.5" /> Comentar
              </div>
              <div className="flex items-center justify-center gap-1 py-1">
                <Repeat className="h-3.5 w-3.5" /> Partilhar
              </div>
              <div className="flex items-center justify-center gap-1 py-1">
                <Send className="h-3.5 w-3.5" /> Enviar
              </div>
            </div>
          </div>

          {paragraphs.length > 0 && (
            <button
              type="button"
              onClick={() => void copyText()}
              className="flex min-h-[44px] sm:min-h-[36px] items-center justify-center gap-1.5 self-start rounded-lg border border-outline-variant/60 px-3 py-1.5 font-sans text-xs text-on-surface-variant transition-colors hover:border-primary/40 hover:text-on-surface"
            >
              <Copy className="h-3.5 w-3.5" /> Copiar texto
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2.5 border-t border-outline-variant/50 bg-surface-container-low p-5">
          {ambiguousMessage && (
            <AmbiguousPublishNotice
              message={ambiguousMessage}
              onRetry={() => onRetry(entry)}
              onConfirmPublished={() => onConfirmPublished(entry)}
            />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onEdit}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-high px-3 py-2.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-primary/40 disabled:opacity-50 md:min-h-[38px]"
            >
              <Edit3 className="h-4 w-4" />
              <span>Editar conteúdo</span>
            </button>
            {post.status !== "published" && (
              <button
                type="button"
                onClick={() => onPublish(post)}
                disabled={!canPublish || busy}
                title={
                  !post.contentItem
                    ? "Este agendamento não tem conteúdo associado."
                    : isUnvalidatedDraft
                      ? "Rascunho sem gate editorial aprovado. Revê antes de publicar."
                      : undefined
                }
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[38px]"
              >
                <Send className="h-4 w-4" />
                <span>{busy ? "A processar..." : "Publicar agora"}</span>
              </button>
            )}
          </div>

          {isUnvalidatedDraft && (
            <p role="status" className="text-center font-mono text-xs leading-tight text-warning">
              Rascunho sem gate editorial aprovado — revê o conteúdo antes de publicar.
            </p>
          )}

          {post.status === "scheduled" && (
            <p className="text-center font-mono text-xs leading-tight text-on-surface-variant">
              Se não publicares antes, publicamos por ti à hora marcada, mesmo com a app fechada.
            </p>
          )}

          <button
            type="button"
            onClick={onAnalytics}
            className="min-h-[44px] sm:min-h-[36px] w-full text-center font-sans text-xs text-on-surface-variant underline-offset-2 transition-colors hover:text-on-surface hover:underline"
          >
            Ver o desempenho das publicações já feitas
          </button>
        </div>
      </aside>
    </>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function CalendarPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();

  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("month");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [contentIndex, setContentIndex] = useState<Record<string, ContentItem>>({});
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [suggestions, setSuggestions] = useState<{ topic: string; storyId: string | null }[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bgAiTasks = useBackgroundTasksStore((s) => s.aiTasks);

  // Guardamos só o id: o post aberto é sempre derivado do estado atual,
  // por isso não há cópias a manter sincronizadas depois de publicar/repor.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // O alvo da publicação leva o id da entrada, para não marcar a entrada errada
  // quando se publica a partir da lista sem abrir o painel.
  const [publishing, setPublishing] = useState<{ item: ContentItem; entryId: string } | null>(null);

  // ─── Grelhas de datas ─────────────────────────────────────────────────────

  const monthDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const lastDay = new Date(year, month + 1, 0);
    const startOffset = (new Date(year, month, 1).getDay() + 6) % 7; // segunda = 0
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    const cells: { date: Date; isCurrentMonth: boolean; dateStr: string }[] = [];
    const push = (d: Date, isCurrentMonth: boolean) =>
      cells.push({ date: d, isCurrentMonth, dateStr: formatDateLocal(d) });

    for (let i = startOffset - 1; i >= 0; i--) push(new Date(year, month - 1, prevMonthLastDay - i), false);
    for (let d = 1; d <= lastDay.getDate(); d++) push(new Date(year, month, d), true);
    const total = cells.length > 35 ? 42 : 35;
    for (let d = 1; cells.length < total; d++) push(new Date(year, month + 1, d), false);
    return cells;
  }, [currentDate]);

  const weekDays = useMemo(() => {
    return buildLocalWeekDays(currentDate).map((day, i) => ({
      ...day,
      dayName: WEEKDAY_NAMES[i]!,
    }));
  }, [currentDate]);

  // Semanas a carregar. O mês mostra ~5 semanas, por isso carregamos todas,
  // não só a da data atual. Derivado de YYYY-MM-DD local (sem passar por
  // meia-noite UTC) para não perder a última semana em fusos positivos.
  const visibleWeekKeys = useMemo(() => {
    if (viewMode === "week") {
      const first = weekDays[0];
      return [first ? weekKeyFromDateStr(first.dateStr) : formatWeekKeyLocal(currentDate)];
    }
    const keys = new Set<string>();
    for (let i = 0; i < monthDays.length; i += 7) {
      const monday = monthDays[i];
      if (monday) keys.add(weekKeyFromDateStr(monday.dateStr));
    }
    return [...keys];
  }, [viewMode, currentDate, monthDays, weekDays]);
  const weekKeysSignature = visibleWeekKeys.join(",");

  const rangeLabel = useMemo(() => {
    if (viewMode === "week") {
      const first = weekDays[0]?.date;
      const last = weekDays[6]?.date;
      if (!first || !last) return "";
      const short = (d: Date) => d.toLocaleDateString("pt-PT", { day: "numeric", month: "short" });
      return `${short(first)} – ${last.toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" })}`;
    }
    const label = currentDate.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [viewMode, currentDate, weekDays]);

  // ─── Dados ────────────────────────────────────────────────────────────────

  useEffect(() => {
    setSelectedId(null);
    setPublishing(null);
    setEntries([]);
    setContentIndex({});
    setError(null);
  }, [ws?.id]);

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoadingEntries(true);
    void (async () => {
      try {
        const [weeks, items] = await Promise.all([
          Promise.all(visibleWeekKeys.map((k) => store.listCalendarWeek(ws.id, k))),
          store.listContent(ws.id),
        ]);
        if (cancelled) return;
        setEntries(weeks.flat());
        setContentIndex(Object.fromEntries(items.map((i) => [i.id, i])));
      } catch (e) {
        if (!cancelled) setError(mensagemDeErro(e, "Erro ao carregar o calendário."));
      } finally {
        if (!cancelled) setLoadingEntries(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, weekKeysSignature, store]);

  const suggestionsWeekKey = useMemo(() => formatWeekKeyLocal(currentDate), [currentDate]);
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoadingSuggestions(true);
    void (async () => {
      try {
        const [stories, kw] = await Promise.all([
          store.listStories(ws.id),
          store.getKeywordProfile(ws.id),
        ]);
        if (cancelled) return;
        if (!kw) {
          setSuggestions([]);
          return;
        }
        setSuggestions(
          suggestCalendarTopics({
            workspaceId: ws.id,
            weekKey: suggestionsWeekKey,
            keywordProfile: kw,
            stories: stories.map((st) => ({
              id: st.id,
              title: st.title,
              context: st.context,
              categories: st.categories,
              reuseCount: st.reuseCount,
            })),
          }),
        );
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, suggestionsWeekKey, store]);

  const allCalendarItems: CalendarDayItem[] = useMemo(
    () =>
      [...entries]
        .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
        .map((e) => {
          const ci = e.contentItemId ? contentIndex[e.contentItemId] : undefined;
          return {
            id: e.id,
            dateStr: formatDateLocal(e.scheduledFor),
            timeStr: new Date(e.scheduledFor).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }),
            title: e.topic ?? "Sem título",
            body: ci?.body ?? "",
            status: deriveStatus(e, ci),
            entry: e,
            contentItem: ci,
          };
        }),
    [entries, contentIndex],
  );

  const filteredItems = useMemo(
    () => allCalendarItems.filter((i) => matchesFilter(i.status, statusFilter)),
    [allCalendarItems, statusFilter],
  );

  const itemsByDay = useMemo(() => {
    const map = new Map<string, CalendarDayItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.dateStr) ?? [];
      list.push(item);
      map.set(item.dateStr, list);
    }
    return map;
  }, [filteredItems]);

  const counts = useMemo(() => {
    const c: Record<ItemStatus, number> = { scheduled: 0, draft: 0, approved: 0, published: 0, overdue: 0, failed: 0 };
    for (const i of allCalendarItems) c[i.status] += 1;
    return c;
  }, [allCalendarItems]);
  const attentionCount = counts.overdue + counts.failed;

  const selectedPost = useMemo(
    () => allCalendarItems.find((i) => i.id === selectedId) ?? null,
    [allCalendarItems, selectedId],
  );

  useEffect(() => {
    if (!selectedId || publishing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, publishing]);

  // Consome resultado (ou erro) de tarefa calendar_topic em segundo plano
  useEffect(() => {
    if (!ws) return;
    const tasks = Object.values(bgAiTasks).filter(
      (t) =>
        t.workspaceId === ws.id &&
        t.targetPage === "calendar" &&
        t.kind === "calendar_topic" &&
        !t.consumed,
    );
    if (tasks.some((t) => t.status === "running")) {
      setGenerating(true);
    }
    for (const task of tasks) {
      if (task.status === "done") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        setGenerating(false);
        const res = task.result as
          | { entry: CalendarEntry; savedItem: ContentItem }
          | undefined;
        if (res?.entry && res?.savedItem) {
          setEntries((prev) =>
            prev.some((e) => e.id === res.entry.id) ? prev : [...prev, res.entry],
          );
          setContentIndex((prev) => ({ ...prev, [res.savedItem.id]: res.savedItem }));
        }
      } else if (task.status === "error") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        setGenerating(false);
        const msg = mensagemDeErro(task.error, "Não foi possível gerar o rascunho para o calendário.");
        setError(msg);
        toast.error(msg);
      }
    }
  }, [bgAiTasks, ws?.id, toast]);

  // ─── Ações ────────────────────────────────────────────────────────────────

  const openPost = (p: CalendarDayItem) => setSelectedId(p.id);

  const replaceEntry = (updated: CalendarEntry) =>
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));

  const handleRetry = async (entry: CalendarEntry) => {
    if (busyEntryId === entry.id) return;
    setBusyEntryId(entry.id);
    try {
      const updated = await store.reopenCalendarEntry(entry.id);
      if (!updated) return;
      replaceEntry(updated);
      toast.info("Entrada reaberta: tentativas repostas a zero e pronta para novo ciclo de publicação.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível reabrir a entrada para nova tentativa."));
    } finally {
      setBusyEntryId(null);
    }
  };

  // O utilizador viu o post no LinkedIn: mesma operação que uma resposta
  // confirmada da API, com outra origem de confiança.
  const handleConfirmPublished = async (entry: CalendarEntry) => {
    if (busyEntryId === entry.id) return;
    setBusyEntryId(entry.id);
    try {
      const updated = await store.markCalendarPublished(entry.id, new Date().toISOString(), null);
      if (!updated) return;
      replaceEntry(updated);
      toast.success("Marcado como publicado por confirmação tua.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível confirmar a publicação."));
    } finally {
      setBusyEntryId(null);
    }
  };

  // Usado tanto pela publicação real como pela confirmação manual do diálogo.
  const handlePublished = async (contentId: string) => {
    const targetId = publishing?.entryId ?? contentId;
    if (busyEntryId === targetId) return;
    setBusyEntryId(targetId);
    try {
      await store.updateContentStatus(contentId, "published");
      if (publishing?.entryId) {
        const updated = await store.markCalendarPublished(publishing.entryId, new Date().toISOString(), null);
        if (updated) replaceEntry(updated);
      }
      setContentIndex((prev) => {
        const curr = prev[contentId];
        return curr ? { ...prev, [contentId]: { ...curr, status: "published" } } : prev;
      });
      setPublishing(null);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível atualizar o estado da publicação."));
    } finally {
      setBusyEntryId(null);
    }
  };

  const requestPublish = (p: CalendarDayItem) => {
    if (!p.contentItem) return;
    if (p.status === "draft" && !p.contentItem.lastGateResultId) {
      toast.error("Rascunho sem gate editorial aprovado. Revê e valida antes de publicar.");
      return;
    }
    setPublishing({ item: p.contentItem, entryId: p.entry.id });
  };

  const handleGenerateTopic = async (topic: string, storyId: string | null, slot: Date) => {
    if (!ws || generating) return;
    setGenerating(true);
    setError(null);
    const taskId = `calendar-topic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const outcome = await useBackgroundTasksStore.getState().runAiTask({
        id: taskId,
        workspaceId: ws.id,
        kind: "calendar_topic",
        targetPage: "calendar",
        label: `Gerar rascunho: ${topic}`,
        runner: async () => {
          let story: StoryBankItem | null = null;
          if (storyId) story = (await store.listStories(ws.id)).find((s) => s.id === storyId) ?? null;
          const rules = await store.listRedactionRules(ws.id);
          const kw = await store.getKeywordProfile(ws.id);
          const gen = await generateDraftWithAI(
            store,
            ws,
            {
              workspaceId: ws.id,
              story: story ?? { title: topic, context: "", fact: "", categories: ["learning"], number: undefined },
              keywords: kw?.priorityKeywords ?? [],
              voice: ws.voice,
              redactionRules: rules,
              topic,
            },
            undefined,
            user?.accessToken,
          );

          // RF-05: grava conteúdo e entrada do calendário SEMPRE com status "draft"
          // para revisão humana obrigatória antes de qualquer aprovação/agendamento.
          const saved = await store.saveDraft(gen);
          const entry = await store.upsertCalendarEntry({
            id: crypto.randomUUID(),
            workspaceId: ws.id,
            scheduledFor: slot.toISOString(),
            weekKey: formatWeekKeyLocal(slot),
            topic,
            status: "draft",
            contentItemId: saved.item.id,
            publishedAt: null,
            publishError: null,
          });
          return {
            source: "source" in gen ? gen.source : "fallback",
            saved,
            savedItem: saved.item,
            entry,
          };
        },
      });

      useBackgroundTasksStore.getState().markAiTaskConsumed(taskId);
      const { saved, entry, source } = outcome;

      setEntries((prev) => (prev.some((e) => e.id === entry.id) ? prev : [...prev, entry]));
      setContentIndex((prev) => ({ ...prev, [saved.item.id]: saved.item }));
      setDraft({ item: saved.item, gate: saved.gate });
      // Se o dia alvo está fora do período visível, leva o utilizador até lá e abre o rascunho para revisão.
      if (!visibleWeekKeys.includes(entry.weekKey)) setCurrentDate(slot);
      setSelectedId(entry.id);

      const engineLabel = source === "ai" ? "com IA" : "com o motor de reserva";
      if (saved.gate.status === "approved") {
        toast.success(
          `Rascunho gerado ${engineLabel} para ${formatSlot(slot)} (Gate aprovado). Revê antes de aprovar ou publicar.`,
        );
      } else {
        toast.info(
          `Rascunho gerado ${engineLabel} para ${formatSlot(slot)} com critérios do Gate por cumprir. Revê antes de publicar.`,
        );
      }
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível gerar o rascunho para o calendário.");
      setError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const scheduleFirstSuggestion = (slot: Date) => {
    const first = suggestions[0];
    if (first) void handleGenerateTopic(first.topic, first.storyId, slot);
    else setPage("architect");
  };

  // Botão "+" de um dia futuro: agenda o primeiro tema sugerido nesse dia.
  const renderAddButton = (day: Date, label: "icon" | "text") => {
    const first = suggestions[0];
    const slot = slotForDay(day);
    if (!first || slot.getTime() <= Date.now()) return null;
    return (
      <button
        type="button"
        disabled={generating}
        onClick={(e) => {
          e.stopPropagation();
          void handleGenerateTopic(first.topic, first.storyId, slot);
        }}
        title={`Agendar «${first.topic}» para ${formatSlot(slot)}`}
        aria-label={`Agendar tema sugerido para ${formatSlot(slot)}`}
        className={
          label === "icon"
            ? "flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-on-surface-variant opacity-0 transition-opacity hover:bg-surface-container-high hover:text-primary focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 sm:min-h-[32px] sm:min-w-[32px] disabled:cursor-not-allowed"
            : "flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-dashed border-outline-variant/60 px-3 py-2 font-sans text-xs text-on-surface-variant transition-colors hover:border-primary/50 hover:text-primary sm:min-h-[32px] disabled:cursor-not-allowed"
        }
      >
        <Plus className="h-3.5 w-3.5" />
        {label === "text" && <span>Agendar</span>}
      </button>
    );
  };

  const handlePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === "week") d.setDate(d.getDate() - 7);
    else d.setMonth(d.getMonth() - 1);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (viewMode === "week") d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
    setCurrentDate(d);
  };

  const todayStr = formatDateLocal(new Date());
  const primaryLabel = generating ? "A gerar rascunho…" : suggestions[0] ? "Agendar próximo tema" : `Criar no ${ROTULOS_ROTAS.architect}`;

  const emptyNotice =
    !loadingEntries && filteredItems.length === 0 ? (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-outline-variant/50 p-4">
        <p className="font-sans text-sm text-on-surface-variant">
          {allCalendarItems.length > 0
            ? "Nenhuma publicação com este filtro neste período."
            : "Ainda não há publicações neste período."}
        </p>
        {allCalendarItems.length > 0 ? (
          <button
            onClick={() => setStatusFilter("all")}
            className="rounded-lg border border-outline-variant px-3 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high"
          >
            Limpar filtro
          </button>
        ) : (
          <button
            onClick={() => scheduleFirstSuggestion(nextSlot())}
            disabled={generating}
            className="rounded-lg border border-outline-variant px-3 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high disabled:opacity-50"
          >
            {suggestions[0] ? "Agendar o primeiro tema" : `Criar no ${ROTULOS_ROTAS.architect}`}
          </button>
        )}
      </div>
    ) : null;

  return (
    <div className="mx-auto flex max-w-7xl items-start gap-6 pb-12">
      {/* ─── Área principal ─────────────────────────────────────────────── */}
      <div className="min-w-0 flex-1 space-y-6">
        <header className="flex flex-col gap-4 border-b border-outline-variant/40 pb-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <h1 className="font-serif text-3xl font-normal tracking-tight text-on-surface md:text-4xl">
                Calendário editorial
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-sans text-xs text-on-surface-variant">
                <span>{rangeLabel}</span>
                <span className="whitespace-nowrap font-mono tabular-nums text-secondary">{counts.scheduled} agendadas</span>
                <span className="whitespace-nowrap font-mono tabular-nums">{counts.published} publicadas</span>
                {attentionCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter("attention")}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-error/30 bg-error/10 px-2 py-0.5 font-mono text-xs tabular-nums text-error hover:bg-error/20"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    {attentionCount} a precisar de atenção
                  </button>
                )}
                {loadingEntries && <span className="whitespace-nowrap font-mono text-xs">A atualizar…</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center rounded-xl border border-outline-variant/60 bg-surface-container-low p-1">
                {VIEW_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setViewMode(m.id)}
                    aria-pressed={viewMode === m.id}
                    className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors md:min-h-[32px] ${viewMode === m.id
                        ? "bg-surface-container-high text-on-surface"
                        : "text-on-surface-variant hover:text-on-surface"
                      }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-outline-variant/60 bg-surface-container-low p-1">
                <button
                  type="button"
                  onClick={handlePrev}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface sm:min-h-[32px] sm:min-w-[32px]"
                  title="Período anterior"
                  aria-label="Período anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentDate(new Date())}
                  className="min-h-[44px] whitespace-nowrap rounded-lg px-2.5 py-1 font-sans text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high sm:min-h-[32px]"
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface sm:min-h-[32px] sm:min-w-[32px]"
                  title="Próximo período"
                  aria-label="Próximo período"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <label htmlFor="calendar-status-filter" className="sr-only">
                Filtrar por estado
              </label>
              <select
                id="calendar-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                aria-label="Filtrar por estado"
                className="min-h-[44px] cursor-pointer rounded-xl border border-outline-variant/60 bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface-variant transition-colors hover:border-outline-variant hover:text-on-surface md:min-h-[36px]"
              >
                <option value="all">Todos os estados ({allCalendarItems.length})</option>
                {attentionCount > 0 && <option value="attention">A precisar de atenção ({attentionCount})</option>}
                {FILTER_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label} ({counts[s]})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => scheduleFirstSuggestion(nextSlot())}
                disabled={generating}
                className="flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-active disabled:opacity-60 md:min-h-[36px]"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>{primaryLabel}</span>
              </button>
            </div>
          </div>

          {(loadingSuggestions || suggestions.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant/30 pt-3">
              <span className="flex items-center gap-1.5 whitespace-nowrap font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                <Sparkles className="h-3 w-3 shrink-0" /> Temas sugeridos
              </span>
              {suggestions.length === 0 ? (
                <span className="font-sans text-xs text-on-surface-variant">A procurar temas…</span>
              ) : (
                suggestions.slice(0, 3).map((s) => {
                  const slot = nextSlot();
                  return (
                    <button
                      key={`${s.storyId ?? "sem-historia"}-${s.topic}`}
                      type="button"
                      disabled={generating}
                      onClick={() => void handleGenerateTopic(s.topic, s.storyId, slot)}
                      title={`Gerar rascunho e agendar para ${formatSlot(slot)}`}
                      className="min-h-[44px] sm:min-h-[32px] max-w-[260px] truncate rounded-full border border-primary/25 bg-primary/10 px-3 py-1 font-sans text-xs text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {s.topic}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </header>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-error/40 bg-error/10 p-3 font-sans text-xs text-error"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Fechar aviso"
              className="flex min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] shrink-0 items-center justify-center rounded hover:opacity-70"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <section aria-labelledby="calendar-period-heading" className="flex flex-col">
          <h2 id="calendar-period-heading" className="sr-only">
            Publicações do período — {rangeLabel}
          </h2>
          {emptyNotice}

          {/* Mês — lista/agenda empilhada em mobile (<768px), grelha de 7 colunas em md:/lg: */}
          {viewMode === "month" && (
            <div className="pb-4">
              <div className="mb-2 hidden grid-cols-7 gap-2 md:grid">
                {WEEKDAYS_SHORT.map((d, i) => (
                  <div
                    key={d}
                    className={`py-1 text-center font-mono text-xs font-medium tracking-widest ${i >= 5 ? "text-primary/80" : "text-on-surface-variant"
                      }`}
                  >
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid flex-1 grid-cols-1 gap-2.5 md:min-h-[640px] md:grid-cols-7">
                {monthDays.map((cell) => {
                  const items = itemsByDay.get(cell.dateStr) ?? [];
                  const shown = items.slice(0, MAX_PER_DAY);
                  const hidden = items.length - shown.length;
                  const isToday = cell.dateStr === todayStr;
                  const dayNumber = cell.date.getDate();
                  const showInMobileAgenda = cell.isCurrentMonth && (items.length > 0 || isToday);
                  const mobileDayLabel = cell.date.toLocaleDateString("pt-PT", {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                  });

                  return (
                    <div
                      key={cell.dateStr}
                      className={`group relative flex-col gap-1.5 rounded-xl p-3 transition-all md:min-h-[125px] md:p-2 ${showInMobileAgenda ? "flex" : "hidden md:flex"} ${isToday
                          ? "border-2 border-primary bg-surface-container-high/90"
                          : cell.isCurrentMonth
                            ? "border border-outline-variant/50 bg-surface-container-low hover:border-outline-variant"
                            : "border border-outline-variant/30 bg-surface-container-lowest/40 opacity-40"
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        {isToday ? (
                          <div className="flex items-center gap-1.5">
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary font-serif text-xs font-bold text-primary-foreground">
                              {dayNumber}
                            </span>
                            <span className="font-mono text-xs font-bold uppercase tracking-wider text-primary">
                              Hoje
                            </span>
                            <span className="font-mono text-xs capitalize text-on-surface-variant md:hidden">
                              · {mobileDayLabel}
                            </span>
                          </div>
                        ) : (
                          <>
                            <span className="font-serif text-sm capitalize text-on-surface md:hidden">
                              {mobileDayLabel}
                            </span>
                            <span
                              className={`hidden font-serif text-sm md:inline ${cell.isCurrentMonth ? "text-on-surface" : "text-on-surface-variant"}`}
                            >
                              {String(dayNumber).padStart(2, "0")}
                            </span>
                          </>
                        )}
                        {cell.isCurrentMonth && renderAddButton(cell.date, "icon")}
                      </div>

                      {shown.map((post) => (
                        <PostCard key={post.id} post={post} selected={selectedId === post.id} onOpen={openPost} />
                      ))}

                      {isToday && items.length === 0 && (
                        <p className="font-mono text-xs text-on-surface-variant md:hidden">Sem publicações agendadas hoje.</p>
                      )}

                      {hidden > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentDate(cell.date);
                            setViewMode("week");
                          }}
                          className="min-h-[44px] sm:min-h-[32px] rounded-md px-1 py-0.5 text-left font-mono text-xs text-on-surface-variant hover:text-primary"
                        >
                          +{hidden} {hidden === 1 ? "publicação" : "publicações"} · ver semana
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Semana — lista empilhada em mobile (<768px), grelha de 7 colunas em md:/lg: */}
          {viewMode === "week" && (
            <div className="pb-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
                {weekDays.map((col) => {
                  const dayPosts = itemsByDay.get(col.dateStr) ?? [];
                  const isToday = col.dateStr === todayStr;
                  return (
                    <div
                      key={col.dateStr}
                      className={`flex flex-col rounded-xl border p-3 md:min-h-[500px] ${isToday
                          ? "border-primary bg-surface-container-high"
                          : "border-outline-variant/40 bg-surface-container-low"
                        }`}
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-outline-variant/20 pb-2 md:block md:text-center">
                        <span className="font-mono text-xs font-semibold text-on-surface-variant">{col.dayName}</span>
                        <span className="block font-serif text-xs tabular-nums text-on-surface/80">
                          {col.dateStr.slice(8, 10)}/{col.dateStr.slice(5, 7)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-2">
                        {dayPosts.map((p) => (
                          <PostCard key={p.id} post={p} selected={selectedId === p.id} onOpen={openPost} />
                        ))}
                        {dayPosts.length === 0 && (
                          <p className="py-3 text-center font-mono text-xs text-on-surface-variant md:py-6">Livre</p>
                        )}
                        {renderAddButton(col.date, "text")}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lista */}
          {viewMode === "list" && (
            <div className="space-y-3">
              {filteredItems.map((p) => (
                <div
                  key={p.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface-container-low p-4 transition-colors ${selectedId === p.id ? "border-secondary/60" : "border-outline-variant/40 hover:border-primary"
                    }`}
                >
                  <button type="button" onClick={() => openPost(p)} className="min-w-0 flex-1 space-y-1 text-left">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs tabular-nums text-secondary">
                        {new Date(p.entry.scheduledFor).toLocaleDateString("pt-PT", {
                          weekday: "short",
                          day: "2-digit",
                          month: "2-digit",
                        })}{" "}
                        às {p.timeStr}
                      </span>
                      <StatusChip status={p.status} />
                      {p.entry.publishError && (
                        <span className="max-w-[250px] truncate font-mono text-xs text-error">
                          ({mensagemDeErro(p.entry.publishError, "Erro ao publicar")})
                        </span>
                      )}
                    </div>
                    <h3 className="truncate font-serif text-base text-on-surface">{p.title}</h3>
                  </button>
                  {p.status !== "published" && p.contentItem && (() => {
                    const isUnvalidatedDraft = p.status === "draft" && !p.contentItem.lastGateResultId;
                    return (
                      <button
                        type="button"
                        onClick={() => requestPublish(p)}
                        disabled={isUnvalidatedDraft}
                        title={
                          isUnvalidatedDraft
                            ? "Rascunho sem gate editorial aprovado. Revê antes de publicar."
                            : undefined
                        }
                        className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[32px]"
                      >
                        <Send className="h-3.5 w-3.5" /> Publicar agora
                      </button>
                    );
                  })()}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ─── Painel de detalhes ──────────────────────────────────────────── */}
      {selectedPost && (
        <PostDrawer
          post={selectedPost}
          busy={busyEntryId === selectedPost.entry.id}
          paused={Boolean(publishing)}
          onClose={() => setSelectedId(null)}
          onPublish={requestPublish}
          onRetry={(entry) => void handleRetry(entry)}
          onConfirmPublished={(entry) => void handleConfirmPublished(entry)}
          onEdit={() => {
            if (selectedPost.contentItem) {
              setDraft({ item: selectedPost.contentItem });
            }
            setPage("architect");
          }}
          onAnalytics={() => setPage("analytics")}
        />
      )}

      {publishing && !(publishing.item.status === "draft" && !publishing.item.lastGateResultId) && (
        <PublishDialog
          item={publishing.item}
          accessToken={user?.accessToken}
          workspaceName={ws?.name}
          onClose={() => setPublishing(null)}
          onPublishedReal={handlePublished}
          onConfirmedManual={handlePublished}
          onGoToSettings={() => setPage("settings")}
        />
      )}
    </div>
  );
}