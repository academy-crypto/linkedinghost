import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Card, CardHeader, Button, StatusBadge, LoadingState, PageHeader } from "./components/ui";
import type { MaturityLevel, MaturityCriterionKey, MaturityRecommendation, MaturityResult, MaturitySnapshot } from "@ghost/domain";
import { deriveRecommendations, LEVEL_ORDER } from "@ghost/domain";
import { coachMaturityWithAI } from "./lib/maturityCoach";
import { parseSsi } from "./lib/ssi";

/**
 * Ecrã "Progresso" — Escala Ghost (roadmap de maturidade).
 * Mostra o nível atual, a checklist de critérios e recomendações acionáveis.
 * NUNCA promete o badge de Top Voice (spec v0.2, DoD): só elegibilidade.
 * O estado da ligação LinkedIn aparece como informação à parte (v0.2 l.25),
 * nunca bloqueia nenhum nível.
 */
const LEVEL_LABEL: Record<MaturityLevel, string> = {
  foundation: "Fundação",
  solid_profile: "Perfil robusto",
  consistent_content: "Conteúdo consistente",
  topical_authority: "Autoridade temática",
  top_voice_eligible: "Elegível para Top Voice",
};

const LEVEL_COLOR: Record<MaturityLevel, string> = {
  foundation: "bg-slate-100 text-slate-600",
  solid_profile: "bg-sky-100 text-sky-700",
  consistent_content: "bg-emerald-100 text-emerald-700",
  topical_authority: "bg-amber-100 text-amber-700",
  top_voice_eligible: "bg-violet-100 text-violet-700",
};

const CRITERION_LABEL: Record<MaturityCriterionKey, string> = {
  workspace_configured: "Conta criada",
  voice_configured: "Voz e público definidos",
  audit_completeness_70: "Auditoria ≥ 70",
  cadence_met_6_weeks: "Cadência nas últimas 6 semanas",
  hook_diversity_3_of_4: "3 tipos de abertura diferentes",
  format_diversity_2_types: "2 formatos de conteúdo",
  stories_used_recently: "História usada recentemente",
  high_priority_contact_active: "Contacto prioritário ativo",
  audit_reaudit_85_90d: "Reauditoria ≥ 85",
  self_nomination_submitted: "Auto-nomeação submetida",
};

