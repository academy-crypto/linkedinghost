import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Compass,
  ExternalLink,
  Flame,
  HelpCircle,
  Layers,
  Lock,
  RefreshCw,
  Share2,
  ShieldCheck,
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
    badgeStyle: "bg-[#252320] text-[#a09d96] border-[#34322e]",
  },
  solid_profile: {
    code: "M2",
    title: "Consistência Editorial",
    description: "Cadência regular, diversidade de formatos e presença contínua.",
    badgeStyle: "bg-[#77d7ca]/15 text-[#77d7ca] border-[#77d7ca]/30",
  },
  consistent_content: {
    code: "M3",
    title: "Autoridade Reconhecida",
    description: "Rascunhos aprovados no gate editorial, densidade de narrativas e interação qualificada.",
    badgeStyle: "bg-[#cf7a5e]/15 text-[#ffb59d] border-[#cf7a5e]/30",
  },
  topical_authority: {
    code: "M4",
    title: "Alavanca & Inbound",
    description: "Geração orgânica contínua de conversas estratégicas e oportunidades.",
    badgeStyle: "bg-[#e8a55a]/15 text-[#e8a55a] border-[#e8a55a]/30",
  },
  top_voice_eligible: {
    code: "M5",
    title: "Elegível para Top Voice",
    description: "Elegibilidade máxima de autoridade temática nos termos do LinkedIn.",
    badgeStyle: "bg-gradient-to-r from-[#cf7a5e] to-[#77d7ca] text-[#141311] font-bold border-transparent",
  },
};

