import type { RefObject } from "react";
import type { ContentGateResult, ProfileAudit, WritingViolation } from "@ghost/domain";
import { GATE_VERSION } from "@ghost/domain";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Copy,
  List,
  ListOrdered,
  PenTool,
  Quote,
  Redo2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Undo2,
  UnfoldVertical,
} from "lucide-react";
import { estadoGate, rotuloGate } from "../../lib/copy";

interface EditorialDraftPanelProps {
  draftTextareaRef: RefObject<HTMLTextAreaElement>;
  draftBody: string;
  onChangeDraftBody: (value: string) => void;
  hasDraftContent: boolean;
  wordCount: number;
  readingTimeText: string;
  liveGate: ContentGateResult | null;
  liveApproved: boolean;
  liveWritingViolations: WritingViolation[];
  liveBlockingWritingViolations: WritingViolation[];
  audit: ProfileAudit | null;
  generatingDraft: boolean;
  savingDraft?: boolean;
  savingStory: boolean;
  scheduling: boolean;
  onFormatSelection: (kind: "ul" | "ol" | "quote" | "paragraph_break") => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onRegenerateDraft: () => void;
  onSaveDraft?: () => void;
  onCopyDraft: () => void;
  onSaveToStoryBank: () => void;
  onOpenInComposer: () => void;
  onOpenInConcierge?: () => void;
  scheduleTime: string;
  onChangeScheduleTime: (time: string) => void;
  onScheduleInCalendar: () => void;
  onGoToProfileTab: () => void;
}

