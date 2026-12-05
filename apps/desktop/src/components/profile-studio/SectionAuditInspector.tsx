import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Plus,
  Sparkles,
} from "lucide-react";
import {
  LINKEDIN_PROFILE_LIMITS,
  type Profile,
  type ProfileSectionKey,
  type ProfileSectionStatus,
  type SectionAuditResult,
} from "@ghost/domain";
import {
  extractSectionText,
  getSectionMeta,
  resolveSectionStatus,
  STUDIO_SECTIONS,
  type SectionDeterministicEvaluation,
  type StudioProposalItem,
} from "../../lib/profileStudioAudit";

const STATUS_SHORT: Record<ProfileSectionStatus, { label: string; dot: string }> = {
  empty: { label: "Vazia", dot: "bg-outline" },
  draft: { label: "Em ensaio", dot: "bg-on-surface-variant" },
  needs_changes: { label: "Ajustes", dot: "bg-warning" },
  ai_approved: { label: "Aprovada", dot: "bg-success" },
  applied_linkedin: { label: "No LinkedIn", dot: "bg-primary" },
  locally_modified: { label: "Alterada", dot: "bg-warning" },
};

export interface SectionAuditInspectorProps {
  profile: Profile;
  selectedSection: ProfileSectionKey;
  onSelectSection: (section: ProfileSectionKey) => void;
  deterministic: SectionDeterministicEvaluation;
  lastAudit?: SectionAuditResult;
  auditing: boolean;
  generatingProposals: boolean;
  proposals: StudioProposalItem[];
  onRunAudit: () => Promise<void>;
  onGenerateProposals: () => Promise<void>;
  onApplyAndApprove: (proposedText?: string) => void;
  onToggleAppliedLinkedIn: (applied: boolean) => void;
  onAnchorMetric: (metric: string) => Promise<void>;
  onCopySection: (text: string) => Promise<void>;
  canManageSettings: boolean;
  recentPostsCount: number;
  previewMode: "desktop" | "mobile";
}

/**
 * Painel Inspetor de Auditoria & Aprovação por secção:
 * Camada 1 determinística (0 créditos, ao vivo) + Camada 2 IA sob clique +
 * comparação lado a lado + aprovação humana (RF-05) + cópia direta.
 */
