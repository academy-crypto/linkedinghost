import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Award,
  BarChart3,
  Bookmark,
  Clock,
  Eye,
  FileDown,
  FileText,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Target,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
  UploadCloud,
  Zap,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { EmptyState, LoadingState, StatusBadge } from "./components/ui";
import { rotuloEstadoPost } from "./lib/copy";
import type { WorkspaceAnalytics } from "@ghost/analytics";
import { weightedScore, type ContentItem, type PostEngagement } from "@ghost/domain";

const PERIODS = [
  { label: "7d", days: 7 },
  { label: "Últimos 30 dias", days: 30 },
  { label: "Trimestre", days: 90 },
  { label: "Ano", days: 365 },
] as const;

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

const PILLAR_LABELS = [
  "1. Estabelecer Marca Pessoal",
  "2. Localizar Pessoas Certas",
  "3. Interagir com Insights",
  "4. Construir Relações",
] as const;

const PILLAR_COLORS = [
  "rgb(var(--primary))",
  "rgb(var(--success))",
  "rgb(var(--secondary))",
  "rgb(var(--on-surface-variant))",
] as const;

type Pillars = (number | null)[];
const EMPTY_PILLARS: Pillars = [null, null, null, null];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Ponto de histórico SSI importado do CSV do LinkedIn */
interface SsiDataPoint {
  date: string;
  score: number;
}

/**
 * Parse do CSV de exportação do LinkedIn Analytics.
 * Colunas esperadas: Date, Social selling index (separador vírgula ou ponto e vírgula).
 */