export default function ProgressPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [result, setResult] = useState<MaturityResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [ssi, setSsi] = useState("");
  const [ssiError, setSsiError] = useState<string | null>(null);
  const [nomination, setNomination] = useState(false);
  const [linkedInConnected, setLinkedInConnected] = useState<boolean | null>(null);
  const [coaching, setCoaching] = useState<{ recommendations: MaturityRecommendation[]; source: "ai" | "deterministic" } | null>(null);
  const [coachingLoading, setCoachingLoading] = useState(false);
  const [snapshots, setSnapshots] = useState<MaturitySnapshot[]>([]);

  const handleCoaching = async () => {
    if (!ws || !result) return;
    setCoachingLoading(true);
    try {
      const out = await coachMaturityWithAI(appState.store, ws, result, undefined, appState.user?.accessToken);
      setCoaching(out);
    } finally {
      setCoachingLoading(false);
    }
  };

  const recalc = async (ssiValue: number | null, nominationValue: boolean) => {    if (!ws) return;
    setLoading(true);
    try {
      const r = await appState.store.computeMaturity(ws.id, {
        selfReportedSSI: ssiValue,
        selfNominationSubmitted: nominationValue,
      });
      setResult(r);
      const snaps = await appState.store.listMaturitySnapshots(ws.id);
      setSnapshots(snaps);
    } finally {
      setLoading(false);
    }
  };

  // Primeiro cálculo ao entrar / quando muda a workspace.
  useEffect(() => {
    if (!ws) return;
    void recalc(null, false);
    setNomination(false);
    setSsi("");
    void appState.store.getLinkedInConnection(ws.id).then((c) => {
      setLinkedInConnected(c !== null && c.status === "connected");
    });
    void appState.store.listMaturitySnapshots(ws.id).then(setSnapshots);
  }, [ws?.id]);

  const recommendations = useMemo(
    () => (result ? deriveRecommendations(result) : []),
    [result],
  );

  if (!ws) return <LoadingState message="Sem conta ativa." />;

  const levelIndex = result ? LEVEL_ORDER.indexOf(result.level) : 0;
  const pct = result ? Math.round((levelIndex / (LEVEL_ORDER.length - 1)) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Progresso"
        subtitle="O teu roadmap até à autoridade temática — critérios exatos, sem promessas de badge."
      />

      {loading && !result && <LoadingState message="A calcular maturidade..." />}

      {result && (
        <>
          {/* Nível atual + barra */}
          <Card>
            <CardHeader>Nível atual</CardHeader>
            <div className="flex items-center gap-3">
              <StatusBadge
                status={result.level}
                label={LEVEL_LABEL[result.level]}
                colorMap={LEVEL_COLOR}
                aria-label={`Nível: ${LEVEL_LABEL[result.level]}`}
              />
              <span className="text-sm text-slate-400">
                {result.criteriaMet.length}/{result.checks.length} critérios cumpridos
              </span>
            </div>
            <div
              className="mt-3 h-2 w-full overflow-hidden rounded bg-slate-100"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progresso até ao nível máximo"
            >
              <div className="h-full bg-brand transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-slate-400">
              A elegibilidade para Top Voice segue os critérios públicos do LinkedIn; a decisão final não é do produto.
            </p>
          </Card>

          {/* KPIs contínuos (v0.3) — valores não-binários do cálculo atual. */}
          {result.metrics && (
            <Card>
              <CardHeader>Métricas contínuas</CardHeader>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Metric label="Auditoria (score)" value={result.metrics.auditScore === null ? "—" : `${result.metrics.auditScore}/100`} />
                <Metric label="Posts nas últimas 6 semanas" value={`${result.metrics.postsPublished6Weeks}/${result.metrics.postsExpected6Weeks}`} />
                <Metric label="Tipos de abertura" value={`${result.metrics.hookTypesCount}/4`} />
                <Metric label="Formatos usados" value={`${result.metrics.formatTypesCount}/3`} />
                <Metric label="Contactos prioritários ativos" value={String(result.metrics.highPriorityContactsActive)} />
                <Metric label="Melhor reauditoria (90d)" value={result.metrics.reauditScore === null ? "—" : `${result.metrics.reauditScore}/100`} />
              </dl>
            </Card>
          )}

          {/* Estado da ligação LinkedIn — informação à parte, não bloqueia níveis (v0.2 l.25). */}
          <Card>
            <CardHeader>Ligação LinkedIn</CardHeader>
            <p className="text-sm text-slate-700">
              {linkedInConnected === null
                ? "A verificar ligação..."
                : linkedInConnected
                  ? "Ligada. Publicação real disponível."
                  : "Não ligada — publicação em modo de demonstração."}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              A ligação é independente do nível de maturidade (não bloqueia nenhum critério).
            </p>
          </Card>

          {/* Evolução dos snapshots (v0.3) — timeline de níveis ao longo do tempo. */}
          {snapshots.length > 0 && (
            <Card>
              <CardHeader>Evolução ({snapshots.length} snapshots)</CardHeader>
              <ul className="space-y-2">
                {[...snapshots].reverse().map((s, i) => (
                  <li key={s.id} className="flex items-center gap-3 text-sm">
                    <span className="shrink-0 text-xs text-slate-400">
                      {new Date(s.computedAt).toLocaleDateString()}
                    </span>
                    <StatusBadge status={s.level} label={LEVEL_LABEL[s.level]} colorMap={LEVEL_COLOR} />
                    {s.selfReportedSSI !== null && (
                      <span className="text-xs text-slate-400">SSI: {s.selfReportedSSI}</span>
                    )}
                    {i < snapshots.length - 1 && <span className="text-xs text-slate-300">↓</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Checklist de critérios */}
          <Card>
            <CardHeader>Checklist de critérios</CardHeader>
            <ul className="divide-y">
              {result.checks.map((check) => (
                <li key={check.key} className="flex items-start gap-3 py-2 text-sm" role="status">
                  <span aria-hidden="true" className={`mt-0.5 ${check.passed ? "text-emerald-500" : "text-slate-300"}`}>
                    {check.passed ? "✓" : "○"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-800">
                      {CRITERION_LABEL[check.key] ?? check.key}
                    </div>
                    <div className="text-xs text-slate-400">{check.message}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {/* Recomendações acionáveis */}
          {recommendations.length > 0 && (
            <Card>
              <CardHeader>O que fazer a seguir</CardHeader>
              <ul className="space-y-2">
                {recommendations.map((rec) => (
                  <li key={rec.criterionKey} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-slate-700">{rec.action}</span>
                    {rec.ctaHref && <span className="shrink-0 text-xs text-slate-400">{rec.ctaHref}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Coaching por IA (v0.3) — personalizado quando há provedor real, determinístico em demo. */}
          <Card>
            <CardHeader>Coaching por IA</CardHeader>
            <p className="mb-3 text-sm text-slate-600">
              Recomendações priorizadas e personalizadas para o teu estado atual.
            </p>
            {coaching && coaching.recommendations.length > 0 && (
              <ul className="mb-3 space-y-2">
                {coaching.recommendations.map((rec) => (
                  <li key={rec.criterionKey} className="flex items-start gap-3 text-sm">
                    <span className="mt-0.5 shrink-0 font-mono text-xs text-slate-400">{rec.criterionKey}</span>
                    <span className="text-slate-700">{rec.action}</span>
                  </li>
                ))}
              </ul>
            )}
            {coaching && coaching.recommendations.length === 0 && (
              <p className="mb-3 text-sm text-emerald-600" role="status">
                Todos os critérios estão cumpridos — segue a estratégia atual.
              </p>
            )}
            <div className="flex items-center gap-3">
              <Button onClick={() => void handleCoaching()} disabled={coachingLoading || !result}>
                {coachingLoading ? "A gerar coaching..." : "Gerar recomendações por IA"}
              </Button>
              {coaching && (
                <span className="text-xs text-slate-400" role="status">
                  {coaching.source === "ai" ? "Recomendações por IA (provedor configurado)." : "Provedor não configurado — recomendações determinísticas."}
                </span>
              )}
            </div>
          </Card>

          {/* SSI autorreportado + auto-nomeação */}
          <Card>
            <CardHeader>Dados opcionais</CardHeader>
            <div className="space-y-3">
              <label className="block text-sm text-slate-700">
                SSI autorreportado (0–100) — cola o valor do teu próprio LinkedIn
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  inputMode="numeric"
                  value={ssi}
                  onChange={(e) => {
                    setSsi(e.target.value);
                    setSsiError(null);
                  }}
                  placeholder="—"
                  aria-label="SSI autorreportado"
                  aria-invalid={ssiError !== null}
                  className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                />
              </label>
              {ssiError && (
                <p className="text-xs text-red-600" role="alert">{ssiError}</p>
              )}
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={nomination}
                  onChange={(e) => setNomination(e.target.checked)}
                  aria-label="Formulário de auto-nomeação submetido"
                  className="rounded"
                />
                Formulário de auto-nomeação submetido
              </label>
              <Button
                onClick={() => {
                  if (ssi.trim() === "") {
                    void recalc(null, nomination);
                    return;
                  }
                  const parsed = parseSsi(ssi);
                  if (!parsed.ok) {
                    setSsiError(parsed.error);
                    return;
                  }
                  void recalc(parsed.value, nomination);
                }}
                className="mt-1"
              >
                Recalcular
              </Button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

/** Valor pontual de uma KPI contínua (rótulo + valor), usado em "Métricas contínuas". */
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-slate-50 p-2">
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-medium text-slate-800">{value}</dd>
    </div>
  );
}