export default function SectionAuditInspector({
  profile,
  selectedSection,
  onSelectSection,
  deterministic,
  lastAudit,
  auditing,
  generatingProposals,
  proposals,
  onRunAudit,
  onGenerateProposals,
  onApplyAndApprove,
  onToggleAppliedLinkedIn,
  onAnchorMetric,
  onCopySection,
  canManageSettings,
  recentPostsCount,
  previewMode,
}: SectionAuditInspectorProps) {
  const [selectedProposalIdx, setSelectedProposalIdx] = useState(0);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [anchoringMetric, setAnchoringMetric] = useState<string | null>(null);

  useEffect(() => {
    setSelectedProposalIdx(0);
  }, [selectedSection, proposals.length]);

  const meta = getSectionMeta(selectedSection);
  const status = resolveSectionStatus(selectedSection, profile, recentPostsCount);
  const currentText = extractSectionText(selectedSection, profile);
  const activeProposal = proposals[selectedProposalIdx];
  const isApplied = status === "applied_linkedin";
  const supportsTextRewrite =
    selectedSection === "hero" || selectedSection === "about";

  const foldLimit =
    previewMode === "mobile"
      ? LINKEDIN_PROFILE_LIMITS.summaryFoldMobile
      : LINKEDIN_PROFILE_LIMITS.summaryFoldDesktop;

  const inspectorBody = (
    <div className="space-y-4">
      {/* Navegador compacto de secções */}
      <div>
        <p className="mb-2 text-xs font-medium text-on-surface-variant">
          Secções do ensaio
        </p>
        <div className="flex flex-wrap gap-1.5">
          {STUDIO_SECTIONS.map((sec) => {
            const st = resolveSectionStatus(sec.key, profile, recentPostsCount);
            const active = sec.key === selectedSection;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => onSelectSection(sec.key)}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${STATUS_SHORT[st].dot}`}
                  aria-hidden="true"
                />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cabeçalho da secção ativa */}
      <div className="border-t border-outline-variant pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-medium text-on-surface">{meta.label}</h3>
            <p className="mt-0.5 text-xs text-on-surface-variant">{meta.hint}</p>
          </div>
          {lastAudit && (
            <span className="shrink-0 rounded-md border border-outline-variant bg-surface px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-on-surface">
              {lastAudit.score}/100
            </span>
          )}
        </div>
      </div>

      {/* CAMADA 1 — GATES DETERMINÍSTICOS AO VIVO (0 CRÉDITOS) */}
      <div
        data-testid="deterministic-checks-panel"
        className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-on-surface">
            Verificação ao vivo
          </span>
          <span className="font-mono text-xs text-on-surface-variant">0 créditos</span>
        </div>
        <ul className="space-y-1.5">
          {deterministic.checks.map((chk) => (
            <li key={chk.id} className="flex items-start gap-2 text-xs">
              {chk.passed ? (
                <CheckCircle2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    chk.blocking ? "text-error" : "text-warning"
                  }`}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <span className="font-medium text-on-surface">{chk.label}: </span>
                <span className="text-on-surface-variant">{chk.detail}</span>
              </div>
            </li>
          ))}
        </ul>

        {/* Atalho 1-clique para ancorar métricas detetadas sem fonte */}
        {deterministic.unsupportedNumbers.length > 0 && canManageSettings && (
          <div className="border-t border-outline-variant pt-2.5 space-y-1.5">
            <p className="text-xs font-medium text-on-surface">
              Ancorar métricas no Banco de Evidências:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {deterministic.unsupportedNumbers.map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={anchoringMetric === num}
                  onClick={async () => {
                    setAnchoringMetric(num);
                    try {
                      await onAnchorMetric(num);
                    } finally {
                      setAnchoringMetric(null);
                    }
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2.5 text-xs font-medium text-warning hover:bg-warning/20 disabled:opacity-60"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Ancorar {num}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* CAMADA 2 — AUDITORIA IA + PROPOSTAS (1 CTA PRIMÁRIO) */}
      <div className="space-y-3 border-t border-outline-variant pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="audit-section-ai-btn"
            disabled={!canManageSettings || auditing}
            onClick={() => void onRunAudit()}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-60 motion-reduce:transition-none"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {auditing ? "A auditar secção..." : "Auditar secção com IA (1 crédito)"}
            </span>
          </button>

          {supportsTextRewrite && (
            <button
              type="button"
              data-testid="generate-proposals-btn"
              disabled={!canManageSettings || generatingProposals}
              onClick={() => void onGenerateProposals()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-60 motion-reduce:transition-none"
            >
              <span>{generatingProposals ? "A gerar..." : "Gerar 3 propostas"}</span>
            </button>
          )}
        </div>

        {/* Resultado da última auditoria */}
        {lastAudit && (
          <div
            data-testid="section-audit-result"
            className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`font-semibold ${
                  lastAudit.verdict === "approved" ? "text-success" : "text-warning"
                }`}
              >
                {lastAudit.verdict === "approved"
                  ? "Pronta para aprovação"
                  : "Melhorias recomendadas"}
              </span>
              <span className="font-mono text-on-surface-variant tabular-nums">
                {lastAudit.score}/100
              </span>
            </div>
            <p className="leading-relaxed text-on-surface">{lastAudit.summary}</p>

            {lastAudit.criteria.length > 0 && (
              <div className="space-y-1.5">
                {lastAudit.criteria.map((c, idx) => (
                  <div key={idx} className="space-y-0.5">
                    <div className="flex items-center justify-between font-medium text-on-surface">
                      <span>{c.criterion}</span>
                      <span className="font-mono tabular-nums">{c.score}/100</span>
                    </div>
                    <p className="text-on-surface-variant">{c.feedback}</p>
                  </div>
                ))}
              </div>
            )}

            {lastAudit.issues.length > 0 && (
              <div className="border-t border-outline-variant pt-2.5 space-y-2">
                <p className="font-semibold text-on-surface">O que corrigir:</p>
                {lastAudit.issues.map((issue, idx) => (
                  <div key={idx} className="rounded bg-surface p-2.5 space-y-1">
                    <p className="font-medium text-on-surface">{issue.problem}</p>
                    {issue.why && <p className="text-on-surface-variant">{issue.why}</p>}
                    {issue.fix && <p className="text-primary font-medium">Ação: {issue.fix}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3 Propostas + Diff lado a lado */}
        {proposals.length > 0 && activeProposal && (
          <div
            data-testid="section-proposals-diff"
            className="rounded-md border border-primary/30 bg-surface-container-low p-3.5 space-y-3 text-xs"
          >
            <div className="flex flex-wrap gap-1.5">
              {proposals.map((prop, idx) => (
                <button
                  key={prop.angle}
                  type="button"
                  onClick={() => setSelectedProposalIdx(idx)}
                  className={`min-h-[32px] rounded-md border px-2.5 text-xs font-medium ${
                    idx === selectedProposalIdx
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {prop.angle}
                </button>
              ))}
            </div>

            <p className="text-on-surface-variant">{activeProposal.rationale}</p>

            {/* Comparação Atual vs Proposta */}
            <div className="grid grid-cols-1 gap-2">
              <div className="rounded border border-outline-variant bg-surface p-2.5">
                <p className="mb-1 font-medium text-on-surface-variant">Atual</p>
                <p className="whitespace-pre-line text-on-surface">
                  {(selectedSection === "hero" ? profile.headline : currentText) || "(vazio)"}
                </p>
              </div>
              <div className="rounded border border-primary/40 bg-surface p-2.5">
                <p className="mb-1 font-medium text-primary">
                  Proposta · {activeProposal.angle}
                </p>
                <p className="whitespace-pre-line text-on-surface">
                  {selectedSection === "about"
                    ? activeProposal.text.slice(0, foldLimit)
                    : activeProposal.text}
                  {selectedSection === "about" && activeProposal.text.length > foldLimit && (
                    <span className="ml-1 rounded bg-primary/10 px-1 text-primary">
                      ...ver mais
                    </span>
                  )}
                </p>
              </div>
            </div>

            {canManageSettings && (
              <button
                type="button"
                data-testid="apply-approve-proposal-btn"
                onClick={() => onApplyAndApprove(activeProposal.text)}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md border border-success/40 bg-success/10 px-3 text-xs font-semibold text-success hover:bg-success/20"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Aplicar proposta e aprovar secção</span>
              </button>
            )}
          </div>
        )}

        {/* Aprovação direta (RF-05) + Handoff para o LinkedIn */}
        <div className="space-y-2.5 border-t border-outline-variant pt-3">
          {canManageSettings && (
            <button
              type="button"
              data-testid="approve-section-btn"
              disabled={deterministic.ndaHits.length > 0 || !currentText.trim()}
              onClick={() => onApplyAndApprove()}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:border-success hover:text-success disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Aprovar versão atual da secção</span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="copy-section-linkedin-btn"
              disabled={!currentText.trim()}
              onClick={() =>
                void onCopySection(
                  selectedSection === "hero" ? (profile.headline ?? currentText) : currentText,
                )
              }
              className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface hover:bg-surface disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar para LinkedIn</span>
            </button>

            {(profile.studioData?.customPublicUrl || profile.linkedinProfileUrl) && (
              <a
                href={profile.studioData?.customPublicUrl || profile.linkedinProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-primary hover:underline"
              >
                <span>Abrir LinkedIn</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>

          {canManageSettings && (
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-2 text-xs text-on-surface">
              <input
                type="checkbox"
                checked={isApplied}
                disabled={!currentText.trim()}
                onChange={(e) => onToggleAppliedLinkedIn(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Marcar como atualizado no LinkedIn</span>
            </label>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop: coluna sticky */}
      <aside
        aria-label="Inspetor de Auditoria e Aprovação"
        data-testid="section-audit-inspector"
        className="hidden lg:block lg:sticky lg:top-4 rounded-lg border border-outline-variant bg-surface-container p-5"
      >
        {inspectorBody}
      </aside>

      {/* Mobile (<1024px): barra compacta + painel expansível */}
      <div className="lg:hidden rounded-lg border border-outline-variant bg-surface-container p-4 space-y-3">
        <button
          type="button"
          onClick={() => setMobileSheetOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div>
            <p className="font-serif text-base font-medium text-on-surface">
              Inspetor · {meta.label}
            </p>
            <p className="text-xs text-on-surface-variant">
              {deterministic.allPassed
                ? "Verificações determinísticas sem falhas"
                : `${deterministic.checks.filter((c) => !c.passed).length} ponto(s) a rever`}
            </p>
          </div>
          {mobileSheetOpen ? (
            <ChevronUp className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
          )}
        </button>
        {mobileSheetOpen && inspectorBody}
      </div>
    </>
  );
}
