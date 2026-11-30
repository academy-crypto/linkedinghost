import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { parseBannedFramings, useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import { estadoGate } from "./lib/copy";
import { parseSsi } from "./lib/ssi";
import { ARCHETYPES, archetypeById, archetypeVoiceSuggestion } from "./lib/archetypes";
import { generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import Icon from "./components/Icon";
import ProfileCsvImport from "./components/ProfileCsvImport";
import ProfileCard from "./components/ProfileCard";
import type {
  ContentItem,
  ContentGateResult,
  Profile,
  RedactableProfileFields,
  RedactionRule,
  StoryCategory,
} from "@ghost/domain";
import { redactImportedProfile, applyRedactionRules } from "@ghost/domain";
import { applyProfilePatch, emptyProfileFor, PROFILE_LIMITS, type ProfilePatch } from "./lib/profileMerge";
import { buildRedactionNotice } from "./lib/redactionNotice";

// Atalhos de tom de voz. O valor final é sempre texto livre (input no Passo 1):
// os presets do domínio que a Fase A sugere — P4 → "visão, concisão e liderança"
// — não são nenhum destes quatro.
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
  // P1-14: seletores granulares Zustand para evitar re-renders desnecessários.
  const step = useOnboardingStore((s) => s.step);
  const name = useOnboardingStore((s) => s.name);
  const persona = useOnboardingStore((s) => s.persona);
  const archetypeId = useOnboardingStore((s) => s.archetypeId);
  const goals = useOnboardingStore((s) => s.goals);
  const goalsSource = useOnboardingStore((s) => s.goalsSource);
  const tone = useOnboardingStore((s) => s.tone);
  const toneSource = useOnboardingStore((s) => s.toneSource);
  const headline = useOnboardingStore((s) => s.headline);
  const headlineSource = useOnboardingStore((s) => s.headlineSource);
  const niche = useOnboardingStore((s) => s.niche);
  const audiencePriority = useOnboardingStore((s) => s.audiencePriority);
  const bannedFramings = useOnboardingStore((s) => s.bannedFramings);
  const ssi = useOnboardingStore((s) => s.ssi);
  const redactionForbidden = useOnboardingStore((s) => s.redactionForbidden);
  const redactionSubstitute = useOnboardingStore((s) => s.redactionSubstitute);
  const storyTitle = useOnboardingStore((s) => s.storyTitle);
  const storyContext = useOnboardingStore((s) => s.storyContext);
  const storyFact = useOnboardingStore((s) => s.storyFact);
  const storyNumber = useOnboardingStore((s) => s.storyNumber);
  const storyCategory = useOnboardingStore((s) => s.storyCategory);
  const isRecalibrating = useOnboardingStore((s) => s.isRecalibrating);
  const setAccount = useOnboardingStore((s) => s.setAccount);
  const setRedaction = useOnboardingStore((s) => s.setRedaction);
  const setStory = useOnboardingStore((s) => s.setStory);
  const selectArchetype = useOnboardingStore((s) => s.selectArchetype);
  const setGoals = useOnboardingStore((s) => s.setGoals);
  const setTone = useOnboardingStore((s) => s.setTone);
  const setHeadline = useOnboardingStore((s) => s.setHeadline);
  const importHeadline = useOnboardingStore((s) => s.importHeadline);
  const markDone = useOnboardingStore((s) => s.markDone);

  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const setAppDraft = useAppStore((s) => s.setDraft);
  const setAudit = useAppStore((s) => s.setAudit);
  const setPage = useAppStore((s) => s.setPage);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);
  const [redactionNotice, setRedactionNotice] = useState<
    { ok: boolean; message: string } | null
  >(null);
  const [importedProfile, setImportedProfile] = useState<RedactableProfileFields | null>(null);
  const [profileCardOpen, setProfileCardOpen] = useState(false);
  // P1-10: múltiplos termos NDA como chips + opção explícita sem termos restritos.
  const [extraRedactionTerms, setExtraRedactionTerms] = useState<
    Array<{ forbidden: string; substitute: string }>
  >([]);
  const [noRestrictedTerms, setNoRestrictedTerms] = useState(false);
  // P1-10: divulgação progressiva no Passo 1 (SSI, CSV, Nicho e Público Prioritário).
  const [optionalStep1Open, setOptionalStep1Open] = useState(false);
  // P1-10: feedback claro quando o utilizador tenta aceder a um passo bloqueado.
  const [stepBlockedNotice, setStepBlockedNotice] = useState<string | null>(null);

  const ssiRaw = ssi.trim();
  const ssiParse = parseSsi(ssiRaw);
  const ssiError = ssiRaw !== "" && !ssiParse.ok ? ssiParse.error : null;

  const podeSairDoPasso1 =
    name.trim() !== "" && goals.trim() !== "" && ssiError === null;

  const allRedactionTerms = useMemo(() => {
    if (noRestrictedTerms) return [];
    const list = [...extraRedactionTerms];
    const currentForbidden = redactionForbidden.trim();
    if (
      currentForbidden &&
      !list.some((item) => item.forbidden.toLowerCase() === currentForbidden.toLowerCase())
    ) {
      list.push({
        forbidden: currentForbidden,
        substitute: redactionSubstitute.trim(),
      });
    }
    return list;
  }, [noRestrictedTerms, extraRedactionTerms, redactionForbidden, redactionSubstitute]);

  const podeSairDoPasso2 = noRestrictedTerms || allRedactionTerms.length > 0;

  const canGenerateNow = Boolean(
    goals.trim() &&
      podeSairDoPasso2 &&
      storyTitle.trim() &&
      storyContext.trim() &&
      storyFact.trim(),
  );

  const step1MissingReason = useMemo(() => {
    const missing: string[] = [];
    if (!name.trim()) missing.push("Nome da conta");
    if (!goals.trim()) missing.push("Para quem escreves (ou escolhe um perfil)");
    if (ssiError) missing.push("corrige o valor de SSI");
    return missing.length > 0 ? `Falta preencher: ${missing.join(", ")}.` : null;
  }, [name, goals, ssiError]);

  const step2MissingReason = !podeSairDoPasso2
    ? "Indica pelo menos um termo confidencial ou seleciona «Não tenho termos restritos por agora»."
    : null;

  useEffect(() => {
    setStepBlockedNotice(null);
  }, [step, podeSairDoPasso1, podeSairDoPasso2]);

  const handleAddRedactionTerm = () => {
    const forbidden = redactionForbidden.trim();
    if (!forbidden) return;
    const substitute = redactionSubstitute.trim();
    setNoRestrictedTerms(false);
    setExtraRedactionTerms((prev) => {
      if (prev.some((item) => item.forbidden.toLowerCase() === forbidden.toLowerCase())) {
        return prev;
      }
      return [...prev, { forbidden, substitute }];
    });
    useOnboardingStore.setState({ redactionForbidden: "", redactionSubstitute: "" });
  };

  const handleRemoveRedactionTerm = (forbidden: string) => {
    setExtraRedactionTerms((prev) => prev.filter((item) => item.forbidden !== forbidden));
  };

  const handleSelectArchetype = (arch: (typeof ARCHETYPES)[number]) => {
    const suggestion = archetypeVoiceSuggestion(arch);
    selectArchetype(arch.id, arch.persona, suggestion.tone, suggestion.goals);
  };

  const archetypeSelecionado = archetypeById(archetypeId);

  // Auto-preenche o nome caso o utilizador tenha entrado via LinkedIn
  useEffect(() => {
    if (user?.name && !name) {
      useOnboardingStore.setState({ name: user.name });
    }
  }, [user?.name, name]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const ssiRawValue = ssi.trim();
      let ssiValue: number | null = null;
      if (ssiRawValue !== "") {
        const parsed = parseSsi(ssiRawValue);
        if (!parsed.ok) throw new Error(parsed.error);
        ssiValue = parsed.value;
      }
      let ws = workspace;

      const profilePatch = {
        niche: niche.trim(),
        audiencePriority: audiencePriority.trim(),
        bannedFramings: parseBannedFramings(bannedFramings),
      };

      if (isRecalibrating && ws) {
        ws = await store.updateWorkspace(ws.id, {
          name: name.trim() || ws.name,
          persona,
          voice: {
            ...ws.voice,
            tone: tone.trim() || ws.voice.tone,
            audience: goals.trim() || ws.voice.audience,
          },
          profile: profilePatch,
        });
        setWorkspace(ws);
      } else {
        ws = await store.createWorkspace({
          name: name || "A Minha Marca",
          persona,
          voice: {
            tone: tone || "afirmativo e confiante",
            audience: goals || "Líderes de tecnologia e inovação",
            language: "pt-PT",
            volume: "medium",
            preferredHook: null,
            offLimitsTopics: [],
          },
          profile: profilePatch,
          selfReportedSSI: ssiValue,
          ownerId: user?.id,
        });
        setWorkspace(ws);
      }

      const createdRules: RedactionRule[] = [];
      for (const term of allRedactionTerms) {
        const rule = await store.createRedactionRule({
          workspaceId: ws.id,
          forbiddenTerm: term.forbidden,
          substituteTerm: term.substitute,
        });
        createdRules.push(rule);
      }

      const story = await store.createStory({
        workspaceId: ws.id,
        title: storyTitle,
        context: storyContext,
        fact: storyFact,
        number: storyNumber || undefined,
        categories: [storyCategory],
      });

      const declaredNumber = storyNumber.trim();
      if (declaredNumber) {
        await store.createEvidence({
          workspaceId: ws.id,
          claim: storyTitle.trim() || storyFact.trim(),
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
        redactionRules: createdRules,
      });

      const saved = await store.saveDraft(generated);
      setDraft(saved);
      setAppDraft(saved);

      const now = new Date().toISOString();
      const { profile: safeImported, redactedFields } = redactImportedProfile(
        {
          headline: importedProfile?.headline,
          summary: importedProfile?.summary,
          industry: importedProfile?.industry,
          location: importedProfile?.location,
        },
        createdRules,
      );
      const headlineOriginal = headline.trim();
      const headlineCensurada = applyRedactionRules(headlineOriginal, createdRules);

      const perfilExistente = await store.getProfile(ws.id);
      const patch: ProfilePatch = {};
      if (headlineCensurada !== "") patch.headline = headlineCensurada;
      if (importedProfile) {
        if (safeImported.summary) patch.summary = safeImported.summary;
        if (safeImported.industry) patch.industry = safeImported.industry;
        if (safeImported.location) patch.location = safeImported.location;
      }

      const camposProtegidos: string[] = [];
      if ("headline" in patch && headlineCensurada !== headlineOriginal) {
        camposProtegidos.push("headline");
      }
      for (const campo of ["summary", "industry", "location"] as const) {
        if (campo in patch && redactedFields.includes(campo)) camposProtegidos.push(campo);
      }

      const generatedText = [saved.item.body, saved.item.cta ?? ""].join("\n");
      if (createdRules.length === 0) {
        setRedactionNotice(null);
      } else if (createdRules.length === 1) {
        const firstRule = createdRules[0]!;
        setRedactionNotice(
          buildRedactionNotice({
            forbiddenTerm: firstRule.forbiddenTerm,
            substituteTerm: allRedactionTerms[0]?.substitute ?? "",
            protectedFields: camposProtegidos,
            generatedText,
          }),
        );
      } else {
        const notices = createdRules.map((r, idx) =>
          buildRedactionNotice({
            forbiddenTerm: r.forbiddenTerm,
            substituteTerm: allRedactionTerms[idx]?.substitute ?? "",
            protectedFields: idx === 0 ? camposProtegidos : [],
            generatedText,
          }),
        );
        const failed = notices.find((n) => n && !n.ok);
        if (failed) {
          setRedactionNotice(failed);
        } else {
          const termosResumo = createdRules.map((r) => `«${r.forbiddenTerm}»`).join(", ");
          setRedactionNotice({
            ok: true,
            message: `Proteção verificada: ${createdRules.length} regras ativas (${termosResumo}) aplicadas sem fugas no rascunho.`,
          });
        }
      }

      const perfilFinal: Profile = applyProfilePatch(
        perfilExistente,
        emptyProfileFor(ws, { fullName: user?.name, photoUrl: user?.avatarUrl }, now),
        patch,
        importedProfile ? "csv_import" : "manual",
        now,
      );
      await store.saveProfile(perfilFinal);
      const audit = await store.auditProfile(perfilFinal);
      setAudit(audit);

      markDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  // Determinar passo numérico ativo (1, 2 ou 3)
  const currentStepNumber =
    step === "conta" ? 1 : step === "redacao" ? 2 : 3;

  // Renderização do rascunho gerado (conclusão do onboarding)
  if (draft) {
    return (
      <div className="min-h-dvh bg-surface text-on-surface">
        <main className="mx-auto max-w-3xl px-4 sm:px-6 pt-12 pb-24">
          <div className="rounded-lg border border-outline-variant bg-surface-container p-8">
            <div className="flex items-center gap-3 border-b border-outline-variant pb-6 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary border border-primary/25">
                <Icon icon={CheckCircle2} size={22} className="text-primary" />
              </div>
              <div>
                <h2 className="font-serif text-2xl font-medium text-on-surface">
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
                  className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-mono font-semibold border ${
                    draft.gate.status === "approved"
                      ? "bg-success/10 text-success border-success/25"
                      : "bg-error/10 text-error border-error/25"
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

            {redactionNotice && (
              <div
                role="status"
                aria-label="Proteção de dados"
                className={`mb-6 flex items-start gap-2.5 rounded-md border p-4 text-xs ${
                  redactionNotice.ok
                    ? "border-success/25 bg-success/10 text-success"
                    : "border-error/25 bg-error/10 text-error"
                }`}
              >
                {redactionNotice.ok ? (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span className="leading-relaxed">{redactionNotice.message}</span>
              </div>
            )}

            {/* Visualizador Editorial do Post */}
            <div className="mb-6 rounded-md bg-surface-container-low p-6">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant pb-3">
                <span className="font-mono text-xs uppercase tracking-widest text-primary">
                  Prévia Executiva
                </span>
                <span className="font-mono text-xs text-on-surface-variant">LinkedIn Format</span>
              </div>
              <p className="font-serif text-base leading-relaxed text-on-surface whitespace-pre-wrap">
                {draft.item.body}
              </p>
            </div>

            <div className="mb-8">
              <GateResult gate={draft.gate} />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => setProfileCardOpen(true)}
                className="inline-flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-4 py-2.5 font-sans text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high"
              >
                <span>Aqui está o meu perfil</span>
              </button>
              <button
                type="button"
                onClick={() => setPage("architect")}
                className="inline-flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-4 py-2.5 font-sans text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high"
              >
                <span>Auditar o meu perfil agora</span>
              </button>
              <button
                type="button"
                onClick={() => setPage("dashboard")}
                className="inline-flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-4 py-2.5 font-sans text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high"
              >
                <span>Aceder ao Dashboard Editorial</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAppDraft(draft);
                  setPage("composer");
                }}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
              >
                <span>Editar e publicar este rascunho</span>
                <Icon icon={ArrowRight} size={16} />
              </button>
            </div>
          </div>
        </main>

        <ProfileCard open={profileCardOpen} onClose={() => setProfileCardOpen(false)} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-surface text-on-surface flex flex-col antialiased">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 w-full border-b border-outline-variant bg-surface-container-low">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-outline-variant bg-surface-container font-serif text-base font-bold text-primary">
                G
              </div>
              <span className="font-serif text-xl font-semibold tracking-tight text-on-surface">
                Ghost Profile
              </span>
            </div>
            <div className="hidden sm:block h-4 w-px bg-outline-variant" />
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded bg-surface-container border border-outline-variant font-mono text-xs text-on-surface-variant uppercase tracking-wider">
              {isRecalibrating ? "Recalibração" : `Passo ${currentStepNumber} de 3`}
            </span>
          </div>

          <nav aria-label="Passos da configuração inicial" className="hidden md:flex items-center gap-6">
            <button
              type="button"
              onClick={() => useOnboardingStore.setState({ step: "conta" })}
              aria-current={currentStepNumber === 1 ? "step" : undefined}
              className={`flex min-h-[32px] items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 1
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 1
                    ? "text-success hover:text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 1 ? (
                <Check className="h-3.5 w-3.5 text-success" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              )}
              <span>1. Conta & Persona</span>
            </button>

            <button
              type="button"
              aria-current={currentStepNumber === 2 ? "step" : undefined}
              aria-disabled={!podeSairDoPasso1}
              onClick={() => {
                if (podeSairDoPasso1) {
                  setStepBlockedNotice(null);
                  useOnboardingStore.setState({ step: "redacao" });
                } else {
                  setStepBlockedNotice(
                    step1MissingReason ??
                      "Completa os campos obrigatórios do Passo 1 antes de avançar para o Passo 2.",
                  );
                }
              }}
              className={`flex min-h-[32px] items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 2
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 2
                    ? "text-success hover:text-on-surface"
                    : !podeSairDoPasso1
                      ? "text-on-surface-variant/60 hover:text-on-surface-variant"
                      : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 2 ? (
                <Check className="h-3.5 w-3.5 text-success" />
              ) : currentStepNumber === 2 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>2. Proteção & Redação</span>
            </button>

            <button
              type="button"
              aria-current={currentStepNumber === 3 ? "step" : undefined}
              aria-disabled={!podeSairDoPasso1 || !podeSairDoPasso2}
              onClick={() => {
                if (podeSairDoPasso1 && podeSairDoPasso2) {
                  setStepBlockedNotice(null);
                  useOnboardingStore.setState({ step: "historia" });
                } else if (!podeSairDoPasso1) {
                  setStepBlockedNotice(
                    step1MissingReason ??
                      "Completa os campos obrigatórios do Passo 1 antes de avançar para o Passo 3.",
                  );
                } else {
                  setStepBlockedNotice(step2MissingReason);
                }
              }}
              className={`flex min-h-[32px] items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 3
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : !podeSairDoPasso1 || !podeSairDoPasso2
                    ? "text-on-surface-variant/60 hover:text-on-surface-variant"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber === 3 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>3. História & Rascunho</span>
            </button>
          </nav>

          <div className="flex items-center gap-3">
            {isRecalibrating ? (
              <button
                type="button"
                onClick={() => setPage("dashboard")}
                className="rounded-md border border-outline-variant bg-surface-container px-3.5 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
              >
                Voltar ao Dashboard
              </button>
            ) : (
              <span className="text-xs text-on-surface-variant font-mono hidden sm:inline">
                Sincronização cloud ativa
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-24">
        {/* Stepper Horizontal Node Bar */}
        <div className="mx-auto mb-8 w-full max-w-2xl">
          <div className="relative flex items-center justify-between">
            {/* Connecting Base Line */}
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[1px] bg-outline-variant" />
            {/* Progress Fill Line */}
            <div
              className="absolute left-0 top-1/2 -translate-y-1/2 h-[2px] bg-primary transition-all duration-300"
              style={{
                width: currentStepNumber === 1 ? "0%" : currentStepNumber === 2 ? "50%" : "100%",
              }}
            />

            {/* Step 1 Node */}
            <div className="relative z-10 flex flex-col items-center bg-surface px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  currentStepNumber > 1
                    ? "bg-primary/15 border border-primary text-primary"
                    : currentStepNumber === 1
                      ? "bg-primary text-primary-foreground ring-2 ring-primary/25 font-semibold"
                      : "bg-surface-container border border-outline-variant text-on-surface-variant"
                }`}
              >
                {currentStepNumber > 1 ? <Check className="h-4 w-4" /> : <span className="text-xs tabular-nums">1</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-xs ${
                  currentStepNumber === 1 ? "text-primary font-medium" : "text-on-surface-variant"
                }`}
              >
                1. Conta
              </span>
            </div>

            {/* Step 2 Node */}
            <div className="relative z-10 flex flex-col items-center bg-surface px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  currentStepNumber > 2
                    ? "bg-primary/15 border border-primary text-primary"
                    : currentStepNumber === 2
                      ? "bg-primary text-primary-foreground ring-2 ring-primary/25 font-semibold"
                      : "bg-surface-container border border-outline-variant text-on-surface-variant"
                }`}
              >
                {currentStepNumber > 2 ? <Check className="h-4 w-4" /> : <span className="text-xs tabular-nums">2</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-xs ${
                  currentStepNumber === 2 ? "text-primary font-medium" : "text-on-surface-variant"
                }`}
              >
                2. Proteção
              </span>
            </div>

            {/* Step 3 Node */}
            <div className="relative z-10 flex flex-col items-center bg-surface px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  currentStepNumber === 3
                    ? "bg-primary text-primary-foreground ring-2 ring-primary/25 font-semibold"
                    : "bg-surface-container border border-outline-variant text-on-surface-variant"
                }`}
              >
                <span className="text-xs tabular-nums">3</span>
              </div>
              <span
                className={`mt-1.5 font-mono text-xs ${
                  currentStepNumber === 3 ? "text-primary font-medium" : "text-on-surface-variant"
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
            className="mb-6 flex items-start gap-3 rounded-lg border border-error/25 bg-error/10 p-4 text-sm text-error"
          >
            <Icon icon={AlertTriangle} size={18} className="mt-0.5 shrink-0 text-error" />
            <span>{error}</span>
          </div>
        )}

        {/* Feedback claro quando o utilizador tenta abrir um passo bloqueado */}
        {stepBlockedNotice && (
          <div
            role="status"
            aria-live="polite"
            data-testid="step-blocked-notice"
            className="mb-6 flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/[0.08] p-4 text-xs text-on-surface"
          >
            <Icon icon={AlertTriangle} size={16} className="mt-0.5 shrink-0 text-warning" />
            <span>{stepBlockedNotice}</span>
          </div>
        )}

        {/* Main Editorial Card Container */}
        <section className="rounded-lg border border-outline-variant bg-surface-container p-6 sm:p-10">

          {/* ========================================================================= */}
          {/* PASSO 1: CONTA, ARQUÉTIPOS E VOZ EXECUTIVA                                */}
          {/* ========================================================================= */}
          {step === "conta" && (
            <div className="space-y-8">
              {/* Header com Perfil Conectado */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 border-b border-outline-variant pb-8">
                <div className="max-w-xl">
                  <h1 className="font-serif text-3xl font-medium tracking-tight text-on-surface sm:text-4xl">
                    {isRecalibrating ? "Recalibra a tua Persona" : "Define a tua Voz Executiva"}
                  </h1>
                  <p className="mt-2 text-sm text-on-surface-variant">
                    Escolhe o arquétipo e os pilares de pensamento que irão ancorar a tua autoridade e audiência no LinkedIn.
                  </p>
                </div>

                {/* Pill do Perfil Conectado */}
                <div className="flex items-center gap-3 self-start rounded-lg border border-outline-variant bg-surface-container-low px-4 py-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-outline-variant bg-surface-container">
                    {user?.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.name || "LinkedIn"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-primary/15 font-bold text-primary">
                        in
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-xs font-semibold text-on-surface">
                        {user?.name || name || "Utilizador Executivo"}
                      </span>
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-xs bg-primary text-xs font-bold text-primary-foreground">
                        in
                      </span>
                    </div>
                    <span className="font-mono text-xs text-on-surface-variant">
                      {user?.email || "Sessão ativa"}
                    </span>
                  </div>
                  <span title="Perfil Sincronizado">
                    <CheckCircle2 className="ml-1 h-4 w-4 text-success" />
                  </span>
                </div>
              </div>

              {/* Informações Básicas de Identidade (campos essenciais primeiro) */}
              <div className="grid grid-cols-1 gap-6">
                <div>
                  <label
                    htmlFor="onboarding-name"
                    className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                  >
                    Nome da Conta / Marca Pessoal
                  </label>
                  <input
                    id="onboarding-name"
                    type="text"
                    value={name}
                    onChange={(e) => useOnboardingStore.setState({ name: e.target.value })}
                    placeholder="Ex: A minha marca pessoal ou Luciano Amós"
                    className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                  />
                </div>

                <div>
                  <label
                    htmlFor="onboarding-headline"
                    className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                  >
                    Headline do LinkedIn
                  </label>
                  <input
                    id="onboarding-headline"
                    type="text"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    maxLength={PROFILE_LIMITS.headline}
                    aria-label="Headline"
                    placeholder="Ex: Diretora de Engenharia · a escalar equipas de plataforma"
                    className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                  />
                  <div className="mt-1.5 flex items-start justify-between gap-3">
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      {headline.trim() !== "" && headlineSource === "suggested"
                        ? "Já estava no teu perfil — é tua, corrige à vontade."
                        : "É esta frase que o motor usa para saber quem és profissionalmente."}
                    </p>
                    <span className="font-mono text-xs text-on-surface-variant tabular-nums shrink-0">
                      {headline.length}/{PROFILE_LIMITS.headline}
                    </span>
                  </div>
                </div>
              </div>

              {/* Grid de 8 Arquétipos Editoriais (P1–P5) */}
              <div className="pt-2">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                      Arquétipo Central
                    </span>
                    <h2 className="font-serif text-lg font-semibold text-on-surface">
                      Como preferes ser visto no LinkedIn?
                    </h2>
                    <p className="mt-1 text-xs text-on-surface-variant">
                      Escolhe um perfil. Preenchemos o tom e o público por ti — podes mudar tudo depois.
                    </p>
                  </div>
                  <span className="hidden font-mono text-xs text-primary sm:block shrink-0">
                    {archetypeSelecionado
                      ? `Perfil: ${archetypeSelecionado.title}`
                      : "Nenhum perfil escolhido"}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Perfis editoriais"
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  {ARCHETYPES.map((arch) => {
                    const isSelected = archetypeId === arch.id;
                    const ArchIcon = arch.icon;
                    return (
                      <button
                        key={arch.id}
                        type="button"
                        onClick={() => handleSelectArchetype(arch)}
                        aria-pressed={isSelected}
                        className={`group relative flex cursor-pointer flex-col justify-between rounded-md p-5 text-left transition-colors ${
                          isSelected
                            ? "border-2 border-primary bg-surface-container"
                            : "border border-outline-variant bg-surface-container-low hover:border-primary/50 hover:bg-surface-container-high"
                        }`}
                      >
                        <span className="block">
                          <span className="mb-3 flex items-start justify-between">
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-md border ${
                                isSelected
                                  ? "border-primary/30 bg-primary/10 text-primary"
                                  : "border-outline-variant bg-surface-container text-on-surface-variant group-hover:text-primary"
                              }`}
                            >
                              <ArchIcon className="h-5 w-5" />
                            </span>
                            {isSelected ? (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                                <Check className="h-3 w-3 font-bold" />
                              </span>
                            ) : (
                              <span className="h-5 w-5 rounded-full border border-outline-variant" />
                            )}
                          </span>

                          <span className="mb-1 block">
                            <span
                              className={`font-mono text-xs uppercase tracking-wider ${
                                isSelected ? "text-primary" : "text-on-surface-variant"
                              }`}
                            >
                              {arch.categoryTag}
                            </span>
                            <span className="mt-0.5 block font-sans text-sm font-semibold text-on-surface">
                              {arch.title}
                            </span>
                          </span>

                          <span className="block font-sans text-xs leading-relaxed text-on-surface-variant">
                            {arch.description}
                          </span>
                        </span>

                        <span className="mt-4 flex items-center justify-between border-t border-outline-variant pt-3">
                          <span className="font-mono text-xs text-on-surface-variant">{arch.cadence}</span>
                          {arch.isRecommended && (
                            <span className="font-mono text-xs text-primary font-medium">Recomendado</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tom de Voz */}
              <div className="border-t border-outline-variant pt-6">
                <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <label
                      htmlFor="onboarding-tone"
                      className="font-mono text-xs uppercase tracking-wider text-on-surface-variant"
                    >
                      Tom de Voz
                    </label>
                    <p className="text-xs text-on-surface-variant">
                      Como queres soar nos teus posts? Escolhe uma opção ou escreve a tua.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-primary">
                    Tom: {tone || "afirmativo e confiante"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {TONE_PRESETS.map((t) => {
                    const isSelected = tone === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setTone(t.value)}
                        aria-pressed={isSelected}
                        className={`flex items-center gap-2 rounded-md px-4 py-2 font-sans text-xs font-medium transition-colors ${
                          isSelected
                            ? "border border-primary bg-primary/10 text-primary"
                            : "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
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

                <input
                  id="onboarding-tone"
                  type="text"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  aria-label="Tom de voz"
                  placeholder="Descreve como queres soar — ou escolhe uma opção acima"
                  className="mt-3 w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                />
                {toneSource === "suggested" && (
                  <p className="mt-1.5 text-xs text-on-surface-variant">
                    Tom sugerido pelo perfil que escolheste — afina-o aqui, ou
                    escolhe uma das opções acima.
                  </p>
                )}
              </div>

              {/* Para quem escreves */}
              <div className="border-t border-outline-variant pt-6">
                <label
                  htmlFor="onboarding-goals"
                  className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                >
                  Para quem escreves?
                </label>
                <textarea
                  id="onboarding-goals"
                  rows={2}
                  value={goals}
                  onChange={(e) => setGoals(e.target.value)}
                  placeholder="Ex: Gestores de equipa técnica, Founders de startups B2B e Investidores seed..."
                  className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                />
                <p className="mt-1.5 text-xs text-on-surface-variant">
                  {goalsSource === "suggested"
                    ? "Público sugerido pelo perfil que escolheste. Especifica-o ou muda-o — assim que editares, deixamos de lhe tocar."
                    : "Quem queres que leia o que escreves. É este campo que decide para quem o motor escreve."}
                </p>
              </div>

              {/* P1-10: Divulgação progressiva — SSI, CSV Import, Nicho e Público Prioritário num bloco opcional */}
              <details
                open={optionalStep1Open || ssiError !== null}
                onToggle={(e) => setOptionalStep1Open((e.currentTarget as HTMLDetailsElement).open)}
                data-testid="step1-optional-details"
                className="rounded-md border border-outline-variant bg-surface-container-low"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 select-none hover:bg-surface-container-high/50 transition-colors">
                  <div>
                    <span className="block font-sans text-sm font-semibold text-on-surface">
                      Personalização avançada e importação de perfil (opcional)
                    </span>
                    <span className="mt-0.5 block text-xs text-on-surface-variant">
                      Importar Profile.csv do LinkedIn, índice SSI e segmentação editorial.
                    </span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-on-surface-variant transition-transform ${
                      optionalStep1Open || ssiError !== null ? "rotate-180" : ""
                    }`}
                  />
                </summary>

                <div className="space-y-6 border-t border-outline-variant px-5 py-5">
                  {/* SSI */}
                  <div>
                    <label
                      htmlFor="onboarding-ssi"
                      className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      SSI do LinkedIn — Social Selling Index (0–100, opcional)
                    </label>
                    <input
                      id="onboarding-ssi"
                      type="number"
                      min={0}
                      max={100}
                      value={ssi}
                      onChange={(e) => useOnboardingStore.setState({ ssi: e.target.value })}
                      placeholder="Ex: 82 — deixa vazio se não tiveres acesso"
                      aria-label="SSI do LinkedIn (0 a 100)"
                      aria-invalid={ssiError !== null}
                      aria-describedby={ssiError ? "onboarding-ssi-error" : undefined}
                      className={`w-full rounded-md border bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline ${
                        ssiError
                          ? "border-error focus:border-error"
                          : "border-outline-variant focus:border-primary"
                      }`}
                    />
                    {ssiError && (
                      <p
                        id="onboarding-ssi-error"
                        role="alert"
                        className="mt-1.5 flex items-start gap-1.5 text-xs text-error"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{ssiError}</span>
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-on-surface-variant leading-relaxed">
                      Nota: A página{" "}
                      <span className="font-mono text-on-surface">linkedin.com/sales/ssi</span>{" "}
                      ainda abre, mas em contas sem Sales Navigator mostra um aviso de
                      descontinuação e nenhum score. Se conseguires ver o teu, escreve-o aqui; se
                      não, deixa vazio — o Ghost Profile acompanha o teu progresso pela tua
                      atividade registada, que é uma métrica própria e não o SSI do LinkedIn.
                    </p>
                  </div>

                  {/* Atalhos LinkedIn & Importação CSV */}
                  <div className="space-y-4 border-t border-outline-variant pt-5">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-primary" />
                      <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
                        Dados do Perfil LinkedIn
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      Copia manualmente os campos do teu perfil LinkedIn, ou importa o{" "}
                      <code className="font-mono text-xs bg-surface-container px-1 py-0.5 rounded border border-outline-variant">Profile.csv</code>{" "}
                      do export oficial para acelerar o preenchimento.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <a
                        href="https://www.linkedin.com/me/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary hover:bg-surface-container-high transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-primary shrink-0" />
                        <div>
                          <span className="font-semibold block">Abrir o perfil no LinkedIn</span>
                          <span className="text-on-surface-variant">
                            Para comparares — a <strong>Headline</strong> editas aqui
                          </span>
                        </div>
                      </a>
                      <a
                        href="https://www.linkedin.com/analytics/profile-views/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary hover:bg-surface-container-high transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-primary shrink-0" />
                        <div>
                          <span className="font-semibold block">Analytics do Perfil</span>
                          <span className="text-on-surface-variant">Visualizações e impressões</span>
                        </div>
                      </a>
                    </div>

                    <div className="pt-1">
                      <p className="text-xs text-on-surface-variant mb-2">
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
                        <code className="font-mono text-xs bg-surface-container px-1 rounded border border-outline-variant">Profile.csv</code>:
                      </p>
                      <ProfileCsvImport
                        onImported={(fields) => {
                          if (fields.headline) importHeadline(fields.headline);
                          setImportedProfile(fields);
                        }}
                      />
                    </div>
                  </div>

                  {/* Nicho & Público Prioritário */}
                  <div className="grid gap-6 border-t border-outline-variant pt-5 sm:grid-cols-2">
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label
                          htmlFor="onboarding-niche"
                          className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                        >
                          Área em que és referência
                        </label>
                        <span className="font-mono text-xs text-on-surface-variant">Opcional</span>
                      </div>
                      <input
                        id="onboarding-niche"
                        type="text"
                        value={niche}
                        onChange={(e) => useOnboardingStore.setState({ niche: e.target.value })}
                        placeholder="Ex: segurança corporativa e gestão de risco"
                        className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                      />
                      <p className="mt-1.5 font-mono text-xs text-on-surface-variant">
                        A área em que queres ser lido como referência.
                      </p>
                    </div>
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label
                          htmlFor="onboarding-audience-priority"
                          className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                        >
                          Público Prioritário
                        </label>
                        <span className="font-mono text-xs text-on-surface-variant">Opcional</span>
                      </div>
                      <input
                        id="onboarding-audience-priority"
                        type="text"
                        value={audiencePriority}
                        onChange={(e) =>
                          useOnboardingStore.setState({ audiencePriority: e.target.value })
                        }
                        placeholder="Ex: CISOs de empresas cotadas"
                        className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                      />
                      <p className="mt-1.5 font-mono text-xs text-on-surface-variant">
                        A quem falas primeiro, quando só podes escolher um.
                      </p>
                    </div>
                  </div>
                </div>
              </details>

              {/* Rodapé de Ação do Passo 1 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant pt-6">
                <div className="space-y-1 text-center sm:text-left">
                  <p className="font-mono text-xs text-on-surface-variant">
                    Podes recalibrar a tua persona e tom de voz a qualquer momento nas definições do workspace.
                  </p>
                  {ssiError ? (
                    <p className="font-mono text-xs text-error">
                      Corrige o SSI para poderes continuar.
                    </p>
                  ) : !podeSairDoPasso1 && step1MissingReason ? (
                    <p className="font-mono text-xs text-warning" role="status">
                      {step1MissingReason}
                    </p>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (podeSairDoPasso1) {
                      setAccount(name, persona, goals, tone);
                    }
                  }}
                  disabled={!podeSairDoPasso1}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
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
          {step === "redacao" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant pb-6">
                <h1 className="font-serif text-3xl font-medium tracking-tight text-on-surface sm:text-4xl">
                  Regras de Proteção & Anonimização
                </h1>
                <p className="mt-2 text-sm text-on-surface-variant">
                  Garante que nomes de clientes sigilosos, segredos industriais ou termos confidenciais são substituídos antes de qualquer post ir a público.
                </p>
              </div>

              {/* Callout Visual de Segurança */}
              <div className="flex items-start gap-3.5 rounded-md bg-surface-container-low p-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 border border-primary/25 text-primary">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="text-left">
                  <span className="font-sans text-sm font-semibold text-on-surface">
                    Proteção contra vazamento de informação confidencial
                  </span>
                  <p className="mt-1 font-sans text-xs leading-relaxed text-on-surface-variant">
                    O Ghost Profile aplica filtragem determinística de termos sensíveis antes de qualquer envio ao motor editorial. Os termos proibidos são higienizados antes do processamento pela IA.
                  </p>
                </div>
              </div>

              {/* Opção explícita sem termos restritos */}
              <div className="rounded-md border border-outline-variant bg-surface-container-low px-4 py-3">
                <label
                  htmlFor="onboarding-no-restricted-terms"
                  className="flex cursor-pointer items-center gap-3 text-xs font-medium text-on-surface"
                >
                  <input
                    id="onboarding-no-restricted-terms"
                    type="checkbox"
                    checked={noRestrictedTerms}
                    onChange={(e) => {
                      setNoRestrictedTerms(e.target.checked);
                      if (e.target.checked) {
                        setStepBlockedNotice(null);
                      }
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>Não tenho termos restritos por agora (posso adicionar depois nas definições)</span>
                </label>
              </div>

              {/* Lista/chips de múltiplos termos NDA */}
              {!noRestrictedTerms && extraRedactionTerms.length > 0 && (
                <div className="space-y-2" aria-label="Termos confidenciais adicionados">
                  <span className="block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Termos protegidos ({extraRedactionTerms.length})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {extraRedactionTerms.map((term) => (
                      <span
                        key={term.forbidden}
                        className="inline-flex items-center gap-2 rounded-xs border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs text-on-surface"
                      >
                        <span>
                          {term.forbidden}
                          {term.substitute ? ` → ${term.substitute}` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveRedactionTerm(term.forbidden)}
                          aria-label={`Remover termo ${term.forbidden}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-on-surface-variant hover:text-error transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Campos da Regra de Redação */}
              <div className={`space-y-4 ${noRestrictedTerms ? "opacity-50" : ""}`}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <label
                        htmlFor="onboarding-redaction-forbidden"
                        className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                      >
                        Termo Proibido / Confidencial
                      </label>
                      <span className="font-mono text-xs text-on-surface-variant">
                        {noRestrictedTerms
                          ? "Desativado"
                          : extraRedactionTerms.length > 0
                            ? "Adicionar mais"
                            : "Obrigatório"}
                      </span>
                    </div>
                    <input
                      id="onboarding-redaction-forbidden"
                      type="text"
                      disabled={noRestrictedTerms}
                      value={redactionForbidden}
                      onChange={(e) =>
                        useOnboardingStore.setState({ redactionForbidden: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && redactionForbidden.trim()) {
                          e.preventDefault();
                          handleAddRedactionTerm();
                        }
                      }}
                      placeholder="Ex: Nome da Empresa Secreta ou Cliente X"
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:cursor-not-allowed"
                    />
                    <p className="mt-1.5 font-mono text-xs text-on-surface-variant">
                      Qualquer menção a este termo será censurada automaticamente.
                    </p>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <label
                        htmlFor="onboarding-redaction-substitute"
                        className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                      >
                        Termo Substituto Amigável
                      </label>
                      <span className="font-mono text-xs text-on-surface-variant">Opcional</span>
                    </div>
                    <input
                      id="onboarding-redaction-substitute"
                      type="text"
                      disabled={noRestrictedTerms}
                      value={redactionSubstitute}
                      onChange={(e) =>
                        useOnboardingStore.setState({ redactionSubstitute: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && redactionForbidden.trim()) {
                          e.preventDefault();
                          handleAddRedactionTerm();
                        }
                      }}
                      placeholder="Ex: uma scale-up europeia de fintech"
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:cursor-not-allowed"
                    />
                    <p className="mt-1.5 font-mono text-xs text-on-surface-variant">
                      Texto que será exibido no lugar do termo proibido.
                    </p>
                  </div>
                </div>

                {!noRestrictedTerms && (
                  <div>
                    <button
                      type="button"
                      onClick={handleAddRedactionTerm}
                      disabled={!redactionForbidden.trim()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar termo à lista</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Frases e ideias que não queres usar */}
              <div className="border-t border-outline-variant pt-6">
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="onboarding-banned-framings"
                    className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                  >
                    Frases e ideias que não queres usar
                  </label>
                  <span className="font-mono text-xs text-on-surface-variant">Opcional · um por linha</span>
                </div>
                <textarea
                  id="onboarding-banned-framings"
                  rows={3}
                  value={bannedFramings}
                  onChange={(e) => useOnboardingStore.setState({ bannedFramings: e.target.value })}
                  placeholder={"Ex:\nguru\nhustle\ncase study disfarçado de lição"}
                  className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                />
                <p className="mt-1.5 font-mono text-xs text-on-surface-variant">
                  Ângulos e expressões que nunca queres ver no teu conteúdo. O gerador recusa-os.
                </p>
              </div>

              {/* Rodapé de Ação do Passo 2 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "conta" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container px-5 py-2.5 font-sans text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 1</span>
                </button>

                <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                  {!podeSairDoPasso2 && step2MissingReason && (
                    <p className="font-mono text-xs text-warning text-center sm:text-right" role="status">
                      {step2MissingReason}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!podeSairDoPasso2) return;
                      if (noRestrictedTerms) {
                        useOnboardingStore.setState({ step: "historia" });
                      } else if (redactionForbidden.trim()) {
                        setRedaction(redactionForbidden, redactionSubstitute);
                      } else {
                        const first = extraRedactionTerms[0];
                        if (first) {
                          setRedaction(first.forbidden, first.substitute);
                          setExtraRedactionTerms((prev) => prev.slice(1));
                        } else {
                          useOnboardingStore.setState({ step: "historia" });
                        }
                      }
                    }}
                    disabled={!podeSairDoPasso2}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                  >
                    <span>Continuar para História (Passo 3)</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* PASSO 3: HISTÓRIA ÂNCORA & GERAÇÃO DO PRIMEIRO RASCUNHO                    */}
          {/* ========================================================================= */}
          {step === "historia" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant pb-6">
                <h1 className="font-serif text-3xl font-medium tracking-tight text-on-surface sm:text-4xl">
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
                    <label
                      htmlFor="onboarding-story-title"
                      className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      Título ou Tema Central
                    </label>
                    <input
                      id="onboarding-story-title"
                      type="text"
                      value={storyTitle}
                      onChange={(e) => setStory({ storyTitle: e.target.value })}
                      placeholder="Ex: Como reduzimos em 60% as reuniões na equipa"
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="onboarding-story-category"
                      className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      Categoria Narrativa
                    </label>
                    <select
                      id="onboarding-story-category"
                      value={storyCategory}
                      onChange={(e) =>
                        setStory({ storyCategory: e.target.value as StoryCategory })
                      }
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface focus:border-primary"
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
                    <label
                      htmlFor="onboarding-story-context"
                      className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      Contexto (O Cenário Inicial)
                    </label>
                    <textarea
                      id="onboarding-story-context"
                      rows={3}
                      value={storyContext}
                      onChange={(e) => setStory({ storyContext: e.target.value })}
                      placeholder="O que estava a acontecer antes? Qual era a dor, bloqueio ou rotina antiga?"
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="onboarding-story-fact"
                      className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      O que mudou (a decisão ou o resultado)
                    </label>
                    <textarea
                      id="onboarding-story-fact"
                      rows={3}
                      value={storyFact}
                      onChange={(e) => setStory({ storyFact: e.target.value })}
                      placeholder="Qual foi a decisão tomada, mudança implementada ou resultado alcançado?"
                      className="w-full rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label
                      htmlFor="onboarding-story-number"
                      className="font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                    >
                      Número / Métrica Quantitativa (Opcional mas Fortalece o Hook)
                    </label>
                    <span className="font-mono text-xs text-primary">Recomendado para Hook</span>
                  </div>
                  <input
                    id="onboarding-story-number"
                    type="text"
                    value={storyNumber}
                    onChange={(e) => setStory({ storyNumber: e.target.value })}
                    placeholder="Ex: -40% no tempo até autonomia real ou +120k ARR"
                    className="w-full max-w-md rounded-md border border-outline-variant bg-surface px-4 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary"
                  />
                </div>
              </div>

              {/* Rodapé de Ação do Passo 3 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "redacao" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container px-5 py-2.5 font-sans text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 2</span>
                </button>

                <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                  {!canGenerateNow && (
                    <p className="font-mono text-xs text-warning text-center" role="status">
                      Preenche o título, contexto e o que mudou para ativar a geração.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={!canGenerateNow || generating}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-md bg-primary px-7 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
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
      <footer className="w-full border-t border-outline-variant bg-surface-container-low py-3.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-success" />
            <span className="font-mono text-xs text-on-surface-variant">
              Ghost Profile · configuração inicial
            </span>
          </div>
          <span className="font-mono text-xs text-on-surface-variant hidden sm:inline">
            Sessão segura · gate editorial ativo
          </span>
        </div>
      </footer>
    </div>
  );
}
