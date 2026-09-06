import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import { parseSsi } from "./lib/ssi";
import { generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import Icon from "./components/Icon";
import type { ContentItem, ContentGateResult, PersonaType, Profile, StoryCategory } from "@ghost/domain";

const FIELD_CLASS =
  "w-full border-0 border-b border-outline-variant bg-transparent pb-2 text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary focus:outline-none";
const LABEL_CLASS =
  "mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant";

export default function OnboardingPage() {
  const onboarding = useOnboardingStore();
  const appState = useAppStore();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);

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
      const ws = await store.createWorkspace({
        name: onboarding.name,
        persona: onboarding.persona,
        voice: {
          tone: onboarding.tone,
          audience: onboarding.goals,
          language: "pt-PT",
          volume: "medium",
          preferredHook: null,
          offLimitsTopics: [],
        },
        selfReportedSSI: ssiValue,
        ownerId: appState.user?.id,
      });      appState.setWorkspace(ws);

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
        keywords: kwProfile?.priorityKeywords ?? [],
        voice: ws.voice,
        redactionRules: [rule],
      });

      const saved = await store.saveDraft(generated);
      setDraft(saved);
      appState.setDraft(saved);

      // Auditoria básica (perfil com dados extraídos do LinkedIn quando disponíveis)
      const now = new Date().toISOString();
      const stubProfile: Profile = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        fullName: appState.user?.name || ws.name,
        photoUrl: appState.user?.avatarUrl,
        headline: "",
        summary: "",
        experience: [],
        skills: [],
        languages: [],
        createdAt: now,
        updatedAt: now,
      };
      await store.saveProfile(stubProfile);
      const audit = await store.auditProfile(stubProfile);
      appState.setAudit(audit);

      // Conexão LinkedIn registada se o login foi feito via LinkedIn.
      // NOTA (PUB-01): NÃO escrever um tokenRef falso — o token real de
      // publicação só existe após o fluxo OAuth (linkedin-oauth-callback),
      // que grava o Vault e preenche token_ref. Um placeholder corromperia o
      // guard CSRF/replay do callback e fingiria uma ligação autorizada.
      if (appState.user?.provider === "linkedin") {
        await store.upsertLinkedInConnection(ws.id, {
          scopes: ["w_member_social", "openid", "profile", "email"],
        });
      }

      onboarding.markDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  if (draft) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex items-center gap-3">
          <Icon icon={CheckCircle2} size={22} className="text-primary" />
          <h2 className="font-serif text-xl font-bold text-on-surface">
            Primeiro rascunho gerado
          </h2>
        </div>
        <p className="text-sm text-on-surface-variant" role="status" aria-live="polite">
          Gate: {draft.gate.status.toUpperCase()} —{" "}
          {draft.gate.failedReasons.length === 0
            ? "passou em todos os checks"
            : `${draft.gate.failedReasons.length} falha(s)`}
        </p>
        <div className="flex items-center gap-2">
          <SourceBadge source={draft.item.source} />
        </div>
        <div className="border border-outline-variant bg-surface-container p-4 text-sm whitespace-pre-wrap">
          {draft.item.body}
        </div>
        <GateResult gate={draft.gate} />
        <button
          onClick={() => useAppStore.getState().setPage("dashboard")}
          className="flex items-center gap-2 bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Ir para o dashboard
          <Icon icon={ArrowRight} size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <header>
        <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface">
          Bem-vindo ao Ghost Profile
        </h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          Em três passos vais ter o teu primeiro rascunho pronto.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 border-l-[3px] border-error bg-surface-container-high px-3 py-3 text-sm text-on-surface-variant"
        >
          <Icon icon={AlertTriangle} size={16} className="mt-0.5 shrink-0 text-error" />
          <span>{error}</span>
        </div>
      )}

      {/* Passo 1: Conta */}
      {onboarding.step === "conta" && (
        <StepForm
          title="1. Define a tua conta"
          onSubmit={() => {
            if (onboarding.name.trim() && onboarding.goals.trim()) {
              onboarding.setAccount(onboarding.name, onboarding.persona, onboarding.goals, onboarding.tone);
            }
          }}
          disabled={!onboarding.name.trim() || !onboarding.goals.trim()}
          disabledHint={
            !onboarding.name.trim() || !onboarding.goals.trim()
              ? "Preenche o nome da conta e os objetivos (público-alvo) para continuares."
              : undefined
          }
        >
          {appState.user?.provider === "linkedin" && (
            <div className="mb-4 flex items-center gap-3 border border-outline-variant bg-surface-container p-3 text-xs text-on-surface">
              {appState.user.avatarUrl ? (
                <img
                  src={appState.user.avatarUrl}
                  alt={appState.user.name || "LinkedIn"}
                  className="h-9 w-9 rounded-full object-cover border border-outline-variant"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground font-bold text-xs">
                  in
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-medium text-on-surface">
                  <span>Perfil LinkedIn Conectado</span>
                </div>
                <p className="truncate text-on-surface font-semibold">{appState.user.name ?? "Utilizador LinkedIn"}</p>
                <p className="truncate text-[11px] text-on-surface-variant">{appState.user.email}</p>
              </div>
            </div>
          )}

          <label className={LABEL_CLASS}>Nome da conta</label>
          <input className={FIELD_CLASS} value={onboarding.name} onChange={(e) => useOnboardingStore.setState({ name: e.target.value })} placeholder="Ex: A minha marca" />

          <label className={LABEL_CLASS}>Persona</label>
          <select className={FIELD_CLASS} value={onboarding.persona} onChange={(e) => useOnboardingStore.setState({ persona: e.target.value as PersonaType })}>
            <option value="P1">P1 — Início de carreira</option>
            <option value="P2">P2 — Gestor de nível médio</option>
            <option value="P3">P3 — Diretor / especialista</option>
            <option value="P4">P4 — C-level / fundador</option>
            <option value="P5">P5 — Porta-voz institucional</option>
          </select>

          <label className={LABEL_CLASS}>Objetivos (público-alvo)</label>
          <textarea className={FIELD_CLASS} value={onboarding.goals} onChange={(e) => useOnboardingStore.setState({ goals: e.target.value })} rows={2} placeholder="Ex: Gestores de equipa em scale-ups" />

          <label className={LABEL_CLASS}>SSI autorreportado (0–100, opcional)</label>
          <input
            type="number"
            min={0}
            max={100}
            className={FIELD_CLASS}
            value={onboarding.ssi}
            onChange={(e) => useOnboardingStore.setState({ ssi: e.target.value })}
            placeholder="Ex: 45 — cola o valor do teu próprio LinkedIn"
            aria-label="SSI autorreportado (0 a 100)"
          />

          <label className={LABEL_CLASS}>Tom de voz</label>
          <input className={FIELD_CLASS} value={onboarding.tone} onChange={(e) => useOnboardingStore.setState({ tone: e.target.value })} placeholder="Ex: prático e direto" />
        </StepForm>
      )}

      {/* Passo 2: Redação */}
      {onboarding.step === "redacao" && (
        <StepForm
          title="2. Regra de redação (dados sensíveis)"
          onSubmit={() => {
            if (onboarding.redactionForbidden.trim()) {
              onboarding.setRedaction(onboarding.redactionForbidden, onboarding.redactionSubstitute);
            }
          }}
          disabled={!onboarding.redactionForbidden.trim()}
          disabledHint={!onboarding.redactionForbidden.trim() ? "Indica o termo proibido para continuares (o substituto é opcional)." : undefined}
        >
          <label className={LABEL_CLASS}>Termo proibido</label>
          <input className={FIELD_CLASS} value={onboarding.redactionForbidden} onChange={(e) => useOnboardingStore.setState({ redactionForbidden: e.target.value })} placeholder="Ex: nome do cliente X" />

          <label className={LABEL_CLASS}>Substituto</label>
          <input className={FIELD_CLASS} value={onboarding.redactionSubstitute} onChange={(e) => useOnboardingStore.setState({ redactionSubstitute: e.target.value })} placeholder="Ex: um cliente do setor" />
        </StepForm>
      )}

      {/* Passo 3: História */}
      {onboarding.step === "historia" && (
        <StepForm
          title="3. Conta uma história"
          onSubmit={() => {
            if (onboarding.storyTitle.trim() && onboarding.storyContext.trim() && onboarding.storyFact.trim()) {
              // Não avança de step automaticamente — o botão "Gerar" aparece.
            }
          }}
          disabled={false}
          showGenerate
        >
          <label className={LABEL_CLASS}>Título (o tema)</label>
          <input className={FIELD_CLASS} value={onboarding.storyTitle} onChange={(e) => onboarding.setStory({ storyTitle: e.target.value })} placeholder="Ex: Como reduzimos o onboarding" />

          <label className={LABEL_CLASS}>Contexto (situação)</label>
          <textarea className={FIELD_CLASS} value={onboarding.storyContext} onChange={(e) => onboarding.setStory({ storyContext: e.target.value })} rows={2} placeholder="O que estava a acontecer antes?" />

          <label className={LABEL_CLASS}>Facto (o que aconteceu)</label>
          <textarea className={FIELD_CLASS} value={onboarding.storyFact} onChange={(e) => onboarding.setStory({ storyFact: e.target.value })} rows={2} placeholder="Qual foi o resultado ou ação?" />

          <label className={LABEL_CLASS}>Número (opcional, ex: +32%)</label>
          <input className={FIELD_CLASS} value={onboarding.storyNumber} onChange={(e) => onboarding.setStory({ storyNumber: e.target.value })} placeholder="Ex: +40% de retenção" />

          <label className={LABEL_CLASS}>Categoria</label>
          <select className={FIELD_CLASS} value={onboarding.storyCategory} onChange={(e) => onboarding.setStory({ storyCategory: e.target.value as StoryCategory })}>
            <option value="learning">Aprendizagem</option>
            <option value="win">Resultado / Win</option>
            <option value="decision">Decisão</option>
            <option value="team">Equipa</option>
            <option value="failure">Erro / Lição</option>
            <option value="vision">Visão</option>
            <option value="brand">Marca</option>
          </select>
        </StepForm>
      )}

      {/* Botão de gerar (aparece no passo 3 quando canGenerate) */}
      {onboarding.step === "historia" && (
        <>
          {!onboarding.canGenerate && (
            <p className="flex items-center gap-2 text-xs text-[#e4c56a]" role="status">
              Preenche o título, o contexto e o facto da história para gerares o rascunho.
            </p>
          )}
          {onboarding.canGenerate && (
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="flex w-full items-center justify-center gap-2 bg-primary px-4 py-3 font-mono text-xs uppercase tracking-widest text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Icon icon={Loader2} size={16} className="animate-spin" />
                  <span>A gerar...</span>
                </>
              ) : (
                <>
                  <span>Gerar primeiro rascunho</span>
                  <Icon icon={Sparkles} size={16} />
                </>
              )}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function StepForm({
  title,
  children,
  onSubmit,
  disabled,
  showGenerate,
  disabledHint,
}: {
  title: string;
  children: React.ReactNode;
  onSubmit: () => void;
  disabled: boolean;
  showGenerate?: boolean;
  disabledHint?: string;
}) {
  return (
    <div className="border border-outline-variant bg-surface-container p-6">
      <h2 className="mb-4 font-serif text-lg font-semibold text-on-surface">{title}</h2>
      <div className="space-y-5">{children}</div>
      {!showGenerate && (
        <>
          <button
            onClick={onSubmit}
            disabled={disabled}
            className="mt-6 flex items-center gap-2 bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            Continuar
            <Icon icon={ArrowRight} size={16} />
          </button>
          {disabled && disabledHint && (
            <p className="mt-3 text-xs text-[#e4c56a]" role="status">
              {disabledHint}
            </p>
          )}
        </>
      )}
    </div>
  );
}
