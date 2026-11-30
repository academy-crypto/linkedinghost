import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  Circle,
  Lock,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useToast } from "./components/ToastProvider";
import { EmptyState, LoadingState } from "./components/ui";
import Icon from "./components/Icon";
import type {
  MaturityLevel,
  MaturityCriterionKey,
  MaturityRecommendation,
  MaturityResult,
  MaturitySnapshot,
} from "@ghost/domain";
import { deriveRecommendations, LEVEL_ORDER } from "@ghost/domain";
import { coachMaturityWithAI } from "./lib/maturityCoach";
import { parseSsi } from "./lib/ssi";

/**
 * Ecrã "Progresso & Maturidade Editorial" — Escala Ghost (roadmap de autoridade executiva).
 * Mostra o nível atual, a jornada de 5 níveis, análise dimensional, checklist de critérios,
 * coach de maturidade com IA e histórico de snapshots.
 *
 * Princípios de Conformidade:
 * - NUNCA promete o badge de Top Voice (spec v0.2, DoD): só elegibilidade.
 * - O estado da ligação LinkedIn aparece como informação à parte (v0.2 l.25) e nunca bloqueia níveis.
 * - Validação estrita do SSI autorreportado (inteiro 0–100, sem decimais).
 */

const LEVEL_CONFIG: Record<
  MaturityLevel,
  {
    code: string;
    title: string;
    description: string;
    badgeStyle: string;
  }
> = {
  foundation: {
    code: "M1",
    title: "Fundação do Perfil",
    description: "Configuração base, tom de voz e diretrizes essenciais.",
    badgeStyle: "bg-surface-container-low text-on-surface-variant border-outline-variant",
  },
  solid_profile: {
    code: "M2",
    title: "Consistência Editorial",
    description: "Cadência regular, diversidade de formatos e presença contínua.",
    badgeStyle: "bg-secondary/10 text-secondary border-secondary/25",
  },
  consistent_content: {
    code: "M3",
    title: "Autoridade Reconhecida",
    description: "Rascunhos aprovados no gate editorial, densidade de narrativas e interação qualificada.",
    badgeStyle: "bg-primary/10 text-primary border-primary/25",
  },
  topical_authority: {
    code: "M4",
    title: "Alavanca & Inbound",
    description: "Geração orgânica contínua de conversas estratégicas e oportunidades.",
    badgeStyle: "bg-warning/10 text-warning border-warning/25",
  },
  top_voice_eligible: {
    code: "M5",
    title: "Elegível para Top Voice",
    description: "Elegibilidade máxima de autoridade temática nos termos do LinkedIn.",
    badgeStyle: "bg-success/10 text-success font-semibold border-success/25",
  },
};

const CRITERION_LABEL: Record<MaturityCriterionKey, string> = {
  workspace_configured: "Conta e perfil configurados",
  voice_configured: "Voz e público-alvo definidos",
  audit_completeness_70: "Auditoria de perfil ≥ 70",
  cadence_met_6_weeks: "Cadência consistente nas últimas 6 semanas",
  hook_diversity_3_of_4: "Diversidade de aberturas (3 de 4 tipos)",
  format_diversity_2_types: "Formatos diversificados (2+ formatos)",
  stories_used_recently: "História autêntica usada recentemente",
  high_priority_contact_active: "Contacto prioritário ativo na rede",
  audit_reaudit_85_90d: "Reauditoria de perfil ≥ 85 (90 dias)",
  self_nomination_submitted: "Formulário de auto-nomeação submetido",
};

