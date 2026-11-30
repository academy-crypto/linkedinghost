import { useRef } from "react";
import type { Profile, ProfileAudit } from "@ghost/domain";
import { ArrowRight, CheckCircle2, Copy, RefreshCw, ShieldAlert, UserCheck } from "lucide-react";
import ProfileSourceBadge from "../ProfileSourceBadge";

interface ProfileOptimizerTabProps {
  profileData: Profile | null;
  audit: ProfileAudit | null;
  niche: string;
  onChangeNiche: (value: string) => void;
  result: string;
  onChangeResult: (value: string) => void;
  headlines: string[];
  generatingHeadline: boolean;
  onGenerateHeadline: () => void;
  onSaveHeadline: (headline: string) => void;
  problem: string;
  onChangeProblem: (value: string) => void;
  solution: string;
  onChangeSolution: (value: string) => void;
  about: string;
  onChangeAbout: (value: string) => void;
  generatingAbout: boolean;
  onGenerateAbout: () => void;
  onSaveAbout: (summary: string) => void;
  hashtagTopic: string;
  onChangeHashtagTopic: (value: string) => void;
  generatedHashtags: string[];
  generatingHashtags: boolean;
  onGenerateHashtags: () => void;
  onSaveHashtagsToKeywords: () => void;
  onInsertHashtagsInDraft: () => void;
  onCopyText: (text: string, label: string) => void;
  onOpenProfileCard: () => void;
  onRunAudit: () => void;
  runningAudit: boolean;
}

