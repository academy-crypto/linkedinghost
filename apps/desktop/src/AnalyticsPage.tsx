import { useEffect, useState } from "react";
import { TrendingUp, TrendingDown, Minus, AlertCircle, RefreshCw, BarChart3, FileText, Eye, MessageSquare, Bookmark, ThumbsUp } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
import type { Distribution, TimePoint, WorkspaceAnalytics } from "@ghost/analytics";
import { weightedScore, type ContentItem, type PostEngagement } from "@ghost/domain";

/**
 * Analytics — painel de métricas (local-first, ADR-004).
 * Gráficos em CSS/SVG com a paleta GHOST (grafite/ouro/oliva).
 * Suporta cálculo de variação temporal real (% change), impressões e tabela de posts.
 */

// ─── Mini-gráficos (CSS/SVG) ──────────────────────────────────────────────

const GHOST = {
  graphite: "#8f9094",
  gold: "#dac76a",
  olive: "#c1cab3",
  ochre: "#bdac52",
  oliveStrong: "#97a24f",
} as const;

const GHOST_BAR_COLORS = [GHOST.gold, GHOST.olive, GHOST.graphite, GHOST.ochre, GHOST.oliveStrong, "#b45309"];

function HBarChart({ data, emptyLabel = "Sem dados ainda" }: { data: Distribution[]; emptyLabel?: string }) {
  if (data.length === 0) return <p className="text-sm text-on-surface-variant">{emptyLabel}</p>;
  const max = Math.max(...data.map((d) => d.value));
  return (
    <div className="space-y-2" role="img" aria-label="Distribuição">
      {data.map((d, i) => (
        <div key={d.label} className="flex items-center gap-2 text-xs">
          <span className="w-32 shrink-0 truncate text-on-surface-variant" title={d.label}>{d.label}</span>
          <div className="h-3 flex-1 overflow-hidden bg-surface">
            <div
              className="h-full"
              style={{ width: `${Math.max(4, (d.value / max) * 100)}%`, backgroundColor: GHOST_BAR_COLORS[i % GHOST_BAR_COLORS.length] }}
            />
          </div>
          <span className="w-8 shrink-0 text-right font-medium text-on-surface">{d.value}</span>
        </div>
      ))}
    </div>
  );
}

