import React, { useRef, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Brain,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  HelpCircle,
  Loader2,
  PieChart,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  Upload,
  Users,
} from "lucide-react";
import { parseBannedFramings, useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import { estadoGate } from "./lib/copy";
import { parseSsi } from "./lib/ssi";
import { generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import Icon from "./components/Icon";
import type { ContentItem, ContentGateResult, PersonaType, Profile, StoryCategory } from "@ghost/domain";
import { redactImportedProfile } from "@ghost/domain";

// Tipos de arquétipos alinhados ao design system Warm Obsidian
interface ArchetypeOption {
  id: string;
  persona: PersonaType;
  categoryTag: string;
  title: string;
  description: string;
  cadence: string;
  icon: React.ComponentType<{ className?: string }>;
  isRecommended?: boolean;
}

const ARCHETYPES: ArchetypeOption[] = [
  {
    id: "tech_founder",
    persona: "P4",
    categoryTag: "Visionário & Operacional",
    title: "Tech Founder / C-Level",
    description: "Foco em lições de escala, cultura de produto, engenharia e decisões executivas de alto risco.",
    cadence: "3 posts/sem",
    icon: Terminal,
    isRecommended: true,
  },
  {
    id: "growth_gtm",
    persona: "P3",
    categoryTag: "Estratégico",
    title: "Growth & Go-To-Market",
    description: "Narrativas sobre aquisição, métricas de retenção, playbooks de receita e tração B2B escalável.",
    cadence: "Playbooks & Dados",
    icon: TrendingUp,
  },
  {
    id: "vc_investor",
    persona: "P4",
    categoryTag: "Mercado & Tese",
    title: "Venture Capital & Investor",
    description: "Análises macroeconómicas, teses de investimento, memos de due diligence e tendências de ecossistema.",
    cadence: "Teses Long-form",
    icon: PieChart,
  },
  {
    id: "domain_expert",
    persona: "P3",
    categoryTag: "Autoridade Técnica",
    title: "Domain Expert & Specialist",
    description: "Desmistificação de problemas complexos, artigos aprofundados e takeaways táticos sem buzzwords.",
    cadence: "Tutoriais & Análise",
    icon: Award,
  },
  {
    id: "contrarian",
    persona: "P2",
    categoryTag: "Desafio ao Status Quo",
    title: "Contrarian Thinker",
    description: "Provocação intelectual, desmontagem de dogmas corporativos e debates polarizadores de alto dwell time.",
    cadence: "Opinião & Debate",
    icon: Brain,
  },
  {
    id: "culture_builder",
    persona: "P2",
    categoryTag: "Pessoas & Execução",
    title: "Operator & Culture Builder",
    description: "Liderança empática, hiring, frameworks de autonomia de equipas e gestão sem microgestão.",
    cadence: "Frameworks de Gestão",
    icon: Users,
  },
];

const TONE_PRESETS = [
  { label: "Neutro & Equilibrado", value: "neutro e ponderado" },
  { label: "Afirmativo & Confiante", value: "afirmativo e confiante" },
  { label: "Analítico & Rigoroso", value: "analítico e com dados" },
  { label: "Narrativo & Introspectivo", value: "vulnerável e de bastidores" },
];

const STORY_CATEGORIES: { value: StoryCategory; label: string }[] = [
  { value: "win", label: "Resultado / Vitória" },
  { value: "learning", label: "Aprendizagem" },
  { value: "decision", label: "Decisão Estratégica" },
  { value: "team", label: "Equipa & Cultura" },
  { value: "failure", label: "Erro & Lição" },
  { value: "vision", label: "Visão de Futuro" },
  { value: "brand", label: "Marca & Valores" },
];

export default function OnboardingPage() {
  const onboarding = useOnboardingStore();
  const appState = useAppStore();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [importedProfile, setImportedProfile] = useState<{
    headline: string;
    summary: string;
    industry: string;
    location: string;
  } | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Auto-preenche o nome caso o utilizador tenha entrado via LinkedIn
  useEffect(() => {
    if (appState.user?.name && !onboarding.name) {
      useOnboardingStore.setState({ name: appState.user.name });
    }
  }, [appState.user?.name, onboarding.name]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      // Validar SSI se preenchido (inteiro 0-100; rejeita decimais — SSI-01).
      const ssiRaw = onboarding.ssi.trim();
      let ssiValue: number | null = null;
      if (ssiRaw !== "") {
        const parsed = parseSsi(ssiRaw);
        if (!parsed.ok) throw new Error(parsed.error);
        ssiValue = parsed.value;
      }
      const store = appState.store;
      let ws = appState.workspace;

      // FASE 2: o perfil editorial é o que o ai-gateway lê server-side e injeta
      // no prompt (nicho, público prioritário, frases banidas). Sem isto, o
      // onboarding continuava a capturar dados que morriam no browser.
      const profilePatch = {
        niche: onboarding.niche.trim(),
        audiencePriority: onboarding.audiencePriority.trim(),
        bannedFramings: parseBannedFramings(onboarding.bannedFramings),
      };

      if (onboarding.isRecalibrating && ws) {
        // Recalibração de workspace existente
        ws = await store.updateWorkspace(ws.id, {
          name: onboarding.name.trim() || ws.name,
          persona: onboarding.persona,
          voice: {
            ...ws.voice,
            tone: onboarding.tone.trim() || ws.voice.tone,
            audience: onboarding.goals.trim() || ws.voice.audience,
          },
          profile: profilePatch,
        });
        appState.setWorkspace(ws);
      } else {
        // Novo workspace
        ws = await store.createWorkspace({
          name: onboarding.name || "A Minha Marca",
          persona: onboarding.persona,
          voice: {
            tone: onboarding.tone || "afirmativo e confiante",
            audience: onboarding.goals || "Líderes de tecnologia e inovação",
            language: "pt-PT",
            volume: "medium",
            preferredHook: null,
            offLimitsTopics: [],
          },
          profile: profilePatch,
          selfReportedSSI: ssiValue,
          ownerId: appState.user?.id,
        });
        appState.setWorkspace(ws);
      }

      const rule = await store.createRedactionRule({
        workspaceId: ws.id,
        forbiddenTerm: onboarding.redactionForbidden,
        substituteTerm: onboarding.redactionSubstitute,
      });

      const story = await store.createStory({
        workspaceId: ws.id,
        title: onboarding.storyTitle,
        context: onboarding.storyContext,
        fact: onboarding.storyFact,
        number: onboarding.storyNumber || undefined,
        categories: [onboarding.storyCategory],
      });

      // FASE 2: o número que o utilizador escreveu na história é registado
      // também no banco de evidências. Sem este passo o produto ficava
      // incoerente consigo próprio: o onboarding pedia um resultado real, a
      // história guardava-o, e o gate de geração recusava-o por não ter
      // evidência registada. As duas entidades continuam separadas por desenho
      // (uma história é matéria narrativa, uma evidência é uma afirmação
      // verificável); o que partilham é a origem, que é o próprio utilizador.
      const declaredNumber = onboarding.storyNumber.trim();
      if (declaredNumber) {
        await store.createEvidence({
          workspaceId: ws.id,
          claim: onboarding.storyTitle.trim() || onboarding.storyFact.trim(),
          number: declaredNumber,
          source: "declarado por mim no onboarding",
          date: new Date().toISOString().slice(0, 10),
        });
      }

      const kwProfile = await store.getKeywordProfile(ws.id);
      const generated = generateFirstDraft({
        workspaceId: ws.id,
        story: {
          title: story.title,
          context: story.context,
          fact: story.fact,
          number: story.number,
          categories: story.categories,
        },
        keywords: kwProfile?.priorityKeywords ?? ["liderança", "estratégia"],
        voice: ws.voice,
        redactionRules: [rule],
      });

      const saved = await store.saveDraft(generated);
      setDraft(saved);
      appState.setDraft(saved);

      // Auditoria básica de perfil — usa dados do CSV se o utilizador importou.
      //
      // AUDITORIA 2026-09-19: o texto importado passa pelas MESMAS regras de
      // redação que o texto escrito à mão. O `Summary` do Profile.csv é onde o
      // nome do empregador aparece com mais frequência, e até aqui entrava em
      // claro na base de dados e seguia daí para o prompt da IA — a regra que o
      // utilizador acabava de definir duas etapas antes, no mesmo ecrã, não lhe
      // era aplicada.
      const now = new Date().toISOString();
      const { profile: safeImported, redactedFields } = redactImportedProfile(
        {
          headline: importedProfile?.headline,
          summary: importedProfile?.summary,
          industry: importedProfile?.industry,
          location: importedProfile?.location,
        },
        [rule],
      );
      if (redactedFields.length > 0) {
        setCsvFeedback({
          ok: true,
          message: `Perfil importado. As tuas regras de confidencialidade foram aplicadas a: ${redactedFields.join(", ")}.`,
        });
      }
      const stubProfile: Profile = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        fullName: appState.user?.name || ws.name,
        photoUrl: appState.user?.avatarUrl,
        headline: safeImported.headline || "",
        summary: safeImported.summary || "",
        industry: safeImported.industry || undefined,
        location: safeImported.location || undefined,
        profileDataSource: importedProfile ? "csv_import" : "manual",
        profileImportedAt: importedProfile ? now : undefined,
        experience: [],
        skills: [],
        languages: [],
        createdAt: now,
        updatedAt: now,
      };
      await store.saveProfile(stubProfile);
      const audit = await store.auditProfile(stubProfile);
      appState.setAudit(audit);

      onboarding.markDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  // Determinar passo numérico ativo (1, 2 ou 3)
  const currentStepNumber =
    onboarding.step === "conta" ? 1 : onboarding.step === "redacao" ? 2 : 3;

  // Renderização do rascunho gerado (conclusão do onboarding)
  if (draft) {
    return (
      <div className="relative min-h-screen bg-background text-on-background">
        <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
          <div className="absolute -top-[20%] left-1/2 -translate-x-1/2 w-[900px] h-[500px] bg-primary/10 blur-[130px] rounded-full" />
        </div>

        <main className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 pt-12 pb-24">
          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-8 shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-3 border-b border-outline-variant/30 pb-6 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/30">
                <Icon icon={CheckCircle2} size={22} className="text-primary" />
              </div>
              <div>
                <h2 className="font-serif text-2xl font-bold text-on-surface">
                  Primeiro Rascunho Editorial Gerado
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Verificado contra os critérios do gate editorial
                </p>
              </div>
            </div>

            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-on-surface-variant">Status do Gate:</span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold ${
                    draft.gate.status === "approved"
                      ? "bg-secondary-container/30 text-tertiary border border-tertiary/40"
                      : "bg-error-container/30 text-error border border-error/40"
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  {estadoGate(draft.gate.status)}
                </span>
                <span className="text-xs text-on-surface-variant">
                  ({draft.gate.failedReasons.length === 0
                    ? "100% dos checks aprovados"
                    : `${draft.gate.failedReasons.length} critério(s) pendente(s)`})
                </span>
              </div>
              <SourceBadge source={draft.item.source} />
            </div>

            {/* Visualizador Editorial do Post */}
            <div className="mb-6 rounded-xl border border-outline-variant/40 bg-surface-container p-6 shadow-inner">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant/20 pb-3">
                <span className="font-mono text-xs uppercase tracking-widest text-primary">
                  Prévia Executiva
                </span>
                <span className="font-mono text-xs text-outline">LinkedIn Format</span>
              </div>
              <p className="font-serif text-base leading-relaxed text-on-surface whitespace-pre-wrap">
                {draft.item.body}
              </p>
            </div>

            <div className="mb-8">
              <GateResult gate={draft.gate} />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-outline-variant/30">
              <button
                onClick={() => useAppStore.getState().setPage("architect")}
                className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/50 px-5 py-3 font-sans text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                <span>Auditar o meu perfil agora</span>
              </button>
              <button
                onClick={() => useAppStore.getState().setPage("dashboard")}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all hover:bg-primary/90 active:scale-[0.98]"
              >
                <span>Aceder ao Dashboard Editorial</span>
                <Icon icon={ArrowRight} size={16} />
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-background text-on-background flex flex-col antialiased">
      {/* Background Warm Subtle Radial Ambient */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-[20%] left-1/2 -translate-x-1/2 w-[900px] h-[500px] bg-primary/10 blur-[130px] rounded-full" />
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 w-full border-b border-outline-variant/30 bg-surface-container-low/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-outline-variant bg-surface-container font-serif text-base font-bold text-primary">
                G
              </div>
              <span className="font-serif text-xl font-bold tracking-tight text-primary">
                Ghost Profile
              </span>
            </div>
            <div className="hidden sm:block h-4 w-px bg-outline-variant/40" />
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant/50 font-mono text-[11px] text-outline uppercase tracking-wider">
              {onboarding.isRecalibrating ? "Recalibração" : `Passo ${currentStepNumber} de 3`}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-8">
            <button
              onClick={() => useOnboardingStore.setState({ step: "conta" })}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 1
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 1
                    ? "text-tertiary hover:text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 1 ? (
                <Check className="h-3.5 w-3.5 text-tertiary" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              )}
              <span>1. Conta & Persona</span>
            </button>

            <button
              onClick={() => {
                if (onboarding.name.trim() && onboarding.goals.trim()) {
                  useOnboardingStore.setState({ step: "redacao" });
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 2
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 2
                    ? "text-tertiary hover:text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 2 ? (
                <Check className="h-3.5 w-3.5 text-tertiary" />
              ) : currentStepNumber === 2 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>2. Proteção & Redação</span>
            </button>

            <button
              onClick={() => {
                if (onboarding.name.trim() && onboarding.goals.trim() && onboarding.redactionForbidden.trim()) {
                  useOnboardingStore.setState({ step: "historia" });
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 3
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber === 3 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>3. História & Rascunho</span>
            </button>
          </nav>

          <div className="flex items-center gap-3">
            {onboarding.isRecalibrating ? (
              <button
                type="button"
                onClick={() => useAppStore.getState().setPage("dashboard")}
                className="rounded-xl border border-outline-variant/40 px-3.5 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                Voltar ao Dashboard
              </button>
            ) : (
              <span className="text-xs text-outline font-mono hidden sm:inline">
                Funciona offline
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-24">
        {/* Stepper Horizontal Node Bar */}
        <div className="mx-auto mb-8 w-full max-w-2xl">
          <div className="relative flex items-center justify-between">
            {/* Connecting Base Line */}
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[1px] bg-outline-variant/40 -z-0" />
            {/* Progress Fill Line */}
            <div
              className="absolute left-0 top-1/2 -translate-y-1/2 h-[2px] bg-primary -z-0 transition-all duration-300"
              style={{
                width: currentStepNumber === 1 ? "0%" : currentStepNumber === 2 ? "50%" : "100%",
              }}
            />

            {/* Step 1 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber > 1
                    ? "bg-primary/20 border border-primary text-primary"
                    : currentStepNumber === 1
                      ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                      : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                {currentStepNumber > 1 ? <Check className="h-4 w-4" /> : <span className="text-xs">1</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 1 ? "text-primary font-medium" : "text-outline"
                }`}
              >
                1. Conta
              </span>
            </div>

            {/* Step 2 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber > 2
                    ? "bg-primary/20 border border-primary text-primary"
                    : currentStepNumber === 2
                      ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                      : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                {currentStepNumber > 2 ? <Check className="h-4 w-4" /> : <span className="text-xs">2</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 2 ? "text-primary font-medium" : "text-outline"
                }`}
              >
                2. Proteção
              </span>
            </div>

            {/* Step 3 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber === 3
                    ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                    : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                <span className="text-xs">3</span>
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 3 ? "text-primary font-medium" : "text-outline"
                }`}
              >
                3. História
              </span>
            </div>
          </div>
        </div>

        {/* Global Error Banner if any */}
        {error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-xl border border-error/30 bg-surface-container p-4 text-sm text-error shadow-md"
          >
            <Icon icon={AlertTriangle} size={18} className="mt-0.5 shrink-0 text-error" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Editorial Card Container */}
        <section className="relative overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-low p-6 sm:p-10 shadow-2xl backdrop-blur-md">
          <div className="pointer-events-none absolute right-0 top-0 h-96 w-96 rounded-full bg-primary/5 blur-3xl" />

          {/* ========================================================================= */}
          {/* PASSO 1: CONTA, ARQUÉTIPOS E VOZ EXECUTIVA                                */}
          {/* ========================================================================= */}
          {onboarding.step === "conta" && (
            <div className="space-y-8">
              {/* Header com Perfil Conectado */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 border-b border-outline-variant/30 pb-8">
                <div className="max-w-xl">
                  <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
                    {onboarding.isRecalibrating ? "Recalibra a tua Persona" : "Define a tua Voz Executiva"}
                  </h1>
                  <p className="mt-2 text-sm text-on-surface-variant">
                    Escolhe o arquétipo e os pilares de pensamento que irão ancorar a tua autoridade e audiência no LinkedIn.
                  </p>
                </div>

                {/* Pill do Perfil Conectado (LinkedIn ou Local) */}
                <div className="flex items-center gap-3 self-start rounded-xl border border-outline-variant/40 bg-surface-container px-4 py-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-outline-variant/50 bg-surface-container-high">
                    {appState.user?.avatarUrl ? (
                      <img
                        src={appState.user.avatarUrl}
                        alt={appState.user.name || "LinkedIn"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-primary/20 font-bold text-primary">
                        in
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-xs font-semibold text-on-surface">
                        {appState.user?.name || onboarding.name || "Utilizador Executivo"}
                      </span>
                      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-sm bg-[#0077b5] text-[9px] font-bold text-white">
                        in
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-outline">
                      {appState.user?.email || "Conta local"}
                    </span>
                  </div>
                  <span title="Perfil Sincronizado">
                    <CheckCircle2 className="ml-1 h-4 w-4 text-tertiary" />
                  </span>
                </div>
              </div>

              {/* Informações Básicas de Identidade */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Nome da Conta / Marca Pessoal
                  </label>
                  <input
                    type="text"
                    value={onboarding.name}
                    onChange={(e) => useOnboardingStore.setState({ name: e.target.value })}
                    placeholder="Ex: A minha marca pessoal ou Luciano Amós"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    SSI do LinkedIn (0–100, Opcional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={onboarding.ssi}
                    onChange={(e) => useOnboardingStore.setState({ ssi: e.target.value })}
                    placeholder="Ex: 82 — deixa vazio se não tiveres acesso"
                    aria-label="SSI do LinkedIn (0 a 100)"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 text-[11px] text-on-surface-variant/60 leading-relaxed">
                    ℹ️ A página{" "}
                    <span className="font-mono">linkedin.com/sales/ssi</span>{" "}
                    ainda abre, mas em contas sem Sales Navigator mostra um aviso de
                    descontinuação e nenhum score. Se conseguires ver o teu, escreve-o aqui; se
                    não, deixa vazio — o Ghost Profile acompanha o teu progresso pela tua
                    atividade registada, que é uma métrica própria e não o SSI do LinkedIn.
                  </p>
                </div>
              </div>

              {/* ── ATALHOS LINKEDIN & IMPORTAÇÃO DE PERFIL ── */}
              <div className="rounded-xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4">
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="h-4 w-4 text-primary" />
                  <span className="font-mono text-xs uppercase tracking-wider text-outline font-semibold">
                    Dados do Perfil LinkedIn
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Copia manualmente os campos abaixo do teu perfil LinkedIn, ou importa o{" "}
                  <code className="font-mono text-[11px] bg-surface-container px-1 py-0.5 rounded">Profile.csv</code>{" "}
                  do export oficial para acelerar o preenchimento.
                </p>

                {/* Atalhos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href="https://www.linkedin.com/in/me/edit/intro/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary/40 hover:bg-surface-container-high transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-primary shrink-0" />
                    <div>
                      <span className="font-semibold block">Editar Perfil LinkedIn</span>
                      <span className="text-on-surface-variant">
                        Copia: <strong>Headline</strong> e <strong>About</strong>
                      </span>
                    </div>
                  </a>
                  <a
                    href="https://www.linkedin.com/analytics/profile-views/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary/40 hover:bg-surface-container-high transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-primary shrink-0" />
                    <div>
                      <span className="font-semibold block">Analytics do Perfil</span>
                      <span className="text-on-surface-variant">Visualizações e impressões</span>
                    </div>
                  </a>
                </div>

                {/* Import CSV */}
                <div className="pt-1">
                  <p className="text-[11px] text-on-surface-variant mb-2">
                    Já tens o export de dados do LinkedIn?{" "}
                    <a
                      href="https://www.linkedin.com/mypreferences/d/download-my-data"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      Descarrega aqui
                    </a>{" "}
                    e importa o ficheiro{" "}
                    <code className="font-mono text-[11px] bg-surface-container px-1 rounded">Profile.csv</code>:
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => csvInputRef.current?.click()}
                      disabled={csvImporting}
                      className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/8 px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {csvImporting ? "A importar..." : "Importar Profile.csv"}
                    </button>
                    <input
                      ref={csvInputRef}
                      type="file"
                      accept=".csv"
                      className="hidden"
                      aria-label="Importar Profile.csv do LinkedIn"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setCsvImporting(true);
                        setCsvFeedback(null);
                        try {
                          const { parseLinkedInProfileCsv } = await import("./lib/linkedinCsvImport");
                          const result = await parseLinkedInProfileCsv(file);
                          if (!result.ok) {
                            setCsvFeedback({ ok: false, message: result.error });
                          } else {
                            if (result.headline && !onboarding.name) {
                              useOnboardingStore.setState({ name: result.headline });
                            }
                            // Guardar para uso no handleGenerate (stubProfile)
                            setImportedProfile({
                              headline: result.headline,
                              summary: result.summary,
                              industry: result.industry,
                              location: result.location,
                            });
                            const discarded = result.discardedFields;
                            const discardMsg = discarded.length > 0
                              ? ` Campos descartados por privacidade: ${discarded.join(", ")}.`
                              : "";
                            setCsvFeedback({
                              ok: true,
                              message: `Perfil importado com sucesso: Headline, About, Industry e Localização preenchidos.${discardMsg}`,
                            });
                          }
                        } catch {
                          setCsvFeedback({ ok: false, message: "Erro inesperado ao processar o ficheiro." });
                        } finally {
                          setCsvImporting(false);
                          if (csvInputRef.current) csvInputRef.current.value = "";
                        }
                      }}
                    />
                  </div>
                  {csvFeedback && (
                    <div className={`mt-2 flex items-start gap-2 rounded-lg px-3 py-2 text-[11px] ${
                      csvFeedback.ok
                        ? "bg-tertiary/10 border border-tertiary/30 text-tertiary"
                        : "bg-error/10 border border-error/30 text-error"
                    }`}>
                      {csvFeedback.ok
                        ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        : <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />}
                      <span>{csvFeedback.message}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Grid Bento de 6 Arquétipos Editoriais */}
              <div className="pt-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-outline">
                      Arquétipo Central
                    </span>
                    <h2 className="font-serif text-lg font-semibold text-on-surface">
                      Qual é a tua lente editorial primária?
                    </h2>
                  </div>
                  <span className="hidden font-mono text-[11px] text-primary sm:block">
                    Persona: {onboarding.persona} Ativa
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {ARCHETYPES.map((arch) => {
                    const isSelected = onboarding.persona === arch.persona;
                    const ArchIcon = arch.icon;
                    return (
                      <div
                        key={arch.id}
                        onClick={() => useOnboardingStore.setState({ persona: arch.persona })}
                        className={`group relative flex cursor-pointer flex-col justify-between rounded-xl p-5 transition-all duration-200 ${
                          isSelected
                            ? "border-2 border-primary bg-surface-container shadow-[0_0_20px_rgba(204,120,92,0.18)]"
                            : "border border-outline-variant/40 bg-surface-container hover:border-primary/40 hover:bg-surface-container-high"
                        }`}
                      >
                        <div>
                          <div className="mb-3 flex items-start justify-between">
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-lg border ${
                                isSelected
                                  ? "border-primary/30 bg-primary/10 text-primary"
                                  : "border-outline-variant/40 bg-surface-container-highest text-on-surface-variant group-hover:text-primary"
                              }`}
                            >
                              <ArchIcon className="h-5 w-5" />
                            </div>
                            {isSelected ? (
                              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-on-primary shadow-sm">
                                <Check className="h-3 w-3 font-bold" />
                              </div>
                            ) : (
                              <div className="h-5 w-5 rounded-full border border-outline-variant/60" />
                            )}
                          </div>

                          <div className="mb-1">
                            <span
                              className={`font-mono text-[10px] uppercase tracking-wider ${
                                isSelected ? "text-primary" : "text-outline"
                              }`}
                            >
                              {arch.categoryTag}
                            </span>
                            <h3 className="mt-0.5 font-sans text-sm font-semibold text-on-surface">
                              {arch.title}
                            </h3>
                          </div>

                          <p className="font-sans text-xs leading-relaxed text-on-surface-variant">
                            {arch.description}
                          </p>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-outline-variant/30 pt-3">
                          <span className="font-mono text-[10px] text-outline">{arch.cadence}</span>
                          {arch.isRecommended && (
                            <span className="font-mono text-[10px] text-primary">Recomendado</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Intensidade & Presets de Tom de Voz */}
              <div className="border-t border-outline-variant/30 pt-6">
                <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-outline">
                      Intensidade & Frequência do Tom
                    </span>
                    <p className="text-xs text-on-surface-variant">
                      Como a IA deve modular a assertividade e o calor literário dos teus rascunhos?
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-primary">
                    Tom: {onboarding.tone || "afirmativo e confiante"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {TONE_PRESETS.map((t) => {
                    const isSelected = onboarding.tone === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => useOnboardingStore.setState({ tone: t.value })}
                        className={`flex items-center gap-2 rounded-xl px-4 py-2 font-sans text-xs font-medium transition-all ${
                          isSelected
                            ? "border border-primary bg-primary/15 text-primary shadow-[0_0_12px_rgba(207,122,94,0.15)]"
                            : "border border-outline-variant/40 bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isSelected ? "bg-primary" : "bg-outline"
                          }`}
                        />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Objetivos & Público-Alvo */}
              <div className="border-t border-outline-variant/30 pt-6">
                <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  Público-Alvo & Objetivos Editoriais
                </label>
                <textarea
                  rows={2}
                  value={onboarding.goals}
                  onChange={(e) => useOnboardingStore.setState({ goals: e.target.value })}
                  placeholder="Ex: Gestores de equipa técnica, Founders de startups B2B e Investidores seed..."
                  className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                />
              </div>

              {/* Fase 2 — camada de dados do motor: nicho (Topic DNA) e o
                  público que fala PRIMEIRO. Cruzados com o nível de carreira
                  (a persona P1–P5 escolhida acima), são isto que faz o mesmo
                  motor escrever de forma diferente para perfis diferentes. */}
              <div className="grid gap-6 border-t border-outline-variant/30 pt-6 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Nicho / Topic DNA
                  </label>
                  <input
                    type="text"
                    value={onboarding.niche}
                    onChange={(e) => useOnboardingStore.setState({ niche: e.target.value })}
                    placeholder="Ex: segurança corporativa e gestão de risco"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[10px] text-outline/70">
                    A área em que queres ser lido como referência.
                  </p>
                </div>
                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Público Prioritário
                  </label>
                  <input
                    type="text"
                    value={onboarding.audiencePriority}
                    onChange={(e) =>
                      useOnboardingStore.setState({ audiencePriority: e.target.value })
                    }
                    placeholder="Ex: CISOs de empresas cotadas"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[10px] text-outline/70">
                    A quem falas primeiro, quando só podes escolher um.
                  </p>
                </div>
              </div>

              {/* Rodapé de Ação do Passo 1 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <p className="font-mono text-[11px] text-outline/70 text-center sm:text-left">
                  Podes recalibrar a tua persona e tom de voz a qualquer momento nas definições do workspace.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    if (onboarding.name.trim() && onboarding.goals.trim()) {
                      onboarding.setAccount(
                        onboarding.name,
                        onboarding.persona,
                        onboarding.goals,
                        onboarding.tone,
                      );
                    }
                  }}
                  disabled={!onboarding.name.trim() || !onboarding.goals.trim()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
                >
                  <span>Continuar para Proteção (Passo 2)</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* PASSO 2: PROTEÇÃO DE DADOS & ANONIMIZAÇÃO                                 */}
          {/* ========================================================================= */}
          {onboarding.step === "redacao" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant/30 pb-6">
                <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
                  Regras de Proteção & Anonimização
                </h1>
                <p className="mt-2 text-sm text-on-surface-variant">
                  Garante que nomes de clientes sigilosos, segredos industriais ou termos confidenciais são substituídos antes de qualquer post ir a público.
                </p>
              </div>

              {/* Callout Visual de Segurança */}
              <div className="flex items-start gap-3.5 rounded-xl border border-outline-variant/40 bg-surface-container p-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/30 text-primary">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="text-left">
                  <span className="font-sans text-sm font-semibold text-on-surface">
                    Blindagem Ativa contra Vazamento de NDA
                  </span>
                  <p className="mt-1 font-sans text-xs leading-relaxed text-on-surface-variant">
                    O Ghost Profile aplica filtragem determinística de termos sensíveis localmente no seu computador. Os termos proibidos são higienizados antes do processamento pela IA.
                  </p>
                </div>
              </div>

              {/* Campos da Regra de Redação */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Termo Proibido / Confidencial
                    </label>
                    <span className="font-mono text-[10px] text-error">Obrigatório</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.redactionForbidden}
                    onChange={(e) => useOnboardingStore.setState({ redactionForbidden: e.target.value })}
                    placeholder="Ex: Nome da Empresa Secreta ou Cliente X"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[11px] text-outline">
                    Qualquer menção a este termo será censurada automaticamente.
                  </p>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Termo Substituto Amigável
                    </label>
                    <span className="font-mono text-[10px] text-outline">Opcional</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.redactionSubstitute}
                    onChange={(e) => useOnboardingStore.setState({ redactionSubstitute: e.target.value })}
                    placeholder="Ex: uma scale-up europeia de fintech"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[11px] text-outline">
                    Texto que será exibido no lugar do termo proibido.
                  </p>
                </div>
              </div>

              {/* Fase 2 — frases e enquadramentos banidos. Distinto do termo
                  confidencial acima: aquele é sobre segredos (o que não pode
                  sair), este é sobre ângulos que o utilizador recusa (como não
                  quer ser lido). */}
              <div className="border-t border-outline-variant/30 pt-6">
                <div className="mb-2 flex items-center justify-between">
                  <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Frases e Enquadramentos Banidos
                  </label>
                  <span className="font-mono text-[10px] text-outline">Opcional · um por linha</span>
                </div>
                <textarea
                  rows={3}
                  value={onboarding.bannedFramings}
                  onChange={(e) => useOnboardingStore.setState({ bannedFramings: e.target.value })}
                  placeholder={"Ex:\nguru\nhustle\ncase study disfarçado de lição"}
                  className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                />
                <p className="mt-1.5 font-mono text-[11px] text-outline">
                  Ângulos e expressões que nunca queres ver no teu conteúdo. O gerador recusa-os.
                </p>
              </div>

              {/* Rodapé de Ação do Passo 2 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "conta" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-outline-variant/40 px-5 py-2.5 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 1</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onboarding.redactionForbidden.trim()) {
                      onboarding.setRedaction(
                        onboarding.redactionForbidden,
                        onboarding.redactionSubstitute,
                      );
                    }
                  }}
                  disabled={!onboarding.redactionForbidden.trim()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
                >
                  <span>Continuar para História (Passo 3)</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* PASSO 3: HISTÓRIA ÂNCORA & GERAÇÃO DO PRIMEIRO RASCUNHO                    */}
          {/* ========================================================================= */}
          {onboarding.step === "historia" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant/30 pb-6">
                <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
                  Conta uma História de Impacto
                </h1>
                <p className="mt-2 text-sm text-on-surface-variant">
                  A nossa inteligência editorial transforma um acontecimento real numa narrativa com a estrutura de 3 atos (Gancho, Desenvolvimento, Conclusão) validada pelo Gate.
                </p>
              </div>

              {/* Formulário de 3 Atos */}
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Título ou Tema Central
                    </label>
                    <input
                      type="text"
                      value={onboarding.storyTitle}
                      onChange={(e) => onboarding.setStory({ storyTitle: e.target.value })}
                      placeholder="Ex: Como reduzimos em 60% as reuniões na equipa"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Categoria Narrativa
                    </label>
                    <select
                      value={onboarding.storyCategory}
                      onChange={(e) =>
                        onboarding.setStory({ storyCategory: e.target.value as StoryCategory })
                      }
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                    >
                      {STORY_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Contexto (O Cenário Inicial)
                    </label>
                    <textarea
                      rows={3}
                      value={onboarding.storyContext}
                      onChange={(e) => onboarding.setStory({ storyContext: e.target.value })}
                      placeholder="O que estava a acontecer antes? Qual era a dor, bloqueio ou rotina antiga?"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Facto ou Ponto de Viragem (A Ação)
                    </label>
                    <textarea
                      rows={3}
                      value={onboarding.storyFact}
                      onChange={(e) => onboarding.setStory({ storyFact: e.target.value })}
                      placeholder="Qual foi a decisão tomada, mudança implementada ou resultado alcançado?"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Número / Métrica Quantitativa (Opcional mas Fortalece o Hook)
                    </label>
                    <span className="font-mono text-[10px] text-primary">Recomendado para Hook</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.storyNumber}
                    onChange={(e) => onboarding.setStory({ storyNumber: e.target.value })}
                    placeholder="Ex: -40% no tempo até autonomia real ou +120k ARR"
                    className="w-full max-w-md rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {/* Rodapé de Ação do Passo 3 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "redacao" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-outline-variant/40 px-5 py-2.5 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 2</span>
                </button>

                <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                  {!onboarding.canGenerate && (
                    <p className="font-mono text-[11px] text-[#e8a55a] text-center" role="status">
                      Preenche o título, contexto e facto para ativar a geração.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={!onboarding.canGenerate || generating}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-xl bg-primary-container px-7 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>A compor narrativa executiva...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Gerar Primeiro Rascunho Executivo</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Footer Executivo Fixo Discreto */}
      <footer className="w-full border-t border-outline-variant/30 bg-surface-container-low/90 py-3.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-tertiary animate-pulse" />
            <span className="font-mono text-[11px] text-on-surface-variant">
              Ghost Profile · configuração inicial
            </span>
          </div>
          <span className="font-mono text-[11px] text-outline hidden sm:inline">
            Sessão segura · gate editorial ativo
          </span>
        </div>
      </footer>
    </div>
  );
}