export default function ProfileOptimizerTab({
  profileData,
  audit,
  niche,
  onChangeNiche,
  result,
  onChangeResult,
  headlines,
  generatingHeadline,
  onGenerateHeadline,
  onSaveHeadline,
  problem,
  onChangeProblem,
  solution,
  onChangeSolution,
  about,
  onChangeAbout,
  generatingAbout,
  onGenerateAbout,
  onSaveAbout,
  hashtagTopic,
  onChangeHashtagTopic,
  generatedHashtags,
  generatingHashtags,
  onGenerateHashtags,
  onSaveHashtagsToKeywords,
  onInsertHashtagsInDraft,
  onCopyText,
  onOpenProfileCard,
  onRunAudit,
  runningAudit,
}: ProfileOptimizerTabProps) {
  const nicheInputRef = useRef<HTMLInputElement>(null);
  const problemInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-6">
      {/* Faixa de Diagnóstico Acionável do Perfil */}
      <section
        aria-labelledby="architect-profile-diag-heading"
        className="rounded-xl bg-surface-container border border-outline-variant p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-surface-container-low border border-outline-variant flex flex-col items-center justify-center shrink-0">
              <span className="font-serif text-lg font-bold text-primary leading-none tabular-nums">
                {audit ? audit.completenessScore : "—"}
              </span>
              <span className="font-mono text-xs text-on-surface-variant">/ 100</span>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="architect-profile-diag-heading" className="font-serif text-base font-semibold text-on-surface">
                  Diagnóstico &amp; Identidade do Perfil
                </h2>
                {profileData && <ProfileSourceBadge profile={profileData} />}
              </div>
              <p className="text-xs text-on-surface-variant truncate max-w-2xl">
                {profileData?.headline?.trim()
                  ? `Headline atual: ${profileData.headline}`
                  : "Ainda sem headline executiva guardada no teu perfil."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRunAudit}
              disabled={runningAudit || !profileData}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${runningAudit ? "animate-spin" : ""}`} aria-hidden="true" />
              <span>{runningAudit ? "A reauditar..." : "Reauditar perfil"}</span>
            </button>
            <button
              type="button"
              onClick={onOpenProfileCard}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ver e editar perfil completo</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {audit && (audit.weaknesses.length > 0 || audit.recommendations.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-outline-variant/60">
            {audit.weaknesses.length > 0 && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider font-semibold text-on-surface">
                  <ShieldAlert className="h-3.5 w-3.5 text-error" aria-hidden="true" />
                  <span>Lacunas detetadas ({audit.weaknesses.length})</span>
                </div>
                <ul className="space-y-1 text-xs text-on-surface list-disc list-inside">
                  {audit.weaknesses.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {audit.recommendations.length > 0 && (
              <div className="rounded-lg border border-outline-variant bg-surface-container-low p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider font-semibold text-secondary">
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Ações recomendadas ({audit.recommendations.length})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => nicheInputRef.current?.focus()}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Corrigir Headline
                    </button>
                    <span className="text-outline-variant">·</span>
                    <button
                      type="button"
                      onClick={() => problemInputRef.current?.focus()}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Reescrever Sobre
                    </button>
                  </div>
                </div>
                <ul className="space-y-1 text-xs text-on-surface list-disc list-inside">
                  {audit.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3 Cartões de Geradores alinhados em altura */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* Card 1: Headlines Estratégicas */}
        <section
          aria-labelledby="opt-headline-heading"
          className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm h-full"
        >
          <div className="space-y-4">
            <div className="border-b border-outline-variant/60 pb-3">
              <h3 id="opt-headline-heading" className="font-serif text-lg font-semibold text-on-surface">
                Headlines Estratégicas
              </h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Gera 3 variantes de posicionamento e aplica com 1 clique no perfil.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="architect-niche-input"
                  className="block text-xs font-medium text-on-surface mb-1"
                >
                  Nicho / Área de Atuação
                </label>
                <input
                  id="architect-niche-input"
                  ref={nicheInputRef}
                  type="text"
                  value={niche}
                  onChange={(e) => onChangeNiche(e.target.value)}
                  placeholder="Ex.: Growth B2B, Engenharia de Software"
                  className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="architect-result-input"
                  className="block text-xs font-medium text-on-surface mb-1"
                >
                  Resultado Principal / Proposta
                </label>
                <input
                  id="architect-result-input"
                  type="text"
                  value={result}
                  onChange={(e) => onChangeResult(e.target.value)}
                  placeholder="Ex.: Escalar operações com previsibilidade"
                  className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {headlines.length > 0 && (
              <div className="space-y-2.5 pt-3 border-t border-outline-variant/60">
                <div className="text-xs font-mono uppercase tracking-wider text-on-surface-variant">
                  Opções Sugeridas (clica para copiar)
                </div>
                {headlines.map((h, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-surface-container-low border border-outline-variant space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => onCopyText(h, "Headline")}
                      className="w-full text-left text-xs text-on-surface font-medium leading-snug hover:text-primary transition-colors cursor-pointer"
                    >
                      {h}
                    </button>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/40">
                      <button
                        type="button"
                        onClick={() => onSaveHeadline(h)}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-primary hover:bg-primary/10 font-semibold cursor-pointer transition-colors"
                      >
                        Guardar no perfil
                      </button>
                      <button
                        type="button"
                        onClick={() => onCopyText(h, "Headline")}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copiar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerateHeadline}
            disabled={!niche.trim() || !result.trim() || generatingHeadline}
            aria-busy={generatingHeadline}
            className="w-full min-h-[40px] py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {generatingHeadline ? "A gerar headlines..." : "Gerar Headlines"}
          </button>
        </section>

        {/* Card 2: Secção Sobre / Resumo */}
        <section
          aria-labelledby="opt-about-heading"
          className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm h-full"
        >
          <div className="space-y-4">
            <div className="border-b border-outline-variant/60 pb-3">
              <h3 id="opt-about-heading" className="font-serif text-lg font-semibold text-on-surface">
                Secção Sobre / Resumo
              </h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Narrativa executiva em 1.ª pessoa para converter visitantes em oportunidades.
              </p>
            </div>

            {profileData?.summary?.trim() && !about && (
              <div className="rounded-lg bg-surface-container-low border border-outline-variant/80 p-3 text-xs text-on-surface-variant">
                <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold block mb-1">
                  Secção Sobre atual
                </span>
                <p className="line-clamp-3 leading-relaxed">{profileData.summary}</p>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="architect-problem-input"
                  className="block text-xs font-medium text-on-surface mb-1"
                >
                  Problema que resolves
                </label>
                <input
                  id="architect-problem-input"
                  ref={problemInputRef}
                  type="text"
                  value={problem}
                  onChange={(e) => onChangeProblem(e.target.value)}
                  placeholder="Ex.: Fricção na retenção de talento técnico"
                  className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="architect-solution-input"
                  className="block text-xs font-medium text-on-surface mb-1"
                >
                  Como resolves (Solução)
                </label>
                <input
                  id="architect-solution-input"
                  type="text"
                  value={solution}
                  onChange={(e) => onChangeSolution(e.target.value)}
                  placeholder="Ex.: Metodologia de onboarding estruturado em 5 dias"
                  className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {about && (
              <div className="pt-3 border-t border-outline-variant/60 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-on-surface-variant">
                    Secção Sobre Gerada
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveAbout(about)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-primary hover:bg-primary/10 font-semibold cursor-pointer transition-colors"
                    >
                      Guardar no perfil
                    </button>
                    <button
                      type="button"
                      onClick={() => onCopyText(about, "Secção Sobre")}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copiar</span>
                    </button>
                  </div>
                </div>
                <label htmlFor="architect-about-output" className="sr-only">
                  Texto gerado da secção Sobre
                </label>
                <textarea
                  id="architect-about-output"
                  value={about}
                  onChange={(e) => onChangeAbout(e.target.value)}
                  rows={6}
                  className="w-full bg-surface-container-low border border-outline-variant rounded-xl p-3 text-xs text-on-surface focus:outline-none focus:border-primary leading-relaxed font-sans"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerateAbout}
            disabled={!problem.trim() || !solution.trim() || generatingAbout}
            aria-busy={generatingAbout}
            className="w-full min-h-[40px] py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {generatingAbout ? "A estruturar secção Sobre..." : "Gerar Secção Sobre"}
          </button>
        </section>

        {/* Card 3: Hashtags Estratégicas */}
        <section
          aria-labelledby="opt-hashtags-heading"
          className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm h-full"
        >
          <div className="space-y-4">
            <div className="border-b border-outline-variant/60 pb-3">
              <h3 id="opt-hashtags-heading" className="font-serif text-lg font-semibold text-on-surface">
                Hashtags Estratégicas
              </h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Tags de alcance B2B prontas a guardar nas keywords ou inserir no rascunho.
              </p>
            </div>

            <div>
              <label
                htmlFor="architect-hashtag-topic-input"
                className="block text-xs font-medium text-on-surface mb-1"
              >
                Tema do Conteúdo
              </label>
              <input
                id="architect-hashtag-topic-input"
                type="text"
                value={hashtagTopic}
                onChange={(e) => onChangeHashtagTopic(e.target.value)}
                placeholder="Ex.: Liderança, Inteligência Artificial, Finanças"
                className="w-full min-h-[38px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary"
              />
            </div>

            {generatedHashtags.length > 0 && (
              <div className="space-y-3 pt-3 border-t border-outline-variant/60">
                <div className="flex flex-wrap gap-2">
                  {generatedHashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onCopyText(tag, tag)}
                      className="min-h-[36px] text-xs font-mono bg-primary/10 border border-primary/25 text-primary px-2.5 py-1 rounded-lg hover:bg-primary/20 transition-colors cursor-pointer"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onSaveHashtagsToKeywords}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold text-primary hover:border-primary transition-colors cursor-pointer"
                  >
                    Guardar nas keywords
                  </button>
                  <button
                    type="button"
                    onClick={onInsertHashtagsInDraft}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-medium text-on-surface hover:border-primary transition-colors cursor-pointer"
                  >
                    Inserir no rascunho
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(generatedHashtags.join(" "), "Hashtags")}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar todas</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerateHashtags}
            disabled={!hashtagTopic.trim() || generatingHashtags}
            aria-busy={generatingHashtags}
            className="w-full min-h-[40px] py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {generatingHashtags ? "A analisar tags..." : "Gerar Hashtags"}
          </button>
        </section>
      </div>
    </div>
  );
}
