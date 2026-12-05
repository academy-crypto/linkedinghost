import { useRef, useState } from "react";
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
  onOpenProfileStudio?: () => void;
  onRunAudit: () => void;
  runningAudit: boolean;
  savingProfile?: boolean;
  savingHashtags?: boolean;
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
  onOpenProfileStudio,
  onRunAudit,
  runningAudit,
  savingProfile = false,
  savingHashtags = false,
}: ProfileOptimizerTabProps) {
  const [activeGenerator, setActiveGenerator] = useState<"headlines" | "about" | "hashtags">(
    "headlines",
  );
  const headlinesTabRef = useRef<HTMLButtonElement>(null);
  const aboutTabRef = useRef<HTMLButtonElement>(null);
  const hashtagsTabRef = useRef<HTMLButtonElement>(null);
  const nicheInputRef = useRef<HTMLInputElement>(null);
  const problemInputRef = useRef<HTMLInputElement>(null);

  const generatorTabs: Array<{
    id: "headlines" | "about" | "hashtags";
    label: string;
    hasContent: boolean;
  }> = [
    { id: "headlines", label: "Headlines", hasContent: headlines.length > 0 },
    { id: "about", label: "Sobre", hasContent: Boolean(about.trim()) },
    { id: "hashtags", label: "Hashtags", hasContent: generatedHashtags.length > 0 },
  ];

  const handleGeneratorTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + 1) % generatorTabs.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + generatorTabs.length) % generatorTabs.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = generatorTabs.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const target = generatorTabs[nextIdx];
    if (!target) return;
    setActiveGenerator(target.id);
    if (target.id === "headlines") headlinesTabRef.current?.focus();
    else if (target.id === "about") aboutTabRef.current?.focus();
    else hashtagsTabRef.current?.focus();
  };

  return (
    <div className="space-y-6">
      {onOpenProfileStudio && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-xs">
          <div>
            <p className="font-semibold text-on-surface">
              Novo Estúdio de Ensaio &amp; Auditoria de Perfil LinkedIn disponível
            </p>
            <p className="text-on-surface-variant">
              Ensaia o perfil completo com espelho fiel ao LinkedIn, Raio-X NDA e aprovação secção a secção.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProfileStudio}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md bg-primary px-3.5 font-medium text-primary-foreground hover:bg-primary-active"
          >
            <span>Abrir Estúdio de Perfil</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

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
                      onClick={() => {
                        setActiveGenerator("headlines");
                        requestAnimationFrame(() => nicheInputRef.current?.focus());
                      }}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Corrigir Headline
                    </button>
                    <span className="text-outline-variant">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveGenerator("about");
                        requestAnimationFrame(() => problemInputRef.current?.focus());
                      }}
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

      {/* Seletor em abas para reduzir carga cognitiva: 1 gerador de cada vez */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Geradores de Otimização de Perfil"
          className="inline-flex flex-wrap items-center rounded-xl border border-outline-variant bg-surface-container-low p-1 gap-1"
        >
          {generatorTabs.map((tab, idx) => {
            const selected = activeGenerator === tab.id;
            const ref =
              tab.id === "headlines"
                ? headlinesTabRef
                : tab.id === "about"
                  ? aboutTabRef
                  : hashtagsTabRef;
            return (
              <button
                key={tab.id}
                ref={ref}
                id={`opt-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`opt-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveGenerator(tab.id)}
                onKeyDown={(e) => handleGeneratorTabKeyDown(e, idx)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-sans font-medium transition-colors cursor-pointer ${
                  selected
                    ? "bg-surface text-on-surface border border-outline-variant/80"
                    : "text-on-surface-variant hover:text-on-surface border border-transparent"
                }`}
              >
                <span>{tab.label}</span>
                {tab.hasContent && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-primary shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {activeGenerator === "headlines" && (
          <section
            id="opt-panel-headlines"
            role="tabpanel"
            aria-labelledby="opt-tab-headlines"
            className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm max-w-2xl"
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
                        disabled={savingProfile}
                        aria-busy={savingProfile}
                        onClick={() => onSaveHeadline(h)}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-primary hover:bg-primary/10 font-semibold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {savingProfile ? "A guardar..." : "Guardar no perfil"}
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
        )}

        {activeGenerator === "about" && (
          <section
            id="opt-panel-about"
            role="tabpanel"
            aria-labelledby="opt-tab-about"
            className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm max-w-2xl"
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
                      disabled={savingProfile}
                      aria-busy={savingProfile}
                      onClick={() => onSaveAbout(about)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-primary hover:bg-primary/10 font-semibold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {savingProfile ? "A guardar..." : "Guardar no perfil"}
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
        )}

        {activeGenerator === "hashtags" && (
          <section
            id="opt-panel-hashtags"
            role="tabpanel"
            aria-labelledby="opt-tab-hashtags"
            className="rounded-xl bg-surface-container border border-outline-variant p-5 flex flex-col justify-between gap-4 shadow-sm max-w-2xl"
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
                    disabled={savingHashtags}
                    aria-busy={savingHashtags}
                    onClick={onSaveHashtagsToKeywords}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-xs font-semibold text-primary hover:border-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {savingHashtags ? "A guardar..." : "Guardar nas keywords"}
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
        )}
      </div>
    </div>
  );
}
