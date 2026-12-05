import { useEffect, useRef } from "react";
import type { ContentGateResult, PersonaType, StoryBankItem } from "@ghost/domain";
import { Bookmark, CheckCircle2, Sparkles, X } from "lucide-react";
import {
  AUDIENCE_OPTIONS,
  PERSONA_SELECT_OPTIONS,
  TONE_OPTIONS,
  type ToneStyle,
} from "./architectMeta";

interface NarrativeConfigPanelProps {
  selectedTone: ToneStyle;
  onSelectTone: (tone: ToneStyle) => void;
  persona: PersonaType;
  onChangePersona: (persona: PersonaType) => void;
  targetAudience: string;
  onChangeAudience: (audience: string) => void;
  stories: StoryBankItem[];
  selectedStoryId: string | null;
  onSelectStory: (story: StoryBankItem) => void;
  onClearSelectedStory: () => void;
  showStoryPicker: boolean;
  onToggleStoryPicker: () => void;
  onCloseStoryPicker: () => void;
  coreIdea: string;
  onChangeCoreIdea: (value: string) => void;
  hasDraftContent: boolean;
  draftBody: string;
  liveGate: ContentGateResult | null;
  generatingDraft: boolean;
  onRequestGenerate: () => void;
  onInsertTemplate: () => void;
  storyIdeaAction?: {
    storyTitle: string;
    storyText: string;
    previousIdea: string;
  } | null;
  undoCoreIdea?: string | null;
  onAppendStoryToIdea?: () => void;
  onReplaceIdeaWithStory?: () => void;
  onDismissStoryIdeaAction?: () => void;
  onUndoCoreIdea?: () => void;
  savingVoice?: boolean;
}

