import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Lightbulb,
  Loader2,
  LogOut,
  Shield,
} from "lucide-react";
import { getPersonaPreset, type ContentGateResult, type ContentItem, type PersonaType, type Workspace } from "@ghost/domain";
import {
  INSTITUTIONAL_ARCHETYPE,
  PRIMARY_ARCHETYPES,
  STARTER_POST_IDEAS,
  archetypeById,
  archetypeIdForPersona,
} from "./lib/archetypes";
import { useAppStore } from "./lib/appState";
import { markWorkspaceWelcomed } from "./lib/authService";
import { mensagemDeErro, rotuloGate } from "./lib/copy";
import { generateDraftWithAI } from "./lib/generateAi";
import { emptyProfileFor } from "./lib/profileMerge";
import { runSync } from "./lib/syncService";
import { SourceBadge } from "./components/SourceBadge";
import { useOnboardingStore } from "./stores/onboarding";

interface OnboardingDraftView {
  item: ContentItem;
  gate: ContentGateResult;
  fallbackReason?: string;
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GP";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function deriveStoryTitle(idea: string): string {
  const trimmed = idea.trim();
  const firstSentence = trimmed.split(/[.!?\n]+/)[0]?.trim() || trimmed;
  if (firstSentence.length <= 60) return firstSentence;
  return `${firstSentence.slice(0, 57).trimEnd()}...`;
}