const LEVEL_LABEL: Record<MaturityLevel, string> = {
  foundation: "Fundação",
  solid_profile: "Perfil robusto",
  consistent_content: "Conteúdo consistente",
  topical_authority: "Autoridade temática",
  top_voice_eligible: "Elegível para Top Voice",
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
  const appState = useAppStore();
  const ws = appState.workspace;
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
        appState.store,
        ws,
        result,
        undefined,
        appState.user?.accessToken,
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
      const r = await appState.store.computeMaturity(ws.id, {
        selfReportedSSI: ssiValue,
        selfNominationSubmitted: nominationValue,
      });
      setResult(r);
      const snaps = await appState.store.listMaturitySnapshots(ws.id);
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
    void appState.store.getMaturityPrefs(ws.id).then((prefs) => {
      setSsi(prefs.selfReportedSSI === null ? "" : String(prefs.selfReportedSSI));
      setNomination(prefs.selfNominationSubmitted);
      void recalc(prefs.selfReportedSSI, prefs.selfNominationSubmitted);
    });
    void appState.store.getLinkedInConnection(ws.id).then((c) => {
      const connected = c !== null && c.status === "connected";
      // Margem de 5 minutos, igual à que `linkedin-publish` usa para decidir
      // renovar (`linkedin-publish/index.ts:92`): abaixo disso o token está
      // efetivamente em risco de falhar.
      const expiresMs = c?.expiresAt ? new Date(c.expiresAt).getTime() : null;
      const tokenValid = connected && (expiresMs === null || Date.now() < expiresMs - 5 * 60_000);
      setLinkedIn({ connected, tokenValid });
    });
    void appState.store.listMaturitySnapshots(ws.id).then(setSnapshots);
  }, [ws?.id]);

  const recommendations = useMemo(
    () => (result ? deriveRecommendations(result) : []),
    [result]
  );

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
    if (ctaHref.includes("concierge")) appState.setPage("concierge");
    else if (ctaHref.includes("architect")) appState.setPage("architect");
    // CRM-02: CTAs de contactos iam parar à página de leads; agora cada CTA
    // leva à sua página (a rota "contacts" já existia no App.tsx).
    else if (ctaHref.includes("contacts")) appState.setPage("contacts");
    else if (ctaHref.includes("leads")) appState.setPage("leads");
    else if (ctaHref.includes("stories")) appState.setPage("stories");
    else if (ctaHref.includes("calendar")) appState.setPage("calendar");
    else if (ctaHref.includes("settings")) appState.setPage("settings");
    else if (ctaHref.includes("analytics")) appState.setPage("analytics");
  };

  return (
    <div className="space-y-8 pb-12">
      {/* HEADER SECTION */}
      <section className="border-b border-[#2e2b27] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          {/* Breadcrumb de categoria */}
          <div className="flex items-center gap-2 mb-2 font-mono text-[11px] tracking-wider uppercase text-[#cf7a5e] font-medium">
            <span>Autoridade Executiva</span>
            <span className="text-[#38342e]">/</span>
            <span className="text-[#a09d96]">Crescimento Contínuo</span>
          </div>

          <h1 className="text-3xl lg:text-4xl font-serif font-semibold text-[#f5f1eb] tracking-tight">
            Progresso &amp; Maturidade Editorial
          </h1>
          <p className="mt-2 text-sm text-[#a09d96] max-w-2xl leading-relaxed font-sans">
            Índice de autoridade executiva e evolução contínua da voz no LinkedIn — critérios exatos e mensuráveis, sem falsas promessas de badges.
          </p>
        </div>

        {/* Right side Level Badge & Telemetria */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-[#1c1b19] border border-[#e8a55a]/40 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[#e8a55a] animate-pulse" />
            <span className="font-serif font-medium text-sm text-[#e8a55a]">
              Nível {currentConfig.code} — {currentConfig.title}
            </span>
            <span className="text-[10px] font-mono uppercase bg-[#e8a55a]/20 text-[#e8a55a] px-2 py-0.5 rounded-md font-semibold">
              Score {calculatedScore}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#8e897f] font-mono">
            <span className={`w-1.5 h-1.5 rounded-full ${linkedIn?.tokenValid ? "bg-[#77d7ca]" : "bg-[#e8a55a]"}`} />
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
          className="flex items-center justify-between border border-[#cf7a5e]/50 bg-[#cf7a5e]/10 p-4 rounded-xl text-sm text-[#ffb59d]"
        >
          <div className="flex items-center gap-3">
            <Icon icon={AlertCircle} size={18} className="text-[#cf7a5e] shrink-0" />
            <span>{recalcError}</span>
          </div>
          <button
            onClick={() => void recalc(null, false)}
            className="px-3 py-1.5 rounded-lg border border-[#cf7a5e]/30 bg-[#cf7a5e]/20 text-xs font-mono text-[#ffb59d] hover:bg-[#cf7a5e]/30 transition-colors flex items-center gap-1.5"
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
            {/* Bento Card 1: Score Gauge Radial (4 Cols) */}
            <div className="lg:col-span-4 bg-[#1c1b19]/90 border border-[#2e2b27] rounded-2xl p-6 flex flex-col justify-between shadow-lg relative overflow-hidden">
              <div className="absolute -right-8 -top-8 w-32 h-32 bg-[#cf7a5e]/10 rounded-full blur-2xl pointer-events-none" />

              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-lg text-white font-medium">Índice Geral de Maturidade</h3>
                  <p className="text-[11px] text-[#8e897f] mt-0.5">Índice algorítmico Ghost Profile (não oficial)</p>
                </div>
                <span className="text-[11px] font-mono uppercase text-[#8e897f] border border-[#2e2b27] px-2 py-0.5 rounded bg-[#181715]">
                  Algorítmico
                </span>
              </div>

              {/* Circular Radial Gauge */}
              <div className="my-6 flex items-center justify-center">
                <div className="relative w-44 h-44 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120">
                    {/* Background track */}
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="transparent"
                      stroke="#252320"
                      strokeWidth="9"
                    />
                    {/* Progress ring with gradient */}
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="transparent"
                      stroke="url(#progressCoralTealGradient)"
                      strokeWidth="9"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                      className="transition-all duration-1000 ease-out"
                    />
                    <defs>
                      <linearGradient id="progressCoralTealGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#cf7a5e" />
                        <stop offset="60%" stopColor="#e8a55a" />
                        <stop offset="100%" stopColor="#77d7ca" />
                      </linearGradient>
                    </defs>
                  </svg>

                  {/* Inside Gauge Content */}
                  <div className="absolute flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-4xl font-bold tracking-tighter text-white">
                      {calculatedScore}
                      <span className="text-lg text-[#8e897f] font-normal">/100</span>
                    </span>
                    <span className="text-[11px] font-sans font-medium text-[#ffb59d] mt-0.5">
                      {calculatedScore >= 80 ? "Autoridade Alta" : calculatedScore >= 50 ? "Maturidade Média" : "Fundação Inicial"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Metric Details */}
              <div className="pt-4 border-t border-[#2e2b27]/80 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-[#77d7ca] font-mono bg-[#77d7ca]/10 px-2 py-1 rounded-md">
                  <Icon icon={TrendingUp} size={14} />
                  <span>
                    {result.criteriaMet.length}/{result.checks.length} critérios
                  </span>
                </div>
                <span className="text-[#a09d96] text-[11px]">
                  {nextLevelConfig ? `Próximo: ${nextLevelConfig.code} (${nextLevelConfig.title})` : "Nível Máximo Atingido"}
                </span>
              </div>
            </div>

            {/* Bento Card 2: 5-Level Journey (5 Cols) */}
            <div className="lg:col-span-5 bg-[#1c1b19]/90 border border-[#2e2b27] rounded-2xl p-6 flex flex-col justify-between shadow-lg">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <h3 className="font-serif text-lg text-white font-medium">Jornada de 5 Níveis</h3>
                  <span className="text-xs font-mono text-[#cf7a5e]">Progresso: {journeyPct}%</span>
                </div>
                <p className="text-xs text-[#8e897f]">Critérios operacionais para progressão contínua</p>
              </div>

              {/* Visual Track */}
              <div className="my-4 space-y-2.5">
                {LEVEL_ORDER.map((lvl, idx) => {
                  const cfg = LEVEL_CONFIG[lvl];
                  const isPassed = idx < levelIndex;
                  const isCurrent = idx === levelIndex;

                  if (isCurrent) {
                    return (
                      <div
                        key={lvl}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-[#cf7a5e]/10 border border-[#cf7a5e]/40 shadow-sm"
                      >
                        <div className="w-7 h-7 rounded-full bg-[#cf7a5e] text-[#141311] flex items-center justify-center font-bold text-xs shrink-0 shadow">
                          {idx + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#ffb59d]">
                              {cfg.code}: {cfg.title}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#cf7a5e]/20 text-[#ffb59d] font-bold uppercase">
                              Em Vigor
                            </span>
                          </div>
                          <span className="text-[11px] text-[#c7beb3] block truncate">{cfg.description}</span>
                        </div>
                      </div>
                    );
                  }

                  if (isPassed) {
                    return (
                      <div
                        key={lvl}
                        className="flex items-center gap-3 p-2 rounded-lg bg-[#181715]/60 border border-[#2e2b27]/60"
                      >
                        <div className="w-7 h-7 rounded-full bg-[#77d7ca]/20 border border-[#77d7ca] text-[#77d7ca] flex items-center justify-center shrink-0">
                          <Icon icon={Check} size={14} className="stroke-[2.5]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#f0ece6]">
                              {cfg.code}: {cfg.title}
                            </span>
                            <span className="text-[10px] font-mono text-[#77d7ca]">Concluído</span>
                          </div>
                          <span className="text-[11px] text-[#8e897f] block truncate">{cfg.description}</span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={lvl}
                      className="flex items-center gap-3 p-2 rounded-lg bg-[#181715]/30 border border-[#2e2b27]/40 opacity-70"
                    >
                      <div className="w-7 h-7 rounded-full bg-[#211f1d] border border-[#38342e] text-[#8e897f] flex items-center justify-center text-xs font-mono shrink-0">
                        {idx + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-[#b5afa4]">
                            {cfg.code}: {cfg.title}
                          </span>
                          <span className="text-[10px] font-mono text-[#8e897f]">Bloqueado</span>
                        </div>
                        <span className="text-[11px] text-[#706b62] block truncate">{cfg.description}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Progress Bar Acessível */}
              <div
                className="h-1.5 w-full overflow-hidden bg-[#252320] rounded-full"
                role="progressbar"
                aria-valuenow={journeyPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progresso até ao nível máximo"
              >
                <div
                  className="h-full bg-gradient-to-r from-[#cf7a5e] via-[#e8a55a] to-[#77d7ca] transition-all"
                  style={{ width: `${journeyPct}%` }}
                />
              </div>

              <div className="pt-2 text-[11px] text-[#8e897f] flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#e8a55a]" />
                <span>Elegibilidade Top Voice depende exclusivamente de critérios públicos do LinkedIn.</span>
              </div>
            </div>

            {/* Bento Card 3: Weekly Consistency Gauge (3 Cols) */}
            <div className="lg:col-span-3 bg-[#1c1b19]/90 border border-[#2e2b27] rounded-2xl p-6 flex flex-col justify-between shadow-lg">
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-lg text-white font-medium">Cadência Semanal</h3>
                  <span className="w-2.5 h-2.5 rounded-full bg-[#77d7ca] animate-ping" />
                </div>
                <p className="text-xs text-[#8e897f] mt-1">Conformidade nas últimas 6 semanas</p>
              </div>

              <div className="my-6 text-center">
                <div className="font-mono text-5xl font-bold tracking-tight text-white">
                  {result.metrics?.postsPublished6Weeks ?? 0}
                  <span className="text-2xl text-[#8e897f]">/{result.metrics?.postsExpected6Weeks ?? 6}</span>
                </div>
                <p className="text-xs font-medium text-[#77d7ca] mt-1">
                  {result.metrics && result.metrics.postsPublished6Weeks >= result.metrics.postsExpected6Weeks
                    ? "100% de Cumprimento"
                    : "Em Progressão Ativa"}
                </p>

                {/* 4-week visual block */}
                <div className="grid grid-cols-4 gap-2 mt-4">
                  <div className="h-10 rounded bg-[#77d7ca]/20 border border-[#77d7ca]/50 flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-[9px] text-[#77d7ca] font-bold">W-3</span>
                  </div>
                  <div className="h-10 rounded bg-[#77d7ca]/20 border border-[#77d7ca]/50 flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-[9px] text-[#77d7ca] font-bold">W-2</span>
                  </div>
                  <div className="h-10 rounded bg-[#77d7ca]/20 border border-[#77d7ca]/50 flex flex-col items-center justify-end pb-1">
                    <span className="font-mono text-[9px] text-[#77d7ca] font-bold">W-1</span>
                  </div>
                  <div className="h-10 rounded bg-[#77d7ca] border border-[#77d7ca] flex flex-col items-center justify-end pb-1 shadow-md shadow-[#77d7ca]/20">
                    <span className="font-mono text-[9px] text-[#141311] font-bold">ATUAL</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#2e2b27]/80 text-xs text-[#a09d96]">
                Meta recomendada: <strong className="text-white">2 a 3 ensaios</strong> por semana sem ruído algorítmico.
              </div>
            </div>
          </section>

          {/* ANÁLISE DIMENSIONAL DE AUTORIDADE (5 PILARES) */}
          <section className="bg-[#1c1b19]/90 border border-[#2e2b27] rounded-2xl p-6 lg:p-7 shadow-lg">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-6 border-b border-[#2e2b27]/80 pb-4">
              <div>
                <h2 className="text-xl font-serif font-semibold text-white">Análise Dimensional de Autoridade (5 Pilares)</h2>
                <p className="text-xs text-[#8e897f] mt-0.5">
                  Diagnóstico analítico ponderado por impacto reputacional no ecossistema executivo.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-[#8e897f]">Critérios do Gate Editorial</span>
                <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-[#77d7ca]/15 text-[#77d7ca] border border-[#77d7ca]/30 rounded">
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
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#ded9d2]">1. Cadência Editorial &amp; Frequência Saudável</span>
                        <span className="text-[10px] font-mono text-[#77d7ca] bg-[#77d7ca]/10 px-1.5 py-0.5 rounded">
                          {score >= 80 ? "Excelente" : score >= 50 ? "Regular" : "Atenção"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-white">
                        {score} <span className="text-[#8e897f] font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-[#252320] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#cf7a5e] to-[#77d7ca] h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#8e897f]">
                      <span>Ritmo estável sem picos de saturação</span>
                      <span>{published} posts publicados nas últimas 6 semanas</span>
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
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#ded9d2]">2. Qualidade Editorial &amp; Auditoria de Voz</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${hasAudit ? "text-[#e8a55a] bg-[#e8a55a]/10" : "text-[#8e897f] bg-[#252320]"}`}>
                          {hasAudit ? "Auditado" : "Sem Auditoria"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-white">
                        {auditScore} <span className="text-[#8e897f] font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-[#252320] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#cf7a5e] to-[#e8a55a] h-full rounded-full transition-all"
                        style={{ width: `${auditScore}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#8e897f]">
                      <span>{hasAudit ? "Auditoria de voz e qualidade textual aprovada" : "Aguardando auditoria de voz no The Architect"}</span>
                      <span>{hasAudit ? `Score de auditoria: ${auditScore}/100` : "Sem dados de auditoria"}</span>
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
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#ded9d2]">3. Variedade de Aberturas &amp; Formatos</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${hasData ? "text-[#77d7ca] bg-[#77d7ca]/10" : "text-[#8e897f] bg-[#252320]"}`}>
                          {hasData ? "Dinâmico" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-white">
                        {score} <span className="text-[#8e897f] font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-[#252320] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#e8a55a] to-[#77d7ca] h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#8e897f]">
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
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#ded9d2]">4. Densidade de Histórias Próprias (Story Bank)</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${hasStory ? "text-[#77d7ca] bg-[#77d7ca]/10" : "text-[#8e897f] bg-[#252320]"}`}>
                          {hasStory ? "Ativo" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-white">
                        {score} <span className="text-[#8e897f] font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-[#252320] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#77d7ca]/80 to-[#77d7ca] h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#8e897f]">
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
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#ded9d2]">5. Conversão Social em DMs &amp; Contactos Prioritários</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${contactsActive > 0 ? "text-[#cf7a5e] bg-[#cf7a5e]/15" : "text-[#8e897f] bg-[#252320]"}`}>
                          {contactsActive > 0 ? "Em Expansão" : "Sem dados"}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-white">
                        {score} <span className="text-[#8e897f] font-normal">/ 100</span>
                      </span>
                    </div>
                    <div className="w-full bg-[#252320] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-[#cf7a5e] h-full rounded-full transition-all"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#8e897f]">
                      <span>Geração orgânica de conversas com decisores e C-Levels</span>
                      <span>{contactsActive > 0 ? `${contactsActive} contacto(s) prioritário(s) ativo(s)` : "Sem contactos prioritários registados"}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>

          {/* CHECKLIST DE CRITÉRIOS DA ESCALA GHOST */}
          <section className="bg-[#1c1b19]/90 border border-[#2e2b27] rounded-2xl p-6 shadow-lg">
            <div className="flex items-center justify-between mb-4 border-b border-[#2e2b27]/80 pb-3">
              <div>
                <h3 className="text-lg font-serif font-semibold text-white">Checklist de Critérios da Escala Ghost</h3>
                <p className="text-xs text-[#8e897f]">
                  Requisitos determinísticos validados para cada patamar de maturidade.
                </p>
              </div>
              <span className="text-xs font-mono text-[#8e897f]">
                {result.criteriaMet.length} de {result.checks.length} aprovados
              </span>
            </div>

            <ul className="divide-y divide-[#2e2b27]/60">
              {result.checks.map((check) => (
                <li
                  key={check.key}
                  className="flex items-start gap-3.5 py-3 text-sm transition-colors hover:bg-[#181715]/40 px-2 rounded-lg"
                  role="status"
                >
                  <div
                    aria-hidden="true"
                    className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                      check.passed
                        ? "bg-[#77d7ca]/15 text-[#77d7ca] border border-[#77d7ca]/30"
                        : "bg-[#252320] text-[#706b62] border border-[#38342e]"
                    }`}
                  >
                    <Icon icon={check.passed ? Check : Circle} size={12} className={check.passed ? "stroke-[2.5]" : ""} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className={`font-medium ${check.passed ? "text-[#f0ece6]" : "text-[#a09d96]"}`}>
                        {CRITERION_LABEL[check.key] ?? check.key}
                      </span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${
                          check.passed
                            ? "bg-[#77d7ca]/15 text-[#77d7ca]"
                            : "bg-[#252320] text-[#8e897f]"
                        }`}
                      >
                        {check.passed ? "Cumprido" : "Pendente"}
                      </span>
                    </div>
                    <div className="text-xs text-[#8e897f] mt-0.5">{check.message}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* RECOMENDAÇÕES DO COACH DE MATURIDADE (COM SUPORTE A IA) */}
          <section className="space-y-4" data-purpose="ai-coaching-milestones">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#cf7a5e]/20 border border-[#cf7a5e]/40 flex items-center justify-center text-[#ffb59d]">
                  <Icon icon={Sparkles} size={16} />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-semibold text-white">Recomendações do Coach de Maturidade</h2>
                  <p className="text-xs text-[#8e897f]">
                    Ações priorizadas com maior impacto marginal no teu índice executivo.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => void handleCoaching()}
                  disabled={coachingLoading || !result}
                  className="px-3.5 py-1.5 bg-[#cf7a5e]/15 hover:bg-[#cf7a5e]/25 text-xs font-mono text-[#ffb59d] rounded-lg border border-[#cf7a5e]/30 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  type="button"
                >
                  <Icon icon={Zap} size={12} className="text-[#cf7a5e]" />
                  <span>{coachingLoading ? "A gerar com IA..." : "Gerar Recomendações por IA"}</span>
                </button>
              </div>
            </div>

            {coaching && (
              <div className="text-xs font-mono text-[#8e897f] bg-[#1c1b19] border border-[#2e2b27] px-3 py-1.5 rounded-lg inline-flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#77d7ca]" />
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
                  <div className="p-6 rounded-xl bg-[#1c1b19]/80 border border-[#77d7ca]/30 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-[#77d7ca]/15 text-[#77d7ca] flex items-center justify-center">
                        <Icon icon={Check} size={18} />
                      </div>
                      <div>
                        <h4 className="font-serif text-base text-white font-medium">
                          Excelente progresso! Todos os critérios do patamar estão cumpridos.
                        </h4>
                        <p className="text-xs text-[#8e897f] mt-0.5">
                          Continue com a sua cadência e mantenha as auditorias de voz atualizadas.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => appState.setPage("concierge")}
                      className="px-3 py-1.5 rounded-lg bg-[#211f1d] hover:bg-[#2b2a28] text-xs font-mono text-[#ded9d2] border border-[#2e2b27] transition-colors"
                    >
                      Novo Rascunho
                    </button>
                  </div>
                );
              }

              const accentColors = [
                { badge: "bg-[#cf7a5e]/15 text-[#ffb59d]", border: "hover:border-[#cf7a5e]/40", btn: "bg-[#cf7a5e]/10 hover:bg-[#cf7a5e]/20 text-[#ffb59d] border-[#cf7a5e]/30" },
                { badge: "bg-[#77d7ca]/15 text-[#77d7ca]", border: "hover:border-[#77d7ca]/40", btn: "bg-[#211f1d] hover:bg-[#2b2a28] text-[#ded9d2] border-[#2e2b27]" },
                { badge: "bg-[#e8a55a]/15 text-[#e8a55a]", border: "hover:border-[#e8a55a]/40", btn: "bg-[#211f1d] hover:bg-[#2b2a28] text-[#ded9d2] border-[#2e2b27]" },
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
                          className={`bg-[#1c1b19]/80 border border-[#2e2b27] rounded-xl p-5 flex flex-col justify-between ${color.border} transition-colors group`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-3">
                              <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${color.badge} font-medium`}>
                                Prioridade 0{idx + 1}
                              </span>
                              <span className="text-[11px] font-mono text-[#706b62]">Critério Pendente</span>
                            </div>
                            <h4 className="font-serif text-base text-white font-medium group-hover:text-[#f0ece6] transition-colors">
                              {title}
                            </h4>
                            <p className="text-xs text-[#8e897f] mt-2 leading-relaxed">
                              {rec.action}
                            </p>
                          </div>
                          <div className="pt-5 mt-3 border-t border-[#2e2b27]/60">
                            {rec.ctaHref ? (
                              <button
                                onClick={() => handleCtaClick(rec.ctaHref)}
                                className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg ${color.btn} border transition-colors`}
                              >
                                <span>{getCtaText(rec.ctaHref)}</span>
                                <Icon icon={ChevronRight} size={14} />
                              </button>
                            ) : (
                              <div className="text-[11px] font-mono text-[#706b62] text-center py-1">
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
                    <div className="mt-4 bg-[#181715]/60 border border-[#2e2b27] rounded-xl p-4">
                      <h5 className="font-mono text-xs uppercase tracking-wider text-[#a09d96] mb-2 font-semibold">
                        Ações Adicionais do Diagnóstico ({remaining.length})
                      </h5>
                      <ul className="space-y-2">
                        {remaining.map((rec) => (
                          <li
                            key={rec.criterionKey}
                            className="flex items-center justify-between gap-3 text-xs p-2 rounded-lg bg-[#1c1b19]/60 hover:bg-[#1c1b19]"
                          >
                            <div className="flex items-center gap-2">
                              <Icon icon={Target} size={14} className="text-[#cf7a5e] shrink-0" />
                              <span className="text-[#ded9d2]">{rec.action}</span>
                            </div>
                            {rec.ctaHref && (
                              <button
                                onClick={() => handleCtaClick(rec.ctaHref)}
                                className="font-mono text-[11px] text-[#cf7a5e] hover:underline flex items-center gap-1"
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
          <section className="bg-[#1c1b19]/60 border border-[#2e2b27] rounded-2xl p-6 shadow-md" data-purpose="unlocked-milestones">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#77d7ca]" />
                <h3 className="font-serif text-base font-semibold text-white">
                  Histórico de Conquistas &amp; Marcos Desbloqueados
                </h3>
              </div>
              <span className="text-xs font-mono text-[#8e897f]">
                {result.criteriaMet.length} de {result.checks.length} desbloqueados
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Achievement 1 */}
              <div className="p-3.5 rounded-xl bg-[#181715] border border-[#2e2b27] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#77d7ca]/15 border border-[#77d7ca]/30 flex items-center justify-center text-[#77d7ca] shrink-0">
                  <Icon icon={Award} size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-semibold text-white">Perfil Configurado</h5>
                  <p className="text-[11px] text-[#8e897f] mt-0.5">Tom e posicionamento definidos</p>
                  <span className="text-[9px] font-mono text-[#706b62] mt-1 block">Etapa Base</span>
                </div>
              </div>

              {/* Achievement 2 */}
              <div className="p-3.5 rounded-xl bg-[#181715] border border-[#2e2b27] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#77d7ca]/15 border border-[#77d7ca]/30 flex items-center justify-center text-[#77d7ca] shrink-0">
                  <Icon icon={ShieldCheck} size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-semibold text-white">Semana sem falhas no gate</h5>
                  <p className="text-[11px] text-[#8e897f] mt-0.5">Zero clichês detetados no gate</p>
                  <span className="text-[9px] font-mono text-[#706b62] mt-1 block">Anti-Clichê</span>
                </div>
              </div>

              {/* Achievement 3 */}
              <div className="p-3.5 rounded-xl bg-[#181715] border border-[#2e2b27] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#77d7ca]/15 border border-[#77d7ca]/30 flex items-center justify-center text-[#77d7ca] shrink-0">
                  <Icon icon={Users} size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-semibold text-white">Contactos Prioritários</h5>
                  <p className="text-[11px] text-[#8e897f] mt-0.5">Conectados com ICP qualificado</p>
                  <span className="text-[9px] font-mono text-[#706b62] mt-1 block">Rede &amp; CRM</span>
                </div>
              </div>

              {/* Achievement 4 */}
              <div className="p-3.5 rounded-xl bg-[#181715] border border-[#2e2b27] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#77d7ca]/15 border border-[#77d7ca]/30 flex items-center justify-center text-[#77d7ca] shrink-0">
                  <Icon icon={BookOpen} size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-semibold text-white">Banco de Histórias</h5>
                  <p className="text-[11px] text-[#8e897f] mt-0.5">Narrativas autênticas ativas</p>
                  <span className="text-[9px] font-mono text-[#706b62] mt-1 block">Editorial</span>
                </div>
              </div>
            </div>

            {/* Evolução de Snapshots Gravados */}
            {snapshots.length > 0 && (
              <div className="mt-6 pt-5 border-t border-[#2e2b27]/70">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs uppercase tracking-wider text-[#a09d96] font-semibold">
                    Evolução ({snapshots.length} medições)
                  </span>
                  <span className="text-[11px] font-mono text-[#706b62]">Guardado na tua conta</span>
                </div>

                <div className="flex items-center gap-3 overflow-x-auto pb-2">
                  {[...snapshots].reverse().map((s, i) => (
                    <div
                      key={s.id}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#181715] border border-[#2e2b27] shrink-0 text-xs"
                    >
                      <span className="font-mono text-[10px] text-[#8e897f]">
                        {new Date(s.computedAt).toLocaleDateString()}
                      </span>
                      <span className="font-serif font-medium text-[#f0ece6]">
                        {LEVEL_CONFIG[s.level]?.code ?? s.level}
                      </span>
                      {s.selfReportedSSI !== null && (
                        <span className="font-mono text-[10px] text-[#cf7a5e] bg-[#cf7a5e]/10 px-1 py-0.5 rounded">
                          SSI: {s.selfReportedSSI}
                        </span>
                      )}
                      {i < snapshots.length - 1 && <span className="text-[#38342e]">→</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* DADOS OPCIONAIS & AUTO-AVALIAÇÃO (SSI + AUTO-NOMEAÇÃO) */}
          <section className="bg-[#1c1b19]/60 border border-[#2e2b27] rounded-2xl p-6 shadow-md" data-purpose="manual-sync-form">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-mono uppercase tracking-wider text-[#a09d96] font-semibold">
                Dados Opcionais &amp; Auto-avaliação
              </h4>
              <span className="text-[11px] text-[#706b62]">Atualizado manualmente conforme a tua conveniência</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-7">
                <label className="block text-xs text-[#8e897f] mb-1.5" htmlFor="ssi-score">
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
                  className="w-full bg-[#181715] border border-[#2e2b27] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#cf7a5e] transition-colors"
                />
                {ssiError && <span className="mt-1 block text-xs text-[#e8a55a] font-mono">{ssiError}</span>}
                <p className="mt-2 text-[11px] text-[#706b62] leading-relaxed">
                  ℹ️ A página{" "}
                  <span className="font-mono text-[#a09d96]">linkedin.com/sales/ssi</span>{" "}
                  continua a abrir, mas em contas sem Sales Navigator mostra um aviso de que o
                  acesso vai ser descontinuado e, no lugar do score, um estado vazio. Se ainda
                  conseguires ver o teu número, regista-o aqui. O índice de maturidade do Ghost
                  Profile é calculado a partir da tua atividade registada e é uma métrica
                  própria — não é o SSI do LinkedIn nem o substitui.
                </p>
              </div>

              <div className="md:col-span-5 flex flex-col justify-end gap-2.5">
                <label className="flex items-center gap-2 text-xs text-[#ded9d2] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={nomination}
                    onChange={(e) => setNomination(e.target.checked)}
                    aria-label="Formulário de auto-nomeação submetido"
                    className="rounded border-[#38342e] bg-[#181715] text-[#cf7a5e] focus:ring-[#cf7a5e] focus:ring-offset-[#141311]"
                  />
                  <span>Formulário de auto-nomeação submetido no LinkedIn</span>
                </label>

                <button
                  onClick={() => {
                    if (ssi.trim() === "") void recalc(null, nomination);
                    else if (parsedSsi.ok) void recalc(parsedSsi.value, nomination);
                  }}
                  disabled={ssiError !== null || loading}
                  className="w-full py-2.5 px-4 bg-[#cf7a5e] hover:bg-[#e58e72] disabled:opacity-50 text-[#141311] font-semibold rounded-xl text-xs transition-colors flex items-center justify-center gap-2 shadow"
                >
                  <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
                  <span>{loading ? "A recalcular..." : "Recalcular Maturidade"}</span>
                </button>
              </div>
            </div>
          </section>

          {/* ESTADO DA LIGAÇÃO LINKEDIN (INFORMATIVO) */}
          <section className="bg-[#181715]/40 border border-[#2e2b27]/60 rounded-xl p-4 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <span className={`w-2 h-2 rounded-full ${linkedIn?.tokenValid ? "bg-[#77d7ca]" : "bg-[#e8a55a]"}`} />
              <div>
                <span className="font-medium text-[#ded9d2]">
                  {linkedIn === null
                    ? "A verificar ligação LinkedIn..."
                    : !linkedIn.connected
                      ? "LinkedIn Não Conectado — Operando em modo rascunho e demonstração."
                      : linkedIn.tokenValid
                        ? "LinkedIn conectado — publicação direta disponível (API oficial, com a tua confirmação)."
                        : "LinkedIn conectado mas token caducado — publicar vai falhar até reconectares."}
                </span>
                <p className="text-[11px] text-[#706b62] mt-0.5">
                  A ligação é independente da maturidade e não bloqueia nenhum critério da Escala Ghost.
                </p>
              </div>
            </div>

            <button
              onClick={() => appState.setPage("settings")}
              className="font-mono text-[11px] text-[#a09d96] hover:text-white transition-colors flex items-center gap-1"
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
