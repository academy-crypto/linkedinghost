import { useState } from "react";
import { useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import { generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import type { ContentItem, ContentGateResult, PersonaType, Profile, StoryCategory } from "@ghost/domain";

export default function OnboardingPage() {
  const onboarding = useOnboardingStore();
  const appState = useAppStore();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      // Validar SSI se preenchido
      const ssiRaw = onboarding.ssi.trim();
      if (ssiRaw !== "") {
        const n = Number(ssiRaw);
        if (Number.isNaN(n) || n < 0 || n > 100) {
          throw new Error("O SSI autorreportado deve ser um número entre 0 e 100.");
        }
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
        selfReportedSSI: onboarding.ssi.trim() === "" ? null : Number(onboarding.ssi),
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

      // Auditoria básica (perfil não existe na primeira sessão; criar stub).
      const stubProfile: Profile = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        fullName: ws.name,
        headline: "",
        summary: "",
        experience: [],
        skills: [],
        languages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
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

  if (draft) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold">Primeiro rascunho gerado ✓</h2>
        <p className="text-sm text-slate-500" role="status" aria-live="polite">Gate: {draft.gate.status.toUpperCase()} — {draft.gate.failedReasons.length === 0 ? "passou em todos os checks" : `${draft.gate.failedReasons.length} falha(s)`}</p>
        <div className="flex items-center gap-2">
          <SourceBadge source={draft.item.source} />
        </div>
        <div className="rounded border bg-white p-4 text-sm whitespace-pre-wrap">{draft.item.body}</div>
        <GateResult gate={draft.gate} />
        <button
          onClick={() => useAppStore.getState().setPage("dashboard")}
          className="rounded bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700"
        >
          Ir para o dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <h1 className="text-2xl font-bold">Bem-vindo ao Ghost Profile</h1>
      <p className="text-sm text-slate-500">Em três passos vais ter o teu primeiro rascunho pronto.</p>

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</div>}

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
          <label className="block text-sm font-medium">Nome da conta</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.name} onChange={(e) => useOnboardingStore.setState({ name: e.target.value })} placeholder="Ex: A minha marca" />

          <label className="mt-3 block text-sm font-medium">Persona</label>
          <select className="w-full rounded border p-2 text-sm" value={onboarding.persona} onChange={(e) => useOnboardingStore.setState({ persona: e.target.value as PersonaType })}>
            <option value="P1">P1 — Início de carreira</option>
            <option value="P2">P2 — Gestor de nível médio</option>
            <option value="P3">P3 — Diretor / especialista</option>
            <option value="P4">P4 — C-level / fundador</option>
            <option value="P5">P5 — Porta-voz institucional</option>
          </select>

          <label className="mt-3 block text-sm font-medium">Objetivos (público-alvo)</label>
          <textarea className="w-full rounded border p-2 text-sm" value={onboarding.goals} onChange={(e) => useOnboardingStore.setState({ goals: e.target.value })} rows={2} placeholder="Ex: Gestores de equipa em scale-ups" />

          <label className="mt-3 block text-sm font-medium">SSI autorreportado (0–100, opcional)</label>
          <input
            type="number"
            min={0}
            max={100}
            className="w-full rounded border p-2 text-sm"
            value={onboarding.ssi}
            onChange={(e) => useOnboardingStore.setState({ ssi: e.target.value })}
            placeholder="Ex: 45 — cola o valor do teu próprio LinkedIn"
            aria-label="SSI autorreportado (0 a 100)"
          />

          <label className="mt-3 block text-sm font-medium">Tom de voz</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.tone} onChange={(e) => useOnboardingStore.setState({ tone: e.target.value })} placeholder="Ex: prático e direto" />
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
          <label className="block text-sm font-medium">Termo proibido</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.redactionForbidden} onChange={(e) => useOnboardingStore.setState({ redactionForbidden: e.target.value })} placeholder="Ex: nome do cliente X" />

          <label className="mt-3 block text-sm font-medium">Substituto</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.redactionSubstitute} onChange={(e) => useOnboardingStore.setState({ redactionSubstitute: e.target.value })} placeholder="Ex: um cliente do setor" />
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
          <label className="block text-sm font-medium">Título (o tema)</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.storyTitle} onChange={(e) => onboarding.setStory({ storyTitle: e.target.value })} placeholder="Ex: Como reduzimos o onboarding" />

          <label className="mt-3 block text-sm font-medium">Contexto (situação)</label>
          <textarea className="w-full rounded border p-2 text-sm" value={onboarding.storyContext} onChange={(e) => onboarding.setStory({ storyContext: e.target.value })} rows={2} placeholder="O que estava a acontecer antes?" />

          <label className="mt-3 block text-sm font-medium">Facto (o que aconteceu)</label>
          <textarea className="w-full rounded border p-2 text-sm" value={onboarding.storyFact} onChange={(e) => onboarding.setStory({ storyFact: e.target.value })} rows={2} placeholder="Qual foi o resultado ou ação?" />

          <label className="mt-3 block text-sm font-medium">Número (opcional, ex: +32%)</label>
          <input className="w-full rounded border p-2 text-sm" value={onboarding.storyNumber} onChange={(e) => onboarding.setStory({ storyNumber: e.target.value })} placeholder="Ex: +40% de retenção" />

          <label className="mt-3 block text-sm font-medium">Categoria</label>
          <select className="w-full rounded border p-2 text-sm" value={onboarding.storyCategory} onChange={(e) => onboarding.setStory({ storyCategory: e.target.value as StoryCategory })}>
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
            <p className="text-xs text-amber-700" role="status">
              Preenche o título, o contexto e o facto da história para gerares o rascunho.
            </p>
          )}
          {onboarding.canGenerate && (
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="w-full rounded bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {generating ? "A gerar..." : "Gerar primeiro rascunho"}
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
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      <div className="space-y-2">{children}</div>
      {!showGenerate && (
        <>
          <button
            onClick={onSubmit}
            disabled={disabled}
            className="mt-4 rounded bg-slate-700 px-4 py-2 text-sm text-white hover:bg-slate-600 disabled:opacity-50"
          >
            Continuar
          </button>
          {disabled && disabledHint && (
            <p className="mt-2 text-xs text-amber-700" role="status">
              {disabledHint}
            </p>
          )}
        </>
      )}
    </div>
  );
}