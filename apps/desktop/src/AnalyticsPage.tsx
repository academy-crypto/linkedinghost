import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Card, CardHeader, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import type { Distribution, TimePoint, WorkspaceAnalytics } from "@ghost/analytics";

/**
 * Analytics — painel de métricas offline (local-first, ADR-004).
 * Gráficos simples em CSS/SVG (sem recharts): cards de resumo, barras de
 * distribuição (posts, contactos, leads, IA) e série temporal de atividade.
 * Paleta GHOST (grafite/ouro/oliva) nos gráficos.
 */

// ─── Mini-gráficos (CSS/SVG) ──────────────────────────────────────────────

/** Paleta GHOST: grafite/ouro/oliva (tokens de apps/desktop/tailwind.config.js). */
const GHOST = {
  graphite: "#8f9094",
  gold: "#dac76a",
  olive: "#c1cab3",
  ochre: "#bdac52",
  oliveStrong: "#97a24f",
} as const;

const GHOST_BAR_COLORS = [GHOST.gold, GHOST.olive, GHOST.graphite, GHOST.ochre, GHOST.oliveStrong, "#b45309"];

/** Barras horizontais — distribuição por categoria. */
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

/** Série temporal — linha SVG simples (posts, contactos, leads, IA). */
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

/** Gauge simples — percentagem (tipo donut simplificado em SVG). */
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

// ─── Página ───────────────────────────────────────────────────────────────

const PERIODS = [7, 30, 90] as const;

export default function AnalyticsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [data, setData] = useState<WorkspaceAnalytics | null>(null);
  const [days, setDays] = useState<number>(30);

  useEffect(() => {
    if (!ws) return;
    appState.store.getAnalytics(ws.id, days).then(setData);
  }, [ws?.id, days]);

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;
  if (!data) return <LoadingState message="A calcular métricas..." />;

  const m = data.metrics;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle="Métricas offline das tuas atividades: posts, contactos, leads e uso de IA."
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

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Conteúdo</p>
          <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalPosts}</p>
          <p className="text-xs text-on-surface-variant">{m.publishedPosts} publicados · {m.pendingPosts} em pipeline</p>
        </Card>
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Engagement</p>
          <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalEngagements}</p>
          <p className="text-xs text-on-surface-variant">média {m.avgEngagementRate} por post</p>
        </Card>
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Rede</p>
          <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalContacts}</p>
          <p className="text-xs text-on-surface-variant">{m.connectedContacts} conectados</p>
        </Card>
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Leads</p>
          <p className="mt-1 font-mono text-2xl font-bold text-on-surface">{m.totalLeads}</p>
          <p className="text-xs text-on-surface-variant">{m.convertedLeads} convertidos · {m.conversionRate}%</p>
        </Card>
      </div>

      {/* Atividade ao longo do tempo */}
      <Card>
        <CardHeader>Atividade — {days} dias</CardHeader>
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
    </div>
  );
}