export default function ProgressPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const userAccessToken = useAppStore((s) => s.user?.accessToken);
  const setPage = useAppStore((s) => s.setPage);
  const [result, setResult] = useState<MaturityResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [ssi, setSsi] = useState("");
  const [nomination, setNomination] = useState(false);
  /**
   * Fase 0.5 (honestidade da copy): guardar só um booleano não distinguia
   * "ligado" de "ligado mas com token caducado". O rótulo dizia "Publicação
   * direta ativa via API" mesmo quando `linkedin-publish` recusaria publicar
   * (`linkedin-publish/index.ts` marca `expired` e exige reconexão).
   * Guardamos o estado do token para o rótulo poder ser verdadeiro.
   */
  const [linkedIn, setLinkedIn] = useState<{
    connected: boolean;
    tokenValid: boolean;
  } | null>(null);
  const [coaching, setCoaching] = useState<{
    recommendations: MaturityRecommendation[];
    source: "ai" | "deterministic";
  } | null>(null);
  const [coachingLoading, setCoachingLoading] = useState(false);
  const [snapshots, setSnapshots] = useState<MaturitySnapshot[]>([]);

  const toast = useToast();
  const [recalcError, setRecalcError] = useState<string | null>(null);

  const handleCoaching = async () => {
    if (!ws || !result) return;
    setCoachingLoading(true);
    try {
      const out = await coachMaturityWithAI(
        store,
        ws,
        result,
        undefined,
        userAccessToken,
      );
      setCoaching(out);
      if (out.source === "ai") {
        toast.success("Recomendações estratégicas geradas com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? "Recomendações geradas com o motor de reserva, sem IA."
            : "Recomendações geradas com o motor determinístico local.",
        );
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível gerar recomendações agora. Tenta outra vez."));
    } finally {
      setCoachingLoading(false);
    }
  };

  const recalc = async (ssiValue: number | null, nominationValue: boolean) => {
    if (!ws) return;
    setLoading(true);
    setRecalcError(null);
    try {
      const r = await store.computeMaturity(ws.id, {
        selfReportedSSI: ssiValue,
        selfNominationSubmitted: nominationValue,
      });
      setResult(r);
      const snaps = await store.listMaturitySnapshots(ws.id);
      setSnapshots(snaps);
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível calcular a tua maturidade agora. Tenta outra vez.");
      setRecalcError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Primeiro cálculo ao entrar / quando muda a workspace
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoading(true);
    setRecalcError(null);

    void store
      .getMaturityPrefs(ws.id)
      .then(async (prefs) => {
        if (cancelled) return;
        setSsi(prefs.selfReportedSSI === null ? "" : String(prefs.selfReportedSSI));
        setNomination(prefs.selfNominationSubmitted);
        try {
          const r = await store.computeMaturity(ws.id, {
            selfReportedSSI: prefs.selfReportedSSI,
            selfNominationSubmitted: prefs.selfNominationSubmitted,
          });
          if (cancelled) return;
          setResult(r);
          const snaps = await store.listMaturitySnapshots(ws.id);
          if (cancelled) return;
          setSnapshots(snaps);
        } catch (e) {
          if (cancelled) return;
          const msg = mensagemDeErro(e, "Não foi possível calcular a tua maturidade agora. Tenta outra vez.");
          setRecalcError(msg);
          toast.error(msg);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    void store.getLinkedInConnection(ws.id).then((c) => {
      if (cancelled) return;
      const connected = c !== null && c.status === "connected";
      // Margem de 5 minutos, igual à que `linkedin-publish` usa para decidir
      // renovar (`linkedin-publish/index.ts:92`): abaixo disso o token está
      // efetivamente em risco de falhar.
      const expiresMs = c?.expiresAt ? new Date(c.expiresAt).getTime() : null;
      const tokenValid = connected && (expiresMs === null || Date.now() < expiresMs - 5 * 60_000);
      setLinkedIn({ connected, tokenValid });
    });

    void store.listMaturitySnapshots(ws.id).then((snaps) => {
      if (!cancelled) setSnapshots(snaps);
    });

    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  const recommendations = useMemo(
    () => (result ? deriveRecommendations(result) : []),
    [result]
  );

  // Deriva os 4 marcos diretamente de result.checks (sem estado hardcoded)
  const checksByKey = useMemo(() => {
    const map = new Map<MaturityCriterionKey, boolean>();
    if (result) {
      for (const c of result.checks) {
        map.set(c.key, c.passed);
      }
    }
    return map;
  }, [result]);

  const milestones = useMemo(
    () => [
      {
        id: "profile-configured",
        title: "Perfil Configurado",
        description: "Conta, tom de voz e público-alvo definidos",
        category: "Etapa Base",
        icon: Award,
        unlocked:
          Boolean(checksByKey.get("workspace_configured")) &&
          Boolean(checksByKey.get("voice_configured")),
      },
      {
        id: "cadence-consistent",
        title: "Cadência Consistente",
        description: "Ritmo regular nas últimas 6 semanas",
        category: "Cadência",
        icon: Calendar,
        unlocked: Boolean(checksByKey.get("cadence_met_6_weeks")),
      },
      {
        id: "priority-contacts",
        title: "Contactos Prioritários",
        description: "Interação ativa com contacto prioritário",
        category: "Rede & CRM",
        icon: Users,
        unlocked: Boolean(checksByKey.get("high_priority_contact_active")),
      },
      {
        id: "story-bank",
        title: "Banco de Histórias",
        description: "História autêntica integrada nos últimos 90 dias",
        category: "Editorial",
        icon: BookOpen,
        unlocked: Boolean(checksByKey.get("stories_used_recently")),
      },
    ],
    [checksByKey],
  );
  const unlockedMilestonesCount = milestones.filter((m) => m.unlocked).length;

  if (!ws) return <EmptyState message="Escolhe uma conta para veres o teu progresso." />;

  // SSI-01: validação inteira (rejeita decimais) via parseSsi
  const parsedSsi = parseSsi(ssi);
  const ssiError = ssi.trim() !== "" && !parsedSsi.ok ? parsedSsi.error : null;

  const levelIndex = result ? LEVEL_ORDER.indexOf(result.level) : 0;
  const journeyPct = result ? Math.round((levelIndex / (LEVEL_ORDER.length - 1)) * 100) : 0;
  const currentConfig = result ? LEVEL_CONFIG[result.level] : LEVEL_CONFIG.foundation;

  // Cálculo ponderado do Score de Maturidade (0-100)
  const criteriaRatio = result && result.checks.length > 0
    ? result.criteriaMet.length / result.checks.length
    : 0;
  const calculatedScore = Math.min(100, Math.max(0, Math.round(
    (levelIndex * 18) + (criteriaRatio * 28)
  )));

  // Gauge circular: Circunferência de raio 50 = 2 * PI * 50 = ~314.159
  const circumference = 314.159;
  const strokeDashoffset = circumference - (circumference * calculatedScore) / 100;

  // Próximo nível da jornada
  const nextLevel = levelIndex < LEVEL_ORDER.length - 1 ? LEVEL_ORDER[levelIndex + 1] : null;
  const nextLevelConfig = nextLevel ? LEVEL_CONFIG[nextLevel] : null;

  // Navegação suave por CTA de recomendação
  const handleCtaClick = (ctaHref?: string) => {
    if (!ctaHref) return;
    if (ctaHref.includes("concierge")) setPage("concierge");
    else if (ctaHref.includes("architect")) setPage("architect");
    // CRM-02: CTAs de contactos iam parar à página de leads; agora cada CTA
    // leva à sua página (a rota "contacts" já existia no App.tsx).
    else if (ctaHref.includes("contacts")) setPage("contacts");
    else if (ctaHref.includes("leads")) setPage("leads");
    else if (ctaHref.includes("stories")) setPage("stories");
    else if (ctaHref.includes("calendar")) setPage("calendar");
    else if (ctaHref.includes("settings")) setPage("settings");
    else if (ctaHref.includes("analytics")) setPage("analytics");
  };

  return (
    <div className="space-y-8 pb-12">
      {/* HEADER SECTION */}
      <section className="border-b border-outline-variant pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-serif font-medium text-on-surface tracking-tight">
            Progresso &amp; Maturidade Editorial
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant max-w-2xl leading-relaxed font-sans">
            Índice de autoridade executiva e evolução contínua da voz no LinkedIn — critérios exatos e mensuráveis, sem falsas promessas de badges.
          </p>
        </div>

        {/* Right side Level Badge & Telemetria */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-md bg-surface-container border border-outline-variant">
            <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
            <span className="font-serif font-medium text-sm text-on-surface">
              Nível {currentConfig.code} — {currentConfig.title}
            </span>
            <span className="text-xs font-mono uppercase bg-surface-container-low text-on-surface-variant border border-outline-variant px-2 py-0.5 rounded font-semibold tabular-nums">
              Score {calculatedScore}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-on-surface-variant font-mono">
            <span className={`w-1.5 h-1.5 rounded-full ${linkedIn?.tokenValid ? "bg-success" : "bg-warning"}`} />
            <span>
              {linkedIn?.tokenValid
                ? "LinkedIn ligado e a sincronizar"
                : linkedIn?.connected
                  ? "LinkedIn ligado · autorização caducada"
                  : "Sem LinkedIn ligado — estás a ver dados de demonstração"}
            </span>
          </div>
        </div>
      </section>

      {/* Recalc Error Alert */}
      {recalcError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 border border-error/25 bg-error/10 p-4 rounded-lg text-sm text-error"
        >
          <div className="flex items-center gap-3">
            <Icon icon={AlertCircle} size={18} className="text-error shrink-0" />
            <span>{recalcError}</span>
          </div>
          <button
            onClick={() => void recalc(null, false)}
            className="px-3 py-1.5 rounded-md border border-error/25 bg-surface-container text-xs font-mono text-error hover:bg-error/10 transition-colors flex items-center gap-1.5 shrink-0"
          >
            <Icon icon={RefreshCw} size={12} /> Tentar novamente
          </button>
        </div>
      )}

      {loading && !result && <LoadingState message="A calcular maturidade executiva..." />}

      {result && (
        <>
          {/* MATURITY COMPASS (BENTO ROW) */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5" data-purpose="maturity-compass-grid">
            {/* Card 1: Score Gauge Radial (4 Cols) */}
            <div className="lg:col-span-4 bg-surface-container border border-outline-variant rounded-lg p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-serif text-lg text-on-surface font-medium">Índice Geral de Maturidade</h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">Índice algorítmico Ghost Profile (não oficial)</p>
                </div>
                <span className="text-xs font-mono uppercase text-on-surface-variant border border-outline-variant px-2 py-0.5 rounded bg-surface-container-low shrink-0">
                  Algorítmico
                </span>
              </div>

              {/* Circular Radial Gauge */}
              <div className="my-6 flex items-center justify-center">
                <div className="relative w-44 h-44 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                    {/* Background track */}
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="transparent"
                      stroke="currentColor"
                      className="text-outline-variant"
                      strokeWidth="9"
                    />
                    {/* Progress ring */}
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="transparent"
                      stroke="currentColor"
                      strokeWidth="9"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                      className="text-primary transition-all duration-500 ease-out"
                    />
                  </svg>

                  {/* Inside Gauge Content */}
                  <div className="absolute flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-3xl font-semibold tracking-tight text-on-surface tabular-nums">
                      {calculatedScore}
                      <span className="text-base text-on-surface-variant font-normal">/100</span>
                    </span>
                    <span className="text-xs font-sans font-medium text-primary mt-0.5">
                      {calculatedScore >= 80 ? "Autoridade Alta" : calculatedScore >= 50 ? "Maturidade Média" : "Fundação Inicial"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Metric Details */}
              <div className="pt-4 border-t border-outline-variant flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-success font-mono bg-success/10 border border-success/25 px-2 py-1 rounded tabular-nums shrink-0">
                  <Icon icon={TrendingUp} size={14} />
                  <span>
                    {result.criteriaMet.length}/{result.checks.length} critérios
                  </span>
                </div>
                <span className="text-on-surface-variant text-xs truncate">
                  {nextLevelConfig ? `Próximo: ${nextLevelConfig.code} (${nextLevelConfig.title})` : "Nível Máximo Atingido"}
                </span>
              </div>
            </div>

            {/* Card 2: 5-Level Journey (5 Cols) */}
            <div className="lg:col-span-5 bg-surface-container border border-outline-variant rounded-lg p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <h2 className="font-serif text-lg text-on-surface font-medium">Jornada de 5 Níveis</h2>
                  <span className="text-xs font-mono text-primary font-medium tabular-nums">Progresso: {journeyPct}%</span>
                </div>
                <p className="text-xs text-on-surface-variant">Critérios operacionais para progressão contínua</p>
              </div>

              {/* Visual Track */}
              <div className="my-4 space-y-2">
                {LEVEL_ORDER.map((lvl, idx) => {
                  const cfg = LEVEL_CONFIG[lvl];
                  const isPassed = idx < levelIndex;
                  const isCurrent = idx === levelIndex;

                  if (isCurrent) {
                    return (
                      <div
                        key={lvl}
                        className="flex items-center gap-3 p-2.5 rounded-md bg-primary/10 border border-primary/30"
                      >
                        <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-semibold text-xs shrink-0 tabular-nums">
                          {idx + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-on-surface truncate">
                              {cfg.code}: {cfg.title}
                            </span>
                            <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-primary/15 text-primary font-semibold uppercase shrink-0">
                              Em Vigor
                            </span>
                          </div>
                          <span className="text-xs text-on-surface-variant block truncate">{cfg.description}</span>
                        </div>
                      </div>
                    );
                  }

                  if (isPassed) {
                    return (
                      <div
                        key={lvl}
                        className="flex items-center gap-3 p-2 rounded-md bg-surface-container-low"
                      >
                        <div className="w-7 h-7 rounded-full bg-success/10 border border-success/25 text-success flex items-center justify-center shrink-0">
                          <Icon icon={Check} size={14} className="stroke-[2.5]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-on-surface truncate">
                              {cfg.code}: {cfg.title}
                            </span>
                            <span className="text-xs font-mono text-success shrink-0">Concluído</span>
                          </div>
                          <span className="text-xs text-on-surface-variant block truncate">{cfg.description}</span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={lvl}
                      className="flex items-center gap-3 p-2 rounded-md bg-surface-container-low/60"
                    >
                      <div className="w-7 h-7 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant flex items-center justify-center text-xs font-mono shrink-0 tabular-nums">
                        {idx + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-on-surface truncate">
                            {cfg.code}: {cfg.title}
                          </span>
                          <span className="text-xs font-mono text-on-surface-variant shrink-0">Bloqueado</span>
                        </div>
                        <span className="text-xs text-on-surface-variant block truncate">{cfg.description}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Progress Bar Acessível */}
              <div
                className="h-1.5 w-full overflow-hidden bg-surface-container-high rounded-full"
                role="progressbar"
                aria-valuenow={journeyPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progresso até ao nível máximo"
              >
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${journeyPct}%` }}
                />
              </div>

              <div className="pt-2 text-xs text-on-surface-variant flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-warning shrink-0" />
                <span>Elegibilidade Top Voice depende exclusivamente de critérios públicos do LinkedIn.</span>
              </div>
            </div>

            {/* Card 3: Weekly Consistency Gauge (3 Cols) */}
            <div className="lg:col-span-3 bg-surface-container border border-outline-variant rounded-lg p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-lg text-on-surface font-medium">Cadência Semanal</h2>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      checksByKey.get("cadence_met_6_weeks") ? "bg-success" : "bg-outline-variant"
                    }`}
                  />
                </div>
                <p className="text-xs text-on-surface-variant mt-1">Conformidade nas últimas 6 semanas</p>
              </div>

              <div className="my-6 text-center">
                <div className="font-mono text-4xl font-semibold tracking-tight text-on-surface tabular-nums">
                  {result.metrics?.postsPublished6Weeks ?? 0}
                  <span className="text-xl text-on-surface-variant font-normal">/{result.metrics?.postsExpected6Weeks ?? 6}</span>
                </div>
                <p
                  className={`text-xs font-medium mt-1 ${
                    result.metrics && result.metrics.postsPublished6Weeks >= result.metrics.postsExpected6Weeks
                      ? "text-success"
                      : "text-on-surface-variant"
                  }`}
                >
                  {result.metrics && result.metrics.postsPublished6Weeks >= result.metrics.postsExpected6Weeks
                    ? "100% de Cumprimento"
                    : "Em Progressão Ativa"}
                </p>

                {/* 4-week visual block */}
                <div className="grid grid-cols-4 gap-2 mt-4">
                  <div className="h-10 rounded bg-surface-container-low border border-outline-variant flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-xs text-on-surface-variant font-medium">W-3</span>
                  </div>
                  <div className="h-10 rounded bg-surface-container-low border border-outline-variant flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-xs text-on-surface-variant font-medium">W-2</span>
                  </div>
                  <div className="h-10 rounded bg-surface-container-low border border-outline-variant flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-xs text-on-surface-variant font-medium">W-1</span>
                  </div>
                  <div className="h-10 rounded bg-primary flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-xs text-primary-foreground font-semibold">ATUAL</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-outline-variant text-xs text-on-surface-variant">
                Meta recomendada: <strong className="text-on-surface font-semibold">2 a 3 ensaios</strong> por semana sem ruído algorítmico.
              </div>
            </div>
          </section>

          {/* ANÁLISE DIMENSIONAL DE AUTORIDADE (5 PILARES) */}
          <section className="bg-surface-container border border-outline-variant rounded-lg p-6 lg:p-7">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-6 border-b border-outline-variant pb-4">
              <div>
                <h2 className="text-xl font-serif font-medium text-on-surface">Análise Dimensional de Autoridade (5 Pilares)</h2>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  Diagnóstico analítico ponderado por impacto reputacional no ecossistema executivo.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-on-surface-variant">Critérios do Gate Editorial</span>
                <span className="px-2 py-0.5 text-xs font-mono uppercase bg-success/10 text-success border border-success/25 rounded">
                  Auditoria Ativa
                </span>
              </div>
            </div>

            <div className="space-y-6">
              {/* Pilar 1: Cadência Editorial */}
              {(() => {
                const published = result.metrics?.postsPublished6Weeks ?? 0;
                const expected = Math.max(1, result.metrics?.postsExpected6Weeks ?? 6);
                const score = Math.min(100, Math.round((published / expected) * 100));
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-on-surface">1. Cadência Editorial &amp; Frequência Saudável</span>
                        <span
                          className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                            score >= 80
                              ? "text-success bg-success/10"
                              : score >= 50
                                ? "text-warning bg-warning/10"
                                : "text-on-surface-variant bg-surface-container-low"
                          }`}
                        >
                          {score >= 80 ? "Excelente" : score >= 50 ? "Regular" : "Atenção"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {score} <span className="text-on-surface-variant font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-on-surface-variant">
                      <span>Ritmo estável sem picos de saturação</span>
                      <span className="font-mono tabular-nums">{published} posts publicados nas últimas 6 semanas</span>
                    </div>
                  </div>
                );
              })()}

              {/* Pilar 2: Qualidade Editorial & Auditoria de Voz */}
              {(() => {
                const auditScore = result.metrics?.reauditScore ?? result.metrics?.auditScore ?? 0;
                const hasAudit = auditScore > 0;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-on-surface">2. Qualidade Editorial &amp; Auditoria de Voz</span>
                        <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${hasAudit ? "text-warning bg-warning/10" : "text-on-surface-variant bg-surface-container-low"}`}>
                          {hasAudit ? "Auditado" : "Sem Auditoria"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {auditScore} <span className="text-on-surface-variant font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full rounded-full transition-all"
                        style={{ width: `${auditScore}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-on-surface-variant">
                      <span>{hasAudit ? "Auditoria de voz e qualidade textual aprovada" : "Aguardando auditoria de voz no The Architect"}</span>
                      <span className="font-mono tabular-nums">{hasAudit ? `Score de auditoria: ${auditScore}/100` : "Sem dados de auditoria"}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Pilar 3: Diversidade de Formatos & Aberturas */}
              {(() => {
                const hooks = result.metrics?.hookTypesCount ?? 0;
                const formats = result.metrics?.formatTypesCount ?? 0;
                const hasData = hooks > 0 || formats > 0;
                const score = hasData ? Math.round(((hooks / 4) * 50) + ((formats / 3) * 50)) : 0;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-on-surface">3. Variedade de Aberturas &amp; Formatos</span>
                        <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${hasData ? "text-success bg-success/10" : "text-on-surface-variant bg-surface-container-low"}`}>
                          {hasData ? "Dinâmico" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {score} <span className="text-on-surface-variant font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-on-surface-variant">
                      <span>{hooks > 0 ? `${hooks} de 4 ganchos testados` : "Sem ganchos registados"}</span>
                      <span>{formats > 0 ? `${formats} de 3 formatos editoriais ativos` : "Sem formatos registados"}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Pilar 4: Densidade de Histórias Próprias */}
              {(() => {
                const hasStory = Boolean(result.metrics?.hasStoriesUsedRecently ?? result.checks.find((c) => c.key === "stories_used_recently")?.passed);
                const score = hasStory ? 100 : 0;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-on-surface">4. Densidade de Histórias Próprias (Story Bank)</span>
                        <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${hasStory ? "text-success bg-success/10" : "text-on-surface-variant bg-surface-container-low"}`}>
                          {hasStory ? "Ativo" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {score} <span className="text-on-surface-variant font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-success h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-on-surface-variant">
                      <span>Histórias autênticas catalogadas e ativadas nos rascunhos</span>
                      <span>{hasStory ? "História recente integrada" : "Nenhuma história utilizada recentemente"}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Pilar 5: Conversão Social & Contactos Prioritários */}
              {(() => {
                const contactsActive = result.metrics?.highPriorityContactsActive ?? 0;
                const score = contactsActive > 0 ? Math.min(100, Math.round((contactsActive / 3) * 100)) : 0;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-on-surface">5. Conversão Social em DMs &amp; Contactos Prioritários</span>
                        <span className={`text-xs font-mono px-1.5 py-0.5 rounded ${contactsActive > 0 ? "text-primary bg-primary/10" : "text-on-surface-variant bg-surface-container-low"}`}>
                          {contactsActive > 0 ? "Em Expansão" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {score} <span className="text-on-surface-variant font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-on-surface-variant">
                      <span>Geração orgânica de conversas com decisores e C-Levels</span>
                      <span>{contactsActive > 0 ? `${contactsActive} contacto(s) prioritário(s) ativo(s)` : "Sem contactos prioritários registados"}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>

          {/* CHECKLIST DE CRITÉRIOS DA ESCALA GHOST */}
          <section className="bg-surface-container border border-outline-variant rounded-lg p-6">
            <div className="flex items-center justify-between gap-4 mb-4 border-b border-outline-variant pb-3">
              <div>
                <h2 className="text-lg font-serif font-medium text-on-surface">Checklist de Critérios da Escala Ghost</h2>
                <p className="text-xs text-on-surface-variant">
                  Requisitos determinísticos validados para cada patamar de maturidade.
                </p>
              </div>
              <span className="text-xs font-mono text-on-surface-variant tabular-nums shrink-0">
                {result.criteriaMet.length} de {result.checks.length} aprovados
              </span>
            </div>

            <ul className="divide-y divide-outline-variant">
              {result.checks.map((check) => (
                <li
                  key={check.key}
                  className="flex items-start gap-3.5 py-3 text-sm transition-colors hover:bg-surface-container-low/60 px-2 rounded"
                  role="status"
                >
                  <div
                    aria-hidden="true"
                    className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                      check.passed
                        ? "bg-success/10 text-success border border-success/25"
                        : "bg-surface-container-low text-on-surface-variant border border-outline-variant"
                    }`}
                  >
                    <Icon icon={check.passed ? Check : Circle} size={12} className={check.passed ? "stroke-[2.5]" : ""} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-medium ${check.passed ? "text-on-surface" : "text-on-surface-variant"}`}>
                        {CRITERION_LABEL[check.key] ?? check.key}
                      </span>
                      <span
                        className={`text-xs font-mono uppercase px-2 py-0.5 rounded shrink-0 ${
                          check.passed
                            ? "bg-success/10 text-success"
                            : "bg-surface-container-low text-on-surface-variant"
                        }`}
                      >
                        {check.passed ? "Cumprido" : "Pendente"}
                      </span>
                    </div>
                    <div className="text-xs text-on-surface-variant mt-0.5">{check.message}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* RECOMENDAÇÕES DO COACH DE MATURIDADE (COM SUPORTE A IA) */}
          <section className="space-y-4" data-purpose="ai-coaching-milestones">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-md bg-surface-container border border-outline-variant flex items-center justify-center text-primary shrink-0">
                  <Icon icon={Sparkles} size={16} />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-medium text-on-surface">Recomendações do Coach de Maturidade</h2>
                  <p className="text-xs text-on-surface-variant">
                    Ações priorizadas com maior impacto marginal no teu índice executivo.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => void handleCoaching()}
                  disabled={coachingLoading || !result}
                  className="px-3.5 py-2 bg-primary hover:bg-primary-active text-xs font-mono text-primary-foreground rounded-md transition-colors flex items-center gap-1.5 disabled:opacity-50 font-medium"
                  type="button"
                >
                  <Icon icon={Zap} size={13} />
                  <span>{coachingLoading ? "A gerar com IA..." : "Gerar Recomendações por IA"}</span>
                </button>
              </div>
            </div>

            {coaching && (
              <div className="text-xs font-mono text-on-surface-variant bg-surface-container border border-outline-variant px-3 py-1.5 rounded-md inline-flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                <span>
                  {coaching.source === "ai"
                    ? "Recomendações geradas com IA personalizada (provedor ativo)."
                    : "Provedor de IA em modo de contingência — recomendações determinísticas ativas."}
                </span>
              </div>
            )}

            {/* Recomendações Prioritárias Reais & Dinâmicas */}
            {(() => {
              const activeRecs = (coaching?.recommendations && coaching.recommendations.length > 0)
                ? coaching.recommendations
                : recommendations;

              const topThree = activeRecs.slice(0, 3);
              const remaining = activeRecs.slice(3);

              const getCtaText = (href?: string) => {
                if (!href) return "Executar Ação";
                if (href.includes("concierge")) return "Criar no Concierge";
                if (href.includes("architect")) return "Auditar no The Architect";
                if (href.includes("leads") || href.includes("contacts")) return "Gerir Leads & CRM";
                if (href.includes("stories")) return "Ver Story Bank";
                if (href.includes("calendar")) return "Ver Calendário";
                if (href.includes("settings")) return "Configurações";
                return "Aceder";
              };

              if (topThree.length === 0) {
                return (
                  <div className="p-6 rounded-lg bg-surface-container border border-outline-variant flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-success/10 text-success flex items-center justify-center shrink-0">
                        <Icon icon={Check} size={18} />
                      </div>
                      <div>
                        <h3 className="font-serif text-base text-on-surface font-medium">
                          Excelente progresso! Todos os critérios do patamar estão cumpridos.
                        </h3>
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          Continue com a sua cadência e mantenha as auditorias de voz atualizadas.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPage("concierge")}
                      className="px-3 py-1.5 rounded-md bg-surface-container-low hover:bg-surface-container-high text-xs font-mono text-on-surface border border-outline-variant transition-colors shrink-0"
                    >
                      Novo Rascunho
                    </button>
                  </div>
                );
              }

              const accentColors = [
                {
                  badge: "bg-primary/10 text-primary",
                  btn: "bg-primary hover:bg-primary-active text-primary-foreground border-transparent",
                },
                {
                  badge: "bg-secondary/10 text-secondary",
                  btn: "bg-surface-container-low hover:bg-surface-container-high text-on-surface border-outline-variant",
                },
                {
                  badge: "bg-warning/10 text-warning",
                  btn: "bg-surface-container-low hover:bg-surface-container-high text-on-surface border-outline-variant",
                },
              ];

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {topThree.map((rec, idx) => {
                      const color = accentColors[idx % accentColors.length]!;
                      const title = CRITERION_LABEL[rec.criterionKey] ?? rec.criterionKey;
                      return (
                        <div
                          key={rec.criterionKey}
                          className="bg-surface-container border border-outline-variant rounded-lg p-5 flex flex-col justify-between transition-colors"
                        >
                          <div>
                            <div className="flex items-center justify-between mb-3 gap-2">
                              <span className={`text-xs font-mono px-2 py-0.5 rounded ${color.badge} font-medium tabular-nums`}>
                                Prioridade 0{idx + 1}
                              </span>
                              <span className="text-xs font-mono text-on-surface-variant">Critério Pendente</span>
                            </div>
                            <h3 className="font-serif text-base text-on-surface font-medium">
                              {title}
                            </h3>
                            <p className="text-xs text-on-surface-variant mt-2 leading-relaxed">
                              {rec.action}
                            </p>
                          </div>
                          <div className="pt-4 mt-3 border-t border-outline-variant">
                            {rec.ctaHref ? (
                              <button
                                type="button"
                                onClick={() => handleCtaClick(rec.ctaHref)}
                                className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-md ${color.btn} border transition-colors`}
                              >
                                <span>{getCtaText(rec.ctaHref)}</span>
                                <Icon icon={ChevronRight} size={14} />
                              </button>
                            ) : (
                              <div className="text-xs font-mono text-on-surface-variant text-center py-1">
                                Ação interna sugerida
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Recomendações Adicionais */}
                  {remaining.length > 0 && (
                    <div className="mt-4 bg-surface-container border border-outline-variant rounded-lg p-4">
                      <h3 className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-2 font-semibold">
                        Ações Adicionais do Diagnóstico ({remaining.length})
                      </h3>
                      <ul className="divide-y divide-outline-variant">
                        {remaining.map((rec) => (
                          <li
                            key={rec.criterionKey}
                            className="flex items-center justify-between gap-3 text-xs py-2.5 px-1"
                          >
                            <div className="flex items-center gap-2">
                              <Icon icon={Target} size={14} className="text-primary shrink-0" />
                              <span className="text-on-surface">{rec.action}</span>
                            </div>
                            {rec.ctaHref && (
                              <button
                                type="button"
                                onClick={() => handleCtaClick(rec.ctaHref)}
                                className="font-mono text-xs text-primary hover:underline flex items-center gap-1 shrink-0"
                              >
                                <span>{getCtaText(rec.ctaHref)}</span>
                                <Icon icon={ChevronRight} size={12} />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* HISTÓRICO DE CONQUISTAS & MARCOS DESBLOQUEADOS */}
          <section className="bg-surface-container border border-outline-variant rounded-lg p-6" data-purpose="unlocked-milestones">
            <div className="flex items-center justify-between gap-4 mb-5">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    unlockedMilestonesCount > 0 ? "bg-success" : "bg-outline-variant"
                  }`}
                />
                <h2 className="font-serif text-base font-semibold text-on-surface">
                  Histórico de Conquistas &amp; Marcos Desbloqueados
                </h2>
              </div>
              <span className="text-xs font-mono text-on-surface-variant tabular-nums">
                {unlockedMilestonesCount} de {milestones.length} marcos · {result.criteriaMet.length}/{result.checks.length} critérios
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  data-testid={`milestone-${m.id}`}
                  data-unlocked={m.unlocked ? "true" : "false"}
                  className={`p-3.5 rounded-md flex items-start gap-3 ${
                    m.unlocked
                      ? "bg-surface-container-low"
                      : "bg-surface-container-low/50 opacity-80"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-md border flex items-center justify-center shrink-0 ${
                      m.unlocked
                        ? "bg-success/10 border-success/25 text-success"
                        : "bg-surface-container border-outline-variant text-on-surface-variant"
                    }`}
                  >
                    <Icon icon={m.unlocked ? m.icon : Lock} size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <h3
                        className={`text-xs font-semibold truncate ${
                          m.unlocked ? "text-on-surface" : "text-on-surface-variant"
                        }`}
                      >
                        {m.title}
                      </h3>
                    </div>
                    <p className="text-xs text-on-surface-variant mt-0.5">{m.description}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-on-surface-variant">{m.category}</span>
                      <span
                        className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                          m.unlocked
                            ? "bg-success/10 text-success"
                            : "bg-surface-container text-on-surface-variant"
                        }`}
                      >
                        {m.unlocked ? "Desbloqueado" : "Bloqueado"}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Evolução de Snapshots Gravados */}
            {snapshots.length > 0 && (
              <div className="mt-6 pt-5 border-t border-outline-variant">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
                    Evolução ({snapshots.length} medições)
                  </span>
                  <span className="text-xs font-mono text-on-surface-variant">Guardado na tua conta</span>
                </div>

                <div className="flex items-center gap-3 overflow-x-auto pb-2">
                  {[...snapshots].reverse().map((s, i) => (
                    <div
                      key={s.id}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-container-low border border-outline-variant shrink-0 text-xs"
                    >
                      <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                        {new Date(s.computedAt).toLocaleDateString("pt-PT")}
                      </span>
                      <span className="font-serif font-medium text-on-surface">
                        {LEVEL_CONFIG[s.level]?.code ?? s.level}
                      </span>
                      {s.selfReportedSSI !== null && (
                        <span className="font-mono text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded tabular-nums">
                          SSI: {s.selfReportedSSI}
                        </span>
                      )}
                      {i < snapshots.length - 1 && <span className="text-on-surface-variant">→</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* DADOS OPCIONAIS & AUTO-AVALIAÇÃO (SSI + AUTO-NOMEAÇÃO) */}
          <section className="bg-surface-container border border-outline-variant rounded-lg p-6" data-purpose="manual-sync-form">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-xs font-mono uppercase tracking-wider text-on-surface font-semibold">
                Dados Opcionais &amp; Auto-avaliação
              </h2>
              <span className="text-xs text-on-surface-variant">Atualizado manualmente conforme a tua conveniência</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-7">
                <label className="block text-xs text-on-surface-variant mb-1.5" htmlFor="ssi-score">
                  SSI do LinkedIn (Social Selling Index 0–100) — opcional, introduzido por ti:
                </label>
                <input
                  id="ssi-score"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={ssi}
                  onChange={(e) => setSsi(e.target.value)}
                  placeholder="Ex: 82"
                  aria-label="SSI autorreportado"
                  className="w-full bg-surface border border-outline-variant rounded-md px-3.5 py-2 text-sm font-mono text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
                {ssiError && <span className="mt-1 block text-xs text-error font-mono">{ssiError}</span>}
                <p className="mt-2 text-xs text-on-surface-variant leading-relaxed">
                  Nota: A página{" "}
                  <span className="font-mono text-on-surface">linkedin.com/sales/ssi</span>{" "}
                  continua a abrir, mas em contas sem Sales Navigator mostra um aviso de que o
                  acesso vai ser descontinuado e, no lugar do score, um estado vazio. Se ainda
                  conseguires ver o teu número, regista-o aqui. O índice de maturidade do Ghost
                  Profile é calculado a partir da tua atividade registada e é uma métrica
                  própria — não é o SSI do LinkedIn nem o substitui.
                </p>
              </div>

              <div className="md:col-span-5 flex flex-col justify-end gap-2.5">
                <label
                  htmlFor="self-nomination-checkbox"
                  className="flex items-center gap-2 text-xs text-on-surface cursor-pointer"
                >
                  <input
                    id="self-nomination-checkbox"
                    type="checkbox"
                    checked={nomination}
                    onChange={(e) => setNomination(e.target.checked)}
                    aria-label="Formulário de auto-nomeação submetido"
                    className="rounded border-outline-variant bg-surface text-primary focus:ring-primary"
                  />
                  <span>Formulário de auto-nomeação submetido no LinkedIn</span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    if (ssi.trim() === "") void recalc(null, nomination);
                    else if (parsedSsi.ok) void recalc(parsedSsi.value, nomination);
                  }}
                  disabled={ssiError !== null || loading}
                  className="w-full py-2.5 px-4 bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground font-semibold rounded-md text-xs transition-colors flex items-center justify-center gap-2"
                >
                  <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
                  <span>{loading ? "A recalcular..." : "Recalcular Maturidade"}</span>
                </button>
              </div>
            </div>
          </section>

          {/* ESTADO DA LIGAÇÃO LINKEDIN (INFORMATIVO) */}
          <section className="bg-surface-container-low border border-outline-variant rounded-lg p-4 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <span className={`w-2 h-2 rounded-full shrink-0 ${linkedIn?.tokenValid ? "bg-success" : "bg-warning"}`} />
              <div>
                <span className="font-medium text-on-surface">
                  {linkedIn === null
                    ? "A verificar ligação LinkedIn..."
                    : !linkedIn.connected
                      ? "LinkedIn Não Conectado — Operando em modo rascunho e demonstração."
                      : linkedIn.tokenValid
                        ? "LinkedIn conectado — publicação direta disponível (API oficial, com a tua confirmação)."
                        : "LinkedIn conectado mas token caducado — publicar vai falhar até reconectares."}
                </span>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  A ligação é independente da maturidade e não bloqueia nenhum critério da Escala Ghost.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPage("settings")}
              className="font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors flex items-center gap-1 shrink-0"
            >
              <span>Gerir Ligações</span>
              <Icon icon={ChevronRight} size={12} />
            </button>
          </section>
        </>
      )}
    </div>
  );
}