export default function OnboardingPage({ onSignOut }: { onSignOut?: () => void }) {
  const step = useOnboardingStore((s) => s.step);
  const name = useOnboardingStore((s) => s.name);
  const persona = useOnboardingStore((s) => s.persona);
  const archetypeId = useOnboardingStore((s) => s.archetypeId);
  const niche = useOnboardingStore((s) => s.niche);
  const ideaText = useOnboardingStore((s) => s.ideaText);
  const hideConfidential = useOnboardingStore((s) => s.hideConfidential);
  const redactionForbidden = useOnboardingStore((s) => s.redactionForbidden);
  const redactionSubstitute = useOnboardingStore((s) => s.redactionSubstitute);
  const createdWorkspaceId = useOnboardingStore((s) => s.createdWorkspaceId);

  const setStep = useOnboardingStore((s) => s.setStep);
  const setName = useOnboardingStore((s) => s.setName);
  const selectArchetype = useOnboardingStore((s) => s.selectArchetype);
  const setNiche = useOnboardingStore((s) => s.setNiche);
  const setIdeaText = useOnboardingStore((s) => s.setIdeaText);
  const setHideConfidential = useOnboardingStore((s) => s.setHideConfidential);
  const setRedaction = useOnboardingStore((s) => s.setRedaction);
  const setCreatedWorkspaceId = useOnboardingStore((s) => s.setCreatedWorkspaceId);
  const markDone = useOnboardingStore((s) => s.markDone);

  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const setCurrentUserRole = useAppStore((s) => s.setCurrentUserRole);
  const setAppDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);

  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<OnboardingDraftView | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const hasPrefilledName = useRef(false);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.avatarUrl]);

  const emailPrefix = useMemo(() => {
    if (!user?.email) return "";
    return user.email.split("@")[0]?.trim() ?? "";
  }, [user?.email]);

  const rawUserName = user?.name?.trim() ?? "";
  const isDemoPlaceholder =
    Boolean(user?.demo) &&
    (!rawUserName || rawUserName === "Utilizador Demo" || rawUserName === "Dr. Manuel Bento") &&
    (!emailPrefix || emailPrefix === "demo");
  const suggestedName = isDemoPlaceholder ? "" : rawUserName || emailPrefix;

  useEffect(() => {
    if (hasPrefilledName.current) return;
    if (!name.trim() && suggestedName) {
      hasPrefilledName.current = true;
      setName(suggestedName);
    }
  }, [name, suggestedName, setName]);

  const activeStep = draft !== null ? "draft" : step === "primeiro_post" ? "primeiro_post" : "identidade";
  const stepPillLabel =
    activeStep === "draft"
      ? "1.º post gerado"
      : activeStep === "primeiro_post"
        ? "Passo 2 de 2"
        : "Passo 1 de 2";

  const ensureWorkspaceReady = async (selectedPersona: PersonaType): Promise<Workspace> => {
    const personaPreset = getPersonaPreset(selectedPersona);
    const resolvedName = name.trim() || suggestedName || "A Minha Marca";
    const appWorkspace = workspace ?? useAppStore.getState().workspace;
    const existing =
      appWorkspace ??
      (createdWorkspaceId ? await store.getWorkspace(createdWorkspaceId) : null);

    let ws: Workspace;
    if (existing) {
      ws = await store.updateWorkspace(existing.id, {
        name: resolvedName,
        persona: selectedPersona,
        voice: { ...personaPreset.voice },
        profile: {
          niche: niche.trim(),
          audiencePriority: personaPreset.voice.audience,
        },
      });
    } else {
      ws = await store.createWorkspace({
        name: resolvedName,
        persona: selectedPersona,
        voice: { ...personaPreset.voice },
        profile: {
          niche: niche.trim(),
          audiencePriority: personaPreset.voice.audience,
        },
        ownerId: user?.id,
      });
    }

    let effectiveUser = user;
    if (user?.demo && resolvedName && resolvedName !== user.name) {
      effectiveUser = { ...user, name: resolvedName, avatarUrl: undefined };
      useAppStore.getState().setUser(effectiveUser);
    }

    const existingProfile = await store.getProfile(ws.id);
    if (!existingProfile) {
      const baseProfile = emptyProfileFor(ws, {
        fullName: effectiveUser?.name || ws.name,
        photoUrl: effectiveUser?.demo ? undefined : effectiveUser?.avatarUrl,
      });
      await store.saveProfile(baseProfile);
    }

    setCreatedWorkspaceId(ws.id);
    setWorkspace(ws);
    setCurrentUserRole("owner");

    try {
      await runSync(store, effectiveUser);
    } catch {
      // Continua em modo offline/demo; o outbox mantém as alterações pendentes.
    }
    void markWorkspaceWelcomed(ws.id);

    return ws;
  };

  const handleContinueStep1 = async () => {
    setError(null);
    if (!name.trim()) {
      setNameError("Indica o teu nome para personalizar a conta.");
      nameInputRef.current?.focus();
      return;
    }

    setNameError(null);
    const selectedPersona = persona;
    if (!archetypeId) {
      const fallbackId = archetypeIdForPersona(selectedPersona);
      if (fallbackId) selectArchetype(fallbackId, selectedPersona);
    }

    setSavingWorkspace(true);
    try {
      await ensureWorkspaceReady(selectedPersona);
      setStep("primeiro_post");
    } catch (e) {
      setError(mensagemDeErro(e, "Não foi possível guardar o teu perfil. Tenta novamente."));
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleSkipToDashboard = async () => {
    setError(null);
    setSavingWorkspace(true);
    try {
      const targetPersona: PersonaType = archetypeId ? persona : "P2";
      await ensureWorkspaceReady(targetPersona);
      markDone();
      setPage("dashboard");
    } catch (e) {
      setError(mensagemDeErro(e, "Não foi possível preparar a tua conta. Tenta novamente."));
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleGenerateFirstPost = async () => {
    const trimmedIdea = ideaText.trim();
    if (trimmedIdea.length < 10 || generating) return;

    setGenerating(true);
    setError(null);
    try {
      const ws = await ensureWorkspaceReady(persona);

      if (hideConfidential && redactionForbidden.trim()) {
        await store.createRedactionRule({
          workspaceId: ws.id,
          forbiddenTerm: redactionForbidden.trim(),
          substituteTerm: redactionSubstitute.trim() || "[confidencial]",
        });
      }

      const preset = getPersonaPreset(persona);
      const paragraphs = trimmedIdea
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
      const storyContext = (paragraphs[0] ?? trimmedIdea).slice(0, 400);
      const storyFact = (
        paragraphs.length > 1 ? paragraphs.slice(1).join("\n\n") : trimmedIdea
      ).slice(0, 3000);

      const story = await store.createStory({
        workspaceId: ws.id,
        title: deriveStoryTitle(trimmedIdea),
        context: storyContext,
        fact: storyFact,
        categories: [preset.preferredStoryCategories[0] ?? "learning"],
      });

      const [kwProfile, activeRules] = await Promise.all([
        store.getKeywordProfile(ws.id),
        store.listRedactionRules(ws.id),
      ]);

      const result = await generateDraftWithAI(
        store,
        ws,
        {
          workspaceId: ws.id,
          topic: story.title,
          story,
          keywords: kwProfile?.priorityKeywords ?? [],
          voice: ws.voice,
          redactionRules: activeRules,
        },
        undefined,
        user?.accessToken,
      );

      const saved = await store.saveDraft(result);
      setAppDraft({ item: saved.item, gate: saved.gate });
      markDone();
      setDraft({
        item: saved.item,
        gate: saved.gate,
        fallbackReason: result.fallbackReason,
      });
      void runSync(store, user).catch(() => {});
    } catch (e) {
      setError(mensagemDeErro(e, "Não foi possível gerar o teu rascunho. Tenta novamente."));
    } finally {
      setGenerating(false);
    }
  };

  const starterIdeas = STARTER_POST_IDEAS[persona];
  const selectedArch = archetypeById(archetypeId);
  const isBusy = savingWorkspace || generating;

  const authorDisplayName = name.trim() || user?.name?.trim() || workspace?.name || "A Minha Marca";
  const authorSubtitle = niche.trim() || selectedArch?.categoryTag || "LinkedIn";

  const failedChecks = useMemo(
    () => (draft ? draft.gate.checks.filter((check) => !check.passed) : []),
    [draft],
  );
  const qualitySummary = useMemo(() => {
    if (!draft) return "";
    if (failedChecks.length === 0) return "Validado · Sem clichés de IA";
    return failedChecks.length === 1
      ? "1 aviso editorial para rever"
      : `${failedChecks.length} avisos editoriais para rever`;
  }, [draft, failedChecks.length]);

  const showSeparateCta = Boolean(
    draft?.item.cta && !draft.item.body.includes(draft.item.cta),
  );
  const extraHashtags = useMemo(() => {
    if (!draft) return [];
    return draft.item.hashtags.filter((tag) => !draft.item.body.includes(tag));
  }, [draft]);

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface-container">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-serif text-lg font-semibold tracking-tight text-on-surface truncate">
              Ghost Profile
            </span>
            <span
              className="inline-flex shrink-0 items-center rounded-xs border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs font-medium text-on-surface-variant tabular-nums"
              aria-live="polite"
            >
              {stepPillLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onSignOut?.()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-2.5 rounded-md border border-error/40 bg-error/10 px-4 py-3 text-sm text-on-surface"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {activeStep === "identidade" && (
          <section aria-labelledby="onboarding-step1-heading" className="space-y-8">
            <div className="space-y-2">
              <h1
                id="onboarding-step1-heading"
                className="font-serif text-3xl font-medium tracking-tight text-on-surface text-balance"
              >
                Configura a tua voz em 30 segundos
              </h1>
              <p className="max-w-[65ch] text-[15px] leading-relaxed text-on-surface-variant">
                Só precisamos do essencial para escrever o teu primeiro post. Podes afinar tudo depois.
              </p>
            </div>

            <div className="space-y-6">
              <div>
                <label
                  htmlFor="onboarding-name"
                  className="block text-sm font-medium text-on-surface"
                >
                  Como te chamas?
                </label>
                <input
                  ref={nameInputRef}
                  id="onboarding-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError && e.target.value.trim()) setNameError(null);
                  }}
                  placeholder="Ex.: Maria Silva"
                  autoComplete="name"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "onboarding-name-error" : undefined}
                  className="mt-1.5 h-11 w-full rounded-sm border border-outline-variant bg-surface-container px-3 text-[15px] text-on-surface transition-colors focus:border-primary focus:outline-none"
                />
                {nameError && (
                  <p id="onboarding-name-error" role="alert" className="mt-1.5 text-xs font-medium text-error">
                    {nameError}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <p className="text-sm font-medium text-on-surface">
                  Qual é o teu objetivo principal no LinkedIn?
                </p>
                <div
                  role="group"
                  aria-label="Objetivo no LinkedIn"
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {PRIMARY_ARCHETYPES.map((arch) => {
                    const ArchIcon = arch.icon;
                    const selected = archetypeId === arch.id;
                    return (
                      <button
                        key={arch.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectArchetype(arch.id, arch.persona)}
                        className={`group flex min-h-[44px] flex-col items-start justify-between gap-3 rounded-md border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                          selected
                            ? "border-primary bg-primary/5"
                            : "border-outline-variant bg-surface-container hover:border-outline"
                        }`}
                      >
                        <div className="flex w-full items-start justify-between gap-2">
                          <span
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-sm border ${
                              selected
                                ? "border-primary/30 bg-primary text-primary-foreground"
                                : "border-outline-variant bg-surface-container-low text-on-surface-variant"
                            }`}
                          >
                            <ArchIcon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="flex items-center gap-1.5">
                            {arch.isRecommended && (
                              <span className="rounded-xs bg-surface-container-low px-2 py-0.5 font-mono text-xs font-medium text-on-surface-variant">
                                Recomendado
                              </span>
                            )}
                            {selected && (
                              <Check className="h-4 w-4 text-primary" aria-hidden="true" />
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="block text-[15px] font-semibold leading-snug text-on-surface">
                            {arch.title}
                          </span>
                          <span className="block text-sm leading-relaxed text-on-surface-variant">
                            {arch.description}
                          </span>
                        </div>

                        <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                          {arch.cadence}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <button
                    type="button"
                    aria-pressed={archetypeId === INSTITUTIONAL_ARCHETYPE.id}
                    onClick={() =>
                      selectArchetype(INSTITUTIONAL_ARCHETYPE.id, INSTITUTIONAL_ARCHETYPE.persona)
                    }
                    className={`inline-flex min-h-[44px] w-full items-center justify-between gap-3 rounded-sm border px-3.5 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                      archetypeId === INSTITUTIONAL_ARCHETYPE.id
                        ? "border-primary bg-primary/5 font-medium text-on-surface"
                        : "border-outline-variant bg-surface-container text-on-surface-variant hover:border-outline hover:text-on-surface"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Comunico em nome de uma marca ou instituição</span>
                    </span>
                    {archetypeId === INSTITUTIONAL_ARCHETYPE.id && (
                      <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="onboarding-niche"
                  className="block text-sm font-medium text-on-surface"
                >
                  Sobre o que escreves? (opcional)
                </label>
                <input
                  id="onboarding-niche"
                  type="text"
                  maxLength={120}
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  placeholder="Ex.: Engenharia de produto, logística B2B, liderança técnica"
                  className="mt-1.5 h-11 w-full rounded-sm border border-outline-variant bg-surface-container px-3 text-[15px] text-on-surface transition-colors focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-outline-variant pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSkipToDashboard()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-outline-variant bg-surface-container px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-50"
              >
                Saltar e explorar a app
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleContinueStep1()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-50"
              >
                {savingWorkspace ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>A guardar...</span>
                  </>
                ) : (
                  <>
                    <span>Continuar</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </section>
        )}

        {activeStep === "primeiro_post" && (
          <section aria-labelledby="onboarding-step2-heading" className="space-y-7">
            <div className="space-y-2">
              <h1
                id="onboarding-step2-heading"
                className="font-serif text-3xl font-medium tracking-tight text-on-surface text-balance"
              >
                Transforma uma ideia real no teu primeiro post
              </h1>
              <p className="max-w-[65ch] text-[15px] leading-relaxed text-on-surface-variant">
                Escreve 1 ou 2 frases como contarias a um colega, ou escolhe um exemplo para testar já.
              </p>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium text-on-surface">
                Exemplos rápidos para começar
              </p>
              <div className="flex flex-wrap gap-2">
                {starterIdeas.map((idea) => {
                  const isActive = ideaText.trim() === idea.prompt.trim();
                  return (
                    <button
                      key={idea.label}
                      type="button"
                      onClick={() => setIdeaText(idea.prompt)}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-sm border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                        isActive
                          ? "border-primary bg-primary/5 font-medium text-on-surface"
                          : "border-outline-variant bg-surface-container text-on-surface-variant hover:border-outline hover:text-on-surface"
                      }`}
                    >
                      <Lightbulb className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>{idea.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <textarea
                id="onboarding-idea"
                aria-label="Ideia para o primeiro post"
                rows={4}
                value={ideaText}
                onChange={(e) => setIdeaText(e.target.value)}
                placeholder="Ex.: Esta semana mudámos a forma como fazemos revisões de código e reduzimos o tempo de entrega para metade..."
                className="w-full rounded-sm border border-outline-variant bg-surface-container px-3.5 py-3 text-[15px] leading-relaxed text-on-surface transition-colors focus:border-primary focus:outline-none"
              />
              <div className="mt-1.5 flex items-center justify-between text-xs text-on-surface-variant">
                <span>mín. 10 caracteres</span>
                <span className="font-mono tabular-nums">
                  {ideaText.trim().length} caracteres
                </span>
              </div>
            </div>

            <div className="border-t border-outline-variant pt-4">
              <button
                type="button"
                aria-expanded={hideConfidential}
                onClick={() => setHideConfidential(!hideConfidential)}
                className="inline-flex min-h-[44px] items-center gap-2 text-left text-sm font-medium text-on-surface-variant transition-colors hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Precisas de esconder o nome de uma empresa ou cliente neste post?</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform ${
                    hideConfidential ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {hideConfidential && (
                <div className="mt-3 grid grid-cols-1 gap-4 rounded-md border border-outline-variant bg-surface-container p-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="onboarding-redaction-forbidden"
                      className="block text-sm font-medium text-on-surface"
                    >
                      Termo a esconder
                    </label>
                    <input
                      id="onboarding-redaction-forbidden"
                      type="text"
                      value={redactionForbidden}
                      onChange={(e) => setRedaction(e.target.value, redactionSubstitute)}
                      placeholder="Ex.: Empresa XYZ"
                      className="mt-1.5 h-11 w-full rounded-sm border border-outline-variant bg-surface px-3 text-sm text-on-surface transition-colors focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="onboarding-redaction-substitute"
                      className="block text-sm font-medium text-on-surface"
                    >
                      Substituir por (opcional)
                    </label>
                    <input
                      id="onboarding-redaction-substitute"
                      type="text"
                      value={redactionSubstitute}
                      onChange={(e) => setRedaction(redactionForbidden, e.target.value)}
                      placeholder="[confidencial]"
                      className="mt-1.5 h-11 w-full rounded-sm border border-outline-variant bg-surface px-3 text-sm text-on-surface transition-colors focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-outline-variant pt-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setStep("identidade")}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-outline-variant bg-surface-container px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-50"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Voltar</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    markDone();
                    setPage("dashboard");
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-sm px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-50"
                >
                  Ir direto para o Dashboard
                </button>
              </div>

              <button
                type="button"
                disabled={ideaText.trim().length < 10 || isBusy}
                onClick={() => void handleGenerateFirstPost()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>A escrever rascunho...</span>
                  </>
                ) : (
                  <>
                    <span>Escrever o meu primeiro post</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </section>
        )}

        {activeStep === "draft" && draft && (
          <section aria-labelledby="onboarding-draft-heading" className="space-y-6">
            <div className="space-y-2">
              <h1
                id="onboarding-draft-heading"
                className="font-serif text-3xl font-medium tracking-tight text-on-surface text-balance"
              >
                O teu primeiro rascunho está pronto
              </h1>
              <p className="max-w-[65ch] text-[15px] leading-relaxed text-on-surface-variant">
                Revê o texto abaixo e abre-o no Compositor para ajustar os últimos detalhes antes de publicar.
              </p>
            </div>

            <article className="overflow-hidden rounded-md border border-outline-variant bg-surface-container">
              <div className="flex items-center gap-3 border-b border-outline-variant px-5 py-4">
                {!user?.demo && user?.avatarUrl && !avatarError ? (
                  <img
                    src={user.avatarUrl}
                    alt=""
                    onError={() => setAvatarError(true)}
                    className="h-10 w-10 shrink-0 rounded-full border border-outline-variant object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    {getInitials(authorDisplayName)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-on-surface">
                    {authorDisplayName}
                  </p>
                  <p className="truncate text-xs text-on-surface-variant">
                    {authorSubtitle}
                  </p>
                </div>
              </div>

              <div className="space-y-4 px-5 py-5">
                <div className="whitespace-pre-wrap text-[15px] leading-[1.6] text-on-surface">
                  {draft.item.body}
                </div>

                {showSeparateCta && draft.item.cta && (
                  <p className="text-[15px] font-medium text-on-surface">
                    {draft.item.cta}
                  </p>
                )}

                {extraHashtags.length > 0 && (
                  <p className="text-sm font-medium text-primary">
                    {extraHashtags.join(" ")}
                  </p>
                )}
              </div>

              <div className="border-t border-outline-variant bg-surface-container-low px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <SourceBadge source={draft.item.source} />
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                      {failedChecks.length === 0 ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                      )}
                      <span>{qualitySummary}</span>
                    </span>
                  </div>
                </div>

                {draft.fallbackReason && (
                  <p className="mt-2 text-xs text-on-surface-variant">
                    {draft.fallbackReason}
                  </p>
                )}

                <details className="group mt-2">
                  <summary className="inline-flex min-h-[44px] list-none items-center gap-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-low">
                    <span>Ver critérios de qualidade</span>
                    <ChevronDown
                      className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <ul className="mt-2 divide-y divide-outline-variant border-t border-outline-variant">
                    {draft.gate.checks.map((check) => (
                      <li
                        key={check.key}
                        className="flex items-start gap-2 py-2 text-xs text-on-surface"
                      >
                        {check.passed ? (
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning"
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0">
                          <span className="font-medium text-on-surface">
                            {rotuloGate(check.key)}
                          </span>
                          <span className="ml-2 text-on-surface-variant">{check.message}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </article>

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => setPage("dashboard")}
                className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-outline-variant bg-surface-container px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                Ir para o Dashboard
              </button>

              <button
                type="button"
                onClick={() =>
                  setPage(persona === "P4" || persona === "P5" ? "concierge" : "composer")
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <span>
                  {persona === "P4" || persona === "P5"
                    ? "Rever e aprovar lote no Concierge"
                    : "Editar e publicar no Compositor"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
