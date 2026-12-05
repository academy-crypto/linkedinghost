import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  computeWeeklyMomentum,
  deriveRecommendations,
  LEVEL_ORDER,
  VOLUME_TARGET_POSTS_PER_WEEK,
  type MaturityCriterionKey,
  type MaturityLevel,
  type MaturityRecommendation,
  type MaturityResult,
  type MaturitySnapshot,
  type WeeklyMomentumResult,
} from "@ghost/domain";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { safeScrollIntoView } from "./lib/dom";
import { coachMaturityWithAI } from "./lib/maturityCoach";
import { runSync } from "./lib/syncService";
import { parseSsi } from "./lib/ssi";
import { useRetentionPreferencesStore } from "./stores/retentionPreferences";
import { useToast } from "./components/ToastProvider";
import WeeklyMomentumRing from "./components/WeeklyMomentumRing";
import EditorialEquityCard from "./components/EditorialEquityCard";
import MilestoneCelebration from "./components/MilestoneCelebration";
import { EmptyState, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";

/**
 * Ecrã "Progresso & Maturidade Editorial" — Escala Ghost (roadmap de autoridade executiva).
 *
 * Princípios de Conformidade:
 * - NUNCA promete o badge de Top Voice (spec v0.2, DoD): só elegibilidade.
 * - O estado da ligação LinkedIn aparece como informação à parte e nunca bloqueia níveis.
 * - Validação estrita do SSI autorreportado (inteiro 0–100, sem decimais).
 */

const LEVEL_CONFIG: Record<
  MaturityLevel,
  {
    code: string;
    title: string;
    description: string;
  }
> = {
  foundation: {
    code: "M1",
    title: "Fundação do Perfil",
    description: "Configuração base, tom de voz e diretrizes essenciais.",
  },
  solid_profile: {
    code: "M2",
    title: "Consistência Editorial",
    description: "Cadência regular, diversidade de formatos e presença contínua.",
  },
  consistent_content: {
    code: "M3",
    title: "Autoridade Reconhecida",
    description: "Rascunhos aprovados no Gate editorial, narrativas reais e interação qualificada.",
  },
  topical_authority: {
    code: "M4",
    title: "Alavanca & Inbound",
    description: "Geração orgânica contínua de conversas estratégicas e oportunidades.",
  },
  top_voice_eligible: {
    code: "M5",
    title: "Elegível para Top Voice",
    description: "Elegibilidade máxima de autoridade temática nos termos do LinkedIn.",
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

const CRITERION_DEFAULT_HREF: Record<MaturityCriterionKey, string> = {
  workspace_configured: "/onboarding",
  voice_configured: "/settings",
  audit_completeness_70: "/dashboard",
  cadence_met_6_weeks: "/calendar",
  hook_diversity_3_of_4: "/calendar",
  format_diversity_2_types: "/calendar",
  stories_used_recently: "/stories",
  high_priority_contact_active: "/contacts",
  audit_reaudit_85_90d: "/dashboard",
  self_nomination_submitted: "/progress",
};

export default function ProgressPage({ embedded = false }: { embedded?: boolean }) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const setPage = useAppStore((s) => s.setPage);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const pausedUntilMap = useRetentionPreferencesStore((s) => s.pausedUntilByWorkspace);
  const setPauseDays = useRetentionPreferencesStore((s) => s.setPauseDays);
  const syncPauseFromWorkspace = useRetentionPreferencesStore((s) => s.syncPauseFromWorkspace);
  const toast = useToast();
  const [momentum, setMomentum] = useState<WeeklyMomentumResult | null>(null);

  const [result, setResult] = useState<MaturityResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [ssi, setSsi] = useState("");
  const [nomination, setNomination] = useState(false);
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
  const [recalcError, setRecalcError] = useState<string | null>(null);

  // Divulgação progressiva
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [showManualForm, setShowManualForm] = useState(true);

  const nominationRef = useRef<HTMLInputElement>(null);
  const manualFormRef = useRef<HTMLElement>(null);

  const handleCoaching = async () => {
    if (!ws || !result) return;
    setCoachingLoading(true);
    try {
      const out = await coachMaturityWithAI(
        store,
        ws,
        result,
        undefined,
        user?.accessToken,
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

  const activePausedUntil = ws
    ? (ws.voice.pausedUntil !== undefined ? ws.voice.pausedUntil : (pausedUntilMap[ws.id] ?? null))
    : null;

  const refreshMomentum = useCallback(async () => {
    if (!ws) return;
    try {
      const [cts, lds, strs, items] = await Promise.all([
        store.listContacts(ws.id).catch(() => []),
        store.listLeads(ws.id).catch(() => []),
        store.listStories(ws.id).catch(() => []),
        store.listContent(ws.id).catch(() => []),
      ]);
      setMomentum(
        computeWeeklyMomentum({
          contacts: cts,
          leads: lds,
          stories: strs,
          contentItems: items,
        }),
      );
    } catch {
      // ignora erro secundário ao atualizar momentum
    }
  }, [ws?.id, store]);

  useEffect(() => {
    if (!ws?.id) return;
    syncPauseFromWorkspace(ws.id, ws.voice.pausedUntil);
  }, [ws?.id, ws?.voice.pausedUntil, syncPauseFromWorkspace]);

  useEffect(() => {
    if (!ws?.id) {
      setMomentum(null);
      return;
    }
    void refreshMomentum();
  }, [ws?.id, ws?.updatedAt, refreshMomentum]);

  const recalc = async (
    ssiValue: number | null,
    nominationValue: boolean,
    pausedOverride?: string | null,
    options?: { silent?: boolean },
  ) => {
    if (!ws) return;
    setLoading(true);
    setRecalcError(null);
    try {
      const r = await store.computeMaturity(ws.id, {
        selfReportedSSI: ssiValue,
        selfNominationSubmitted: nominationValue,
        pausedUntil: pausedOverride !== undefined ? pausedOverride : activePausedUntil,
        persistSnapshot: true,
      });
      setResult(r);
      const snaps = await store.listMaturitySnapshots(ws.id);
      setSnapshots(snaps);
      void refreshMomentum();
      if (!options?.silent) {
        toast.success("Maturidade recalculada e guardada.");
      }
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível calcular a tua maturidade agora. Tenta outra vez.");
      setRecalcError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePause = async (days: number | null) => {
    if (!ws) return;
    const prevPausedUntil = ws.voice.pausedUntil ?? null;
    const until = setPauseDays(ws.id, days);
    try {
      const updated = await store.updateWorkspace(ws.id, {
        voice: { ...ws.voice, pausedUntil: until },
      });
      setWorkspace(updated);
      void runSync(store, user).catch(() => {
        // O outbox mantém a alteração para a próxima sincronização automática
      });
    } catch (e) {
      syncPauseFromWorkspace(ws.id, prevPausedUntil);
      toast.error(mensagemDeErro(e, "Não foi possível sincronizar o Modo Pausa na conta."));
      return;
    }
    toast.success(
      days !== null
        ? `Modo Pausa / Férias ativado por ${days} dias. O teu patamar conquistado fica protegido.`
        : "Modo Pausa desativado — bem-vindo de volta ao ritmo ativo.",
    );
    void recalc(parsedSsi.ok ? parsedSsi.value : null, nomination, until, { silent: true });
  };

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoading(true);
    setRecalcError(null);
    setCoaching(null);

    const initialPausedUntil =
      ws.voice.pausedUntil !== undefined
        ? ws.voice.pausedUntil
        : (useRetentionPreferencesStore.getState().pausedUntilByWorkspace[ws.id] ?? null);

    void Promise.all([
      store.getMaturityPrefs(ws.id),
      store.listMaturitySnapshots(ws.id),
    ])
      .then(async ([prefs, existingSnaps]) => {
        if (cancelled) return;
        setSsi(prefs.selfReportedSSI === null ? "" : String(prefs.selfReportedSSI));
        setNomination(prefs.selfNominationSubmitted);
        setSnapshots(existingSnaps);
        try {
          // Na abertura passiva só grava snapshot inicial se ainda não existir nenhum
          const r = await store.computeMaturity(ws.id, {
            selfReportedSSI: prefs.selfReportedSSI,
            selfNominationSubmitted: prefs.selfNominationSubmitted,
            pausedUntil: initialPausedUntil,
            persistSnapshot: existingSnaps.length === 0,
          });
          if (cancelled) return;
          setResult(r);
          if (existingSnaps.length === 0) {
            const snaps = await store.listMaturitySnapshots(ws.id);
            if (!cancelled) setSnapshots(snaps);
          }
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
      const expiresMs = c?.expiresAt ? new Date(c.expiresAt).getTime() : null;
      const tokenValid = connected && (expiresMs === null || Date.now() < expiresMs - 5 * 60_000);
      setLinkedIn({ connected, tokenValid });
    });

    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, toast]);

  const recommendations = useMemo(
    () => (result ? deriveRecommendations(result) : []),
    [result],
  );

  const checksByKey = useMemo(() => {
    const map = new Map<MaturityCriterionKey, boolean>();
    if (result) {
      for (const c of result.checks) {
        map.set(c.key, c.passed);
      }
    }
    return map;
  }, [result]);

  if (!ws) return <EmptyState message="Escolhe uma conta para veres o teu progresso." />;

  const parsedSsi = parseSsi(ssi);
  const ssiError = ssi.trim() !== "" && !parsedSsi.ok ? parsedSsi.error : null;

  const criteriaMetCount = result?.criteriaMet.length ?? 0;
  const totalChecksCount = result?.checks.length ?? 0;
  const criteriaRatio = totalChecksCount > 0 ? criteriaMetCount / totalChecksCount : 0;

  const levelIndex = result ? LEVEL_ORDER.indexOf(result.level) : 0;
  // Artificial Head Start: usa critérios cumpridos (ex: 2/10 no M1 = 20%) em vez de 0% vazio
  const journeyPct = result
    ? Math.max(
        Math.round(criteriaRatio * 100),
        Math.round((levelIndex / (LEVEL_ORDER.length - 1)) * 100),
      )
    : 0;
  const currentConfig = result ? LEVEL_CONFIG[result.level] : LEVEL_CONFIG.foundation;
  const peakLevel = result?.peakLevelAchieved ?? result?.level ?? "foundation";
  const paceLevel = result?.currentPaceLevel ?? result?.level ?? "foundation";
  const peakDiffersFromPace = peakLevel !== paceLevel;
  const isPaused = Boolean(result?.isPaused);
  const calculatedScore = Math.min(
    100,
    Math.max(0, Math.round(levelIndex * 18 + criteriaRatio * 28)),
  );

  const circumference = 314.159;
  const strokeDashoffset = circumference - (circumference * calculatedScore) / 100;

  const nextLevel = levelIndex < LEVEL_ORDER.length - 1 ? LEVEL_ORDER[levelIndex + 1] : null;
  const nextLevelConfig = nextLevel ? LEVEL_CONFIG[nextLevel] : null;

  const weeklyTarget = VOLUME_TARGET_POSTS_PER_WEEK[ws.voice.volume] ?? 2;
  const published6Weeks = result?.metrics?.postsPublished6Weeks ?? 0;
  const expected6Weeks = result?.metrics?.postsExpected6Weeks ?? weeklyTarget * 6;
  const cadencePct = Math.min(100, Math.round((published6Weeks / Math.max(1, expected6Weeks)) * 100));

  const handleCtaClick = (ctaHref?: string) => {
    if (!ctaHref) return;
    if (ctaHref.includes("concierge")) setPage("concierge");
    else if (ctaHref.includes("architect")) setPage("architect");
    else if (ctaHref.includes("contacts")) setPage("contacts");
    else if (ctaHref.includes("leads")) setPage("leads");
    else if (ctaHref.includes("stories")) setPage("stories");
    else if (ctaHref.includes("calendar")) setPage("calendar");
    else if (ctaHref.includes("settings") || ctaHref.includes("onboarding")) setPage("settings");
    else if (ctaHref.includes("dashboard")) setPage("dashboard");
    else if (ctaHref.includes("analytics")) setPage("analytics");
    else if (ctaHref.includes("progress")) {
      setShowManualForm(true);
      safeScrollIntoView(manualFormRef.current, { block: "center" });
      setTimeout(() => nominationRef.current?.focus(), 100);
    }
  };

  const getCtaText = (href?: string) => {
    if (!href) return "Executar ação";
    if (href.includes("concierge")) return "Abrir Modo Concierge";
    if (href.includes("architect")) return "Abrir Arquiteto Editorial";
    if (href.includes("contacts")) return "Abrir Contactos & Rede";
    if (href.includes("leads")) return "Gerir Leads & CRM";
    if (href.includes("stories")) return "Abrir Banco de Histórias";
    if (href.includes("calendar")) return "Abrir Calendário Editorial";
    if (href.includes("settings") || href.includes("onboarding")) return "Ir a Definições";
    if (href.includes("dashboard")) return "Rever no Centro de Ações";
    if (href.includes("progress")) return "Atualizar auto-nomeação";
    return "Abrir módulo";
  };

  const linkedInStatusLabel = linkedIn?.tokenValid
    ? "LinkedIn ligado e ativo"
    : linkedIn?.connected
      ? "LinkedIn ligado · autorização caducada"
      : user?.demo
        ? "Modo demonstração · LinkedIn desligado"
        : "LinkedIn não ligado — maturidade calculada pela atividade no Ghost Profile";

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {/* Cabeçalho Unificado (oculto quando embutido em Analítica & Progresso) */}
      {!embedded ? (
        <PageHeader
          title="Progresso & Maturidade Editorial"
          subtitle="Evolução objetiva da tua autoridade no LinkedIn — critérios mensuráveis sem falsas promessas de badges."
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                <span className="font-serif text-sm font-medium text-on-surface">
                  Nível {currentConfig.code} — {currentConfig.title}
                </span>
                <span className="rounded border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-on-surface">
                  {calculatedScore}/100
                </span>
              </div>

              <button
                type="button"
                onClick={() => setPage("architect")}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Novo Rascunho</span>
              </button>
            </div>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3 py-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="font-serif text-sm font-medium text-on-surface">
              Nível {currentConfig.code} — {currentConfig.title}
            </span>
            <span className="rounded border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-on-surface">
              {calculatedScore}/100
            </span>
          </div>

          <button
            type="button"
            onClick={() => setPage("architect")}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo Rascunho</span>
          </button>
        </div>
      )}

      {/* Faixa informativa honesta sobre LinkedIn (nunca bloqueia níveis) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${linkedIn?.tokenValid ? "bg-success" : "bg-warning"}`}
          />
          <span className="font-sans text-on-surface">{linkedInStatusLabel}</span>
        </div>
        <button
          type="button"
          onClick={() => setPage("settings")}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 font-sans text-xs font-semibold text-primary hover:bg-primary/5"
        >
          <span>{linkedIn?.tokenValid ? "Gerir ligação" : "Ligar LinkedIn"}</span>
          <Icon icon={ChevronRight} size={13} />
        </button>
      </div>

      {/* Faixa de Resiliência: Modo Pausa / Férias + Recorde Conquistado */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {isPaused ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Modo Pausa ativo até {new Date(activePausedUntil!).toLocaleDateString("pt-PT")}
            </span>
          ) : (
            <span className="font-sans text-on-surface-variant">
              <strong className="text-on-surface">Patamar conquistado:</strong>{" "}
              {LEVEL_CONFIG[peakLevel].code} ({LEVEL_CONFIG[peakLevel].title})
              {peakDiffersFromPace
                ? ` · Ritmo atual: ${LEVEL_CONFIG[paceLevel].code} (retoma ao teu ritmo sem perder histórico)`
                : ""}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isPaused ? (
            <button
              type="button"
              onClick={() => void handleTogglePause(null)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-3 py-1 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active"
            >
              <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retomar agora</span>
            </button>
          ) : (
            <>
              <span className="font-mono text-xs text-on-surface-variant mr-1">Modo Pausa:</span>
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => void handleTogglePause(d)}
                  className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs text-on-surface hover:border-primary/40"
                >
                  {d}d
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {result && levelIndex >= 1 && (
        <MilestoneCelebration
          workspaceId={ws.id}
          milestoneKey={`maturity:${result.level}`}
          title={`Patamar ${currentConfig.code} atingido — ${currentConfig.title}`}
          description="A tua consistência editorial consolidou um novo nível na Escala Ghost."
          icon="award"
        />
      )}

      {momentum && (
        <WeeklyMomentumRing momentum={momentum} persona={ws.persona} onNavigate={setPage} />
      )}

      {/* Alerta de erro */}
      {recalcError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-error/30 bg-error/10 p-4 text-sm text-error"
        >
          <div className="flex items-center gap-3">
            <Icon icon={AlertCircle} size={18} className="shrink-0 text-error" />
            <span>{recalcError}</span>
          </div>
          <button
            type="button"
            onClick={() => void recalc(parsedSsi.ok ? parsedSsi.value : null, nomination)}
            className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-error/30 bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-error transition-colors hover:bg-error/10"
          >
            <Icon icon={RefreshCw} size={13} />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {loading && !result && <LoadingState message="A calcular maturidade executiva..." />}

      {result && (
        <>
          {/* Linha 1: Visão Geral (Índice + Jornada + Cadência Real) */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12" data-purpose="maturity-compass-grid">
            {/* Índice Geral */}
            <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-5 lg:col-span-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-serif text-lg font-medium text-on-surface">
                    Índice de Maturidade
                  </h2>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    Combina patamar atual ({currentConfig.code}) e critérios cumpridos
                  </p>
                </div>
                <span className="rounded border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs uppercase text-on-surface-variant">
                  Escala Ghost
                </span>
              </div>

              <div className="my-5 flex items-center justify-center">
                <div className="relative flex h-40 w-40 items-center justify-center">
                  <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 120 120" aria-hidden="true">
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="transparent"
                      stroke="currentColor"
                      className="text-surface-container-highest"
                      strokeWidth="9"
                    />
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

                  <div className="absolute flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-3xl font-semibold tabular-nums tracking-tight text-on-surface">
                      {calculatedScore}
                      <span className="text-base font-normal text-on-surface-variant">/100</span>
                    </span>
                    <span className="mt-0.5 font-sans text-xs font-medium text-primary">
                      {currentConfig.title}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-3 text-xs">
                <div className="inline-flex items-center gap-1.5 rounded border border-success/25 bg-success/10 px-2 py-1 font-mono tabular-nums text-success">
                  <Icon icon={TrendingUp} size={13} />
                  <span>
                    {criteriaMetCount}/{totalChecksCount} critérios
                  </span>
                </div>
                <span className="truncate text-on-surface-variant">
                  {nextLevelConfig
                    ? `Próximo: ${nextLevelConfig.code} (${nextLevelConfig.title})`
                    : "Nível Máximo Atingido"}
                </span>
              </div>
            </div>

            {/* Jornada de 5 Níveis */}
            <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-5 lg:col-span-5">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <h2 className="font-serif text-lg font-medium text-on-surface">Jornada de 5 Níveis</h2>
                  <span className="font-mono text-xs font-medium tabular-nums text-primary">
                    Patamar {levelIndex + 1} de {LEVEL_ORDER.length}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant">
                  Progressão baseada em cadência, diversidade e evidência editorial
                </p>
              </div>

              <div className="my-4 divide-y divide-outline-variant/40 overflow-hidden rounded-lg border border-outline-variant/60">
                {LEVEL_ORDER.map((lvl, idx) => {
                  const cfg = LEVEL_CONFIG[lvl];
                  const isPassed = idx < levelIndex;
                  const isCurrent = idx === levelIndex;

                  return (
                    <div
                      key={lvl}
                      className={`flex items-center gap-3 px-3 py-2.5 ${isCurrent
                          ? "bg-primary/10"
                          : isPassed
                            ? "bg-surface-container-low"
                            : "bg-surface"
                        }`}
                    >
                      <div
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${isCurrent
                            ? "bg-primary text-primary-foreground"
                            : isPassed
                              ? "border border-success/30 bg-success/10 text-success"
                              : "border border-outline-variant bg-surface-container text-on-surface-variant font-mono"
                          }`}
                      >
                        {isPassed ? <Icon icon={Check} size={13} className="stroke-[2.5]" /> : idx + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-on-surface">
                            {cfg.code}: {cfg.title}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-xs ${isCurrent
                                ? "font-semibold text-primary"
                                : isPassed
                                  ? "text-success"
                                  : "text-on-surface-variant"
                              }`}
                          >
                            {isCurrent ? "Atual" : isPassed ? "Concluído" : "Por desbloquear"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high"
                role="progressbar"
                aria-valuenow={journeyPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progresso até ao nível máximo"
              >
                <div className="h-full bg-primary transition-all" style={{ width: `${journeyPct}%` }} />
              </div>
            </div>

            {/* Cadência Real (6 semanas) */}
            <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-5 lg:col-span-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif text-lg font-medium text-on-surface">Cadência (6 semanas)</h2>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-xs ${checksByKey.get("cadence_met_6_weeks")
                        ? "bg-success/10 text-success"
                        : "bg-surface-container-low text-on-surface-variant"
                      }`}
                  >
                    {checksByKey.get("cadence_met_6_weeks") ? "Cumprida" : "Em curso"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Publicações reais nas últimas 6 semanas
                </p>
              </div>

              <div className="my-5 space-y-3 text-center">
                <div className="font-mono text-4xl font-semibold tabular-nums tracking-tight text-on-surface">
                  {published6Weeks}
                  <span className="text-xl font-normal text-on-surface-variant">/{expected6Weeks}</span>
                </div>

                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-surface-container-high"
                  role="progressbar"
                  aria-valuenow={cadencePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Cumprimento da cadência nas últimas 6 semanas"
                >
                  <div
                    className={`h-full transition-all ${cadencePct >= 100 ? "bg-success" : "bg-primary"}`}
                    style={{ width: `${cadencePct}%` }}
                  />
                </div>

                <p className="text-xs text-on-surface-variant">
                  {cadencePct >= 100
                    ? "Meta das 6 semanas atingida"
                    : `${cadencePct}% da meta (${Math.max(0, expected6Weeks - published6Weeks)} por publicar)`}
                </p>
              </div>

              <div className="border-t border-outline-variant pt-3 text-xs text-on-surface-variant">
                Meta configurada:{" "}
                <strong className="font-semibold text-on-surface">
                  {weeklyTarget} {weeklyTarget === 1 ? "publicação" : "publicações"}/semana
                </strong>
                .
              </div>
            </div>
          </section>

          {/* Bloco Hero Acionável: Próximos Passos (Coach de Maturidade) */}
          <section className="space-y-4" data-purpose="ai-coaching-milestones">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-outline-variant bg-surface-container text-primary">
                  <Icon icon={Sparkles} size={16} />
                </div>
                <div>
                  <h2 className="font-serif text-xl font-medium text-on-surface">
                    Próximos Passos para Subir de Nível
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    Ações priorizadas com maior impacto no teu próximo patamar
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCoaching()}
                disabled={coachingLoading || !result}
                aria-busy={coachingLoading}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
              >
                <Icon icon={Zap} size={14} />
                <span>{coachingLoading ? "A gerar recomendações..." : "Gerar Recomendações por IA"}</span>
              </button>
            </div>

            {coaching && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-mono text-xs text-on-surface-variant">
                <span className="h-2 w-2 rounded-full bg-success" />
                <span>
                  {coaching.source === "ai"
                    ? "Recomendações personalizadas por IA ativas."
                    : "Motor de IA indisponível — recomendações determinísticas ativas."}
                </span>
              </div>
            )}

            {(() => {
              const activeRecs =
                coaching?.recommendations && coaching.recommendations.length > 0
                  ? coaching.recommendations
                  : recommendations;

              const topThree = activeRecs.slice(0, 3);
              const remaining = activeRecs.slice(3);

              if (topThree.length === 0) {
                return (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container p-6">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                        <Icon icon={Check} size={18} />
                      </div>
                      <div>
                        <h3 className="font-serif text-base font-medium text-on-surface">
                          Todos os critérios do patamar estão cumpridos.
                        </h3>
                        <p className="mt-0.5 text-xs text-on-surface-variant">
                          Mantém a cadência editorial e atualiza as auditorias trimestrais.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPage("concierge")}
                      className="min-h-[36px] shrink-0 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                    >
                      Abrir Modo Concierge
                    </button>
                  </div>
                );
              }

              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {topThree.map((rec, idx) => {
                      const title = CRITERION_LABEL[rec.criterionKey] ?? rec.criterionKey;
                      const href = rec.ctaHref ?? CRITERION_DEFAULT_HREF[rec.criterionKey];
                      return (
                        <div
                          key={rec.criterionKey}
                          className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-5"
                        >
                          <div>
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <span
                                className={`rounded border px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${idx === 0
                                    ? "border-primary/30 bg-primary/10 text-primary"
                                    : idx === 1
                                      ? "border-secondary/30 bg-secondary/10 text-secondary"
                                      : "border-warning/40 bg-warning/10 text-on-surface"
                                  }`}
                              >
                                Prioridade 0{idx + 1}
                              </span>
                              <span className="font-mono text-xs text-on-surface-variant">Pendente</span>
                            </div>
                            <h3 className="font-serif text-base font-medium text-on-surface">{title}</h3>
                            <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                              {rec.action}
                            </p>
                          </div>

                          <div className="mt-4 border-t border-outline-variant pt-3">
                            <button
                              type="button"
                              onClick={() => handleCtaClick(href)}
                              className={`inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${idx === 0
                                  ? "border-transparent bg-primary text-primary-foreground hover:bg-primary-active"
                                  : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container-high"
                                }`}
                            >
                              <span>{getCtaText(href)}</span>
                              <Icon icon={ChevronRight} size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {remaining.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container">
                      <button
                        type="button"
                        onClick={() => setShowMoreActions((v) => !v)}
                        aria-expanded={showMoreActions}
                        className="flex min-h-[40px] w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
                      >
                        <span>Ver mais {remaining.length} ações recomendadas</span>
                        <Icon icon={showMoreActions ? ChevronUp : ChevronDown} size={15} />
                      </button>

                      {showMoreActions && (
                        <ul className="divide-y divide-outline-variant border-t border-outline-variant px-4">
                          {remaining.map((rec) => {
                            const href = rec.ctaHref ?? CRITERION_DEFAULT_HREF[rec.criterionKey];
                            return (
                              <li
                                key={rec.criterionKey}
                                className="flex flex-col justify-between gap-2 py-3 text-xs sm:flex-row sm:items-center"
                              >
                                <div className="flex items-center gap-2">
                                  <Icon icon={Target} size={14} className="shrink-0 text-primary" />
                                  <span className="text-on-surface">{rec.action}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleCtaClick(href)}
                                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high"
                                >
                                  <span>{getCtaText(href)}</span>
                                  <Icon icon={ChevronRight} size={13} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* Análise Dimensional (5 Pilares) + Checklist Completa Colapsável */}
          <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container p-6">
            <div className="flex flex-col justify-between gap-2 border-b border-outline-variant pb-4 md:flex-row md:items-center">
              <div>
                <h2 className="font-serif text-xl font-medium text-on-surface">
                  Análise Dimensional de Autoridade (5 Pilares)
                </h2>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  Diagnóstico detalhado e lista completa dos critérios da Escala Ghost.
                </p>
              </div>
              <span className="rounded border border-success/25 bg-success/10 px-2.5 py-0.5 font-mono text-xs uppercase text-success">
                {criteriaMetCount}/{totalChecksCount} critérios cumpridos
              </span>
            </div>

            <div className="space-y-5">
              {(() => {
                const auditScore = result.metrics?.reauditScore ?? result.metrics?.auditScore ?? 0;
                const hooks = result.metrics?.hookTypesCount ?? 0;
                const formats = result.metrics?.formatTypesCount ?? 0;
                const diversityScore =
                  hooks > 0 || formats > 0 ? Math.round((hooks / 4) * 50 + (formats / 3) * 50) : 0;
                const hasStory = Boolean(
                  result.metrics?.hasStoriesUsedRecently ??
                  result.checks.find((c) => c.key === "stories_used_recently")?.passed,
                );
                const storyScore = hasStory ? 100 : 0;
                const contactsActive = result.metrics?.highPriorityContactsActive ?? 0;
                const contactScore =
                  contactsActive > 0 ? Math.min(100, Math.round((contactsActive / 3) * 100)) : 0;

                const pillars = [
                  {
                    title: "1. Cadência Editorial & Frequência Saudável",
                    score: cadencePct,
                    status: cadencePct >= 80 ? "Excelente" : cadencePct >= 50 ? "Regular" : "Atenção",
                    leftNote: `Meta semanal configurada: ${weeklyTarget}`,
                    rightNote: `${published6Weeks} de ${expected6Weeks} publicações (6 sem.)`,
                  },
                  {
                    title: "2. Qualidade Editorial & Auditoria de Voz",
                    score: auditScore,
                    status: auditScore > 0 ? "Auditado" : "Sem Auditoria",
                    leftNote:
                      auditScore > 0
                        ? "Auditoria de perfil registada"
                        : "Aguardando auditoria de perfil",
                    rightNote: auditScore > 0 ? `Score de auditoria: ${auditScore}/100` : "Sem dados",
                  },
                  {
                    title: "3. Variedade de Aberturas & Formatos",
                    score: diversityScore,
                    status: hooks > 0 || formats > 0 ? "Dinâmico" : "Sem dados",
                    leftNote: hooks > 0 ? `${hooks} de 4 ganchos testados` : "Sem ganchos registados",
                    rightNote:
                      formats > 0 ? `${formats} de 3 formatos ativos` : "Sem formatos registados",
                  },
                  {
                    title: "4. Densidade de Histórias Próprias (Banco de Histórias)",
                    score: storyScore,
                    status: hasStory ? "Ativo" : "Sem dados",
                    leftNote: "Histórias reais ancoradas nos rascunhos",
                    rightNote: hasStory ? "História recente integrada" : "Nenhuma história usada nos últimos 90d",
                  },
                  {
                    title: "5. Rede Estratégica & Contactos Prioritários",
                    score: contactScore,
                    status: contactsActive > 0 ? "Em Expansão" : "Sem dados",
                    leftNote: "Interações consistentes com decisores",
                    rightNote:
                      contactsActive > 0
                        ? `${contactsActive} contacto(s) prioritário(s) ativo(s)`
                        : "Sem contactos prioritários ativos",
                  },
                ];

                return pillars.map((p) => (
                  <div key={p.title} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-on-surface">{p.title}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-xs ${p.score >= 80
                              ? "border-success/25 bg-success/10 text-success"
                              : p.score >= 50
                                ? "border-warning/40 bg-warning/10 text-on-surface"
                                : "border-outline-variant bg-surface-container-low text-on-surface-variant"
                            }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-on-surface">
                        {p.score} <span className="font-normal text-on-surface-variant">/ 100</span>
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={p.score}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={p.title}
                      className="h-2 w-full overflow-hidden rounded-full bg-surface-container-high"
                    >
                      <div
                        className={`h-full rounded-full transition-all ${p.score >= 100 ? "bg-success" : "bg-primary"
                          }`}
                        style={{ width: `${p.score}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap justify-between gap-2 text-xs text-on-surface-variant">
                      <span>{p.leftNote}</span>
                      <span className="font-mono tabular-nums">{p.rightNote}</span>
                    </div>
                  </div>
                ));
              })()}
            </div>

            {/* Checklist completa colapsável */}
            <div className="border-t border-outline-variant pt-4">
              <button
                type="button"
                onClick={() => setShowChecklist((v) => !v)}
                aria-expanded={showChecklist}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
              >
                <span>
                  Ver checklist completa ({criteriaMetCount}/{totalChecksCount} critérios)
                </span>
                <Icon icon={showChecklist ? ChevronUp : ChevronDown} size={14} />
              </button>

              {showChecklist && (
                <ul className="mt-3 divide-y divide-outline-variant rounded-xl border border-outline-variant bg-surface-container-low/50 px-3">
                  {result.checks.map((check) => {
                    const href = CRITERION_DEFAULT_HREF[check.key];
                    return (
                      <li
                        key={check.key}
                        className="flex flex-col justify-between gap-2 py-3 text-sm sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <div
                            aria-hidden="true"
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${check.passed
                                ? "border-success/25 bg-success/10 text-success"
                                : "border-outline-variant bg-surface-container text-on-surface-variant"
                              }`}
                          >
                            <Icon
                              icon={check.passed ? Check : Circle}
                              size={12}
                              className={check.passed ? "stroke-[2.5]" : ""}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-on-surface">
                              {CRITERION_LABEL[check.key] ?? check.key}
                            </p>
                            <p className="mt-0.5 text-xs text-on-surface-variant">{check.message}</p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-xs uppercase ${check.passed
                                ? "bg-success/10 text-success"
                                : "bg-surface-container text-on-surface-variant"
                              }`}
                          >
                            {check.passed ? "Cumprido" : "Pendente"}
                          </span>
                          {!check.passed && (
                            <button
                              type="button"
                              onClick={() => handleCtaClick(href)}
                              className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container px-2.5 py-1 font-sans text-xs font-semibold text-primary hover:bg-surface-container-high"
                            >
                              Resolver
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Histórico de Medições + Dados Opcionais (SSI & Auto-nomeação) */}
          <section
            ref={manualFormRef}
            className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container"
            data-purpose="manual-sync-form"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant bg-surface-container-low px-5 py-3.5">
              <div>
                <h2 className="font-serif text-base font-medium text-on-surface">
                  Dados Opcionais &amp; Histórico de Medições
                </h2>
                <p className="text-xs text-on-surface-variant">
                  SSI autorreportado (0–100) e registo de auto-nomeação para elegibilidade M5
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManualForm((v) => !v)}
                aria-expanded={showManualForm}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface hover:bg-surface-container-high"
              >
                <span>{showManualForm ? "Ocultar formulário" : "Atualizar SSI / Auto-nomeação"}</span>
                <Icon icon={showManualForm ? ChevronUp : ChevronDown} size={14} />
              </button>
            </div>

            {snapshots.length > 0 && (
              <div className="border-b border-outline-variant/60 px-5 py-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                    Evolução ({snapshots.length} medições)
                  </span>
                  <span className="font-mono text-xs text-on-surface-variant">Persistido na conta</span>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {[...snapshots].reverse().map((s, i) => (
                    <div
                      key={s.id}
                      className="flex shrink-0 items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                        {new Date(s.computedAt).toLocaleDateString("pt-PT")}
                      </span>
                      <span className="font-serif font-medium text-on-surface">
                        {LEVEL_CONFIG[s.level]?.code ?? s.level}
                      </span>
                      {s.selfReportedSSI !== null && (
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs tabular-nums text-primary">
                          SSI: {s.selfReportedSSI}
                        </span>
                      )}
                      {i < snapshots.length - 1 && <span className="text-on-surface-variant">→</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showManualForm && (
              <div className="grid grid-cols-1 items-end gap-4 p-5 md:grid-cols-12">
                <div className="md:col-span-7">
                  <label className="mb-1.5 block text-xs font-medium text-on-surface" htmlFor="ssi-score">
                    SSI do LinkedIn (Social Selling Index 0–100) — opcional:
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
                    aria-invalid={ssiError !== null}
                    aria-describedby={ssiError ? "ssi-score-error ssi-score-note" : "ssi-score-note"}
                    className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2 font-mono text-sm text-on-surface transition-colors placeholder:text-outline focus:border-primary"
                  />
                  {ssiError && (
                    <span id="ssi-score-error" role="alert" className="mt-1 block font-mono text-xs text-error">
                      {ssiError}
                    </span>
                  )}
                  <p id="ssi-score-note" className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                    Nota: Em contas sem Sales Navigator,{" "}
                    <span className="font-mono text-on-surface">linkedin.com/sales/ssi</span>{" "}
                    pode mostrar estado vazio. Se conseguires consultar o número, regista-o aqui; a Escala Ghost continua a ser calculada pela tua atividade editorial real.
                  </p>
                </div>

                <div className="flex flex-col justify-end gap-3 md:col-span-5">
                  <label
                    htmlFor="self-nomination-checkbox"
                    className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-on-surface"
                  >
                    <input
                      ref={nominationRef}
                      id="self-nomination-checkbox"
                      type="checkbox"
                      checked={nomination}
                      onChange={(e) => setNomination(e.target.checked)}
                      className="h-4 w-4 rounded border-outline-variant bg-surface text-primary focus:ring-primary"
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
                    aria-describedby={ssiError ? "ssi-score-error" : undefined}
                    className="flex min-h-[36px] w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                  >
                    <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
                    <span>{loading ? "A recalcular..." : "Recalcular Maturidade"}</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          <EditorialEquityCard onNavigate={setPage} />
        </>
      )}
    </div>
  );
}
