import { useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronRight, HelpCircle, RefreshCw, Sparkles, TrendingUp } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { Card, CardHeader, Button, StatusBadge, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import { Check, Circle } from "lucide-react";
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

// Rampa GHOST: estável → surface, sucesso → olive, alerta → ocre, destaque → gold.
const LEVEL_COLOR: Record<MaturityLevel, string> = {
  foundation: "bg-surface-variant text-on-surface-variant",
  solid_profile: "bg-outline-variant text-on-surface-variant",
  consistent_content: "bg-secondary text-secondary-foreground",
  topical_authority: "bg-[#3a2f0a] text-[#e4c56a]",
  top_voice_eligible: "bg-primary text-primary-foreground",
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
  const [nomination, setNomination] = useState(false);
  const [linkedInConnected, setLinkedInConnected] = useState<boolean | null>(null);
  const [coaching, setCoaching] = useState<{ recommendations: MaturityRecommendation[]; source: "ai" | "deterministic" } | null>(null);
  const [coachingLoading, setCoachingLoading] = useState(false);
  const [snapshots, setSnapshots] = useState<MaturitySnapshot[]>([]);

  const toast = useToast();
  const [recalcError, setRecalcError] = useState<string | null>(null);

  const handleCoaching = async () => {
    if (!ws || !result) return;
    setCoachingLoading(true);
    try {
      const out = await coachMaturityWithAI(appState.store, ws, result);
      setCoaching(out);
      toast.success("Recomendações estratégicas geradas!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao gerar recomendações.");
    } finally {
      setCoachingLoading(false);
    }
  };

  const recalc = async (ssiValue: number | null, nominationValue: boolean) => {
    if (!ws) return;
    setLoading(true);
    setRecalcError(null);
    try {
      const r = await appState.store.computeMaturity(ws.id, {
        selfReportedSSI: ssiValue,
        selfNominationSubmitted: nominationValue,
      });
      setResult(r);
      const snaps = await appState.store.listMaturitySnapshots(ws.id);
      setSnapshots(snaps);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao calcular maturidade.";
      setRecalcError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Primeiro cálculo ao entrar / quando muda a workspace.
  useEffect(() => {
    if (!ws) return;
    // SSI-01: pré-fill a partir das preferências guardadas (não começar vazio).
    void appState.store.getMaturityPrefs(ws.id).then((prefs) => {
      setSsi(prefs.selfReportedSSI === null ? "" : String(prefs.selfReportedSSI));
      setNomination(prefs.selfNominationSubmitted);
      void recalc(prefs.selfReportedSSI, prefs.selfNominationSubmitted);
    });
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

  // SSI-01: validação inteira (rejeita decimais) via parseSsi.
  const parsedSsi = parseSsi(ssi);
  const ssiError = ssi.trim() !== "" && !parsedSsi.ok ? parsedSsi.error : null;

  const levelIndex = result ? LEVEL_ORDER.indexOf(result.level) : 0;
  const pct = result ? Math.round((levelIndex / (LEVEL_ORDER.length - 1)) * 100) : 0;

  const linkedInStatus =
    linkedInConnected === null
      ? "text-on-surface-variant"
      : linkedInConnected
        ? "text-secondary" // sucesso — ligada
        : "text-[#e4c56a]"; // alerta — não ligada

  return (
    <div className="space-y-6">
      <PageHeader
        title="Progresso"
        subtitle="O teu roadmap até à autoridade temática — critérios exatos, sem promessas de badge."
      />

      {recalcError && (
        <div
          role="alert"
          className="flex items-center justify-between border border-[#b45309] bg-[#3a2f0a] px-4 py-3 text-sm text-[#e4c56a]"
        >
          <div className="flex items-center gap-2">
            <Icon icon={AlertCircle} size={16} />
            <span>{recalcError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => void recalc(null, false)}>
            <Icon icon={RefreshCw} size={12} className="mr-1" /> Tentar novamente
          </Button>
        </div>
      )}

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
              <span className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                {result.criteriaMet.length}/{result.checks.length} critérios cumpridos
              </span>
            </div>
            <div
              className="mt-3 h-2 w-full overflow-hidden bg-surface"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progresso até ao nível máximo"
            >
              <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-on-surface-variant">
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
            <p className={`text-sm ${linkedInStatus}`}>
              {linkedInConnected === null
                ? "A verificar ligação..."
                : linkedInConnected
                  ? "Ligada. Publicação real disponível."
                  : "Não ligada — publicação em modo de demonstração."}
            </p>
            <p className="mt-1 text-xs text-on-surface-variant">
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
                    <span className="shrink-0 font-mono text-xs text-on-surface-variant">
                      {new Date(s.computedAt).toLocaleDateString()}
                    </span>
                    <StatusBadge status={s.level} label={LEVEL_LABEL[s.level]} colorMap={LEVEL_COLOR} />
                    {s.selfReportedSSI !== null && (
                      <span className="font-mono text-xs text-on-surface-variant">SSI: {s.selfReportedSSI}</span>
                    )}
                    {i < snapshots.length - 1 && <span className="text-xs text-on-surface-variant">↓</span>}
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
                  <span aria-hidden="true" className={`mt-0.5 ${check.passed ? "text-primary" : "text-on-surface-variant"}`}>
                    <Icon icon={check.passed ? Check : Circle} size={14} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-on-surface">
                      {CRITERION_LABEL[check.key] ?? check.key}
                    </div>
                    <div className="text-xs text-on-surface-variant">{check.message}</div>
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
                    <span className="text-on-surface">{rec.action}</span>
                    {rec.ctaHref && <span className="shrink-0 font-mono text-xs text-on-surface-variant">{rec.ctaHref}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Coaching por IA (v0.3) — personalizado quando há provedor real, determinístico em demo. */}
          <Card>
            <CardHeader>Coaching por IA</CardHeader>
            <p className="mb-3 text-sm text-on-surface-variant">
              Recomendações priorizadas e personalizadas para o teu estado atual.
            </p>
            {coaching && coaching.recommendations.length > 0 && (
              <ul className="mb-3 space-y-2">
                {coaching.recommendations.map((rec) => (
                  <li key={rec.criterionKey} className="flex items-start gap-3 text-sm">
                    <span className="mt-0.5 shrink-0 font-mono text-xs text-on-surface-variant">{rec.criterionKey}</span>
                    <span className="text-on-surface">{rec.action}</span>
                  </li>
                ))}
              </ul>
            )}
            {coaching && coaching.recommendations.length === 0 && (
              <p className="mb-3 text-sm text-secondary" role="status">
                Todos os critérios estão cumpridos — segue a estratégia atual.
              </p>
            )}
            <div className="flex items-center gap-3">
              <Button onClick={() => void handleCoaching()} disabled={coachingLoading || !result}>
                {coachingLoading ? "A gerar coaching..." : "Gerar recomendações por IA"}
              </Button>
              {coaching && (
                <span className="font-mono text-xs text-on-surface-variant" role="status">
                  {coaching.source === "ai" ? "Recomendações por IA (provedor configurado)." : "Provedor não configurado — recomendações determinísticas."}
                </span>
              )}
            </div>
          </Card>

          {/* SSI autorreportado + auto-nomeação */}
          <Card>
            <CardHeader>Dados opcionais</CardHeader>
            <div className="space-y-3">
              <label className="block text-sm text-on-surface">
                <span className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  SSI autorreportado (0–100) — cola o valor do teu próprio LinkedIn
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={ssi}
                  onChange={(e) => setSsi(e.target.value)}
                  placeholder="—"
                  aria-label="SSI autorreportado"
                  className="mt-1 w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface"
                />
                {ssiError && <span className="mt-1 block text-xs text-[#e4c56a]">{ssiError}</span>}
              </label>
              <label className="flex items-center gap-2 text-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={nomination}
                  onChange={(e) => setNomination(e.target.checked)}
                  aria-label="Formulário de auto-nomeação submetido"
                  className="accent-primary"
                />
                Formulário de auto-nomeação submetido
              </label>
              <Button
                onClick={() => {
                  if (ssi.trim() === "") void recalc(null, nomination);
                  else if (parsedSsi.ok) void recalc(parsedSsi.value, nomination);
                }}
                disabled={ssiError !== null}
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
    <div className="bg-surface p-2">
      <dt className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm text-on-surface">{value}</dd>
    </div>
  );
}
