import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  ShieldCheck,
  Sparkles,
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
import type { ContentItem, ContentGateResult, Profile, RedactableProfileFields, StoryCategory } from "@ghost/domain";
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
  const onboarding = useOnboardingStore();
  const appState = useAppStore();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);
  /**
   * Achado 3.2: confirmação — verificada, não prometida — de que a regra de
   * confidencialidade da pessoa segurou no texto gerado. Vive em estado próprio
   * porque o sítio onde acontece (a geração, no Passo 3) e o sítio onde tem de
   * ser lida (o ecrã do rascunho, já depois de gerar) são diferentes.
   *
   * Substitui um estado anterior (`csvFeedback`) que era escrito no
   * `handleGenerate` e renderizado dentro do bloco do Passo 1 — que a essa hora
   * já estava desmontado. O texto era produzido e deitado fora: ninguém o via.
   * O import do CSV tem feedback próprio no `ProfileCsvImport`.
   */
  const [redactionNotice, setRedactionNotice] = useState<
    { ok: boolean; message: string } | null
  >(null);
  const [importedProfile, setImportedProfile] = useState<RedactableProfileFields | null>(null);
  // Pré-visualização do cartão de perfil no fim do onboarding.
  const [profileCardOpen, setProfileCardOpen] = useState(false);

  /**
   * AUDITORIA 2026-09-24, achado 5.1 — o erro do SSI deixou de aparecer só no
   * fim. Antes, um valor inválido escrito no Passo 1 só rebentava no
   * `handleGenerate`, dois passos depois, com o formulário todo preenchido: a
   * pessoa não tinha como saber que o problema estava no primeiro campo que
   * escreveu. A validação é a mesma função pura (`parseSsi`), só passou a ser
   * mostrada junto do campo.
   */
  const ssiRaw = onboarding.ssi.trim();
  const ssiParse = parseSsi(ssiRaw);
  const ssiError = ssiRaw !== "" && !ssiParse.ok ? ssiParse.error : null;

  /**
   * O que é preciso para deixar o Passo 1. Uma só definição porque há **três**
   * saídas — o botão de continuar e os dois saltos de navegação no topo — e a
   * regra tem de ser a mesma nas três: corrigir só o botão deixava a navegação
   * a permitir o salto com um SSI inválido, que é o sintoma original do 5.1.
   */
  const podeSairDoPasso1 =
    onboarding.name.trim() !== "" && onboarding.goals.trim() !== "" && ssiError === null;

  /**
   * Fase A — escolher um arquétipo sugere Tom de voz e Público-Alvo a partir do
   * `PERSONA_PRESETS` do domínio. Nunca passa por cima de texto já escrito: a
   * regra de merge (vazio → preenche; sugestão anterior → atualiza; texto
   * próprio → intocado) vive em `lib/archetypes.ts` e é testada lá.
   */
  const handleSelectArchetype = (arch: (typeof ARCHETYPES)[number]) => {
    const suggestion = archetypeVoiceSuggestion(arch);
    onboarding.selectArchetype(arch.id, arch.persona, suggestion.tone, suggestion.goals);
  };

  // O arquétipo escolhido, para o cabeçalho da grelha. `null` é um estado
  // legítimo: no arranque (persona P2 por omissão) e em personas sem cartão
  // próprio (P1/P5, vindas de recalibração) não há escolha para anunciar.
  const archetypeSelecionado = archetypeById(onboarding.archetypeId);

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
      // O SSI já é validado no próprio campo (Passo 1, achado 5.1). Esta guarda
      // mantém-se porque `handleGenerate` continua a ser a última porta antes
      // de gravar: nenhum caminho alternativo pode meter aqui um valor inválido.
      const ssiRawValue = onboarding.ssi.trim();
      let ssiValue: number | null = null;
      if (ssiRawValue !== "") {
        const parsed = parseSsi(ssiRawValue);
        if (!parsed.ok) throw new Error(parsed.error);
        ssiValue = parsed.value;
      }
      const store = appState.store;
      let ws = appState.workspace;

      // FASE 2: o perfil editorial é o que o ai-gateway lê server-side e injeta
      // no prompt (nicho, público prioritário, frases banidas). Sem isto, o
      // onboarding continuava a capturar dados que morriam no browser.
      const profilePatch = {
        niche: onboarding.niche.trim(),
        audiencePriority: onboarding.audiencePriority.trim(),
        bannedFramings: parseBannedFramings(onboarding.bannedFramings),
      };

      if (onboarding.isRecalibrating && ws) {
        // Recalibração de workspace existente
        ws = await store.updateWorkspace(ws.id, {
          name: onboarding.name.trim() || ws.name,
          persona: onboarding.persona,
          voice: {
            ...ws.voice,
            tone: onboarding.tone.trim() || ws.voice.tone,
            audience: onboarding.goals.trim() || ws.voice.audience,
          },
          profile: profilePatch,
        });
        appState.setWorkspace(ws);
      } else {
        // Novo workspace
        ws = await store.createWorkspace({
          name: onboarding.name || "A Minha Marca",
          persona: onboarding.persona,
          voice: {
            tone: onboarding.tone || "afirmativo e confiante",
            audience: onboarding.goals || "Líderes de tecnologia e inovação",
            language: "pt-PT",
            volume: "medium",
            preferredHook: null,
            offLimitsTopics: [],
          },
          profile: profilePatch,
          selfReportedSSI: ssiValue,
          ownerId: appState.user?.id,
        });
        appState.setWorkspace(ws);
      }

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

      // FASE 2: o número que o utilizador escreveu na história é registado
      // também no banco de evidências. Sem este passo o produto ficava
      // incoerente consigo próprio: o onboarding pedia um resultado real, a
      // história guardava-o, e o gate de geração recusava-o por não ter
      // evidência registada. As duas entidades continuam separadas por desenho
      // (uma história é matéria narrativa, uma evidência é uma afirmação
      // verificável); o que partilham é a origem, que é o próprio utilizador.
      const declaredNumber = onboarding.storyNumber.trim();
      if (declaredNumber) {
        await store.createEvidence({
          workspaceId: ws.id,
          claim: onboarding.storyTitle.trim() || onboarding.storyFact.trim(),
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
        redactionRules: [rule],
      });

      const saved = await store.saveDraft(generated);
      setDraft(saved);
      appState.setDraft(saved);

      // Auditoria básica de perfil — usa dados do CSV se o utilizador importou.
      //
      // AUDITORIA 2026-09-19: o texto importado passa pelas MESMAS regras de
      // redação que o texto escrito à mão. O `Summary` do Profile.csv é onde o
      // nome do empregador aparece com mais frequência, e até aqui entrava em
      // claro na base de dados e seguia daí para o prompt da IA — a regra que o
      // utilizador acabava de definir duas etapas antes, no mesmo ecrã, não lhe
      // era aplicada.
      const now = new Date().toISOString();
      const { profile: safeImported, redactedFields } = redactImportedProfile(
        {
          headline: importedProfile?.headline,
          summary: importedProfile?.summary,
          industry: importedProfile?.industry,
          location: importedProfile?.location,
        },
        [rule],
      );
      // AUDITORIA 2026-09-24, achado 3.2 — o feedback de proteção de dados
      // existia mas nunca chegava a ninguém: era escrito aqui (Passo 3) e
      // renderizado dentro do bloco do Passo 1, que a essa hora já está
      // desmontado. Passa a ser mostrado no ecrã do rascunho, onde a pessoa
      // efetivamente está.
      //
      // E deixa de depender do import: a afirmação é verificada contra o texto
      // que o motor devolveu (função pura em `lib/redactionNotice.ts`), em vez
      // de ser uma frase de cortesia. Assim, quem escreveu a história à mão — o
      // caminho normal, sem CSV — também recebe confirmação, que era o que o
      // achado pedia; e se a proteção NÃO segurou, diz que não segurou.
      //
      // A headline passa a ser escrita à mão neste ecrã, por isso tem de passar
      // pela MESMA censura que se aplica ao texto importado (regra de
      // 2026-09-19: a redação aplica-se à origem do texto, não ao seu destino).
      // Guarda-se o resultado censurado, não o original: é esse que fica no
      // perfil e alimenta a auditoria.
      const headlineOriginal = onboarding.headline.trim();
      const headlineCensurada = applyRedactionRules(headlineOriginal, [rule]);

      // AUDITORIA 2026-09-25 — apagamento do perfil na recalibração.
      //
      // O `applyProfilePatch` seguinte recebia `current = null`, que é a ordem
      // para montar o perfil a partir do base vazio. Num workspace que já tinha
      // perfil gravado, isto **substituí-o** por vazios: headline, About,
      // competências e a proveniência do import desapareciam só por a pessoa
      // ter passado pelo wizard outra vez (Definições → "Recalibrar"). Ia
      // diretamente contra a regra de ouro do próprio `lib/profileMerge.ts` —
      // «uma gravação nunca leva consigo os campos que não tocou».
      //
      // Passa a ler-se o perfil existente e a enviar apenas o que ESTA sessão
      // conhece: a headline (deste ecrã) e, se houve import, os campos que ele
      // traz. O resto fica onde estava.
      const perfilExistente = await store.getProfile(ws.id);
      const patch: ProfilePatch = {};
      if (headlineCensurada !== "") patch.headline = headlineCensurada;
      if (importedProfile) {
        // Só o que o export trouxe. Atribuir `""` aqui apagaria um About
        // gravado noutra altura — que é exatamente o defeito que esta secção
        // veio corrigir.
        if (safeImported.summary) patch.summary = safeImported.summary;
        if (safeImported.industry) patch.industry = safeImported.industry;
        if (safeImported.location) patch.location = safeImported.location;
      }

      // O que a faixa pode afirmar, sem exagerar: campos em que a censura
      // atuou **e** que esta gravação escreveu. `redactedFields` vinha do texto
      // importado; se a pessoa apagou esse campo depois, ele não chega ao
      // perfil, e nomeá-lo seria dizer «protegemos» algo que no fim nem existe.
      const camposProtegidos: string[] = [];
      if ("headline" in patch && headlineCensurada !== headlineOriginal) {
        camposProtegidos.push("headline");
      }
      for (const campo of ["summary", "industry", "location"] as const) {
        if (campo in patch && redactedFields.includes(campo)) camposProtegidos.push(campo);
      }
      setRedactionNotice(
        buildRedactionNotice({
          forbiddenTerm: rule.forbiddenTerm,
          substituteTerm: onboarding.redactionSubstitute,
          protectedFields: camposProtegidos,
          generatedText: [saved.item.body, saved.item.cta ?? ""].join("\n"),
        }),
      );

      // O perfil base é montado pelo helper partilhado (`emptyProfileFor`) — o
      // mesmo que Definições e os geradores do Architect usam — para os
      // valores-base não divergirem entre os três sítios.
      const perfilFinal: Profile = applyProfilePatch(
        perfilExistente,
        emptyProfileFor(ws, { fullName: appState.user?.name, photoUrl: appState.user?.avatarUrl }, now),
        patch,
        // `mergeProfileProvenance` decide o badge: um import repinta a
        // proveniência; sem import, a anterior (p.ex. csv_import) sobrevive.
        importedProfile ? "csv_import" : "manual",
        now,
      );
      await store.saveProfile(perfilFinal);
      const audit = await store.auditProfile(perfilFinal);
      appState.setAudit(audit);

      onboarding.markDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  // Determinar passo numérico ativo (1, 2 ou 3)
  const currentStepNumber =
    onboarding.step === "conta" ? 1 : onboarding.step === "redacao" ? 2 : 3;

  // Renderização do rascunho gerado (conclusão do onboarding)
  if (draft) {
    return (
      <div className="relative min-h-screen bg-background text-on-background">
        <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
          <div className="absolute -top-[20%] left-1/2 -translate-x-1/2 w-[900px] h-[500px] bg-primary/10 blur-[130px] rounded-full" />
        </div>

        <main className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 pt-12 pb-24">
          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-8 shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-3 border-b border-outline-variant/30 pb-6 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/30">
                <Icon icon={CheckCircle2} size={22} className="text-primary" />
              </div>
              <div>
                <h2 className="font-serif text-2xl font-bold text-on-surface">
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
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold ${
                    draft.gate.status === "approved"
                      ? "bg-secondary-container/30 text-tertiary border border-tertiary/40"
                      : "bg-error-container/30 text-error border border-error/40"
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

            { /* Achado 3.2 — confirmação de proteção de dados no ecrã onde a pessoa
                 efetivamente está. Antes, esta mensagem era escrita durante a
                 geração e renderizada dentro do Passo 1, já desmontado: ninguém
                 a viu nunca. `aria-label` porque este ecrã já tem outras
                 regiões `status` (o badge do gate, o feedback do import) e a
                 notificação tem de se distinguir delas. */}
            {redactionNotice && (
              <div
                role="status"
                aria-label="Proteção de dados"
                className={`mb-6 flex items-start gap-2.5 rounded-xl border p-4 text-xs ${
                  redactionNotice.ok
                    ? "border-tertiary/30 bg-tertiary/10 text-tertiary"
                    : "border-error/30 bg-error/10 text-error"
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
            <div className="mb-6 rounded-xl border border-outline-variant/40 bg-surface-container p-6 shadow-inner">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant/20 pb-3">
                <span className="font-mono text-xs uppercase tracking-widest text-primary">
                  Prévia Executiva
                </span>
                <span className="font-mono text-xs text-outline">LinkedIn Format</span>
              </div>
              <p className="font-serif text-base leading-relaxed text-on-surface whitespace-pre-wrap">
                {draft.item.body}
              </p>
            </div>

            <div className="mb-8">
              <GateResult gate={draft.gate} />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-outline-variant/30">
              <button
                onClick={() => setProfileCardOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/50 px-5 py-3 font-sans text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                <span>Aqui está o meu perfil</span>
              </button>
              <button
                onClick={() => useAppStore.getState().setPage("architect")}
                className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/50 px-5 py-3 font-sans text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                <span>Auditar o meu perfil agora</span>
              </button>
              <button
                onClick={() => useAppStore.getState().setPage("dashboard")}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all hover:bg-primary/90 active:scale-[0.98]"
              >
                <span>Aceder ao Dashboard Editorial</span>
                <Icon icon={ArrowRight} size={16} />
              </button>
            </div>
          </div>
        </main>

        {/* Fecha o ciclo: mostra o perfil como vai aparecer, com os dados que
            o utilizador acabou de preencher ou importar. */}
        <ProfileCard open={profileCardOpen} onClose={() => setProfileCardOpen(false)} />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-background text-on-background flex flex-col antialiased">
      {/* Background Warm Subtle Radial Ambient */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-[20%] left-1/2 -translate-x-1/2 w-[900px] h-[500px] bg-primary/10 blur-[130px] rounded-full" />
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 w-full border-b border-outline-variant/30 bg-surface-container-low/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-outline-variant bg-surface-container font-serif text-base font-bold text-primary">
                G
              </div>
              <span className="font-serif text-xl font-bold tracking-tight text-primary">
                Ghost Profile
              </span>
            </div>
            <div className="hidden sm:block h-4 w-px bg-outline-variant/40" />
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-surface-container border border-outline-variant/50 font-mono text-[11px] text-outline uppercase tracking-wider">
              {onboarding.isRecalibrating ? "Recalibração" : `Passo ${currentStepNumber} de 3`}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-8">
            <button
              onClick={() => useOnboardingStore.setState({ step: "conta" })}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 1
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 1
                    ? "text-tertiary hover:text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 1 ? (
                <Check className="h-3.5 w-3.5 text-tertiary" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              )}
              <span>1. Conta & Persona</span>
            </button>

            <button
              onClick={() => {
                if (podeSairDoPasso1) {
                  useOnboardingStore.setState({ step: "redacao" });
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 2
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : currentStepNumber > 2
                    ? "text-tertiary hover:text-on-surface"
                    : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber > 2 ? (
                <Check className="h-3.5 w-3.5 text-tertiary" />
              ) : currentStepNumber === 2 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>2. Proteção & Redação</span>
            </button>

            <button
              onClick={() => {
                if (podeSairDoPasso1 && onboarding.redactionForbidden.trim()) {
                  useOnboardingStore.setState({ step: "historia" });
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                currentStepNumber === 3
                  ? "border-b-2 border-primary pb-1 text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {currentStepNumber === 3 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-outline-variant" />
              )}
              <span>3. História & Rascunho</span>
            </button>
          </nav>

          <div className="flex items-center gap-3">
            {onboarding.isRecalibrating ? (
              <button
                type="button"
                onClick={() => useAppStore.getState().setPage("dashboard")}
                className="rounded-xl border border-outline-variant/40 px-3.5 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                Voltar ao Dashboard
              </button>
            ) : (
              <span className="text-xs text-outline font-mono hidden sm:inline">
                Funciona offline
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-24">
        {/* Stepper Horizontal Node Bar */}
        <div className="mx-auto mb-8 w-full max-w-2xl">
          <div className="relative flex items-center justify-between">
            {/* Connecting Base Line */}
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[1px] bg-outline-variant/40 -z-0" />
            {/* Progress Fill Line */}
            <div
              className="absolute left-0 top-1/2 -translate-y-1/2 h-[2px] bg-primary -z-0 transition-all duration-300"
              style={{
                width: currentStepNumber === 1 ? "0%" : currentStepNumber === 2 ? "50%" : "100%",
              }}
            />

            {/* Step 1 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber > 1
                    ? "bg-primary/20 border border-primary text-primary"
                    : currentStepNumber === 1
                      ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                      : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                {currentStepNumber > 1 ? <Check className="h-4 w-4" /> : <span className="text-xs">1</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 1 ? "text-primary font-medium" : "text-outline"
                }`}
              >
                1. Conta
              </span>
            </div>

            {/* Step 2 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber > 2
                    ? "bg-primary/20 border border-primary text-primary"
                    : currentStepNumber === 2
                      ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                      : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                {currentStepNumber > 2 ? <Check className="h-4 w-4" /> : <span className="text-xs">2</span>}
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 2 ? "text-primary font-medium" : "text-outline"
                }`}
              >
                2. Proteção
              </span>
            </div>

            {/* Step 3 Node */}
            <div className="relative z-10 flex flex-col items-center bg-background px-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-all ${
                  currentStepNumber === 3
                    ? "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(207,122,94,0.35)] ring-2 ring-primary/40 font-bold"
                    : "bg-surface-container border border-outline-variant text-outline"
                }`}
              >
                <span className="text-xs">3</span>
              </div>
              <span
                className={`mt-1.5 font-mono text-[11px] ${
                  currentStepNumber === 3 ? "text-primary font-medium" : "text-outline"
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
            className="mb-6 flex items-start gap-3 rounded-xl border border-error/30 bg-surface-container p-4 text-sm text-error shadow-md"
          >
            <Icon icon={AlertTriangle} size={18} className="mt-0.5 shrink-0 text-error" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Editorial Card Container */}
        <section className="relative overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-low p-6 sm:p-10 shadow-2xl backdrop-blur-md">
          <div className="pointer-events-none absolute right-0 top-0 h-96 w-96 rounded-full bg-primary/5 blur-3xl" />

          {/* ========================================================================= */}
          {/* PASSO 1: CONTA, ARQUÉTIPOS E VOZ EXECUTIVA                                */}
          {/* ========================================================================= */}
          {onboarding.step === "conta" && (
            <div className="space-y-8">
              {/* Header com Perfil Conectado */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 border-b border-outline-variant/30 pb-8">
                <div className="max-w-xl">
                  <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
                    {onboarding.isRecalibrating ? "Recalibra a tua Persona" : "Define a tua Voz Executiva"}
                  </h1>
                  <p className="mt-2 text-sm text-on-surface-variant">
                    Escolhe o arquétipo e os pilares de pensamento que irão ancorar a tua autoridade e audiência no LinkedIn.
                  </p>
                </div>

                {/* Pill do Perfil Conectado (LinkedIn ou Local) */}
                <div className="flex items-center gap-3 self-start rounded-xl border border-outline-variant/40 bg-surface-container px-4 py-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-outline-variant/50 bg-surface-container-high">
                    {appState.user?.avatarUrl ? (
                      <img
                        src={appState.user.avatarUrl}
                        alt={appState.user.name || "LinkedIn"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-primary/20 font-bold text-primary">
                        in
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-xs font-semibold text-on-surface">
                        {appState.user?.name || onboarding.name || "Utilizador Executivo"}
                      </span>
                      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-sm bg-[#0077b5] text-[9px] font-bold text-white">
                        in
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-outline">
                      {appState.user?.email || "Conta local"}
                    </span>
                  </div>
                  <span title="Perfil Sincronizado">
                    <CheckCircle2 className="ml-1 h-4 w-4 text-tertiary" />
                  </span>
                </div>
              </div>

              {/* Informações Básicas de Identidade */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Nome da Conta / Marca Pessoal
                  </label>
                  <input
                    type="text"
                    value={onboarding.name}
                    onChange={(e) => useOnboardingStore.setState({ name: e.target.value })}
                    placeholder="Ex: A minha marca pessoal ou Luciano Amós"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                </div>


                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    SSI do LinkedIn — Social Selling Index (0–100, opcional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={onboarding.ssi}
                    onChange={(e) => useOnboardingStore.setState({ ssi: e.target.value })}
                    placeholder="Ex: 82 — deixa vazio se não tiveres acesso"
                    aria-label="SSI do LinkedIn (0 a 100)"
                    aria-invalid={ssiError !== null}
                    aria-describedby={ssiError ? "onboarding-ssi-error" : undefined}
                    className={`w-full rounded-xl border bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none ${
                      ssiError
                        ? "border-error/60 focus:border-error"
                        : "border-outline-variant/50 focus:border-primary"
                    }`}
                  />
                  {/* Achado 5.1: o erro aparece onde foi cometido, não no fim. */}
                  {ssiError && (
                    <p
                      id="onboarding-ssi-error"
                      role="alert"
                      className="mt-1.5 flex items-start gap-1.5 text-[11px] text-error"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{ssiError}</span>
                    </p>
                  )}
                  <p className="mt-1.5 text-[11px] text-on-surface-variant/60 leading-relaxed">
                    ℹ️ A página{" "}
                    <span className="font-mono">linkedin.com/sales/ssi</span>{" "}
                    ainda abre, mas em contas sem Sales Navigator mostra um aviso de
                    descontinuação e nenhum score. Se conseguires ver o teu, escreve-o aqui; se
                    não, deixa vazio — o Ghost Profile acompanha o teu progresso pela tua
                    atividade registada, que é uma métrica própria e não o SSI do LinkedIn.
                  </p>
                </div>

                {/* Headline: editável AQUI. O utilizador que chega ao Passo 1
                    está precisamente a descrever-se — e era neste momento que
                    não podia corrigir a frase que define o seu perfil. O limite
                    (300) vem do `ProfileSchema` através de `PROFILE_LIMITS`,
                    para não haver dois números escritos à mão a divergir. */}
                <div className="md:col-span-2">
                  <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Headline do LinkedIn
                  </label>
                  <input
                    type="text"
                    value={onboarding.headline}
                    onChange={(e) => onboarding.setHeadline(e.target.value)}
                    maxLength={PROFILE_LIMITS.headline}
                    aria-label="Headline"
                    placeholder="Ex: Diretora de Engenharia · a escalar equipas de plataforma"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <div className="mt-1.5 flex items-start justify-between gap-3">
                    <p className="text-[11px] text-on-surface-variant/60 leading-relaxed">
                      {onboarding.headline.trim() !== "" &&
                      onboarding.headlineSource === "suggested"
                        ? "Já estava no teu perfil — é tua, corrige à vontade."
                        : "É esta frase que o motor usa para saber quem és profissionalmente."}
                    </p>
                    <span className="font-mono text-[10px] text-outline shrink-0">
                      {onboarding.headline.length}/{PROFILE_LIMITS.headline}
                    </span>
                  </div>
                </div>
              </div>

              {/* ── ATALHOS LINKEDIN & IMPORTAÇÃO DE PERFIL ── */}
              <div className="rounded-xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4">
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="h-4 w-4 text-primary" />
                  <span className="font-mono text-xs uppercase tracking-wider text-outline font-semibold">
                    Dados do Perfil LinkedIn
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Copia manualmente os campos abaixo do teu perfil LinkedIn, ou importa o{" "}
                  <code className="font-mono text-[11px] bg-surface-container px-1 py-0.5 rounded">Profile.csv</code>{" "}
                  do export oficial para acelerar o preenchimento.
                </p>

                {/* Atalhos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Antes disto havia um cartão "Editar Perfil LinkedIn" que
                      abria linkedin.com. Prometia edição dentro da app e fazia
                      o utilizador sair dela para editar um campo que a app já
                      guarda; e o endereço (/in/me/edit/intro/) só funciona com
                      um vanity URL que a app nunca conhece. A headline passou a
                      editar-se no Passo 1, acima; este link é agora apenas o
                      que sempre foi: abrir o perfil da sessão no LinkedIn. */}
                  <a
                    href="https://www.linkedin.com/me/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary/40 hover:bg-surface-container-high transition-colors"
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
                    className="flex items-center gap-2.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2.5 text-xs text-on-surface hover:border-primary/40 hover:bg-surface-container-high transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-primary shrink-0" />
                    <div>
                      <span className="font-semibold block">Analytics do Perfil</span>
                      <span className="text-on-surface-variant">Visualizações e impressões</span>
                    </div>
                  </a>
                </div>

                {/* Import CSV — componente partilhado com as Definições, para o
                    feedback e o fluxo de erro não divergirem entre os dois. */}
                <div className="pt-1">
                  <p className="text-[11px] text-on-surface-variant mb-2">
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
                    <code className="font-mono text-[11px] bg-surface-container px-1 rounded">Profile.csv</code>:
                  </p>
                  <ProfileCsvImport
                    onImported={(fields) => {
                      // O `Headline` do export É a headline — não o nome da
                      // conta/marca. Antes ia parar a `name` quando este estava
                      // vazio, o que enchia o campo do nome com uma frase de
                      // duas dezenas de palavras.
                      if (fields.headline) onboarding.importHeadline(fields.headline);
                      // Guardado para o `handleGenerate` (About, indústria e
                      // localização só existem no perfil gravado, não no wizard).
                      setImportedProfile(fields);
                    }}
                  />
                  {/* A confirmação de redação do perfil importado não aparece
                      aqui de propósito (achado 3.2): este bloco desmonta quando
                      o Passo 1 fecha. Lê-se no ecrã do rascunho. */}
                </div>
              </div>

              {/* Grid Bento de 6 Arquétipos Editoriais */}
              <div className="pt-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-outline">
                      Arquétipo Central
                    </span>
                    <h2 className="font-serif text-lg font-semibold text-on-surface">
                      Como preferes ser visto no LinkedIn?
                    </h2>
                    <p className="mt-1 text-xs text-on-surface-variant">
                      Escolhe um perfil. Preenchemos o tom e o público por ti — podes mudar tudo depois.
                    </p>
                  </div>
                  <span className="hidden font-mono text-[11px] text-primary sm:block">
                    {archetypeSelecionado
                      ? `Perfil: ${archetypeSelecionado.title}`
                      : "Nenhum perfil escolhido"}
                  </span>
                </div>

                {/* `role="group"` com nome: é o que permite isolar a grelha dos
                    restantes botões da página — para um teste e para um leitor
                    de ecrã que quer saber quantos perfis há e qual está ativo. */}
                <div
                  role="group"
                  aria-label="Perfis editoriais"
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  {ARCHETYPES.map((arch) => {
                    // Achado 3.1: a seleção é por ID de cartão, não por persona.
                    // Com `persona === arch.persona`, escolher "Tech Founder"
                    // acendia também "Venture Capital & Investor" (ambos P4) e o
                    // utilizador não sabia o que tinha escolhido.
                    const isSelected = onboarding.archetypeId === arch.id;
                    const ArchIcon = arch.icon;
                    return (
                      <button
                        key={arch.id}
                        type="button"
                        onClick={() => handleSelectArchetype(arch)}
                        aria-pressed={isSelected}
                        className={`group relative flex cursor-pointer flex-col justify-between rounded-xl p-5 text-left transition-all duration-200 ${
                          isSelected
                            ? "border-2 border-primary bg-surface-container shadow-[0_0_20px_rgba(204,120,92,0.18)]"
                            : "border border-outline-variant/40 bg-surface-container hover:border-primary/40 hover:bg-surface-container-high"
                        }`}
                      >
                        <span className="block">
                          <span className="mb-3 flex items-start justify-between">
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-lg border ${
                                isSelected
                                  ? "border-primary/30 bg-primary/10 text-primary"
                                  : "border-outline-variant/40 bg-surface-container-highest text-on-surface-variant group-hover:text-primary"
                              }`}
                            >
                              <ArchIcon className="h-5 w-5" />
                            </span>
                            {isSelected ? (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-on-primary shadow-sm">
                                <Check className="h-3 w-3 font-bold" />
                              </span>
                            ) : (
                              <span className="h-5 w-5 rounded-full border border-outline-variant/60" />
                            )}
                          </span>

                          <span className="mb-1 block">
                            <span
                              className={`font-mono text-[10px] uppercase tracking-wider ${
                                isSelected ? "text-primary" : "text-outline"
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

                        <span className="mt-4 flex items-center justify-between border-t border-outline-variant/30 pt-3">
                          <span className="font-mono text-[10px] text-outline">{arch.cadence}</span>
                          {arch.isRecommended && (
                            <span className="font-mono text-[10px] text-primary">Recomendado</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Como queres soar — Fase B: o rótulo deixou de ser "Intensidade &
                  Frequência do Tom" / "modular a assertividade e o calor
                  literário", que é vocabulário de crítica literária. */}
              <div className="border-t border-outline-variant/30 pt-6">
                <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-outline">
                      Tom de Voz
                    </span>
                    <p className="text-xs text-on-surface-variant">
                      Como queres soar nos teus posts? Escolhe uma opção ou escreve a tua.
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-primary">
                    Tom: {onboarding.tone || "afirmativo e confiante"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {TONE_PRESETS.map((t) => {
                    const isSelected = onboarding.tone === t.value;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => onboarding.setTone(t.value)}
                        aria-pressed={isSelected}
                        className={`flex items-center gap-2 rounded-xl px-4 py-2 font-sans text-xs font-medium transition-all ${
                          isSelected
                            ? "border border-primary bg-primary/15 text-primary shadow-[0_0_12px_rgba(207,122,94,0.15)]"
                            : "border border-outline-variant/40 bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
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

                {/* Campo livre: sem ele, um tom sugerido que a pessoa queira
                    afinar obrigava a escolher um dos quatro atalhos, perdendo o
                    que o arquétipo tinha proposto. */}
                <input
                  type="text"
                  value={onboarding.tone}
                  onChange={(e) => onboarding.setTone(e.target.value)}
                  aria-label="Tom de voz"
                  placeholder="Descreve como queres soar — ou escolhe uma opção acima"
                  className="mt-3 w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                />
                {onboarding.toneSource === "suggested" && (
                  <p className="mt-1.5 text-[11px] text-on-surface-variant/60">
                    Tom sugerido pelo perfil que escolheste — afina-o aqui, ou
                    escolhe uma das opções acima.
                  </p>
                )}
              </div>

              {/* Para quem escreves — Fase B: "Público-Alvo & Objetivos
                  Editoriais" era redundante e técnico. */}
              <div className="border-t border-outline-variant/30 pt-6">
                <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  Para quem escreves?
                </label>
                <textarea
                  rows={2}
                  value={onboarding.goals}
                  onChange={(e) => onboarding.setGoals(e.target.value)}
                  placeholder="Ex: Gestores de equipa técnica, Founders de startups B2B e Investidores seed..."
                  className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-on-surface-variant/60">
                  {onboarding.goalsSource === "suggested"
                    ? "Público sugerido pelo perfil que escolheste. Especifica-o ou muda-o — assim que editares, deixamos de lhe tocar."
                    : "Quem queres que leia o que escreves. É este campo que decide para quem o motor escreve."}
                </p>
              </div>

              {/* Fase 2 — camada de dados do motor: a área em que a pessoa é
                  referência (nicho) e o público que fala PRIMEIRO. Cruzados com
                  o nível de carreira (a persona P1–P5 escolhida acima), são
                  isto que faz o mesmo motor escrever de forma diferente para
                  perfis diferentes. Nenhum dos dois bloqueia a geração — os
                  rótulos dizem-no, para ninguém pensar que está obrigado. */}
              <div className="grid gap-6 border-t border-outline-variant/30 pt-6 sm:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Área em que és referência
                    </label>
                    <span className="font-mono text-[10px] text-outline">Opcional</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.niche}
                    onChange={(e) => useOnboardingStore.setState({ niche: e.target.value })}
                    placeholder="Ex: segurança corporativa e gestão de risco"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[10px] text-outline/70">
                    A área em que queres ser lido como referência.
                  </p>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Público Prioritário
                    </label>
                    <span className="font-mono text-[10px] text-outline">Opcional</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.audiencePriority}
                    onChange={(e) =>
                      useOnboardingStore.setState({ audiencePriority: e.target.value })
                    }
                    placeholder="Ex: CISOs de empresas cotadas"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[10px] text-outline/70">
                    A quem falas primeiro, quando só podes escolher um.
                  </p>
                </div>
              </div>

              {/* Rodapé de Ação do Passo 1 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <p className="font-mono text-[11px] text-outline/70 text-center sm:text-left">
                  Podes recalibrar a tua persona e tom de voz a qualquer momento nas definições do workspace.
                </p>

                { /* Achado 5.1: com o erro a aparecer no próprio campo, avançar fica
                     bloqueado enquanto o valor for inválido — a razão está
                     imediatamente acima do botão, não dois passos à frente. */}
                {ssiError && (
                  <p className="font-mono text-[11px] text-error text-center sm:text-left">
                    Corrige o SSI para poderes continuar.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (podeSairDoPasso1) {
                      onboarding.setAccount(
                        onboarding.name,
                        onboarding.persona,
                        onboarding.goals,
                        onboarding.tone,
                      );
                    }
                  }}
                  disabled={!podeSairDoPasso1}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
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
          {onboarding.step === "redacao" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant/30 pb-6">
                <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
                  Regras de Proteção & Anonimização
                </h1>
                <p className="mt-2 text-sm text-on-surface-variant">
                  Garante que nomes de clientes sigilosos, segredos industriais ou termos confidenciais são substituídos antes de qualquer post ir a público.
                </p>
              </div>

              {/* Callout Visual de Segurança */}
              <div className="flex items-start gap-3.5 rounded-xl border border-outline-variant/40 bg-surface-container p-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/30 text-primary">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="text-left">
                  <span className="font-sans text-sm font-semibold text-on-surface">
                    Proteção contra vazamento de informação confidencial
                  </span>
                  <p className="mt-1 font-sans text-xs leading-relaxed text-on-surface-variant">
                    O Ghost Profile aplica filtragem determinística de termos sensíveis localmente no seu computador. Os termos proibidos são higienizados antes do processamento pela IA.
                  </p>
                </div>
              </div>

              {/* Campos da Regra de Redação */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Termo Proibido / Confidencial
                    </label>
                    <span className="font-mono text-[10px] text-error">Obrigatório</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.redactionForbidden}
                    onChange={(e) => useOnboardingStore.setState({ redactionForbidden: e.target.value })}
                    placeholder="Ex: Nome da Empresa Secreta ou Cliente X"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[11px] text-outline">
                    Qualquer menção a este termo será censurada automaticamente.
                  </p>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Termo Substituto Amigável
                    </label>
                    <span className="font-mono text-[10px] text-outline">Opcional</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.redactionSubstitute}
                    onChange={(e) => useOnboardingStore.setState({ redactionSubstitute: e.target.value })}
                    placeholder="Ex: uma scale-up europeia de fintech"
                    className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1.5 font-mono text-[11px] text-outline">
                    Texto que será exibido no lugar do termo proibido.
                  </p>
                </div>
              </div>

              {/* Fase 2 — frases e ideias que a pessoa recusa. Distinto do termo
                  confidencial acima: aquele é sobre segredos (o que não pode
                  sair), este é sobre ângulos que o utilizador recusa (como não
                  quer ser lido). Fase B: "Frases e Enquadramentos Banidos" era
                  vocabulário de storytelling. */}
              <div className="border-t border-outline-variant/30 pt-6">
                <div className="mb-2 flex items-center justify-between">
                  <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Frases e ideias que não queres usar
                  </label>
                  <span className="font-mono text-[10px] text-outline">Opcional · um por linha</span>
                </div>
                <textarea
                  rows={3}
                  value={onboarding.bannedFramings}
                  onChange={(e) => useOnboardingStore.setState({ bannedFramings: e.target.value })}
                  placeholder={"Ex:\nguru\nhustle\ncase study disfarçado de lição"}
                  className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                />
                <p className="mt-1.5 font-mono text-[11px] text-outline">
                  Ângulos e expressões que nunca queres ver no teu conteúdo. O gerador recusa-os.
                </p>
              </div>

              {/* Rodapé de Ação do Passo 2 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "conta" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-outline-variant/40 px-5 py-2.5 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 1</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onboarding.redactionForbidden.trim()) {
                      onboarding.setRedaction(
                        onboarding.redactionForbidden,
                        onboarding.redactionSubstitute,
                      );
                    }
                  }}
                  disabled={!onboarding.redactionForbidden.trim()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-6 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
                >
                  <span>Continuar para História (Passo 3)</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* PASSO 3: HISTÓRIA ÂNCORA & GERAÇÃO DO PRIMEIRO RASCUNHO                    */}
          {/* ========================================================================= */}
          {onboarding.step === "historia" && (
            <div className="space-y-8">
              <div className="border-b border-outline-variant/30 pb-6">
                <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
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
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Título ou Tema Central
                    </label>
                    <input
                      type="text"
                      value={onboarding.storyTitle}
                      onChange={(e) => onboarding.setStory({ storyTitle: e.target.value })}
                      placeholder="Ex: Como reduzimos em 60% as reuniões na equipa"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Categoria Narrativa
                    </label>
                    <select
                      value={onboarding.storyCategory}
                      onChange={(e) =>
                        onboarding.setStory({ storyCategory: e.target.value as StoryCategory })
                      }
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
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
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Contexto (O Cenário Inicial)
                    </label>
                    <textarea
                      rows={3}
                      value={onboarding.storyContext}
                      onChange={(e) => onboarding.setStory({ storyContext: e.target.value })}
                      placeholder="O que estava a acontecer antes? Qual era a dor, bloqueio ou rotina antiga?"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      O que mudou (a decisão ou o resultado)
                    </label>
                    <textarea
                      rows={3}
                      value={onboarding.storyFact}
                      onChange={(e) => onboarding.setStory({ storyFact: e.target.value })}
                      placeholder="Qual foi a decisão tomada, mudança implementada ou resultado alcançado?"
                      className="w-full rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                      Número / Métrica Quantitativa (Opcional mas Fortalece o Hook)
                    </label>
                    <span className="font-mono text-[10px] text-primary">Recomendado para Hook</span>
                  </div>
                  <input
                    type="text"
                    value={onboarding.storyNumber}
                    onChange={(e) => onboarding.setStory({ storyNumber: e.target.value })}
                    placeholder="Ex: -40% no tempo até autonomia real ou +120k ARR"
                    className="w-full max-w-md rounded-xl border border-outline-variant/50 bg-surface-container px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {/* Rodapé de Ação do Passo 3 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-outline-variant/30 pt-6">
                <button
                  type="button"
                  onClick={() => useOnboardingStore.setState({ step: "redacao" })}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-outline-variant/40 px-5 py-2.5 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Passo 2</span>
                </button>

                <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                  {!onboarding.canGenerate && (
                    <p className="font-mono text-[11px] text-[#e8a55a] text-center" role="status">
                      Preenche o título, contexto e facto para ativar a geração.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={!onboarding.canGenerate || generating}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-xl bg-primary-container px-7 py-3 font-sans text-sm font-semibold text-on-primary-container shadow-lg transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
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
      <footer className="w-full border-t border-outline-variant/30 bg-surface-container-low/90 py-3.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-tertiary animate-pulse" />
            <span className="font-mono text-[11px] text-on-surface-variant">
              Ghost Profile · configuração inicial
            </span>
          </div>
          <span className="font-mono text-[11px] text-outline hidden sm:inline">
            Sessão segura · gate editorial ativo
          </span>
        </div>
      </footer>
    </div>
  );
}