function parseSsiCsv(raw: string): SsiDataPoint[] {
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const sep = lines[0]?.includes(";") ? ";" : ",";
  const cols = (lines[0]?.toLowerCase() ?? "").split(sep).map((c) => c.trim().replace(/"/g, ""));
  const dateIdx = cols.findIndex((c) => c.includes("date") || c.includes("data"));
  const ssiIdx = cols.findIndex(
    (c) => c.includes("social selling") || c.includes("ssi") || c.includes("index"),
  );
  if (dateIdx === -1 || ssiIdx === -1) return [];

  const results: SsiDataPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line?.trim()) continue;
    const parts = line.split(sep).map((p) => p.trim().replace(/"/g, ""));
    const rawDate = parts[dateIdx] ?? "";
    const score = parseFloat(parts[ssiIdx] ?? "");
    if (!rawDate || isNaN(score)) continue;
    results.push({ date: rawDate, score: Math.round(score) });
  }
  return results.sort((a, b) => a.date.localeCompare(b.date));
}

function readStored(key: string): unknown {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota */
  }
}

/** Dado desconhecido renderiza "indisponível", nunca um número inventado. 0 é valor conhecido. */
function metricOrUnavailable(v: number | undefined | null): string {
  return typeof v === "number" ? v.toLocaleString("pt-PT") : "indisponível";
}

function fmt(v: number | null, digits = 1): string {
  return v === null ? "indisponível" : v.toLocaleString("pt-PT", { maximumFractionDigits: digits });
}

const interactionsOf = (e: PostEngagement) => (e.likes ?? 0) + (e.comments ?? 0) + (e.saves ?? 0);

function bestGroup(items: { key: string; score: number }[]) {
  const map = new Map<string, { sum: number; n: number }>();
  for (const it of items) {
    const curr = map.get(it.key) ?? { sum: 0, n: 0 };
    curr.sum += it.score;
    curr.n += 1;
    map.set(it.key, curr);
  }
  // Com um único grupo não há comparação possível.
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

// ─── Card SSI ─────────────────────────────────────────────────────────────────

function SsiCard({ workspaceId }: { workspaceId: string }) {
  const toast = useToast();
  const historyKey = `ghost_ssi_history_${workspaceId}`;
  const pillarsKey = `ghost_ssi_pillars_${workspaceId}`;

  const [history, setHistory] = useState<SsiDataPoint[]>([]);
  const [pillars, setPillars] = useState<Pillars>(EMPTY_PILLARS);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);

  // Recarrega quando o workspace muda (o valor inicial pode chegar antes do ws).
  useEffect(() => {
    const h = readStored(historyKey);
    setHistory(
      Array.isArray(h)
        ? (h as SsiDataPoint[]).filter((p) => typeof p?.date === "string" && typeof p?.score === "number")
        : [],
    );
    const p = readStored(pillarsKey);
    setPillars(
      Array.isArray(p) && p.length === 4
        ? (p as unknown[]).map((v) => (typeof v === "number" ? v : null))
        : EMPTY_PILLARS,
    );
    setEditing(null);
  }, [historyKey, pillarsKey]);

  const pillarsComplete = pillars.every((v) => v !== null);
  const pillarsSum = pillarsComplete ? Math.round(pillars.reduce<number>((a, v) => a + (v ?? 0), 0)) : null;
  const lastReading = history[history.length - 1];

  // Histórico importado tem prioridade; senão a soma dos 4 pilares (o SSI é a soma deles).
  const score: number | null = lastReading ? lastReading.score : pillarsSum;
  const delta = history.length >= 2 ? (lastReading?.score ?? 0) - (history[history.length - 2]?.score ?? 0) : null;

  const startEdit = (idx: number) => {
    skipBlur.current = false;
    setEditing(idx);
    setDraft(pillars[idx] !== null ? String(pillars[idx]) : "");
  };

  const commitPillar = (idx: number) => {
    const raw = draft.trim().replace(",", ".");
    let value: number | null = null;
    if (raw !== "") {
      const n = parseFloat(raw);
      if (isNaN(n) || n < 0 || n > 25) {
        setEditing(null);
        return;
      }
      value = Math.round(n * 10) / 10;
    }
    const next = [...pillars];
    next[idx] = value;
    setPillars(next);
    writeStored(pillarsKey, next);
    setEditing(null);
  };

  const handleCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = parseSsiCsv((ev.target?.result as string) ?? "");
      if (parsed.length === 0) {
        toast.error("Formato CSV não reconhecido. Exporta o ficheiro do LinkedIn Analytics > Social Selling Index.");
        return;
      }
      const merged = [...history];
      for (const pt of parsed) {
        if (!merged.find((m) => m.date === pt.date)) merged.push(pt);
      }
      merged.sort((a, b) => a.date.localeCompare(b.date));
      setHistory(merged);
      writeStored(historyKey, merged);
      toast.success(`${parsed.length} entradas SSI importadas com sucesso!`);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const sparkline = (() => {
    if (history.length < 2) return null;
    const min = Math.min(...history.map((p) => p.score)) - 2;
    const max = Math.max(...history.map((p) => p.score)) + 2;
    const range = max - min || 1;
    const toY = (s: number) => 64 - ((s - min) / range) * 60;
    const toX = (i: number) => (i / (history.length - 1)) * 300;
    const line = history.map((p, i) => `${toX(i)},${toY(p.score)}`).join(" ");
    const area =
      `M 0,${toY(history[0]!.score)} ` +
      history.slice(1).map((p, i) => `L ${toX(i + 1)},${toY(p.score)}`).join(" ") +
      " L 300,64 L 0,64 Z";
    return { line, area, lastX: toX(history.length - 1), lastY: toY(history[history.length - 1]!.score) };
  })();

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container p-6">
      <div>
        <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
          LINKEDIN SOCIAL SELLING INDEX
        </span>
        <h3 className="font-serif text-lg font-bold text-on-surface mt-0.5">Social Selling Index (SSI)</h3>

        <div className="my-4 flex items-center gap-5">
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
            <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 36 36">
              <path
                className="text-surface-container-highest stroke-current"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                fill="none"
                strokeWidth="3"
              />
              {score !== null && (
                <path
                  className="text-primary stroke-current"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  strokeDasharray={`${score}, 100`}
                  strokeLinecap="round"
                  strokeWidth="3"
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-serif text-2xl font-bold text-on-surface leading-none tabular-nums">{score ?? "—"}</span>
              <span className="font-mono text-xs text-on-surface-variant">/ 100</span>
            </div>
          </div>

          <div className="flex-1 space-y-1">
            {delta !== null ? (
              <div
                className={`flex items-center gap-1 font-sans text-xs font-semibold ${delta >= 0 ? "text-success" : "text-warning"
                  }`}
              >
                {delta >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                <span>
                  {delta > 0 ? `+${delta}` : delta} pts desde a última leitura
                </span>
              </div>
            ) : null}
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              {history.length > 0
                ? `${history.length} leituras importadas do LinkedIn.`
                : pillarsSum !== null
                  ? "Soma dos 4 pilares que inseriste."
                  : "Importa o CSV do LinkedIn ou preenche os 4 pilares para ver o teu SSI."}
            </p>
          </div>
        </div>

        {/* 4 pilares editáveis */}
        <div className="space-y-2.5 border-t border-outline-variant/40 pt-3 text-xs">
          {PILLAR_LABELS.map((label, idx) => {
            const val = pillars[idx] ?? null;
            const pct = val !== null ? (val / 25) * 100 : null;
            return (
              <div key={label}>
                <div className="flex justify-between text-on-surface-variant mb-1 font-sans items-center">
                  <span>{label}</span>
                  {editing === idx ? (
                    <span className="flex items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        max="25"
                        step="0.1"
                        value={draft}
                        autoFocus
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitPillar(idx);
                          if (e.key === "Escape") {
                            skipBlur.current = true;
                            setEditing(null);
                          }
                        }}
                        onBlur={() => {
                          if (skipBlur.current) {
                            skipBlur.current = false;
                            return;
                          }
                          commitPillar(idx);
                        }}
                        className="w-14 rounded-md border border-primary/60 bg-surface-container-low px-1.5 py-0.5 font-mono text-xs text-on-surface focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <span className="font-mono text-xs text-on-surface-variant">/25</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      title="Clica para editar"
                      onClick={() => startEdit(idx)}
                      className="font-mono text-xs text-on-surface font-semibold hover:text-primary transition-colors cursor-text"
                    >
                      {val !== null ? (
                        <>
                          {val} <span className="text-on-surface-variant">/25</span>
                        </>
                      ) : (
                        <span className="text-on-surface-variant italic">— /25</span>
                      )}
                    </button>
                  )}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-highest">
                  {pct !== null ? (
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, background: PILLAR_COLORS[idx] }}
                    />
                  ) : (
                    <div className="h-full w-full rounded-full border border-dashed border-outline-variant" />
                  )}
                </div>
              </div>
            );
          })}
          {pillars.every((v) => v === null) && (
            <p className="font-mono text-xs text-on-surface-variant pt-1">
              Clica em cada valor para inserir os teus sub-scores do LinkedIn SSI.
            </p>
          )}
        </div>
      </div>

      {/* Histórico */}
      <div className="mt-3 border-t border-outline-variant/40 pt-3">
        <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsv} />

        {sparkline ? (
          <>
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Histórico SSI</span>
              <span className="font-mono text-xs text-on-surface-variant">
                {history[0]?.date} → {lastReading?.date}
              </span>
            </div>
            <div className="relative h-16 w-full">
              <svg className="h-full w-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 300 64">
                <defs>
                  <linearGradient id="ssiGradient" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="rgb(var(--primary))" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="rgb(var(--primary))" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={sparkline.area} fill="url(#ssiGradient)" />
                <polyline
                  points={sparkline.line}
                  fill="none"
                  stroke="rgb(var(--primary))"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx={sparkline.lastX} cy={sparkline.lastY} r="3.5" fill="rgb(var(--primary))" />
              </svg>
            </div>
            <div className="mt-1 flex justify-between font-mono text-xs text-on-surface-variant">
              <span>{history[0]?.score}</span>
              <span className="text-primary font-semibold">{lastReading?.score} atual</span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-medium text-on-surface hover:text-primary hover:border-primary transition-colors"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Atualizar CSV SSI</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-outline bg-surface-container-low px-3 py-3 font-sans text-xs font-medium text-on-surface hover:border-primary hover:text-primary transition-colors"
            >
              <UploadCloud className="h-4 w-4" />
              <span>Importar CSV do LinkedIn SSI</span>
            </button>
            <p className="mt-1.5 text-center font-mono text-xs text-on-surface-variant">
              LinkedIn Analytics › Social Selling Index › Exportar
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function AnalyticsPage() {
  const ws = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();

  const [data, setData] = useState<WorkspaceAnalytics | null>(null);
  const [posts, setPosts] = useState<ContentItem[]>([]);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "posts" | "diagnostics">("overview");

  const load = async () => {
    if (!ws) return;
    setLoading(true);
    setError(null);
    try {
      const [analyticsData, allPosts, allEngagements] = await Promise.all([
        store.getAnalytics(ws.id, days),
        store.listContent(ws.id),
        store.listEngagements(ws.id),
      ]);
      setData(analyticsData);
      setPosts(allPosts);
      setEngagements(allEngagements);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar dados analíticos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [ws?.id, days]);

  /**
   * Exporta a agregação já calculada nesta página, em JSON, e diz o que NÃO inclui.
   * PDF não é gerado (não existe motor de exportação no repositório).
   */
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
        aggregations: "calculadas localmente sobre o store da workspace (packages/analytics)",
        engagements: "registados manualmente pelo utilizador no Dashboard (post_engagements)",
        linkedinApi: "nenhuma — a API oficial não expõe métricas por post para perfis pessoais",
      },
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
      toast.success("Relatório exportado em JSON (dados agregados desta página).");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar o relatório.");
    }
  };

  // Engagement mais recente por post
  const engagementsByPost = useMemo(() => {
    const map = new Map<string, PostEngagement>();
    for (const e of engagements) {
      const curr = map.get(e.contentItemId);
      if (!curr || e.recordedAt > curr.recordedAt) map.set(e.contentItemId, e);
    }
    return map;
  }, [engagements]);

  // Tudo o que é derivado de posts + engagements, calculado num único sítio.
  // DEVE ficar antes de qualquer early return (Rules of Hooks).
  const analysis = useMemo(() => {
    const since = Date.now() - days * 86400000;
    const periodPosts = posts.filter(
      (p) => p.status === "published" && p.publishedAt && new Date(p.publishedAt).getTime() >= since,
    );

    const measured: { post: ContentItem; eng: PostEngagement; score: number }[] = [];
    for (const post of periodPosts) {
      const eng = engagementsByPost.get(post.id);
      if (eng) measured.push({ post, eng, score: weightedScore(eng) });
    }

    let sumInter = 0, sumImpr = 0, sumInterOnImpr = 0, likes = 0, comments = 0, saves = 0;
    for (const { eng } of measured) {
      const inter = interactionsOf(eng);
      sumInter += inter;
      likes += eng.likes ?? 0;
      comments += eng.comments ?? 0;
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
      total: periodPosts.length,
      avgInteractions: n ? sumInter / n : null,
      rate: sumImpr > 0 ? (sumInterOnImpr / sumImpr) * 100 : null,
      avgLikes: n ? likes / n : null,
      avgComments: n ? comments / n : null,
      avgSaves: n ? saves / n : null,
    };

    const bestDay = bestGroup(
      measured.map((r) => ({ key: WEEKDAYS[new Date(r.post.publishedAt ?? "").getDay()] ?? "", score: r.score })),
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
      .sort((a, b) => (a.post.publishedAt ?? "").localeCompare(b.post.publishedAt ?? ""))
      .slice(-12)
      .map((r) => ({ label: shortDate(r.post.publishedAt ?? ""), value: r.eng.impressions ?? 0 }));

    const byStatus = { published: 0, scheduled: 0, approved: 0, draft: 0 };
    for (const p of posts) {
      if (p.status in byStatus) byStatus[p.status as keyof typeof byStatus] += 1;
    }

    return { periodPosts, engagement, bestDay, bestTopic, overallAvg, topPost, bars, byStatus };
  }, [posts, engagementsByPost, days]);

  // Alerta de cadência: dias desde o último post publicado
  const cadenceAlert = useMemo(() => {
    const published = posts
      .filter((p) => p.status === "published" && p.publishedAt)
      .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    if (published.length === 0) return null;
    const lastDate = new Date(published[0]?.publishedAt ?? "");
    const daysSince = Math.floor((Date.now() - lastDate.getTime()) / 86400000);
    return daysSince >= 7 ? { daysSince, lastDate } : null;
  }, [posts]);

  if (!ws) return <EmptyState message="Escolhe uma conta para veres as métricas." />;
  if (loading && !data) return <LoadingState message="A calcular as tuas métricas..." />;

  if (error && !data) {
    return (
      <div className="p-8 text-center space-y-4">
        <div className="inline-flex items-center gap-2 text-sm text-warning bg-surface-container border border-warning/40 px-4 py-3 rounded-xl">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
        <div>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-active transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const m = data.metrics;
  const { engagement: eg, bestDay, bestTopic, overallAvg, topPost, bars, byStatus, periodPosts } = analysis;
  const postsPerWeek = periodPosts.length / (days / 7);
  const maxBar = Math.max(...bars.map((b) => b.value), 1);
  const coverage = eg.total > 0 ? Math.round((eg.measured / eg.total) * 100) : null;

  // Leituras derivadas dos dados reais. Amostras pequenas: o texto diz isso.
  const readings: { dot: string; title: string; tag: string; text: string }[] = [];
  if (bestDay && overallAvg !== null) {
    readings.push({
      dot: "bg-primary",
      title: `${bestDay.key} é o teu dia com melhor score`,
      tag: "Distribuição",
      text: `Score ponderado médio de ${fmt(bestDay.avg)} em ${bestDay.n} ${bestDay.n === 1 ? "post" : "posts"}, contra ${fmt(overallAvg)} na média geral. Amostra pequena, confirma com mais registos.`,
    });
  }
  if (bestTopic && overallAvg !== null) {
    readings.push({
      dot: "bg-success",
      title: `Tópico com melhor score: ${bestTopic.key}`,
      tag: "Conteúdo",
      text: `Score ponderado médio de ${fmt(bestTopic.avg)} em ${bestTopic.n} ${bestTopic.n === 1 ? "post" : "posts"}, contra ${fmt(overallAvg)} na média geral.`,
    });
  }
  if (eg.total > eg.measured) {
    readings.push({
      dot: "bg-warning",
      title: `${eg.total - eg.measured} ${eg.total - eg.measured === 1 ? "post publicado" : "posts publicados"} sem métricas`,
      tag: "Dados",
      text: "Regista os números no Dashboard para os cálculos desta página ficarem completos.",
    });
  }

  const tabClass = (tab: typeof activeTab) =>
    `flex items-center gap-2 pb-3 font-sans transition-colors ${activeTab === tab
      ? "border-b-2 border-primary font-semibold text-primary"
      : "text-on-surface-variant hover:text-on-surface"
    }`;

  return (
    <div className="space-y-8 pb-16 antialiased">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant/40 pb-6">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary mb-1.5">
            <span>Crescimento e reputação</span>
            <span className="text-on-surface-variant">•</span>
            <span className="text-success">EDITORIAL ANALYTICS</span>
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
            Métricas Editoriais & Reputação
          </h1>
          <p className="mt-1 max-w-2xl font-sans text-xs text-on-surface-variant leading-relaxed">
            Consolidação local do teu funil editorial (conteúdo, agenda e registos de engajamento manuais)
            e SSI autorreportado. As métricas de alcance e interações refletem os registos manuais feitos
            no teu painel, uma vez que a API pública do LinkedIn não expõe estatísticas de perfis pessoais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-xl border border-outline-variant bg-surface-container p-1">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                onClick={() => setDays(p.days)}
                className={`rounded-lg px-3 py-1 font-sans text-xs transition-colors ${days === p.days
                    ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                    : "text-on-surface-variant hover:text-on-surface"
                  }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-container px-3.5 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <FileDown className="h-3.5 w-3.5 text-outline" />
            <span>Exportar dados (JSON)</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              await load();
              toast.success("Atualizado localmente.");
            }}
            className="group inline-flex items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container px-3.5 py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5 text-outline transition-transform duration-300 group-hover:rotate-180" />
            <span>Atualizar dados</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-outline-variant/20 text-xs">
        <button onClick={() => setActiveTab("overview")} className={tabClass("overview")}>
          <BarChart3 className="h-4 w-4" />
          <span>Visão Geral & Gráficos</span>
        </button>
        <button onClick={() => setActiveTab("posts")} className={tabClass("posts")}>
          <FileText className="h-4 w-4" />
          <span>Tabela de Posts ({posts.length})</span>
        </button>
        <button onClick={() => setActiveTab("diagnostics")} className={tabClass("diagnostics")}>
          <Sparkles className="h-4 w-4" />
          <span>Diagnósticos</span>
        </button>
      </div>

      {/* ABA 1: VISÃO GERAL */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {cadenceAlert && (
            <div className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/[0.08] px-4 py-3">
              <TrendingDown className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-sans text-xs font-semibold text-warning">Alerta de Cadência Editorial</p>
                <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                  {cadenceAlert.daysSince} dias sem publicar. O teu último post foi em{" "}
                  {cadenceAlert.lastDate.toLocaleDateString("pt-PT")}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPage("calendar")}
                className="shrink-0 font-sans text-xs font-semibold text-warning hover:text-warning/80 underline transition-colors"
              >
                Ver Calendário
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Card 1: SSI */}
            <SsiCard workspaceId={ws.id} />

            {/* Card 2: Engajamento médio por post */}
            <div className="flex flex-col rounded-2xl border border-outline-variant bg-surface-container p-6">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                    REGISTOS MANUAIS DO PERÍODO
                  </span>
                  <h3 className="font-serif text-lg font-bold text-on-surface mt-0.5">
                    Engajamento médio por post
                  </h3>
                </div>
                <div className="rounded-lg border border-outline-variant bg-surface-container-low p-1.5 text-warning">
                  <Activity className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-4 flex items-baseline gap-3">
                <span className="font-serif text-3xl font-bold text-on-surface tabular-nums">
                  {eg.avgInteractions === null ? (
                    <span className="text-xl text-on-surface-variant">indisponível</span>
                  ) : (
                    <>
                      {fmt(eg.avgInteractions)}{" "}
                      <span className="font-sans text-base font-normal text-on-surface-variant">interações</span>
                    </>
                  )}
                </span>
                {eg.rate !== null && (
                  <span className="rounded-full bg-surface-container-low border border-outline-variant px-2.5 py-0.5 font-mono text-xs font-semibold text-on-surface">
                    {fmt(eg.rate)}% das impressões
                  </span>
                )}
              </div>
              <p className="mt-1 font-sans text-xs text-on-surface-variant leading-relaxed">
                {eg.measured > 0
                  ? `Média de reações, comentários e saves em ${eg.measured} de ${eg.total} posts publicados no período com métricas registadas.`
                  : eg.total > 0
                    ? `${eg.total} ${eg.total === 1 ? "post publicado" : "posts publicados"} no período, nenhum com métricas registadas. Regista os números no Dashboard.`
                    : "Sem posts publicados no período."}
              </p>

              {bars.length > 0 && (
                <div className="my-5">
                  <div className="flex h-20 items-end gap-1.5">
                    {bars.map((b, i) => (
                      <div
                        key={`${b.label}-${i}`}
                        className="flex-1 rounded-t bg-primary"
                        style={{ height: `${Math.max((b.value / maxBar) * 100, 3)}%` }}
                        title={`${b.label}: ${b.value.toLocaleString("pt-PT")} impressões`}
                      />
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-xs text-on-surface-variant">
                    <span>{bars[0]?.label}</span>
                    <span>impressões por post</span>
                    <span>{bars[bars.length - 1]?.label}</span>
                  </div>
                </div>
              )}

              <div className="mt-auto grid grid-cols-3 gap-2 border-t border-outline-variant/40 pt-3">
                {[
                  { label: "Reações", v: eg.avgLikes },
                  { label: "Comentários", v: eg.avgComments },
                  { label: "Saves", v: eg.avgSaves },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl border border-outline-variant/60 bg-surface-container-low p-2.5">
                    <span className="font-mono text-xs uppercase text-on-surface-variant block">{s.label}</span>
                    <span className="font-serif text-lg font-bold text-on-surface block mt-0.5 tabular-nums">
                      {s.v === null ? "—" : fmt(s.v)}
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant">por post</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Card 3: Alcance */}
            <div className="flex flex-col rounded-2xl border border-outline-variant bg-surface-container p-6">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                    IMPRESSÕES REGISTADAS
                  </span>
                  <h3 className="font-serif text-lg font-bold text-on-surface mt-0.5">Alcance</h3>
                </div>
                <div className="rounded-lg border border-outline-variant bg-surface-container-low p-1.5 text-success">
                  <Zap className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-4">
                <span className="font-serif text-3xl font-bold text-on-surface tabular-nums">
                  {metricOrUnavailable(m.totalImpressions)}
                </span>
              </div>
              <p className="mt-1 font-sans text-xs text-on-surface-variant leading-relaxed">
                Soma das impressões que registaste manualmente nos teus posts, no período selecionado.
              </p>

              <div className="mt-auto space-y-3 pt-5">
                <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low p-3">
                  <span className="font-mono text-xs uppercase text-on-surface-variant block">Impressões por post publicado</span>
                  <span className="font-serif text-lg font-bold text-on-surface block mt-0.5 tabular-nums">
                    {typeof m.totalImpressions === "number" && m.publishedPosts > 0
                      ? fmt(m.totalImpressions / m.publishedPosts, 0)
                      : "indisponível"}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-outline-variant/60 bg-surface-container-low p-3">
                  <Clock className="h-4 w-4 text-primary" />
                  <div>
                    <span className="font-sans text-xs font-semibold text-on-surface block leading-tight">
                      Cadência no período
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant">
                      {metricOrUnavailable(m.publishedPosts)} posts publicados · {fmt(postsPerWeek)} por semana
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Gráfico: impressões por post */}
          <section className="rounded-2xl border border-outline-variant bg-surface-container p-6">
            <div className="border-b border-outline-variant/40 pb-4">
              <span className="font-mono text-xs uppercase tracking-widest text-primary">
                DESEMPENHO POR PUBLICAÇÃO
              </span>
              <h2 className="font-serif text-xl font-bold text-on-surface mt-0.5">
                Impressões dos últimos posts publicados
              </h2>
            </div>

            {bars.length === 0 ? (
              <p className="py-10 text-center text-xs text-on-surface-variant">
                Ainda não há impressões registadas para posts deste período. Regista as métricas no Dashboard.
              </p>
            ) : (
              <div className="pt-6 pb-2">
                <div className="flex h-56 items-end gap-2">
                  {bars.map((b, i) => (
                    <div key={`${b.label}-${i}`} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                      <span className="font-mono text-xs text-on-surface-variant">{b.value.toLocaleString("pt-PT")}</span>
                      <div
                        className="w-full rounded-t bg-primary"
                        style={{ height: `${Math.max((b.value / maxBar) * 100, 2)}%` }}
                      />
                      <span className="font-mono text-xs text-on-surface-variant">{b.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-outline-variant/40 pt-4 mt-2">
              <div className="flex items-center gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-low p-3.5">
                <div className="rounded-lg bg-primary/10 p-2 text-primary">
                  <Eye className="h-5 w-5" />
                </div>
                <div>
                  <span className="font-mono text-xs uppercase text-on-surface-variant block">Posts com métricas</span>
                  <span className="font-serif text-lg font-bold text-on-surface tabular-nums">
                    {eg.measured} de {eg.total}
                  </span>
                  <span className="font-mono text-xs text-on-surface-variant block">
                    {coverage === null ? "sem posts no período" : `${coverage}% do período coberto`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-low p-3.5">
                <div className="rounded-lg bg-warning/10 p-2 text-warning">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <span className="font-mono text-xs uppercase text-on-surface-variant block">Melhor dia de publicação</span>
                  <span className="font-serif text-lg font-bold text-on-surface">
                    {bestDay ? bestDay.key : "indisponível"}
                  </span>
                  <span className="font-mono text-xs text-on-surface-variant block">
                    {bestDay ? `${bestDay.n} ${bestDay.n === 1 ? "post" : "posts"} nessa amostra` : "precisa de posts em 2 dias diferentes"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-xl border border-outline-variant/60 bg-surface-container-low p-3.5">
                <div className="rounded-lg bg-success/10 p-2 text-success">
                  <Target className="h-5 w-5" />
                </div>
                <div>
                  <span className="font-mono text-xs uppercase text-on-surface-variant block">Leads</span>
                  <span className="font-serif text-lg font-bold text-on-surface tabular-nums">
                    {metricOrUnavailable(m.totalLeads)}
                  </span>
                  <span className="font-mono text-xs text-on-surface-variant block">
                    {typeof m.conversionRate === "number"
                      ? `${m.conversionRate}% taxa de conversão`
                      : "taxa de conversão indisponível"}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Post de topo + leituras */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-center justify-between border-b border-outline-variant/40 pb-3">
                  <div className="flex items-center gap-2">
                    <Award className="h-5 w-5 text-primary" />
                    <h3 className="font-serif text-base font-bold text-on-surface">
                      Post com melhor score no período
                    </h3>
                  </div>
                </div>

                {topPost ? (
                  <div className="mt-4 rounded-xl border border-outline-variant/60 bg-surface-container-low p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-primary font-semibold">
                        {topPost.post.topic || "Sem tópico"}
                      </span>
                      <span className="font-mono text-xs text-on-surface-variant">
                        {new Date(topPost.post.publishedAt ?? topPost.post.updatedAt).toLocaleDateString("pt-PT")}
                      </span>
                    </div>

                    <h4 className="font-serif text-base font-bold text-on-surface leading-snug">
                      "{topPost.post.body.slice(0, 85)}…"
                    </h4>

                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-outline-variant/40 text-center">
                      {[
                        { label: "Impressões", v: topPost.eng.impressions, cls: "text-on-surface" },
                        { label: "Reações", v: topPost.eng.likes, cls: "text-primary" },
                        { label: "Comentários", v: topPost.eng.comments, cls: "text-success" },
                        { label: "Saves", v: topPost.eng.saves, cls: "text-warning" },
                      ].map((s) => (
                        <div key={s.label} className="rounded-lg bg-surface-container p-2">
                          <span className={`font-serif text-base font-bold block tabular-nums ${s.cls}`}>
                            {metricOrUnavailable(s.v)}
                          </span>
                          <span className="font-mono text-xs uppercase text-on-surface-variant">{s.label}</span>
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
                  onClick={() => setPage("architect")}
                  className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-primary hover:underline"
                >
                  <span>Analisar no The Architect</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>

            <section className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container p-6">
              <div>
                <div className="flex items-center gap-2 border-b border-outline-variant/40 pb-3">
                  <Target className="h-5 w-5 text-success" />
                  <h3 className="font-serif text-base font-bold text-on-surface">Leituras dos teus dados</h3>
                </div>
                <p className="mt-2 text-xs text-on-surface-variant font-sans">
                  Calculadas a partir dos posts e registos de engajamento deste período.
                </p>

                <div className="mt-4 space-y-3">
                  {readings.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-outline-variant p-4 text-xs text-on-surface-variant">
                      Ainda não há dados suficientes. Publica e regista métricas em pelo menos 2 posts, em dias ou
                      tópicos diferentes, para aparecerem comparações aqui.
                    </p>
                  ) : (
                    readings.map((r) => (
                      <div key={r.title} className="rounded-xl border border-outline-variant/60 bg-surface-container-low p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`h-2 w-2 rounded-full ${r.dot}`} />
                            <span className="font-sans text-xs font-semibold text-on-surface">{r.title}</span>
                          </div>
                          <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-mono text-xs text-on-surface-variant font-semibold">
                            {r.tag}
                          </span>
                        </div>
                        <p className="mt-1.5 pl-4 font-sans text-xs text-on-surface-variant leading-relaxed">{r.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 flex items-center justify-end border-t border-outline-variant/40 text-xs">
                <button
                  type="button"
                  onClick={() => setPage("calendar")}
                  className="rounded-lg bg-surface-container-high px-3.5 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground border border-outline-variant transition-colors"
                >
                  Abrir calendário editorial
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ABA 2: TABELA DE POSTS */}
      {activeTab === "posts" && (
        <div className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container">
          {posts.length === 0 ? (
            <div className="p-12 text-center text-xs text-on-surface-variant">Nenhum post encontrado neste workspace.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="border-b border-outline-variant bg-surface-container-low font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                  <tr>
                    <th className="py-3.5 px-5">Tópico & Post</th>
                    <th className="py-3.5 px-4">Estado</th>
                    <th className="py-3.5 px-4 text-right">Impressões</th>
                    <th className="py-3.5 px-4 text-right">Likes</th>
                    <th className="py-3.5 px-4 text-right">Comentários</th>
                    <th className="py-3.5 px-4 text-right">Saves</th>
                    <th className="py-3.5 px-4 text-right">Score Ponderado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/40 font-sans">
                  {posts.map((p) => {
                    const eng = engagementsByPost.get(p.id);
                    const score = eng ? weightedScore(eng) : null;
                    return (
                      <tr key={p.id} className="hover:bg-surface-container-low/60 transition-colors">
                        <td className="py-3.5 px-5 max-w-sm">
                          <p className="font-semibold text-on-surface truncate">{p.topic || "Sem tópico"}</p>
                          <p className="font-serif text-xs text-on-surface-variant truncate mt-0.5">
                            {p.body.slice(0, 70)}…
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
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
                        <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="h-3 w-3 text-on-surface-variant" />
                            {eng?.impressions ?? "—"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <ThumbsUp className="h-3 w-3 text-on-surface-variant" />
                            {eng?.likes ?? "—"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="h-3 w-3 text-on-surface-variant" />
                            {eng?.comments ?? "—"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Bookmark className="h-3 w-3 text-on-surface-variant" />
                            {eng?.saves ?? "—"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-bold text-primary tabular-nums">
                          {score !== null ? score : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ABA 3: DIAGNÓSTICOS (valores calculados do store) */}
      {activeTab === "diagnostics" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-outline-variant bg-surface-container p-5 space-y-3">
            <div className="flex items-center gap-2 text-primary font-mono text-xs font-bold">
              <Zap className="h-4 w-4" />
              <span>Funil editorial</span>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              {posts.length === 0
                ? "Ainda não tens posts neste workspace."
                : `${byStatus.published} de ${posts.length} posts já foram publicados.`}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs text-on-surface tabular-nums">
              <span>Publicados: {byStatus.published}</span>
              <span>Agendados: {byStatus.scheduled}</span>
              <span>Aprovados: {byStatus.approved}</span>
              <span>Rascunhos: {byStatus.draft}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-outline-variant bg-surface-container p-5 space-y-3">
            <div className="flex items-center gap-2 text-success font-mono text-xs font-bold">
              <Activity className="h-4 w-4" />
              <span>Cobertura de métricas</span>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              {eg.total === 0
                ? "Sem posts publicados no período selecionado."
                : `${eg.measured} de ${eg.total} posts publicados no período têm engajamento registado.`}
            </p>
            <div className="pt-2 font-mono text-xs font-semibold text-success tabular-nums">
              {coverage === null ? "—" : `${coverage}% coberto`}
            </div>
          </div>

          <div className="rounded-2xl border border-outline-variant bg-surface-container p-5 space-y-3">
            <div className="flex items-center gap-2 text-warning font-mono text-xs font-bold">
              <Target className="h-4 w-4" />
              <span>Conversão em leads</span>
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              {typeof m.totalLeads === "number"
                ? `${m.totalLeads.toLocaleString("pt-PT")} ${m.totalLeads === 1 ? "lead" : "leads"} no período.`
                : "Número de leads indisponível."}
            </p>
            <div className="pt-2 font-mono text-xs font-semibold text-on-surface tabular-nums">
              {typeof m.conversionRate === "number" ? `${m.conversionRate}% taxa de conversão` : "taxa indisponível"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}