function LineChart({ series, color, label }: { series: TimePoint[]; color: string; label: string }) {
  if (series.length === 0) return <p className="text-sm text-on-surface-variant">Sem atividade ainda</p>;
  const W = 560;
  const H = 120;
  const PAD = 4;
  const max = Math.max(1, ...series.map((p) => p[label as keyof Omit<TimePoint, "date">] as number));
  const step = series.length > 1 ? (W - PAD * 2) / (series.length - 1) : 0;
  const points = series.map((p, i) => {
    const v = (p[label as keyof Omit<TimePoint, "date">] as number) ?? 0;
    const x = PAD + i * step;
    const y = H - PAD - (v / max) * (H - PAD * 2);
    return `${x},${y}`;
  });
  const last = series[series.length - 1];
  const lastVal = last ? (last[label as keyof Omit<TimePoint, "date">] as number) : 0;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${label} ao longo do tempo`}>
        {points.length > 1 && <polyline points={points.join(" ")} fill="none" stroke={color} strokeWidth="2" />}
        {points.length === 1 && <circle cx={PAD} cy={H - PAD} r="3" fill={color} />}
        {series.map((p, i) => (
          <circle key={i} cx={PAD + i * step} cy={H - PAD - ((p[label as keyof Omit<TimePoint, "date">] as number) / max) * (H - PAD * 2)} r="2" fill={color} />
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[10px] text-on-surface-variant">
        <span>{series[0]?.date}</span>
        <span className="font-medium text-on-surface">última: {lastVal}</span>
        <span>{last?.date}</span>
      </div>
    </div>
  );
}

function Gauge({ value, label, color = GHOST.gold }: { value: number; label: string; color?: string }) {
  const R = 26;
  const C = 2 * Math.PI * R;
  const filled = (Math.min(100, Math.max(0, value)) / 100) * C;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 64 64" className="h-14 w-14" role="img" aria-label={`${label}: ${value}%`}>
        <circle cx="32" cy="32" r={R} fill="none" stroke="#45474a" strokeWidth="6" />
        <circle cx="32" cy="32" r={R} fill="none" stroke={color} strokeWidth="6" strokeDasharray={`${filled} ${C - filled}`} strokeLinecap="round" transform="rotate(-90 32 32)" />
        <text x="32" y="37" textAnchor="middle" className="fill-on-surface" fontSize="13" fontWeight="600">{value}%</text>
      </svg>
      <div>
        <div className="text-xs font-medium text-on-surface">{label}</div>
        <div className="text-[10px] text-on-surface-variant">últimos registos</div>
      </div>
    </div>
  );
}

function ChangeIndicator({ change }: { change?: number }) {
  if (change === undefined) return null;
  if (change > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-secondary font-medium">
        <Icon icon={TrendingUp} size={12} /> +{change}%
      </span>
    );
  }
  if (change < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-[#e4c56a] font-medium">
        <Icon icon={TrendingDown} size={12} /> {change}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-on-surface-variant font-medium">
      <Icon icon={Minus} size={12} /> 0%
    </span>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────

const PERIODS = [7, 30, 90] as const;

export default function AnalyticsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;

  const [data, setData] = useState<WorkspaceAnalytics | null>(null);
  const [posts, setPosts] = useState<ContentItem[]>([]);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "posts">("overview");

  const load = async () => {
    if (!ws) return;
    setLoading(true);
    setError(null);
    try {
      const [analyticsData, allPosts, allEngagements] = await Promise.all([
        appState.store.getAnalytics(ws.id, days),
        appState.store.listContent(ws.id),
        appState.store.listEngagements(ws.id),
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

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;

  if (loading && !data) return <LoadingState message="A calcular métricas em paralelo..." />;

  if (error && !data) {
    return (
      <div className="p-8 text-center space-y-4">
        <div className="inline-flex items-center gap-2 text-sm text-[#e4c56a] bg-[#3a2f0a] border border-[#b45309] px-4 py-3 rounded">
          <Icon icon={AlertCircle} size={16} />
          {error}
        </div>
        <div>
          <Button variant="cta" onClick={() => void load()}>
            <Icon icon={RefreshCw} size={14} className="mr-1" /> Tentar novamente
          </Button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const m = data.metrics;

  // Mapa de engagements mais recentes por post
  const engagementsByPost = new Map<string, PostEngagement>();
  for (const e of engagements) {
    const curr = engagementsByPost.get(e.contentItemId);
    if (!curr || e.recordedAt > curr.recordedAt) engagementsByPost.set(e.contentItemId, e);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle="Métricas consolidadas de alcance, interações, conversões e eficácia editorial."
        action={
          <div className="flex gap-1">
            {PERIODS.map((p) => (
              <button
                key={p}
                onClick={() => setDays(p)}
                aria-pressed={days === p}
                className={`px-3 py-1.5 text-sm ${days === p ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"}`}
              >
                {p}d
              </button>
            ))}
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex border-b border-outline-variant">
        <button
          onClick={() => setActiveTab("overview")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "overview"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={BarChart3} size={16} />
          Visão Geral & Gráficos
        </button>
        <button
          onClick={() => setActiveTab("posts")}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "posts"
              ? "border-primary text-primary"
              : "border-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon icon={FileText} size={16} />
          Tabela de Posts ({posts.length})
        </button>
      </div>

      {activeTab === "overview" && (
        <>
          {/* Cards de resumo com % change */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Conteúdo</p>
                <ChangeIndicator change={m.changes?.postsChange} />
              </div>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalPosts}</p>
              <p className="text-xs text-on-surface-variant">{m.publishedPosts} publicados · {m.pendingPosts} pipeline</p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Impressões</p>
                <ChangeIndicator change={m.changes?.impressionsChange} />
              </div>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalImpressions}</p>
              <p className="text-xs text-on-surface-variant">alcance orgânico real</p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Interações</p>
                <ChangeIndicator change={m.changes?.engagementsChange} />
              </div>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalEngagements}</p>
              <p className="text-xs text-on-surface-variant">{m.avgEngagementRate}% taxa média</p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Rede / Contactos</p>
                <ChangeIndicator change={m.changes?.contactsChange} />
              </div>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalContacts}</p>
              <p className="text-xs text-on-surface-variant">{m.connectedContacts} conectados</p>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Leads</p>
                <ChangeIndicator change={m.changes?.leadsChange} />
              </div>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalLeads}</p>
              <p className="text-xs text-on-surface-variant">{m.convertedLeads} convertidos · {m.conversionRate}%</p>
            </Card>
          </div>

          {/* Atividade ao longo do tempo */}
          <Card>
            <CardHeader>Atividade — últimos {days} dias</CardHeader>
            <div className="space-y-4">
              <LineChart series={data.series} color={GHOST.graphite} label="posts" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <LineChart series={data.series} color={GHOST.gold} label="contacts" />
                <LineChart series={data.series} color={GHOST.olive} label="leads" />
                <LineChart series={data.series} color={GHOST.ochre} label="aiRuns" />
              </div>
            </div>
          </Card>

          {/* Distribuições */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>Posts por estado</CardHeader>
              <HBarChart data={data.posts.byStatus} />
            </Card>
            <Card>
              <CardHeader>Contactos — fase da relação</CardHeader>
              <HBarChart data={data.contacts.byPhase} />
            </Card>
            <Card>
              <CardHeader>Leads por origem</CardHeader>
              <HBarChart data={data.leads.bySource} />
            </Card>
          </div>

          {/* Funil + IA */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>Funil de leads</CardHeader>
              <div className="mb-3"><Gauge value={data.leads.conversionRate} label="Conversão de leads" /></div>
              <HBarChart data={data.leads.byStatus} />
            </Card>
            <Card>
              <CardHeader>Uso de IA por operação</CardHeader>
              <div className="mb-3">
                <StatusBadge
                  status={data.ai.totalRuns > 0 && data.ai.successCount === data.ai.totalRuns ? "ok" : "mix"}
                  label={`${data.ai.totalRuns > 0 ? Math.round((data.ai.successCount / data.ai.totalRuns) * 100) : 0}% sucesso · ${data.ai.totalTokens} tokens`}
                  colorMap={{ ok: "bg-secondary text-secondary-foreground", mix: "bg-[#3a2f0a] text-[#e4c56a]" }}
                />
              </div>
              <HBarChart data={data.ai.byOperation} />
            </Card>
            <Card>
              <CardHeader>Contactos por tier</CardHeader>
              <HBarChart data={data.contacts.byTier} />
            </Card>
          </div>
        </>
      )}

      {activeTab === "posts" && (
        <Card>
          <CardHeader>Performance de Conteúdos</CardHeader>
          {posts.length === 0 ? (
            <EmptyState message="Nenhum conteúdo criado ainda." icon={<Icon icon={FileText} />} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-outline-variant text-xs text-on-surface-variant uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Tópico / Post</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4 text-right">Impressões</th>
                    <th className="py-3 px-4 text-right">Likes</th>
                    <th className="py-3 px-4 text-right">Comentários</th>
                    <th className="py-3 px-4 text-right">Saves</th>
                    <th className="py-3 px-4 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {posts.map((p) => {
                    const eng = engagementsByPost.get(p.id);
                    const score = eng ? weightedScore(eng) : null;

                    return (
                      <tr key={p.id} className="hover:bg-surface-container/50">
                        <td className="py-3 px-4 max-w-xs">
                          <p className="font-medium text-on-surface truncate">{p.topic || "Sem tópico"}</p>
                          <p className="text-xs text-on-surface-variant truncate">{p.body.slice(0, 60)}…</p>
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge
                            status={p.status}
                            label={p.status}
                            colorMap={{
                              published: "bg-secondary text-secondary-foreground",
                              approved: "bg-primary text-primary-foreground",
                              scheduled: "bg-[#3a2f0a] text-[#e4c56a]",
                              draft: "bg-surface-container text-on-surface-variant",
                            }}
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={Eye} size={12} className="text-on-surface-variant" />
                            {eng?.impressions ?? "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={ThumbsUp} size={12} className="text-on-surface-variant" />
                            {eng?.likes ?? "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={MessageSquare} size={12} className="text-on-surface-variant" />
                            {eng?.comments ?? "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={Bookmark} size={12} className="text-on-surface-variant" />
                            {eng?.saves ?? "—"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-primary">
                          {score !== null ? score : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