export default function NarrativeConfigPanel({
  selectedTone,
  onSelectTone,
  persona,
  onChangePersona,
  targetAudience,
  onChangeAudience,
  stories,
  selectedStoryId,
  onSelectStory,
  onClearSelectedStory,
  showStoryPicker,
  onToggleStoryPicker,
  onCloseStoryPicker,
  coreIdea,
  onChangeCoreIdea,
  hasDraftContent,
  draftBody,
  liveGate,
  generatingDraft,
  onRequestGenerate,
  onInsertTemplate,
  storyIdeaAction,
  undoCoreIdea,
  onAppendStoryToIdea,
  onReplaceIdeaWithStory,
  onDismissStoryIdeaAction,
  onUndoCoreIdea,
  savingVoice = false,
}: NarrativeConfigPanelProps) {
  const pickerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showStoryPicker) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseStoryPicker();
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(e.target as Node)
      ) {
        onCloseStoryPicker();
      }
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showStoryPicker, onCloseStoryPicker]);

  const threeActsOk = Boolean(liveGate?.checks.find((c) => c.key === "three_acts")?.passed);
  const hookOk = Boolean(liveGate?.checks.find((c) => c.key === "hook_present")?.passed);
  const ctaOk = Boolean(liveGate?.checks.find((c) => c.key === "cta_specific")?.passed);
  const devOk =
    draftBody.trim().split(/\n\s*\n/).filter(Boolean).length >= 2 && threeActsOk;

  const selectedStory = selectedStoryId
    ? stories.find((s) => s.id === selectedStoryId) ?? null
    : null;

  const audienceList = AUDIENCE_OPTIONS.includes(targetAudience)
    ? AUDIENCE_OPTIONS
    : [targetAudience, ...AUDIENCE_OPTIONS];

  return (
    <section
      aria-labelledby="architect-config-heading"
      className="xl:col-span-5 rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col gap-5 shadow-sm"
    >
      <div className="flex items-center justify-between border-b border-outline-variant/60 pb-3.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 id="architect-config-heading" className="font-serif text-lg font-semibold text-on-surface">
            Configuração da Narrativa
          </h2>
        </div>
        <span className="text-xs font-mono uppercase tracking-wider text-on-surface-variant bg-surface-container-high px-2.5 py-0.5 rounded-full border border-outline-variant/60">
          Passo 01
        </span>
      </div>

      {/* Tom & Voz Executiva */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span id="architect-tone-label" className="text-xs font-medium text-on-surface">
            Tom &amp; Voz Executiva
          </span>
          <span className="text-xs font-mono text-on-surface-variant" aria-live="polite">
            {savingVoice ? "A guardar..." : "Sincronizado"}
          </span>
        </div>
        <div role="group" aria-labelledby="architect-tone-label" className="flex flex-wrap gap-2">
          {TONE_OPTIONS.map((t) => {
            const active = selectedTone === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                title={t.hint}
                onClick={() => onSelectTone(t.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border cursor-pointer ${
                  active
                    ? "bg-primary/10 border-primary text-primary font-semibold"
                    : "bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Persona e Público-alvo (empilhados para zero truncagem de labels) */}
      <div className="grid grid-cols-1 gap-3">
        <div>
          <label
            htmlFor="architect-persona-select"
            className="block text-xs font-medium text-on-surface mb-1.5"
          >
            Persona
          </label>
          <select
            id="architect-persona-select"
            aria-label="Persona"
            value={persona}
            onChange={(e) => onChangePersona(e.target.value as PersonaType)}
            className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-lg px-3 py-2 text-xs font-sans text-on-surface focus:border-primary"
          >
            {PERSONA_SELECT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="architect-audience-select"
            className="block text-xs font-medium text-on-surface mb-1.5"
          >
            Público-alvo
          </label>
          <select
            id="architect-audience-select"
            aria-label="Público-alvo"
            value={targetAudience}
            onChange={(e) => onChangeAudience(e.target.value)}
            className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-lg px-3 py-2 text-xs font-sans text-on-surface focus:border-primary"
          >
            {audienceList.map((aud) => (
              <option key={aud} value={aud}>
                {aud}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Estrutura em 3 Atos */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-on-surface">Estrutura Narrativa</span>
          <span className="text-xs font-mono text-primary font-semibold uppercase tracking-wider">
            ESTRUTURA 3 ATOS
          </span>
        </div>
        <div className="space-y-2">
          {[
            {
              num: 1,
              title: "Gancho de Abertura",
              desc: "Primeiras 2 linhas para quebrar o feed com tensão ou facto real",
              passed: hookOk,
            },
            {
              num: 2,
              title: "Desenvolvimento & Lição Real",
              desc: "Contexto operacional palpável com aprendizagem aplicável",
              passed: devOk,
            },
            {
              num: 3,
              title: "Fecho & Pergunta Específica",
              desc: "Conclusão clara com pergunta final que convida a resposta qualificada",
              passed: ctaOk,
            },
          ].map((act) => {
            const statusLabel = !hasDraftContent
              ? "Pendente"
              : act.passed
                ? "Validado"
                : "Em falta";
            return (
              <div
                key={act.num}
                className="flex items-start justify-between gap-2.5 p-3 rounded-lg bg-surface-container-low border border-outline-variant/80"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-surface-container border border-outline-variant flex items-center justify-center text-xs font-mono text-on-surface-variant shrink-0 mt-0.5">
                    {act.num}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-on-surface">{act.title}</div>
                    <div className="text-xs text-on-surface-variant leading-snug mt-0.5">{act.desc}</div>
                  </div>
                </div>
                <span
                  aria-label={`${act.title}: ${statusLabel}`}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-medium border ${
                    !hasDraftContent
                      ? "bg-surface-container text-on-surface-variant border-outline-variant"
                      : act.passed
                        ? "bg-success/15 text-success border-success/30"
                        : "bg-warning/15 text-on-surface border-warning/40"
                  }`}
                >
                  {hasDraftContent && act.passed && (
                    <CheckCircle2 className="h-3 w-3 text-success" aria-hidden="true" />
                  )}
                  <span>{statusLabel}</span>
                </span>
              </div>
            );
          })}
        </div>

        {!hasDraftContent && (
          <button
            type="button"
            onClick={onInsertTemplate}
            className="mt-2.5 min-h-[36px] text-xs font-medium text-primary hover:underline px-2 py-1 rounded-lg hover:bg-primary/10 transition-colors cursor-pointer"
          >
            Inserir esqueleto de 3 atos no editor →
          </button>
        )}
      </div>

      {/* Ideia Central + Banco de Histórias */}
      <div className="flex flex-col flex-1" ref={pickerContainerRef}>
        <div className="flex items-center justify-between mb-1.5 relative gap-2 flex-wrap">
          <label
            htmlFor="architect-core-idea"
            className="text-xs font-medium text-on-surface"
          >
            Ideia Central / Tópico Bruto
          </label>
          <button
            type="button"
            aria-expanded={showStoryPicker}
            aria-haspopup="listbox"
            onClick={onToggleStoryPicker}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container-low text-xs font-medium text-primary hover:border-primary transition-colors cursor-pointer"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Inserir do Banco</span>
          </button>

          {showStoryPicker && (
            <div
              role="listbox"
              aria-label="Selecionar história do Banco"
              className="absolute right-0 top-10 z-30 w-full sm:w-80 bg-surface-container border border-outline-variant rounded-xl shadow-lg p-2 max-h-60 overflow-y-auto"
            >
              <div className="flex items-center justify-between px-2 py-1.5 border-b border-outline-variant/60 mb-1">
                <span className="text-xs font-mono uppercase tracking-wider text-on-surface-variant font-semibold">
                  Histórias Disponíveis ({stories.length})
                </span>
                <button
                  type="button"
                  aria-label="Fechar lista de histórias"
                  onClick={onCloseStoryPicker}
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {stories.length === 0 ? (
                <p className="text-xs text-on-surface-variant p-3">
                  Sem histórias registadas neste workspace.
                </p>
              ) : (
                <div className="space-y-1">
                  {stories.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      role="option"
                      aria-selected={selectedStoryId === st.id}
                      onClick={() => onSelectStory(st)}
                      className="w-full min-h-[36px] text-left p-2.5 rounded-lg hover:bg-surface-container-high text-xs transition-colors block cursor-pointer"
                    >
                      <div className="font-medium text-on-surface line-clamp-1">{st.title}</div>
                      <div className="text-xs text-on-surface-variant truncate">{st.context}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <p id="architect-core-idea-help" className="text-xs text-on-surface-variant mb-2">
          O motor usa esta ideia e o Banco de Histórias como base para gerar o rascunho.
        </p>

        {storyIdeaAction && (
          <div
            role="status"
            data-testid="architect-story-overwrite-guard"
            className="mb-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs space-y-2"
          >
            <p className="text-on-surface leading-snug">
              História <strong>{storyIdeaAction.storyTitle}</strong> ligada. Como já tens texto na ideia
              central, escolhe como aplicá-la:
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onAppendStoryToIdea}
                className="min-h-[32px] px-2.5 py-1 rounded-md bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:border-primary cursor-pointer"
              >
                Acrescentar ao texto
              </button>
              <button
                type="button"
                onClick={onReplaceIdeaWithStory}
                className="min-h-[32px] px-2.5 py-1 rounded-md bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:border-primary cursor-pointer"
              >
                Substituir texto
              </button>
              <button
                type="button"
                onClick={onDismissStoryIdeaAction}
                className="min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                Manter tópico atual
              </button>
            </div>
          </div>
        )}

        {undoCoreIdea !== null && undoCoreIdea !== undefined && !storyIdeaAction && (
          <div
            role="status"
            className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs"
          >
            <span className="text-on-surface-variant">Ideia central atualizada com a história.</span>
            <button
              type="button"
              onClick={onUndoCoreIdea}
              className="text-primary font-medium hover:underline shrink-0 cursor-pointer"
            >
              Desfazer
            </button>
          </div>
        )}

        {selectedStory && (
          <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-xs">
            <span className="text-on-surface truncate">
              <strong>História ligada:</strong> {selectedStory.title}
            </span>
            <button
              type="button"
              onClick={onClearSelectedStory}
              className="shrink-0 text-primary hover:underline font-medium cursor-pointer"
            >
              Desanexar
            </button>
          </div>
        )}

        <div className="flex flex-col flex-1 bg-surface-container-low border border-outline-variant rounded-xl overflow-hidden focus-within:border-primary transition-colors">
          <textarea
            id="architect-core-idea"
            aria-describedby="architect-core-idea-help"
            value={coreIdea}
            maxLength={500}
            onChange={(e) => onChangeCoreIdea(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && coreIdea.trim() && !generatingDraft) {
                e.preventDefault();
                onRequestGenerate();
              }
            }}
            placeholder="Ex.: Partilhar um número específico de retenção ou uma decisão difícil de liderança..."
            className="w-full min-h-[112px] flex-1 bg-transparent border-0 p-3 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:ring-0 resize-none font-sans leading-relaxed"
          />
          <div className="px-3 py-2 border-t border-outline-variant/60 flex items-center justify-between text-xs font-mono">
            <span className={coreIdea.length >= 480 ? "text-on-surface font-semibold" : "text-on-surface-variant"}>
              {coreIdea.length} / 500 caracteres
            </span>
            <span className="text-on-surface-variant">
              {coreIdea.trim() ? "Pronto para gerar (Ctrl+Enter)" : "Por preencher"}
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onRequestGenerate}
        disabled={!coreIdea.trim() || generatingDraft}
        aria-busy={generatingDraft}
        className="w-full min-h-[40px] py-2.5 px-4 rounded-md bg-primary hover:bg-primary-active disabled:opacity-60 text-primary-foreground font-sans text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
      >
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span>{generatingDraft ? "A estruturar narrativa..." : "Gerar narrativa com IA"}</span>
      </button>
    </section>
  );
}