export default function EditorialDraftPanel({
  draftTextareaRef,
  draftBody,
  onChangeDraftBody,
  hasDraftContent,
  wordCount,
  readingTimeText,
  liveGate,
  liveApproved,
  liveWritingViolations,
  liveBlockingWritingViolations,
  audit,
  generatingDraft,
  savingDraft = false,
  savingStory,
  scheduling,
  onFormatSelection,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onRegenerateDraft,
  onSaveDraft,
  onCopyDraft,
  onSaveToStoryBank,
  onOpenInComposer,
  onOpenInConcierge,
  scheduleTime,
  onChangeScheduleTime,
  onScheduleInCalendar,
  onGoToProfileTab,
}: EditorialDraftPanelProps) {
  const firstLineLength = draftBody.trim().split("\n")[0]?.length ?? 0;
  const ctaPassed = Boolean(liveGate?.checks.find((c) => c.key === "cta_specific")?.passed);
  const failedChecks = liveGate ? liveGate.checks.filter((c) => !c.passed) : [];

  return (
    <div className="xl:col-span-7 flex flex-col gap-5">
      {/* Editor de Rascunho */}
      <section
        aria-labelledby="architect-draft-heading"
        className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col gap-4 shadow-sm flex-1"
      >
        <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-outline-variant/60">
          <div className="flex items-center gap-2.5">
            <h2 id="architect-draft-heading" className="font-serif text-lg font-semibold text-on-surface">
              Rascunho Editorial
            </h2>
            <span
              data-testid="architect-gate-badge"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-0.5 rounded-full border font-semibold ${
                !hasDraftContent
                  ? "bg-surface-container-low text-on-surface-variant border-outline-variant"
                  : liveApproved
                    ? "bg-success/15 text-success border-success/30"
                    : "bg-warning/15 text-on-surface border-warning/40"
              }`}
            >
              {!hasDraftContent
                ? "Por validar"
                : liveApproved
                  ? estadoGate("approved")
                  : estadoGate("failed")}
            </span>
          </div>
          <div className="text-xs font-mono text-on-surface-variant tabular-nums">
            {wordCount === 0 ? "0 palavras" : `${wordCount} palavras · ${readingTimeText}`}
          </div>
        </div>

        {/* Toolbar LinkedIn-safe (sem Markdown cru nem hífen no início de linha) */}
        <div className="flex items-center justify-between flex-wrap gap-2 bg-surface-container-low border border-outline-variant rounded-xl px-2.5 py-1.5">
          <div className="flex items-center gap-1 flex-wrap" role="toolbar" aria-label="Formatação segura para LinkedIn">
            <button
              type="button"
              onClick={() => onFormatSelection("ul")}
              title="Lista com marcador (compatível com LinkedIn)"
              aria-label="Lista"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <List className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onFormatSelection("ol")}
              title="Lista numerada"
              aria-label="Lista numerada"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <ListOrdered className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onFormatSelection("quote")}
              title="Citação com aspas («texto»)"
              aria-label="Citação"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <Quote className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onFormatSelection("paragraph_break")}
              title="Quebra de bloco para leitura no feed"
              aria-label="Quebra de bloco"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <UnfoldVertical className="h-4 w-4" aria-hidden="true" />
            </button>
            {onUndo && (
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Desfazer (Ctrl+Z)"
                aria-label="Desfazer alteração no rascunho"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Refazer (Ctrl+Shift+Z)"
                aria-label="Refazer alteração no rascunho"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRegenerateDraft}
            disabled={generatingDraft}
            aria-busy={generatingDraft}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${generatingDraft ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Regenerar rascunho com IA</span>
          </button>
        </div>

        <label htmlFor="architect-draft-textarea" className="sr-only">
          Editor do rascunho editorial
        </label>
        <textarea
          id="architect-draft-textarea"
          ref={draftTextareaRef}
          value={draftBody}
          onChange={(e) => onChangeDraftBody(e.target.value)}
          placeholder="Escreve ou edita o rascunho aqui..."
          className="w-full min-h-[320px] flex-1 bg-surface-container-low border border-outline-variant rounded-xl p-4 text-sm md:text-[15px] text-on-surface font-sans leading-relaxed focus:outline-none focus:border-primary resize-none"
        />

        {/* Barra de ações (todas desativadas quando vazio; inclui ponte para Compositor) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-outline-variant/60">
          <div className="flex items-center gap-2 flex-wrap">
            {onSaveDraft && (
              <button
                type="button"
                onClick={onSaveDraft}
                disabled={!hasDraftContent || savingDraft}
                aria-busy={savingDraft}
                title="Guardar rascunho (Ctrl+S)"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold text-primary hover:border-primary transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>{savingDraft ? "A guardar..." : "Guardar rascunho"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onCopyDraft}
              disabled={!hasDraftContent}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar Rascunho</span>
            </button>
            <button
              type="button"
              onClick={onSaveToStoryBank}
              disabled={!hasDraftContent || savingStory}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingStory ? "A guardar..." : "Guardar no Banco"}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onOpenInConcierge && (
              <button
                type="button"
                onClick={onOpenInConcierge}
                disabled={!hasDraftContent}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Refinar no Concierge</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenInComposer}
              disabled={!hasDraftContent}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <PenTool className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>Abrir no Compositor</span>
            </button>
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="architect-schedule-time" className="text-xs font-sans text-on-surface-variant">
                Hora
              </label>
              <input
                id="architect-schedule-time"
                type="time"
                aria-label="Hora do agendamento"
                value={scheduleTime}
                onChange={(e) => onChangeScheduleTime(e.target.value)}
                disabled={!hasDraftContent || scheduling}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-mono tabular-nums text-on-surface focus:border-primary disabled:opacity-45"
              />
            </div>
            <button
              type="button"
              onClick={onScheduleInCalendar}
              disabled={!hasDraftContent || scheduling}
              title="Agendar no Calendário (Ctrl+Enter)"
              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary hover:bg-primary-active text-primary-foreground text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
            >
              <span>{scheduling ? "A agendar..." : "Agendar no Calendário"}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs font-mono text-on-surface-variant">
          <span>Atalhos: Ctrl+S guardar rascunho · Ctrl+Enter agendar</span>
        </div>
      </section>

      {/* Guardrails & Sinais (estado vazio unificado sem repetição de 8× "Por validar") */}
      {!hasDraftContent ? (
        <section
          data-testid="architect-guardrails-card"
          aria-live="polite"
          className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col gap-3 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                <h3 className="text-xs font-semibold text-on-surface">
                  Guardrails &amp; Sinais Editoriais (Gate {GATE_VERSION})
                </h3>
              </div>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Escreve ou gera um rascunho para validar em tempo real antes de agendar.
              </p>
            </div>

            {audit && (
              <button
                type="button"
                onClick={onGoToProfileTab}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer shrink-0"
              >
                <TrendingUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>
                  Perfil a {audit.completenessScore}/100 ({audit.weaknesses.length} lacuna(s)) →
                </span>
              </button>
            )}
          </div>

          <ul
            data-testid="architect-gate-criteria-guide"
            className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-outline-variant/60 text-xs text-on-surface-variant"
          >
            <li>• Gancho claro nas primeiras 2 linhas</li>
            <li>• Estrutura em 3 atos e pergunta específica no fecho</li>
            <li>• Números e métricas apoiados no Banco de Evidências</li>
            <li>• Zero termos confidenciais do Escudo NDA ou clichés</li>
          </ul>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Cartão 1: Guardrails Editoriais */}
          <section
            data-testid="architect-guardrails-card"
            aria-live="polite"
            className="rounded-md bg-surface-container border border-outline-variant p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-on-surface">Guardrails Editoriais</h3>
                </div>
                <span
                  className={`text-xs font-mono px-2.5 py-0.5 rounded-full border font-semibold ${
                    liveApproved
                      ? "bg-success/15 text-success border-success/30"
                      : "bg-warning/15 text-on-surface border-warning/40"
                  }`}
                >
                  {liveApproved ? estadoGate("approved") : estadoGate("failed")}
                </span>
              </div>

              <p className="text-xs text-on-surface-variant mb-3">
                Critérios avaliados: gancho inicial, 3 atos, pergunta final, Banco de Evidências para números e Escudo NDA.
              </p>

              {liveApproved ? (
                <div className="space-y-1.5 text-xs text-on-surface-variant">
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                    <span>Zero termos banidos ou clichés detetados.</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                    <span>{liveGate?.checks.length ?? 0} critérios do Gate cumpridos.</span>
                  </p>
                </div>
              ) : (
                <ul className="space-y-2 text-xs text-on-surface">
                  {liveBlockingWritingViolations.map((violation, index) => (
                    <li
                      key={`${violation.position}-${index}`}
                      className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-2"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-error shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{violation.message}</span>
                    </li>
                  ))}
                  {failedChecks.map((check) => (
                    <li
                      key={check.key}
                      className="rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 flex items-start gap-2"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-on-surface shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>{rotuloGate(check.key)}:</strong> {check.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 mt-4 border-t border-outline-variant/60 text-xs">
              <span className="text-on-surface-variant">
                Gate {GATE_VERSION} ({liveWritingViolations.length} alerta(s) de escrita)
              </span>
              <span className="text-on-surface font-mono font-medium">
                {liveApproved ? "Pronto a agendar" : "Por rever"}
              </span>
            </div>
          </section>

          {/* Cartão 2: Sinais do Rascunho & Perfil */}
          <section className="rounded-md bg-surface-container border border-outline-variant p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-on-surface">Sinais do Rascunho</h3>
                </div>
                <span className="font-mono text-xs text-on-surface-variant">
                  {audit ? `Perfil ${audit.completenessScore}/100` : "Sem auditoria"}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Primeira linha</span>
                  <span className="font-mono text-on-surface font-medium tabular-nums">
                    {firstLineLength} caracteres
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Critérios do Gate</span>
                  <span className="font-mono text-on-surface font-medium tabular-nums">
                    {liveGate
                      ? `${liveGate.checks.filter((c) => c.passed).length}/${liveGate.checks.length} aprovados`
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">CTA no fecho</span>
                  <span className={`font-mono font-medium ${ctaPassed ? "text-success" : "text-on-surface"}`}>
                    {ctaPassed ? "Presente" : "Por rever"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Leitura medida</span>
                  <span className="font-mono text-on-surface font-medium tabular-nums">
                    {wordCount} palavras · {readingTimeText}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 mt-4 border-t border-outline-variant/60 flex items-center justify-between">
              <span className="text-xs text-on-surface-variant">Otimização completa de perfil</span>
              <button
                type="button"
                onClick={onGoToProfileTab}
                className="min-h-[36px] text-xs font-medium text-primary hover:underline px-2 py-1 rounded-lg hover:bg-primary/10 transition-colors cursor-pointer"
              >
                Ver Otimização →
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
