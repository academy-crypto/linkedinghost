import { useState } from "react";
import type { ConciergePackage, PackageCalendarSuggestion, PackageDraft } from "@ghost/concierge";
import { AlertTriangle, ArrowLeft, CheckCircle2, Compass, FileText, PenTool, RefreshCw, ArrowRight } from "lucide-react";
import type { Page } from "../../lib/appState";
import { estadoGate, rotuloGate, ROTULOS_ROTAS } from "../../lib/copy";
import { formatDate } from "../../lib/dates";

export type PackageErrorReason = "insufficient_credits" | "missing_setup" | "load_error" | null;

export interface ScheduledSlotEntry {
  entry: PackageCalendarSuggestion;
  slot: { scheduledFor: string; weekKey: string };
}

export interface PackageApprovalSummary {
  draftsSaved: number;
  calendarLinked: number;
  targetsCreated: number;
}

interface ConciergePackageViewProps {
  weekKey: string;
  pkg: ConciergePackage | null;
  pkgLoading: boolean;
  pkgStep: "idle" | "checking" | "auditing" | "calendar" | "drafting" | "gating" | "done";
  pkgErrorReason: PackageErrorReason;
  approving: boolean;
  pkgApproval: PackageApprovalSummary | null;
  packageScheduledSlots: ScheduledSlotEntry[];
  selectedDraftIds: Record<string, boolean>;
  onToggleDraftSelection: (draftId: string) => void;
  onRequestApprove: () => void;
  onRegenerate: () => void;
  onOpenDraftInComposer: (draft: PackageDraft) => void;
  onOpenDraftInArchitect: (draft: PackageDraft) => void;
  onNavigate: (page: Page) => void;
  onBackToChat?: () => void;
}

