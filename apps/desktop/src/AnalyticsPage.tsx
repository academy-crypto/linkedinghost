import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Award,
  BarChart3,
  Clock,
  FileDown,
  FileText,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Target,
  TrendingDown,
  Zap,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useRetentionPreferencesStore } from "./stores/retentionPreferences";
import { useToast } from "./components/ToastProvider";
import { EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import ModalDialog from "./components/ModalDialog";
import { mensagemDeErro, rotuloEstadoPost } from "./lib/copy";
import { handleTabListKeyDown } from "./lib/dom";
import { exportContentToMarkdown, triggerFileDownload } from "./lib/editorialExport";
import { countEngagementInteractions, type WorkspaceAnalytics } from "@ghost/analytics";
import {
  diagnosePost,
  VOLUME_TARGET_POSTS_PER_WEEK,
  weightedScore,
  type Contact,
  type ContentItem,
  type MaturitySnapshot,
  type PostEngagement,
} from "@ghost/domain";

const PERIODS = [
  { label: "7d", days: 7 },
  { label: "30 dias", days: 30 },
  { label: "Trimestre", days: 90 },
  { label: "Ano", days: 365 },
] as const;

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

function metricOrUnavailable(v: number | undefined | null): string {
  return typeof v === "number" ? v.toLocaleString("pt-PT") : "indisponível";
}

function fmt(v: number | null, digits = 1): string {
  return v === null ? "indisponível" : v.toLocaleString("pt-PT", { maximumFractionDigits: digits });
}

function truncateText(text: string, limit: number): string {
  const clean = text.trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit)}…`;
}

function bestGroup(items: { key: string; score: number }[]) {
  const map = new Map<string, { sum: number; n: number }>();
  for (const it of items) {
    const curr = map.get(it.key) ?? { sum: 0, n: 0 };
    curr.sum += it.score;
    curr.n += 1;
    map.set(it.key, curr);
  }
  if (map.size < 2) return null;
  let best: { key: string; avg: number; n: number } | null = null;
  for (const [key, { sum, n }] of map) {
    const avg = sum / n;
    if (!best || avg > best.avg) best = { key, avg, n };
  }
  return best;
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });

interface AnalyticsPageProps {
  embedded?: boolean;
  onOpenMaturity?: () => void;
}

export default function AnalyticsPage({ embedded = false, onOpenMaturity }: AnalyticsPageProps) {
  const ws = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const setDraft = useAppStore((s) => s.setDraft);
  const toast = useToast();

  const [data, setData] = useState<WorkspaceAnalytics | null>(null);
  const [posts, setPosts] = useState<ContentItem[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [officialSsi, setOfficialSsi] = useState<number | null>(null);
  const [maturitySnapshots, setMaturitySnapshots] = useState<MaturitySnapshot[]>([]);
  const pausedUntilMap = useRetentionPreferencesStore((s) => s.pausedUntilByWorkspace);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "posts">("overview");
  const [postSearch, setPostSearch] = useState("");
  const [postSort, setPostSort] = useState<"recent" | "score" | "impressions">("recent");

  // Modal de registo inline de métricas
  const [metricsModalOpen, setMetricsModalOpen] = useState(false);
  const [metricPostId, setMetricPostId] = useState("");
  const [metricImpressions, setMetricImpressions] = useState("");
  const [metricLikes, setMetricLikes] = useState("");
  const [metricComments, setMetricComments] = useState("");
  const [metricShares, setMetricShares] = useState("");
  const [metricSaves, setMetricSaves] = useState("");
  const [metricLongComments, setMetricLongComments] = useState("");
  const [metricReplied90, setMetricReplied90] = useState(false);
  const [savingMetrics, setSavingMetrics] = useState(false);

  const loadEpochRef = useRef(0);

  const load = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!ws) return { ok: false, error: "Nenhum workspace selecionado." };
    const epoch = ++loadEpochRef.current;
    setLoading(true);
    setError(null);
    try {
      const [analyticsData, allPosts, allContacts, allEngagements, maturityPrefs, snaps] = await Promise.all([
        store.getAnalytics(ws.id, days),
        store.listContent(ws.id),
        store.listContacts(ws.id).catch(() => []),
        store.listEngagements(ws.id),
        store.getMaturityPrefs(ws.id),
        store.listMaturitySnapshots(ws.id).catch(() => []),
      ]);
      if (epoch !== loadEpochRef.current) return { ok: false };
      setData(analyticsData);
      setPosts(allPosts);
      setContacts(allContacts);
      setEngagements(allEngagements);
      setOfficialSsi(maturityPrefs.selfReportedSSI);
      setMaturitySnapshots(snaps);
      return { ok: true };
    } catch (e) {
      if (epoch !== loadEpochRef.current) return { ok: false };
      const msg = mensagemDeErro(e, "Erro ao carregar dados analíticos.");
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      if (epoch === loadEpochRef.current) setLoading(false);
    }
  }, [ws?.id, store, days]);

  useEffect(() => {
    // Limpa estado imediatamente ao trocar de workspace para evitar mostrar dados do cliente anterior
    setData(null);
    setPosts([]);
    setContacts([]);
    setEngagements([]);
    setOfficialSsi(null);
    setMaturitySnapshots([]);
    setError(null);
    setMetricsModalOpen(false);
    if (!ws) {
      setLoading(false);
      return;
    }
    void load();
    return () => {
      loadEpochRef.current += 1;
    };
  }, [ws?.id, days, load]);

  const handleManualRefresh = async () => {
    const res = await load();
    if (res.ok) {
      toast.success("Dados analíticos atualizados.");
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const handleExportMarkdown = () => {
    if (posts.length === 0) {
      toast.info("Sem conteúdos para exportar em Markdown.");
      return;
    }
    const md = exportContentToMarkdown(posts, ws?.name);
    triggerFileDownload(
      md,
      `ghost-posts-${new Date().toISOString().slice(0, 10)}.md`,
      "text/markdown;charset=utf-8",
    );
    toast.success("Publicações exportadas em Markdown.");
  };

  const handleExportJson = () => {
    if (!data) {
      toast.error("Sem dados carregados para exportar.");
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      workspaceId: ws?.id ?? null,
      periodDays: days,
      dataSources: {
        aggregations: "calculadas localmente sobre o store do workspace (packages/analytics)",
        engagements: "registados manualmente pelo utilizador (post_engagements)",
        ssi: "valor oficial do workspace (maturity_snapshots.self_reported_ssi)",
        linkedinApi: "nenhuma — a API oficial não expõe métricas por post para perfis pessoais",
      },
      officialSsi,
      metrics: data.metrics,
      posts: data.posts,
      contacts: data.contacts,
      leads: data.leads,
      ai: data.ai,
      series: data.series,
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ghost-analytics-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Relatório exportado em JSON.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Falha ao exportar o relatório."));
    }
  };

  const engagementsByPost = useMemo(() => {
    const map = new Map<string, PostEngagement>();
    for (const e of engagements) {
      const curr = map.get(e.contentItemId);
      if (!curr || e.recordedAt > curr.recordedAt) map.set(e.contentItemId, e);
    }
    return map;
  }, [engagements]);

  const openMetricsModal = (postId?: string) => {
    const published = posts.filter((p) => p.status === "published");
    const targetId = postId ?? published[0]?.id ?? posts[0]?.id ?? "";
    const existing = targetId ? engagementsByPost.get(targetId) : undefined;
    setMetricPostId(targetId);
    setMetricImpressions(existing && existing.impressions > 0 ? String(existing.impressions) : "");
    setMetricLikes(existing ? String(existing.likes) : "0");
    setMetricComments(existing ? String(existing.comments) : "0");
    setMetricShares(existing ? String(existing.shares) : "0");
    setMetricSaves(existing ? String(existing.saves) : "0");
    setMetricLongComments(existing ? String(existing.longComments) : "0");
    setMetricReplied90(existing ? existing.repliedWithin90min : false);
    setMetricsModalOpen(true);
  };

  const handleSaveMetrics = async (e: FormEvent) => {
    e.preventDefault();
    if (!ws || !metricPostId) {
      toast.warning("Seleciona uma publicação para registar métricas.");
      return;
    }
    const parseIntOrZero = (raw: string) => {
      const n = Number.parseInt(raw.trim() || "0", 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };
    setSavingMetrics(true);
    try {
      await store.recordEngagement({
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        contentItemId: metricPostId,
        impressions: parseIntOrZero(metricImpressions),
        likes: parseIntOrZero(metricLikes),
        comments: parseIntOrZero(metricComments),
        shares: parseIntOrZero(metricShares),
        saves: parseIntOrZero(metricSaves),
        longComments: parseIntOrZero(metricLongComments),
        repliedWithin90min: metricReplied90,
        recordedAt: new Date().toISOString(),
      });
      setMetricsModalOpen(false);
      toast.success("Métricas do post registadas.");
      await load();
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível guardar as métricas."));
    } finally {
      setSavingMetrics(false);
    }
  };

  const analysis = useMemo(() => {
    const since = Date.now() - days * 86400000;
    const isInPeriod = (p: ContentItem) => {
      const ref = p.publishedAt ?? p.updatedAt ?? p.createdAt;
      const t = new Date(ref).getTime();
      return Number.isFinite(t) && t >= since;
    };

    const periodPublishedPosts = posts.filter((p) => p.status === "published" && isInPeriod(p));
    const periodAllPosts = posts.filter(isInPeriod);

    const measured: { post: ContentItem; eng: PostEngagement; score: number }[] = [];
    for (const post of periodPublishedPosts) {
      const eng = engagementsByPost.get(post.id);
      if (eng) measured.push({ post, eng, score: weightedScore(eng) });
    }

    let sumInter = 0;
    let sumImpr = 0;
    let sumInterOnImpr = 0;
    let likes = 0;
    let comments = 0;
    let saves = 0;
    let shares = 0;

    for (const { eng } of measured) {
      const inter = countEngagementInteractions(eng);
      sumInter += inter;
      likes += eng.likes ?? 0;
      comments += eng.comments ?? 0;
      shares += eng.shares ?? 0;
      saves += eng.saves ?? 0;
      const impr = eng.impressions ?? 0;
      if (impr > 0) {
        sumImpr += impr;
        sumInterOnImpr += inter;
      }
    }
    const n = measured.length;
    const engagement = {
      measured: n,
      total: periodPublishedPosts.length,
      avgInteractions: n ? sumInter / n : null,
      rate: sumImpr > 0 ? (sumInterOnImpr / sumImpr) * 100 : null,
      avgLikes: n ? likes / n : null,
      avgComments: n ? comments / n : null,
      avgShares: n ? shares / n : null,
      avgSaves: n ? saves / n : null,
      hasImpressions: sumImpr > 0,
    };

    const bestDay = bestGroup(
      measured.map((r) => ({
        key: WEEKDAYS[new Date(r.post.publishedAt ?? r.post.updatedAt).getDay()] ?? "",
        score: r.score,
      })),
    );
    const bestTopic = bestGroup(
      measured.filter((r) => r.post.topic).map((r) => ({ key: r.post.topic as string, score: r.score })),
    );
    const overallAvg = n ? measured.reduce((a, r) => a + r.score, 0) / n : null;

    const topPost = measured.reduce<(typeof measured)[number] | null>(
      (best, r) => (!best || r.score > best.score ? r : best),
      null,
    );

    const bars = [...measured]
      .sort((a, b) =>
        (a.post.publishedAt ?? a.post.updatedAt).localeCompare(b.post.publishedAt ?? b.post.updatedAt),
      )
      .slice(-12)
      .map((r) => ({
        label: shortDate(r.post.publishedAt ?? r.post.updatedAt),
        value: r.eng.impressions ?? 0,
      }));

    const storyBacked = measured.filter((r) => Boolean(r.post.storyBankItemId));
    const nonStoryBacked = measured.filter((r) => !r.post.storyBankItemId);
    const storyAvgScore =
      storyBacked.length > 0
        ? storyBacked.reduce((acc, r) => acc + r.score, 0) / storyBacked.length
        : null;
    const nonStoryAvgScore =
      nonStoryBacked.length > 0
        ? nonStoryBacked.reduce((acc, r) => acc + r.score, 0) / nonStoryBacked.length
        : null;

    return {
      periodPublishedPosts,
      periodAllPosts,
      engagement,
      bestDay,
      bestTopic,
      overallAvg,
      topPost,
      bars,
      storyRoi: {
        storyCount: storyBacked.length,
        nonStoryCount: nonStoryBacked.length,
        storyAvgScore,
        nonStoryAvgScore,
      },
    };
  }, [posts, engagementsByPost, days]);

  const filteredPostsTable = useMemo(() => {
    const q = postSearch.trim().toLowerCase();
    const list = analysis.periodAllPosts.filter((p) => {
      if (!q) return true;
      return (
        (p.topic && p.topic.toLowerCase().includes(q)) ||
        p.body.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (postSort === "score") {
        const sa = engagementsByPost.get(a.id) ? weightedScore(engagementsByPost.get(a.id)!) : -1;
        const sb = engagementsByPost.get(b.id) ? weightedScore(engagementsByPost.get(b.id)!) : -1;
        return sb - sa;
      }
      if (postSort === "impressions") {
        const ia = engagementsByPost.get(a.id)?.impressions ?? -1;
        const ib = engagementsByPost.get(b.id)?.impressions ?? -1;
        return ib - ia;
      }
      return (b.publishedAt ?? b.updatedAt ?? b.createdAt).localeCompare(
        a.publishedAt ?? a.updatedAt ?? a.createdAt,
      );
    });
  }, [analysis.periodAllPosts, postSearch, postSort, engagementsByPost]);

  const activePausedUntil = ws
    ? (ws.voice.pausedUntil !== undefined ? ws.voice.pausedUntil : (pausedUntilMap[ws.id] ?? null))
    : null;
  const pausedUntilMs = activePausedUntil ? new Date(activePausedUntil).getTime() : NaN;
  const isPaused = Number.isFinite(pausedUntilMs) && pausedUntilMs > Date.now();

  const ssiHistory = useMemo(
    () => maturitySnapshots.filter((s) => s.selfReportedSSI !== null).slice(0, 5).reverse(),
    [maturitySnapshots],
  );

  const cadenceAlert = useMemo(() => {
    if (!ws || isPaused) return null;
    const weeklyTarget = VOLUME_TARGET_POSTS_PER_WEEK[ws.voice.volume] ?? 2;
    const expectedGapDays = Math.max(4, Math.ceil((7 / Math.max(1, weeklyTarget)) * 1.5));
    const cutoffMs = Date.now() - expectedGapDays * 86400000;
    const hasRecentMicroAction =
      posts.some((p) => {
        const t = new Date(p.updatedAt ?? p.createdAt).getTime();
        return Number.isFinite(t) && t >= cutoffMs;
      }) ||
      contacts.some((c) => {
        const t = new Date(c.lastInteractionAt ?? c.lastDMAt ?? "").getTime();
        return Number.isFinite(t) && t >= cutoffMs;
      });
    if (hasRecentMicroAction) return null;
    const published = posts
      .filter((p) => p.status === "published" && (p.publishedAt || p.updatedAt))
      .sort((a, b) => (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt));
    if (published.length === 0) return null;
    const lastDate = new Date(published[0]?.publishedAt ?? published[0]?.updatedAt ?? "");
    const daysSince = Math.floor((Date.now() - lastDate.getTime()) / 86400000);
    return daysSince >= expectedGapDays ? { daysSince, lastDate, expectedGapDays } : null;
  }, [posts, contacts, ws, isPaused]);

  if (!ws) return <EmptyState message="Escolhe um workspace para veres as métricas." />;
  if (loading && !data) return <LoadingState message="A calcular as tuas métricas..." />;

  if (error && !data) {
    return (
      <div className="p-8 text-center space-y-4">
        <div
          role="alert"
          className="inline-flex items-center gap-2 text-sm text-error bg-error/10 border border-error/40 px-4 py-3 rounded-md"
        >
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <span>{error}</span>
        </div>
        <div>
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            className="inline-flex min-h-[36px] items-center gap-2 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tentar novamente</span>
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const m = data.metrics;
  const { engagement: eg, bestDay, bestTopic, overallAvg, topPost, bars, periodPublishedPosts } = analysis;
  const postsPerWeek = periodPublishedPosts.length / (days / 7);
  const maxBar = Math.max(...bars.map((b) => b.value), 1);
  const coverage = eg.total > 0 ? Math.round((eg.measured / eg.total) * 100) : null;

  const readings: { dot: string; title: string; tag: string; text: string }[] = [];
  if (bestDay && overallAvg !== null) {
    readings.push({
      dot: "bg-primary",
      title: `${bestDay.key} tem o melhor desempenho`,
      tag: "Distribuição",
      text: `Pontuação média de ${fmt(bestDay.avg)} em ${bestDay.n} ${bestDay.n === 1 ? "post" : "posts"}, face a ${fmt(overallAvg)} na média global do período.`,
    });
  }
  if (bestTopic && overallAvg !== null) {
    readings.push({
      dot: "bg-success",
      title: `Tema em destaque: ${bestTopic.key}`,
      tag: "Conteúdo",
      text: `Pontuação média de ${fmt(bestTopic.avg)} em ${bestTopic.n} ${bestTopic.n === 1 ? "post" : "posts"}.`,
    });
  }
  if (eg.total > eg.measured) {
    readings.push({
      dot: "bg-warning",
      title: `${eg.total - eg.measured} ${eg.total - eg.measured === 1 ? "post publicado" : "posts publicados"} sem métricas`,
      tag: "Cobertura",
      text: "Regista os números desta página ou do Centro de Ações para completar a leitura do período.",
    });
  }

  const periodToolbar = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div
        role="group"
        aria-label="Período temporal das métricas"
        className="flex items-center rounded-md border border-outline-variant bg-surface-container p-1"
      >
        {PERIODS.map((p) => (
          <button
            key={p.days}
            type="button"
            aria-pressed={days === p.days}
            onClick={() => setDays(p.days)}
            className={`min-h-[32px] rounded px-3 py-1 font-sans text-xs transition-colors ${
              days === p.days
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => openMetricsModal()}
        disabled={posts.length === 0}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Registar métricas</span>
      </button>

      <button
        type="button"
        onClick={handleExportMarkdown}
        disabled={posts.length === 0}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container px-3 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-50"
      >
        <FileDown className="h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
        <span>Exportar Markdown</span>
      </button>

      <button
        type="button"
        onClick={handleExportJson}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container px-3 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
      >
        <FileDown className="h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
        <span>Exportar JSON</span>
      </button>

      <button
        type="button"
        onClick={() => void handleManualRefresh()}
        disabled={loading}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container px-3 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 text-on-surface-variant ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
        <span>Atualizar</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6 pb-16 antialiased">
      {!embedded ? (
        <div className="border-b border-outline-variant/40 pb-5">
          <PageHeader
            title="Métricas Editoriais & Reputação"
            subtitle="Consolidação do funil editorial, registos manuais de desempenho e SSI oficial. A API oficial do LinkedIn não expõe estatísticas de perfis pessoais."
            action={periodToolbar}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-on-surface-variant max-w-xl">
            Métricas baseadas nos registos manuais do período selecionado. A API do LinkedIn não fornece estatísticas automáticas de perfis pessoais.
          </p>
          {periodToolbar}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/40 bg-error/10 px-4 py-3 text-xs text-error"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            className="min-h-[32px] rounded-md border border-error/40 bg-surface px-3 py-1 font-semibold hover:bg-error/10"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Tabs WAI-ARIA (2 abas: Visão Geral | Tabela de Posts) */}
      <div role="tablist" aria-label="Vistas de métricas" className="flex items-center gap-4 border-b border-outline-variant/40 text-xs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "overview"}
          tabIndex={activeTab === "overview" ? 0 : -1}
          onClick={() => setActiveTab("overview")}
          onKeyDown={(e) =>
            handleTabListKeyDown(e, ["overview", "posts"] as const, "overview", setActiveTab)
          }
          className={`flex min-h-[36px] items-center gap-2 pb-2.5 font-sans transition-colors ${
            activeTab === "overview"
              ? "border-b-2 border-primary font-semibold text-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span>Visão Geral</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "posts"}
          tabIndex={activeTab === "posts" ? 0 : -1}
          onClick={() => setActiveTab("posts")}
          onKeyDown={(e) =>
            handleTabListKeyDown(e, ["overview", "posts"] as const, "posts", setActiveTab)
          }
          className={`flex min-h-[36px] items-center gap-2 pb-2.5 font-sans transition-colors ${
            activeTab === "posts"
              ? "border-b-2 border-primary font-semibold text-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          <span>Tabela de Posts ({analysis.periodAllPosts.length})</span>
        </button>
      </div>

      {/* ABA 1: VISÃO GERAL */}
      {activeTab === "overview" && (
        <div role="tabpanel" aria-label="Visão Geral" className="space-y-6">
          {isPaused ? (
            <div
              data-testid="analytics-pause-note"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-outline-variant bg-surface-container-low px-4 py-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <PauseCircle className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <span className="font-sans text-on-surface-variant">
                  Modo Pausa ativo até{" "}
                  <strong className="font-mono font-medium text-on-surface tabular-nums">
                    {new Date(activePausedUntil!).toLocaleDateString("pt-PT")}
                  </strong>{" "}
                  — alertas de cadência suspensos sem perda de histórico.
                </span>
              </div>
              <button
                type="button"
                onClick={() => (onOpenMaturity ? onOpenMaturity() : setPage("progress"))}
                className="shrink-0 min-h-[32px] font-sans text-xs font-semibold text-primary hover:underline"
              >
                Gerir pausa
              </button>
            </div>
          ) : (
            cadenceAlert && (
              <div className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 px-4 py-3">
                <TrendingDown className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <p className="font-sans text-xs font-semibold text-warning">Alerta de Cadência Editorial</p>
                  <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                    {cadenceAlert.daysSince} dias sem publicar (referência para o teu volume: {cadenceAlert.expectedGapDays}d). Último post em{" "}
                    {cadenceAlert.lastDate.toLocaleDateString("pt-PT")}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPage("calendar")}
                  className="shrink-0 min-h-[32px] font-sans text-xs font-semibold text-warning hover:underline"
                >
                  Ver Calendário
                </button>
              </div>
            )
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Card 1: SSI Oficial do Workspace (fonte única Supabase — sem localStorage) */}
            <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6">
              <div>
                <h3 className="font-serif text-lg font-bold text-on-surface">
                  Social Selling Index (SSI)
                </h3>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Valor oficial registado na nuvem para este workspace.
                </p>

                <div className="my-5 flex items-center gap-5">
                  <div
                    role="img"
                    aria-label={
                      officialSsi !== null
                        ? `SSI atual de ${officialSsi} em 100`
                        : "SSI ainda não registado"
                    }
                    className="relative flex h-24 w-24 shrink-0 items-center justify-center"
                  >
                    <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 36 36" aria-hidden="true">
                      <path
                        className="text-surface-container-highest stroke-current"
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        strokeWidth="3"
                      />
                      {officialSsi !== null && (
                        <path
                          className="text-primary stroke-current"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          strokeDasharray={`${Math.min(100, Math.max(0, officialSsi))}, 100`}
                          strokeLinecap="round"
                          strokeWidth="3"
                        />
                      )}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-mono text-2xl font-bold text-on-surface leading-none tabular-nums">
                        {officialSsi ?? "—"}
                      </span>
                      <span className="font-mono text-xs text-on-surface-variant">/ 100</span>
                    </div>
                  </div>

                  <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
                    {officialSsi !== null
                      ? `O SSI sincronizado deste workspace é ${officialSsi}/100 (alinhado com a barra lateral e a Escala Ghost).`
                      : "Ainda não registaste o teu SSI oficial."}
                  </p>
                </div>

                {ssiHistory.length > 0 && (
                  <div
                    data-testid="analytics-ssi-history"
                    className="mb-3 rounded-md bg-surface-container-low px-3 py-2"
                  >
                    <span className="mb-1 block font-mono text-xs text-on-surface-variant">
                      Evolução histórica do SSI
                    </span>
                    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {ssiHistory.map((snap) => (
                        <li
                          key={snap.id}
                          className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-on-surface"
                        >
                          <span className="text-on-surface-variant">
                            {shortDate(snap.computedAt)}
                          </span>
                          <span className="font-semibold">{snap.selfReportedSSI}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="border-t border-outline-variant/40 pt-3">
                <button
                  type="button"
                  onClick={() => (onOpenMaturity ? onOpenMaturity() : setPage("progress"))}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-medium text-primary hover:border-primary transition-colors"
                >
                  <span>Atualizar no separador Maturidade &amp; SSI</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Card 2: Interações médias por post (Single-Card Ceiling — sem sub-cartões aninhados) */}
            <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-lg font-semibold text-on-surface">
                    Interações médias por post
                  </h3>
                  <Activity className="h-4 w-4 text-warning shrink-0" aria-hidden="true" />
                </div>

                <div className="mt-4 flex items-baseline gap-3">
                  <span className="font-mono text-3xl font-bold text-on-surface tabular-nums">
                    {eg.avgInteractions === null ? (
                      <span className="text-lg font-sans font-normal text-on-surface-variant">indisponível</span>
                    ) : (
                      <>
                        {fmt(eg.avgInteractions)}{" "}
                        <span className="font-sans text-sm font-normal text-on-surface-variant">interações</span>
                      </>
                    )}
                  </span>
                  {eg.rate !== null && (
                    <span className="rounded bg-surface-container-low border border-outline-variant px-2 py-0.5 font-mono text-xs font-semibold text-on-surface tabular-nums">
                      {fmt(eg.rate)}% taxa
                    </span>
                  )}
                </div>

                <p className="mt-2 font-sans text-xs text-on-surface-variant leading-relaxed">
                  {eg.measured > 0
                    ? `Soma média de reações, comentários, partilhas e guardados em ${eg.measured} de ${eg.total} posts do período.`
                    : eg.total > 0
                      ? `${eg.total} ${eg.total === 1 ? "post publicado" : "posts publicados"} sem métricas registadas.`
                      : "Sem posts publicados neste período."}
                </p>
              </div>

              <div className="mt-6 grid grid-cols-4 gap-2 border-t border-outline-variant/40 pt-3">
                {[
                  { label: "Reações", v: eg.avgLikes },
                  { label: "Coment.", v: eg.avgComments },
                  { label: "Partilhas", v: eg.avgShares },
                  { label: "Guardados", v: eg.avgSaves },
                ].map((s) => (
                  <div key={s.label}>
                    <span className="text-xs font-medium text-on-surface-variant block truncate">
                      {s.label}
                    </span>
                    <span className="font-mono text-base font-bold text-on-surface block mt-0.5 tabular-nums">
                      {s.v === null ? "—" : fmt(s.v)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Card 3: Alcance & Cadência */}
            <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-lg font-semibold text-on-surface">Alcance registado</h3>
                  <Zap className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                </div>

                <div className="mt-4">
                  <span className="font-mono text-3xl font-bold text-on-surface tabular-nums">
                    {eg.hasImpressions ? metricOrUnavailable(m.totalImpressions) : "—"}
                  </span>
                </div>
                <p className="mt-2 font-sans text-xs text-on-surface-variant leading-relaxed">
                  {eg.hasImpressions
                    ? `Total de impressões registadas nos últimos ${days} dias.`
                    : "Nenhuma impressão registada neste período."}
                </p>
              </div>

              <div className="mt-6 space-y-2.5 border-t border-outline-variant/40 pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Média por post publicado</span>
                  <span className="font-mono font-bold text-on-surface tabular-nums">
                    {eg.hasImpressions && m.publishedPosts > 0
                      ? fmt(m.totalImpressions / m.publishedPosts, 0)
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Cadência no período</span>
                  <span className="font-mono font-medium text-on-surface tabular-nums">
                    {m.publishedPosts} publicados · {fmt(postsPerWeek)}/sem
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Leads no período</span>
                  <span className="font-mono font-medium text-on-surface tabular-nums">
                    {m.totalLeads} ({m.conversionRate}% conv.)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Gráfico único de impressões por post (oculto quando não há impressões > 0) */}
          <section className="rounded-md border border-outline-variant bg-surface-container p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
              <div>
                <h2 className="font-serif text-lg font-bold text-on-surface">
                  Impressões por publicação ({days}d)
                </h2>
                <p className="text-xs text-on-surface-variant">
                  {coverage === null
                    ? "Sem publicações neste período."
                    : `Cobertura: ${eg.measured} de ${eg.total} posts com métricas (${coverage}%).`}
                </p>
              </div>
              {bestDay && (
                <span className="rounded border border-outline-variant bg-surface px-2.5 py-1 font-mono text-xs text-on-surface">
                  Melhor dia: <strong>{bestDay.key}</strong> ({bestDay.n} {bestDay.n === 1 ? "post" : "posts"})
                </span>
              )}
            </div>

            {!eg.hasImpressions || bars.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-xs text-on-surface-variant">
                  Sem impressões registadas para desenhar o gráfico neste período.
                </p>
                {posts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openMetricsModal()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3.5 py-1.5 text-xs font-medium text-primary hover:border-primary transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Registar impressões agora</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                role="img"
                aria-label={`Gráfico de barras de impressões de ${bars.length} publicações no período`}
                className="pt-2"
              >
                <div className="flex h-48 items-end gap-2">
                  {bars.map((b, i) => (
                    <div
                      key={`${b.label}-${i}`}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                    >
                      <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                        {b.value.toLocaleString("pt-PT")}
                      </span>
                      <div
                        className="w-full rounded-t bg-primary"
                        style={{ height: `${Math.max((b.value / maxBar) * 100, 3)}%` }}
                      />
                      <span className="font-mono text-xs text-on-surface-variant">{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Post de topo + leituras */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-center gap-2 border-b border-outline-variant/40 pb-3">
                  <Award className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h3 className="font-serif text-base font-bold text-on-surface">
                    Post com maior pontuação no período
                  </h3>
                </div>

                {topPost ? (
                  <div className="mt-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-primary font-semibold">
                        {topPost.post.topic || "Sem tópico"}
                      </span>
                      <span className="font-mono text-on-surface-variant tabular-nums">
                        {new Date(topPost.post.publishedAt ?? topPost.post.updatedAt).toLocaleDateString("pt-PT")}
                      </span>
                    </div>

                    <p className="font-serif text-sm font-semibold text-on-surface leading-snug">
                      "{truncateText(topPost.post.body, 110)}"
                    </p>

                    <div className="grid grid-cols-4 gap-2 pt-3 border-t border-outline-variant/40 text-center">
                      {[
                        { label: "Impressões", v: topPost.eng.impressions, cls: "text-on-surface" },
                        { label: "Reações", v: topPost.eng.likes, cls: "text-primary" },
                        { label: "Comentários", v: topPost.eng.comments, cls: "text-success" },
                        { label: "Guardados", v: topPost.eng.saves, cls: "text-warning" },
                      ].map((s) => (
                        <div key={s.label}>
                          <span className={`font-mono text-base font-bold block tabular-nums ${s.cls}`}>
                            {metricOrUnavailable(s.v)}
                          </span>
                          <span className="text-xs font-medium text-on-surface-variant">{s.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-on-surface-variant">
                    Nenhum post publicado neste período tem métricas registadas.
                  </p>
                )}
              </div>

              <div className="mt-4 pt-3 flex items-center justify-end border-t border-outline-variant/40 text-xs">
                <button
                  type="button"
                  disabled={!topPost}
                  onClick={() => {
                    if (topPost) setDraft({ item: topPost.post });
                    setPage("architect");
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 font-sans text-xs font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  <span>Analisar no Arquiteto Editorial</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </section>

            <section className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-center gap-2 border-b border-outline-variant/40 pb-3">
                  <Target className="h-5 w-5 text-success" aria-hidden="true" />
                  <h3 className="font-serif text-base font-bold text-on-surface">Leituras do período</h3>
                </div>
                <p className="mt-2 text-xs text-on-surface-variant font-sans">
                  Fórmula de pontuação ponderada: comentários longos &times;15 + guardados &times;5 + likes + comentários (&times;2,3 se respondido em &le;90 min).
                </p>

                <div className="mt-4 space-y-2.5 divide-y divide-outline-variant/40">
                  {readings.length === 0 ? (
                    <p className="rounded-md border border-dashed border-outline-variant p-4 text-xs text-on-surface-variant">
                      Publica e regista métricas em pelo menos 2 posts, em dias ou tópicos diferentes, para desbloquear comparações.
                    </p>
                  ) : (
                    readings.map((r) => (
                      <div key={r.title} className="pt-2.5 first:pt-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`h-2 w-2 rounded-full ${r.dot}`} aria-hidden="true" />
                            <span className="font-sans text-xs font-semibold text-on-surface">{r.title}</span>
                          </div>
                          <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-on-surface-variant border border-outline-variant">
                            {r.tag}
                          </span>
                        </div>
                        <p className="mt-1 pl-4 font-sans text-xs text-on-surface-variant leading-relaxed">
                          {r.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 flex items-center justify-end border-t border-outline-variant/40 text-xs">
                <button
                  type="button"
                  onClick={() => setPage("calendar")}
                  className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-3.5 py-1.5 font-sans text-xs font-semibold text-primary hover:border-primary transition-colors"
                >
                  Abrir calendário editorial
                </button>
              </div>
            </section>
          </div>

          {/* Impacto de Histórias & Evidências (ROI Editorial) */}
          <section
            data-testid="analytics-story-roi"
            className="rounded-md border border-outline-variant bg-surface-container p-6 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
              <div>
                <h3 className="font-serif text-base font-bold text-on-surface">
                  Impacto de Histórias &amp; Evidências
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Compara a pontuação ponderada média entre posts ancorados no Banco de Histórias e posts livres.
                </p>
              </div>
            </div>

            {analysis.storyRoi.storyCount >= 2 && analysis.storyRoi.nonStoryCount >= 2 && analysis.storyRoi.storyAvgScore !== null && analysis.storyRoi.nonStoryAvgScore !== null ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-md border border-success/30 bg-success/5 p-4">
                  <span className="font-mono text-xs uppercase tracking-wider text-success">
                    Posts ancorados em histórias ({analysis.storyRoi.storyCount})
                  </span>
                  <p className="mt-1 font-mono text-2xl font-bold text-on-surface tabular-nums">
                    {fmt(analysis.storyRoi.storyAvgScore)} pts
                  </p>
                </div>
                <div className="rounded-md border border-outline-variant bg-surface p-4">
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                    Posts sem história ligada ({analysis.storyRoi.nonStoryCount})
                  </span>
                  <p className="mt-1 font-mono text-2xl font-bold text-on-surface tabular-nums">
                    {fmt(analysis.storyRoi.nonStoryAvgScore)} pts
                  </p>
                </div>
              </div>
            ) : (
              <p className="rounded-md border border-dashed border-outline-variant p-4 text-xs text-on-surface-variant">
                Publica e regista métricas em pelo menos 2 posts ligados a histórias ({analysis.storyRoi.storyCount}/2) e 2 posts sem história ligada ({analysis.storyRoi.nonStoryCount}/2) para desbloquear a comparação de impacto.
              </p>
            )}
          </section>
        </div>
      )}

      {/* ABA 2: TABELA DE POSTS (filtrada pelo período + pesquisa + ordenação + diagnosePost) */}
      {activeTab === "posts" && (
        <div role="tabpanel" aria-label="Tabela de Posts" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <label htmlFor="analytics-post-search" className="sr-only">
                Pesquisar publicações
              </label>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
              <input
                id="analytics-post-search"
                type="search"
                value={postSearch}
                onChange={(e) => setPostSearch(e.target.value)}
                placeholder="Pesquisar por tópico ou texto..."
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface pl-8 pr-3 py-1.5 text-xs text-on-surface focus:border-primary"
              />
            </div>

            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="analytics-post-sort" className="text-on-surface-variant">
                Ordenar por:
              </label>
              <select
                id="analytics-post-sort"
                value={postSort}
                onChange={(e) => setPostSort(e.target.value as typeof postSort)}
                className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface"
              >
                <option value="recent">Mais recentes</option>
                <option value="score">Maior pontuação</option>
                <option value="impressions">Mais impressões</option>
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-md border border-outline-variant bg-surface-container">
            {filteredPostsTable.length === 0 ? (
              <div className="p-12 text-center text-xs text-on-surface-variant">
                Nenhuma publicação encontrada para os últimos {days} dias.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-outline-variant bg-surface-container-low font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                    <tr>
                      <th className="py-3 px-4">Tópico &amp; Post</th>
                      <th className="py-3 px-3">Estado</th>
                      <th className="py-3 px-3 text-right">Impressões</th>
                      <th className="py-3 px-3 text-right">Reações</th>
                      <th className="py-3 px-3 text-right">Coment.</th>
                      <th className="py-3 px-3 text-right">Guardados</th>
                      <th className="py-3 px-3 text-right">Pontuação</th>
                      <th className="py-3 px-3">Diagnóstico</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/40 font-sans">
                    {filteredPostsTable.map((p) => {
                      const eng = engagementsByPost.get(p.id);
                      const score = eng ? weightedScore(eng) : null;
                      const diagnoses = eng ? diagnosePost(eng) : [];
                      return (
                        <tr key={p.id} className="hover:bg-surface-container-low/60 transition-colors">
                          <td className="py-3 px-4 max-w-xs">
                            <p className="font-semibold text-on-surface truncate">{p.topic || "Sem tópico"}</p>
                            <p className="font-serif text-xs text-on-surface-variant truncate mt-0.5">
                              {truncateText(p.body, 70)}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge
                              status={p.status}
                              label={rotuloEstadoPost(p.status)}
                              colorMap={{
                                published: "bg-success/10 text-success border border-success/30",
                                approved: "bg-primary/10 text-primary border border-primary/30",
                                scheduled: "bg-warning/10 text-warning border border-warning/30",
                                draft: "bg-surface-container-high text-on-surface-variant border border-outline-variant",
                              }}
                            />
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                            {eng?.impressions !== undefined ? eng.impressions.toLocaleString("pt-PT") : "—"}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                            {eng?.likes ?? "—"}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                            {eng?.comments ?? "—"}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                            {eng?.saves ?? "—"}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs font-bold text-primary tabular-nums">
                            {score !== null ? score : "—"}
                          </td>
                          <td className="py-3 px-3">
                            {diagnoses.length > 0 ? (
                              <span
                                title={diagnoses[0]!.recommendation}
                                className="inline-block rounded border border-outline-variant bg-surface px-2 py-0.5 text-xs text-on-surface-variant"
                              >
                                {diagnoses[0]!.badge}
                              </span>
                            ) : (
                              <span className="text-on-surface-variant">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openMetricsModal(p.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-primary hover:border-primary transition-colors"
                            >
                              {eng ? "Atualizar" : "Registar"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Registo Inline de Métricas */}
      <ModalDialog
        open={metricsModalOpen}
        title="Registar Métricas do Post"
        subtitle="Introduz os números visíveis no LinkedIn para alimentar o alcance, a tabela e os diagnósticos."
        onClose={() => setMetricsModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveMetrics(e)} className="space-y-3 text-xs">
          <div>
            <label htmlFor="metric-post-select" className="block font-medium text-on-surface-variant mb-1">
              Publicação *
            </label>
            <select
              id="metric-post-select"
              value={metricPostId}
              onChange={(e) => setMetricPostId(e.target.value)}
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface"
            >
              {posts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.topic || truncateText(p.body, 45)} ({rotuloEstadoPost(p.status)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="metric-impressions" className="block font-medium text-on-surface-variant mb-1">
                Impressões
              </label>
              <input
                id="metric-impressions"
                type="number"
                min={0}
                value={metricImpressions}
                onChange={(e) => setMetricImpressions(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="metric-likes" className="block font-medium text-on-surface-variant mb-1">
                Reações
              </label>
              <input
                id="metric-likes"
                type="number"
                min={0}
                value={metricLikes}
                onChange={(e) => setMetricLikes(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="metric-comments" className="block font-medium text-on-surface-variant mb-1">
                Comentários
              </label>
              <input
                id="metric-comments"
                type="number"
                min={0}
                value={metricComments}
                onChange={(e) => setMetricComments(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="metric-shares" className="block font-medium text-on-surface-variant mb-1">
                Partilhas
              </label>
              <input
                id="metric-shares"
                type="number"
                min={0}
                value={metricShares}
                onChange={(e) => setMetricShares(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="metric-saves" className="block font-medium text-on-surface-variant mb-1">
                Guardados
              </label>
              <input
                id="metric-saves"
                type="number"
                min={0}
                value={metricSaves}
                onChange={(e) => setMetricSaves(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="metric-long-comments" className="block font-medium text-on-surface-variant mb-1">
                Coment. +15 palavras
              </label>
              <input
                id="metric-long-comments"
                type="number"
                min={0}
                value={metricLongComments}
                onChange={(e) => setMetricLongComments(e.target.value)}
                placeholder="0"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 pt-1 text-xs text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={metricReplied90}
              onChange={(e) => setMetricReplied90(e.target.checked)}
              className="rounded border-outline-variant text-primary focus:ring-primary"
            />
            <span>Respondeste aos comentários em menos de 90 minutos</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-outline-variant/40 pt-3">
            <button
              type="button"
              onClick={() => setMetricsModalOpen(false)}
              className="min-h-[36px] rounded-md border border-outline-variant px-4 py-1.5 font-medium text-on-surface-variant hover:text-on-surface"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingMetrics}
              className="min-h-[36px] rounded-md bg-primary px-4 py-1.5 font-semibold text-primary-foreground hover:bg-primary-active disabled:opacity-60"
            >
              {savingMetrics ? "A guardar..." : "Guardar métricas"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