export default function ConciergePackageView({
  weekKey,
  pkg,
  pkgLoading,
  pkgStep,
  pkgErrorReason,
  approving,
  pkgApproval,
  packageScheduledSlots,
  selectedDraftIds,
  onToggleDraftSelection,
  onRequestApprove,
  onRegenerate,
  onOpenDraftInComposer,
  onOpenDraftInArchitect,
  onNavigate,
  onBackToChat,
}: ConciergePackageViewProps) {
  const [expandedPackageDrafts, setExpandedPackageDrafts] = useState<Record<string, boolean>>({});

  const selectedApprovedDrafts = pkg
    ? pkg.drafts.filter((d) => d.gateResult.status === "approved" && Boolean(selectedDraftIds[d.item.id]))
    : [];
  const selectedApprovedCount = selectedApprovedDrafts.length;
  const selectedStoryIds = new Set(
    selectedApprovedDrafts.map((d) => d.item.storyBankItemId).filter((id): id is string => Boolean(id)),
  );

  return (
    <div className="space-y-6 pb-8">
      {onBackToChat && (
        <div>
          <button
            type="button"
            onClick={onBackToChat}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voltar ao Chat</span>
          </button>
        </div>
      )}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold text-on-surface">Pacote Editorial Semanal</h2>
          <p className="font-mono text-xs text-on-surface-variant mt-0.5">
            Semana de {formatDate(weekKey)}
            {pkg && (
              <>
                {" · "}Custo selecionado: {selectedApprovedCount} crédito(s)
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {pkg && !pkgApproval && (
            <button
              type="button"
              onClick={onRequestApprove}
              disabled={approving || selectedApprovedCount === 0}
              title={
                pkg.metadata.draftsApproved === 0
                  ? "Nenhum rascunho passou no gate — regenera o pacote"
                  : selectedApprovedCount === 0
                    ? "Seleciona pelo menos um rascunho aprovado para agendar"
                    : undefined
              }
              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground font-sans text-xs font-semibold hover:bg-primary-active transition-colors disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {approving ? "A aprovar..." : `Aprovar pacote em bloco (${selectedApprovedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={onRegenerate}
            disabled={pkgLoading}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant bg-surface-container text-on-surface font-sans text-xs font-semibold hover:bg-surface-container-high transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pkgLoading ? "animate-spin" : ""}`} />
            {pkgLoading ? "A gerar pacote..." : "Regenerar Pacote"}
          </button>
        </div>
      </div>

      {pkgApproval && (
        <div
          role="status"
          className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="font-mono text-xs text-on-surface">
            <span className="font-semibold text-success">Pacote aprovado:</span> {pkgApproval.draftsSaved} rascunhos guardados como aprovados ·{" "}
            {pkgApproval.calendarLinked} temas ligados a conteúdo no Calendário Editorial
            {pkgApproval.targetsCreated > 0 ? ` · ${pkgApproval.targetsCreated} destino(s) criados na Fila` : ""}.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("queue")}
              className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
            >
              <span>Ver Fila &amp; Entregas</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("calendar")}
              className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
            >
              <span>Ver Calendário</span>
            </button>
          </div>
        </div>
      )}

      {pkgLoading && (
        <div className="flex items-center justify-center p-12 rounded-2xl bg-surface-container border border-outline-variant/60">
          <div className="flex flex-col items-center gap-4">
            <RefreshCw className="h-6 w-6 text-primary animate-spin" />
            <div className="flex flex-col items-center gap-1">
              <span className="font-sans text-sm text-on-surface">
                {pkgStep === "checking" && "A verificar créditos disponíveis..."}
                {pkgStep === "auditing" && "A auditar estratégia de posicionamento..."}
                {pkgStep === "calendar" && "A sugerir temas para o Calendário Editorial..."}
                {pkgStep === "drafting" && "A gerar rascunhos com o motor determinístico..."}
                {pkgStep === "gating" && "A validar os rascunhos no gate editorial..."}
                {(pkgStep === "done" || pkgStep === "idle") && "A finalizar pacote..."}
              </span>
              <div className="flex items-center gap-1.5 mt-1">
                {(["checking", "auditing", "calendar", "drafting", "gating"] as const).map((step) => (
                  <div
                    key={step}
                    className={`h-1.5 w-8 rounded-full transition-all duration-300 ${
                      pkgStep === step
                        ? "bg-primary"
                        : (["checking", "auditing", "calendar", "drafting", "gating"] as const).indexOf(step) <
                            (["checking", "auditing", "calendar", "drafting", "gating"] as const).indexOf(
                              pkgStep as "checking" | "auditing" | "calendar" | "drafting" | "gating",
                            )
                          ? "bg-primary/50"
                          : "bg-outline-variant/50"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {!pkg && !pkgLoading && (
        <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/60 text-center space-y-4">
          <FileText className="h-8 w-8 text-on-surface-variant mx-auto" />
          {pkgErrorReason === "insufficient_credits" ? (
            <>
              <div className="space-y-1">
                <p className="font-serif text-base font-semibold text-on-surface">
                  Créditos insuficientes para gerar o pacote semanal
                </p>
                <p className="font-sans text-sm text-on-surface-variant max-w-lg mx-auto">
                  Recarrega o teu saldo para gerar rascunhos em bloco a partir das tuas histórias registadas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("billing")}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-active transition-colors cursor-pointer"
              >
                <span>Abrir Planos &amp; Upgrade</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          ) : pkgErrorReason === "load_error" ? (
            <>
              <div className="space-y-1">
                <p className="font-serif text-base font-semibold text-on-surface">
                  Não foi possível consultar o saldo de créditos
                </p>
                <p className="font-sans text-sm text-on-surface-variant max-w-lg mx-auto">
                  A geração foi bloqueada por segurança enquanto os dados da conta estão indisponíveis.
                </p>
              </div>
              <button
                type="button"
                onClick={onRegenerate}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant bg-surface-container-high text-on-surface text-xs font-semibold hover:border-primary transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Tentar novamente</span>
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <p className="font-serif text-base font-semibold text-on-surface">
                  Configuração editorial incompleta para o pacote semanal
                </p>
                <p className="font-sans text-sm text-on-surface-variant max-w-lg mx-auto">
                  Perfil, keywords e histórias são necessários para gerar rascunhos autênticos e alinhados à tua voz.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate("stories")}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-active transition-colors cursor-pointer"
                >
                  <span>Adicionar histórias</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("settings")}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant bg-surface-container-high text-on-surface text-xs font-medium hover:border-primary transition-colors cursor-pointer"
                >
                  <span>Configurar perfil</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {pkg && !pkgLoading && (
        <div className="space-y-6">
          {/* 3 KPIs compactos (sem redundância entre aprovados e custo) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-4">
              <div className="font-serif text-3xl font-bold tabular-nums text-primary">
                {pkg.audit.completenessScore} <span className="text-lg font-normal text-on-surface-variant">/ 100</span>
              </div>
              <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">
                Score Auditoria
              </div>
            </div>

            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-4">
              <div className="font-serif text-3xl font-bold tabular-nums text-on-surface" data-testid="package-credit-cost">
                {selectedApprovedCount}
              </div>
              <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">
                Créditos do Lote ({pkg.metadata.draftsApproved} aprovado(s) no Gate)
              </div>
            </div>

            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-4">
              <div
                className={`font-serif text-3xl font-bold tabular-nums ${
                  pkg.metadata.draftsFailed > 0 ? "text-error" : "text-on-surface"
                }`}
              >
                {pkg.metadata.draftsFailed}
              </div>
              <div className="font-mono text-xs uppercase tracking-wider text-on-surface-variant mt-1">
                Com Falhas no Gate
              </div>
            </div>
          </div>

          {/* 1. Rascunhos Gerados em Bloco PRIMEIRO (acionável acima da dobra) */}
          <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-6">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              <div>
                <h3 className="font-serif text-lg font-semibold text-on-surface">
                  Rascunhos Gerados em Bloco ({pkg.drafts.length})
                </h3>
                <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                  Seleciona os rascunhos que queres aprovar nesta semana ou abre qualquer um no Compositor/{ROTULOS_ROTAS.architect}.
                </p>
              </div>
            </div>

            {pkg.metadata.draftsApproved === 0 && (
              <p className="font-sans text-xs text-on-surface-variant mb-3">
                Nenhum rascunho passou no gate editorial — a aprovação em bloco só guarda conteúdo validado.
                Regenera o pacote ou melhora o perfil/keywords.
              </p>
            )}

            <div className="space-y-4">
              {pkg.drafts.map((d: PackageDraft) => {
                const approved = d.gateResult.status === "approved";
                const isSelected = approved && Boolean(selectedDraftIds[d.item.id]);
                const isExpanded = Boolean(expandedPackageDrafts[d.item.id]);
                const failedChecks = d.gateResult.checks.filter((c) => !c.passed && c.blocking !== false);
                const warningChecks = d.gateResult.checks.filter((c) => !c.passed && c.blocking === false);
                const passedCount = d.gateResult.checks.filter((c) => c.passed).length;
                const linkedSlot = d.item.storyBankItemId
                  ? packageScheduledSlots.find((s) => s.entry.storyId === d.item.storyBankItemId)?.slot
                  : undefined;

                return (
                  <div
                    key={d.item.id}
                    className={`rounded-xl border p-4 space-y-3 transition-colors ${
                      isSelected
                        ? "border-primary/40 bg-surface-container-low"
                        : "border-outline-variant/60 bg-surface-container-low/60"
                    }`}
                  >
                    <div className="flex items-start justify-between flex-wrap gap-3">
                      <label className="flex items-start gap-3 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!approved || Boolean(pkgApproval)}
                          onChange={() => onToggleDraftSelection(d.item.id)}
                          aria-label={`Incluir "${d.item.topic}" na aprovação em bloco`}
                          className="mt-1 h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary disabled:opacity-40 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <span className="font-serif font-semibold text-on-surface block">{d.item.topic}</span>
                          {linkedSlot && (
                            <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                              Agendamento previsto: {formatDate(linkedSlot.scheduledFor)} · 09:30
                            </span>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-2 shrink-0">
                        {pkgApproval && isSelected && (
                          <span className="font-mono text-xs uppercase tracking-wider text-success font-semibold">
                            ✓ guardado
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full font-semibold border ${
                            approved
                              ? "bg-success/15 text-success border-success/30"
                              : "bg-error/15 text-error border-error/30"
                          }`}
                        >
                          {approved ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                          Gate editorial: {estadoGate(d.gateResult.status)}
                        </span>
                      </div>
                    </div>

                    <p
                      className={`font-sans text-xs text-on-surface-variant leading-relaxed whitespace-pre-line ${
                        isExpanded ? "" : "line-clamp-3"
                      }`}
                    >
                      {d.item.body}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-outline-variant/40">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedPackageDrafts((prev) => ({
                              ...prev,
                              [d.item.id]: !isExpanded,
                            }))
                          }
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-sans text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                        >
                          {isExpanded ? "Recolher texto" : "Ler texto integral"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenDraftInComposer(d)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
                        >
                          <PenTool className="h-3.5 w-3.5 text-primary" />
                          <span>Abrir no Compositor</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenDraftInArchitect(d)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
                        >
                          <Compass className="h-3.5 w-3.5" />
                          <span>Abrir no {ROTULOS_ROTAS.architect}</span>
                        </button>
                      </div>

                      <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                        {passedCount}/{d.gateResult.checks.length} critérios do Gate
                      </span>
                    </div>

                    {(!approved || warningChecks.length > 0) && (
                      <ul className="space-y-1.5 rounded-lg border border-outline-variant/60 bg-surface p-3 text-xs">
                        {failedChecks.map((chk) => (
                          <li key={chk.key} className="text-error">
                            <strong>{rotuloGate(chk.key)}:</strong> {chk.message}
                          </li>
                        ))}
                        {warningChecks.map((chk) => (
                          <li
                            key={chk.key}
                            className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-on-surface"
                          >
                            <strong>Aviso · {rotuloGate(chk.key)}:</strong> {chk.message}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Temas do Calendário + Auditoria da Estratégia */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-6">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <h3 className="font-serif text-lg font-semibold text-on-surface">
                  Temas Sugeridos para o Calendário ({pkg.calendar.length})
                </h3>
                {pkgApproval && (
                  <span className="font-mono text-xs uppercase tracking-wider text-success font-semibold">
                    ✓ enviados para o Calendário
                  </span>
                )}
              </div>
              <div className="divide-y divide-outline-variant/30">
                {packageScheduledSlots.map(({ entry, slot }) => {
                  const excludedByChoice = Boolean(entry.storyId) && !selectedStoryIds.has(entry.storyId!);
                  return (
                    <div
                      key={entry.id}
                      className={`py-3 flex items-center justify-between gap-3 text-sm ${
                        excludedByChoice ? "opacity-55" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-on-surface font-medium block truncate">{entry.topic}</span>
                        {excludedByChoice && (
                          <span className="font-mono text-xs text-on-surface-variant">
                            Desmarcado deste lote
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs tabular-nums text-on-surface-variant shrink-0">
                        {formatDate(slot.scheduledFor)} · 09:30
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="font-serif text-lg font-semibold text-on-surface">
                  Auditoria da Estratégia de Posicionamento
                </h3>
                {(pkg.audit.weaknesses.length > 0 || pkg.audit.recommendations.length > 0) && (
                  <button
                    type="button"
                    onClick={() => onNavigate("settings")}
                    className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-high text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
                  >
                    <span>Corrigir perfil nas Definições</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {pkg.audit.weaknesses.length > 0 && (
                <div className="rounded-xl border border-warning/40 bg-warning/10 p-4">
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-bold block mb-1.5">
                    Lacunas Detetadas
                  </span>
                  <ul className="list-inside list-disc text-xs text-on-surface space-y-1">
                    {pkg.audit.weaknesses.map((w: string, idx: number) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {pkg.audit.recommendations.length > 0 && (
                <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
                  <span className="font-mono text-xs uppercase tracking-wider text-secondary font-bold block mb-1.5">
                    Recomendações Acionáveis
                  </span>
                  <ul className="list-inside list-disc text-xs text-on-surface space-y-1">
                    {pkg.audit.recommendations.map((r: string, idx: number) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
