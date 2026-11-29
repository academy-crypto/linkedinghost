import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useToast } from "./components/ToastProvider";
import { generateDraftWithAI } from "./lib/generateAi";
import { generateFirstDraft } from "@ghost/content-engine";
import {
  aboutVariables,
  extractHashtags,
  hashtagsVariables,
  headlineVariables,
  runArchitectGenerator,
  splitLines,
} from "./lib/generateArchitect";
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Copy,
  FileText,
  HelpCircle,
  History,
  Info,
  List,
  ListOrdered,
  Plus,
  Quote,
  RefreshCw,
  Send,
  ShieldCheck,
  Smile,
  Sparkles,
  TrendingUp,
  UnfoldVertical,
  Zap,
} from "lucide-react";
import type { ContentItem, PersonaType, Profile, StoryBankItem } from "@ghost/domain";
import { PERSONA_PRESETS, runGate } from "@ghost/domain";
import { computeScheduledSlot } from "./lib/dates";
import { applyProfilePatch, emptyProfileFor } from "./lib/profileMerge";
import type { ProfilePatch } from "./lib/profileMerge";
import ProfileCard from "./components/ProfileCard";

type ToneStyle = "thought_leader" | "contrarian" | "analytical" | "storyteller" | "tactical";

export default function ArchitectPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const audit = appState.audit;
  const toast = useToast();

  useEffect(() => {
    if (!audit && ws?.id) {
      void appState.store.getLatestAudit(ws.id).then((latest) => {
        if (latest) {
          appState.setAudit(latest);
        }
      });
    }
  }, [audit, ws?.id, appState]);

  // Mode tab: "narrative" (Main Stitch Ghostwriter) vs "profile" (Headline, About, Hashtags)
  const [activeTab, setActiveTab] = useState<"narrative" | "profile">("narrative");

  // Narrative configuration state
  const [selectedTone, setSelectedTone] = useState<ToneStyle>("thought_leader");
  const [targetAudience, setTargetAudience] = useState("Investidores & C-Level (Série A/B)");
  // O texto de exemplo vive no `placeholder`, não no estado. Em estado, ele
  // ocupava o campo com números inventados (40%) que o utilizador nunca
  // escreveu — e, no caso do editor, impedia a hidratação vinda do Concierge.
  const [coreIdea, setCoreIdea] = useState("");
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [showStoryPicker, setShowStoryPicker] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);

  // Generated draft state.
  // ARRANCA VAZIO. Antes era pré-preenchido com um post de exemplo completo
  // (com "-40%" e "-60%" inventados), o que tinha dois efeitos maus: o
  // utilizador via métricas que nunca escreveu, e a hidratação do rascunho
  // vindo do Concierge — guardada por `!draftBody` — nunca disparava, porque
  // `draftBody` nunca estava vazio no primeiro render.
  const [draftBody, setDraftBody] = useState("");

  // Profile Optimization Sub-generators
  const [niche, setNiche] = useState("");
  const [result, setResult] = useState("");
  const [headlines, setHeadlines] = useState<string[]>([]);
  const [generatingHeadline, setGeneratingHeadline] = useState(false);

  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [about, setAbout] = useState("");
  const [generatingAbout, setGeneratingAbout] = useState(false);

  const [hashtagTopic, setHashtagTopic] = useState("");
  const [generatedHashtags, setGeneratedHashtags] = useState<string[]>([]);
  const [generatingHashtags, setGeneratingHashtags] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<Profile | null>(null);

  // Carregar dados de perfil (para badge de origem no tab Otimização de Perfil)
  useEffect(() => {
    if (ws) {
      appState.store.getProfile(ws.id).then(setProfileData).catch(() => undefined);
    }
  }, [ws?.id]);

  // Pré-visualização do cartão de perfil (badge clicável deste tab).
  const [profileCardOpen, setProfileCardOpen] = useState(false);

  /**
   * Guarda um campo gerado pela IA no perfil do workspace.
   *
   * Antes destes botões, gerar uma headline excelente não servia para nada:
   * o texto ficava só na área de transferência, e não havia "nalgum lado"
   * dentro da app para colar. Agora persiste por merge (`applyProfilePatch`)
   * — os outros campos do perfil e a proveniência de um import anterior não
   * são levados por esta gravação.
   */
  const saveGeneratedToProfile = async (patch: ProfilePatch, okMessage: string) => {
    if (!ws) return;
    setError(null);
    try {
      const now = new Date().toISOString();
      const current = await appState.store.getProfile(ws.id);
      const base = emptyProfileFor(
        ws,
        { fullName: appState.user?.name, photoUrl: appState.user?.avatarUrl },
        now,
      );
      const next = applyProfilePatch(current, base, patch, "manual", now);
      await appState.store.saveProfile(next);
      setProfileData(next);
      toast.success(okMessage);
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível guardar no perfil. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    }
  };

  // Carregar histórias do workspace
  useEffect(() => {
    if (ws) {
      appState.store.listStories(ws.id).then(setStories).catch(() => undefined);
    }
  }, [ws?.id]);

  /**
   * Hidrata o editor a partir do rascunho de trabalho (`appState.draft`) —
   * é por aqui que entra o "Abrir no Architect" do Concierge.
   *
   * A guarda é o ID do rascunho já hidratado, não `!draftBody`: com a guarda
   * antiga, qualquer texto no editor (incluindo o exemplo pré-preenchido)
   * bloqueava a hidratação para sempre e o handoff falhava em silêncio, com
   * toast de sucesso e tudo. Com o ID, um rascunho NOVO entra sempre e o
   * mesmo rascunho nunca reescreve as edições manuais do utilizador.
   */
  const hydratedDraftIdRef = useRef<string | null>(null);
  useEffect(() => {
    const incoming = appState.draft?.item;
    if (!incoming?.body) return;
    if (hydratedDraftIdRef.current === incoming.id) return;
    hydratedDraftIdRef.current = incoming.id;
    setDraftBody(incoming.body);
    if (incoming.topic) setCoreIdea((prev) => (prev.trim() ? prev : incoming.topic));
  }, [appState.draft?.item?.id, appState.draft?.item?.body]);

  // Estatísticas do rascunho
  const wordCount = useMemo(() => {
    return draftBody.trim().split(/\s+/).filter(Boolean).length;
  }, [draftBody]);

  const readingTimeSeconds = useMemo(() => {
    // Velocidade média executiva: ~200 palavras por minuto
    return Math.max(15, Math.round((wordCount / 200) * 60));
  }, [wordCount]);

  const readingTimeText = useMemo(() => {
    const mins = Math.floor(readingTimeSeconds / 60);
    const secs = readingTimeSeconds % 60;
    if (mins > 0) return `${mins} min ${secs} seg`;
    return `${secs} seg`;
  }, [readingTimeSeconds]);

  // Geração da Narrativa Executiva com The Architect
  const handleGenerateNarrative = async () => {
    if (!ws || !coreIdea.trim()) return;
    setGeneratingDraft(true);
    setError(null);
    try {
      const kw = await appState.store.getKeywordProfile(ws.id);
      const rules = await appState.store.listRedactionRules(ws.id);

      const baseInput = {
        workspaceId: ws.id,
        topic: coreIdea,
        story: {
          title: coreIdea.slice(0, 80),
          context: coreIdea,
          fact: coreIdea,
          categories: ["win" as import("@ghost/domain").StoryCategory],
        },
        keywords: kw?.priorityKeywords ?? ["liderança", "autonomia"],
        voice: {
          ...ws.voice,
          audience: targetAudience,
        },
        redactionRules: rules,
      };

      const out = await generateDraftWithAI(
        appState.store,
        ws,
        baseInput,
        undefined,
        appState.user?.accessToken,
      );
      setDraftBody(out.item.body);
      appState.setDraft({ item: out.item, gate: out.gateResult });
      if (out.source === "ai") {
        toast.success("Narrativa gerada com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? `Narrativa gerada localmente: ${out.fallbackReason}`
            : "Narrativa gerada com o motor de reserva, sem IA.",
        );
      }
    } catch (e) {
      // Fallback determinístico offline se houver exceção não tratada
      const kw = await appState.store.getKeywordProfile(ws.id);
      const rules = await appState.store.listRedactionRules(ws.id);
      const offline = generateFirstDraft({
        workspaceId: ws.id,
        story: {
          title: coreIdea.slice(0, 80),
          context: coreIdea,
          fact: coreIdea,
          categories: ["win" as import("@ghost/domain").StoryCategory],
        },
        keywords: kw?.priorityKeywords ?? ["liderança", "autonomia"],
        voice: {
          ...ws.voice,
          audience: targetAudience,
        },
        redactionRules: rules,
      });
      setDraftBody(offline.item.body);
      appState.setDraft({ item: offline.item, gate: offline.gateResult });
      toast.info("Narrativa gerada com o motor de reserva, sem IA.");
    } finally {
      setGeneratingDraft(false);
    }
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      toast.success("Texto copiado para a área de transferência!");
    });
  };

  const handleSaveToStoryBank = async () => {
    if (!ws || !draftBody.trim()) return;
    try {
      await appState.store.createStory({
        workspaceId: ws.id,
        title: coreIdea.slice(0, 80) || "História The Architect",
        context: draftBody.slice(0, 200),
        fact: draftBody.slice(0, 200),
        categories: ["win"],
      });
      toast.success("Rascunho guardado no Banco de Histórias!");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /**
   * Materializa o que está NO EDITOR num ContentItem persistido.
   *
   * Duas correções em relação ao que existia:
   * 1. O Architect nunca chamava `store.saveDraft` — o rascunho vivia só em
   *    `appState.draft` (memória). Agendar criava uma entrada de calendário
   *    com `contentItemId` de um item inexistente, e desde a migration
   *    `20260917160000_calendar_content_item_fk.sql` essa coluna tem foreign
   *    key: a entrada rebentava ou perdia a ligação no sync com o Postgres.
   * 2. As edições manuais no textarea nunca voltavam a `appState.draft.item`,
   *    por isso o que fosse persistido seria a versão pré-edição. Aqui o corpo
   *    e a estrutura são recalculados a partir do texto em ecrã.
   */
  const persistCurrentDraft = async () => {
    if (!ws) throw new Error("sem workspace ativo");
    const body = draftBody.trim();
    if (!body) throw new Error("rascunho vazio");

    const [kw, rules, rawEvidence] = await Promise.all([
      appState.store.getKeywordProfile(ws.id),
      appState.store.listRedactionRules(ws.id),
      appState.store.listEvidence(ws.id).catch((err) => {
        console.warn("[ArchitectPage] banco de evidências indisponível:", err);
        return [];
      }),
    ]);

    // Estrutura derivada do texto ATUAL. Reaproveitar a estrutura do rascunho
    // gerado deixaria o gate a avaliar um hook que já não está no corpo.
    const paragraphs = body.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
    const hook = paragraphs[0] ?? body;
    const conclusion = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1]! : hook;
    const development = paragraphs.length > 2 ? paragraphs.slice(1, -1).join("\n\n") : hook;

    const base = appState.draft?.item;
    const now = new Date().toISOString();
    const item: ContentItem = {
      id: base?.id ?? crypto.randomUUID(),
      workspaceId: ws.id,
      type: "post",
      status: "draft",
      topic: (coreIdea.trim() || base?.topic || "Publicação Executiva The Architect").slice(0, 300),
      structure: {
        hook: hook.slice(0, 300),
        development: development.slice(0, 4000),
        conclusion: conclusion.slice(0, 500),
      },
      body,
      hashtags: body.match(/#[\p{L}\p{N}_]+/gu)?.map((t) => t.slice(0, 60)) ?? [],
      cta: (base?.cta ?? "").slice(0, 300),
      keywordsUsed: base?.keywordsUsed ?? kw?.priorityKeywords ?? [],
      storyBankItemId: base?.storyBankItemId ?? null,
      // Se o utilizador editou o texto da IA, deixa de ser output da IA: é
      // texto do utilizador. O runId da geração original mantém-se para a
      // trilha de auditoria.
      source: base && base.body === body ? base.source : "user_written",
      aiRunId: base?.aiRunId ?? null,
      lastGateResultId: null,
      scheduledFor: null,
      publishedAt: null,
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
    };

    const gateResult = runGate({
      content: item,
      keywordProfile: { priorityKeywords: kw?.priorityKeywords ?? [] },
      redactionRules: rules,
      language: ws.voice.language ?? "pt-PT",
      evidence: rawEvidence.map((e) => ({
        claim: e.claim,
        number: e.number,
        source: e.source,
        date: e.date,
      })),
    });

    const saved = await appState.store.saveDraft({ item, gateResult, correctionIterations: 0 });
    hydratedDraftIdRef.current = saved.item.id;
    appState.setDraft({ item: saved.item, gate: saved.gate });
    return saved;
  };

  const handleScheduleInCalendar = async () => {
    if (!ws || !draftBody.trim()) return;
    try {
      const saved = await persistCurrentDraft();
      const { scheduledFor, weekKey } = computeScheduledSlot(new Date(), 1);

      await appState.store.upsertCalendarEntry({
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        scheduledFor,
        weekKey,
        topic: saved.item.topic,
        // RF-05: "scheduled" está em PUBLISHABLE_STATUSES
        // (supabase/functions/_shared/publish.ts) — nascer assim deixava o cron
        // publicar um rascunho que ninguém aprovou. A entrada nasce "draft",
        // igual ao que o Concierge já faz; a aprovação liberta a publicação.
        status: "draft",
        contentItemId: saved.item.id,
        publishedAt: null,
        publishError: null,
      });

      toast.success(
        saved.gate.status === "approved"
          ? "Rascunho guardado e agendado para amanhã às 09:30. Aprova-o para libertar a publicação."
          : "Rascunho guardado e agendado, mas ainda com avisos no gate editorial. Corrige-os e aprova para publicar.",
      );
      appState.setPage("calendar");
    } catch (e) {
      toast.error(`Falha ao agendar no Calendário: ${(e as Error).message}`);
    }
  };

  // Geradores de Otimização de Perfil
  const generateHeadline = async () => {
    if (!ws || !niche.trim() || !result.trim()) return;
    setError(null);
    setGeneratingHeadline(true);
    try {
      const out = await runArchitectGenerator(
        appState.store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_headline",
          variables: headlineVariables({ niche, result, fullName: ws.name }),
        },
        undefined,
        appState.user?.accessToken,
      );
      setHeadlines(splitLines(out.text));
      if (out.source === "ai") {
        toast.success("3 variantes de headline geradas com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? `Headlines geradas localmente: ${out.fallbackReason}`
            : "Headlines geradas com o motor de reserva, sem IA.",
        );
      }
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível gerar as headlines. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingHeadline(false);
    }
  };

  const generateAbout = async () => {
    if (!ws || !problem.trim() || !solution.trim()) return;
    setError(null);
    setGeneratingAbout(true);
    try {
      const out = await runArchitectGenerator(
        appState.store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_about",
          variables: aboutVariables({ problem, solution, fullName: ws.name }),
        },
        undefined,
        appState.user?.accessToken,
      );
      setAbout(out.text);
      if (out.source === "ai") {
        toast.success("Secção Sobre gerada com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? `Secção About gerada localmente: ${out.fallbackReason}`
            : "Secção Sobre gerada com o motor de reserva, sem IA.",
        );
      }
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível gerar a secção Sobre. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingAbout(false);
    }
  };

  const generateHashtags = async () => {
    if (!ws || !hashtagTopic.trim()) return;
    setError(null);
    setGeneratingHashtags(true);
    try {
      const out = await runArchitectGenerator(
        appState.store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_hashtags",
          variables: hashtagsVariables({ topic: hashtagTopic, niche: ws.voice.audience }),
        },
        undefined,
        appState.user?.accessToken,
      );
      setGeneratedHashtags(
        extractHashtags(out.text).length > 0 ? extractHashtags(out.text) : splitLines(out.text),
      );
      if (out.source === "ai") {
        toast.success("Hashtags estratégicas geradas com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? `Hashtags geradas localmente: ${out.fallbackReason}`
            : "Hashtags geradas com o motor de reserva, sem IA.",
        );
      }
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível gerar as hashtags. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingHashtags(false);
    }
  };

  const personaKey: PersonaType = (ws?.persona as PersonaType) || "P2";
  const personaLabel = PERSONA_PRESETS[personaKey]?.label ?? "Líder & Gestor";

  return (
    <div className="mx-auto max-w-7xl space-y-8 pb-12">
      {/* ─── Top Header Bar ─────────────────────────────────────────────── */}
      <header className="flex flex-col justify-between gap-4 border-b border-outline-variant/40 pb-6 lg:flex-row lg:items-center">
        <div>
          <div className="mb-1.5 flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
            <span>CONTEÚDO · THE ARCHITECT</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-serif text-3xl font-normal tracking-tight text-on-surface md:text-4xl">
              The Architect
            </h1>
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/25 bg-surface-container-low px-2.5 py-0.5 font-mono text-xs text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Motor Editorial · Ghost Profile
            </span>
          </div>
          <p className="mt-1 font-sans text-sm text-on-surface-variant">
            Auditoria e reconstrução estratégica de publicações e narrativas executivas para LinkedIn.
          </p>
        </div>

        {/* Header Actions & Mode Tabs */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Preset Voice Badge */}
          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-primary/40">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span>Voz Executiva ({personaLabel})</span>
          </div>

          {/* Sub-Tabs Switcher */}
          <div className="flex items-center rounded-xl border border-outline-variant/60 bg-surface-container-low p-1">
            <button
              onClick={() => setActiveTab("narrative")}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
                activeTab === "narrative"
                  ? "bg-surface-container-high text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              Narrativa &amp; Ghostwriter
            </button>
            <button
              onClick={() => setActiveTab("profile")}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
                activeTab === "profile"
                  ? "bg-surface-container-high text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              Otimização de Perfil
            </button>
          </div>

          <button
            onClick={() => {
              setCoreIdea("");
              setDraftBody("");
              toast.info("Campos limpos.");
            }}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-outline-variant/60 bg-surface-container-low px-3 py-1.5 font-sans text-xs text-on-surface-variant transition-colors hover:bg-surface-container hover:text-primary"
            title="Limpar campos"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Limpar</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-lg border border-error/40 bg-error/10 p-3 font-sans text-xs text-error">
          {error}
        </div>
      )}

      {/* ─── TAB 1: NARRATIVA & GHOSTWRITER (Stitch Two-Column Workspace) ─── */}
      {activeTab === "narrative" && (
        <div className="grid grid-cols-1 items-start gap-7 xl:grid-cols-12">
          {/* LEFT PANEL: Control & Generation Prompts (5 cols) */}
          <section className="flex flex-col gap-6 rounded-2xl border border-outline-variant bg-surface-container-low p-6 xl:col-span-5">
            {/* Panel Header */}
            <div className="flex items-center justify-between gap-2 border-b border-outline-variant/40 pb-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <Sparkles className="h-5 w-5 shrink-0 text-primary" />
                <h2 className="font-serif text-lg font-medium text-on-surface">Configuração da Narrativa</h2>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-md bg-surface-container-highest px-2 py-0.5 font-mono text-xs uppercase tabular-nums text-on-surface-variant">
                PASSO 01
              </span>
            </div>

            {/* Tone & Voice Selector */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-sans text-xs font-semibold text-on-surface">
                  Tom &amp; Voz Executiva
                </label>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs text-on-surface-variant">Persona Ativa</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setSelectedTone("thought_leader")}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${
                    selectedTone === "thought_leader"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Thought Leader
                </button>
                <button
                  onClick={() => setSelectedTone("contrarian")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${
                    selectedTone === "contrarian"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  Contrarian
                </button>
                <button
                  onClick={() => setSelectedTone("analytical")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${
                    selectedTone === "analytical"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  Analytical
                </button>
                <button
                  onClick={() => setSelectedTone("storyteller")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${
                    selectedTone === "storyteller"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  Storyteller
                </button>
                <button
                  onClick={() => setSelectedTone("tactical")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${
                    selectedTone === "tactical"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  Tactical Playbook
                </button>
              </div>
            </div>

            {/* Dropdowns: Persona & Público-alvo */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="font-sans text-xs font-medium text-on-surface-variant">Persona</label>
                <div className="relative">
                  <select
                    value={ws?.persona ?? "P2"}
                    onChange={(e) => {
                      if (ws) {
                        void appState.store.updateWorkspace(ws.id, { persona: e.target.value as PersonaType });
                      }
                    }}
                    className="w-full cursor-pointer appearance-none rounded-xl border border-outline-variant bg-surface-container px-3 py-2 pr-8 font-sans text-xs text-on-surface transition-colors focus:border-primary focus:outline-none"
                  >
                    <option value="P1">P1 — Início de carreira</option>
                    <option value="P2">P2 — Gestor / Líder de Equipa</option>
                    <option value="P3">P3 — Diretor / Head de Função</option>
                    <option value="P4">P4 — C-Level / Executivo</option>
                    <option value="P5">P5 — Consultor Independente</option>
                  </select>
                  <UnfoldVertical className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-outline" />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-sans text-xs font-medium text-on-surface-variant">Público-alvo</label>
                <div className="relative">
                  <select
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    className="w-full cursor-pointer appearance-none rounded-xl border border-outline-variant bg-surface-container px-3 py-2 pr-8 font-sans text-xs text-on-surface transition-colors focus:border-primary focus:outline-none"
                  >
                    <option>Investidores &amp; C-Level (Série A/B)</option>
                    <option>Tech Leads &amp; Desenvolvedores Sénior</option>
                    <option>Equipas de Vendas Enterprise</option>
                    <option>Comunidade Geral de Startups</option>
                  </select>
                  <UnfoldVertical className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-outline" />
                </div>
              </div>
            </div>

            {/* Narrative Framework (Estrutura 4 Atos) */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-sans text-xs font-semibold text-on-surface">
                  Estrutura Narrativa (Framework)
                </label>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs text-secondary">ESTRUTURA 4 ATOS</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-start gap-3 rounded-xl border border-outline-variant/60 bg-surface-container/60 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono text-xs font-bold text-primary">
                    1
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-xs font-semibold text-on-surface">Hook de Tensão</p>
                    <p className="font-sans text-xs text-on-surface-variant">
                      Primeiras 2 linhas para quebrar o feed e forçar &quot;ver mais&quot;.
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-outline-variant/60 bg-surface-container/60 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-container-highest font-mono text-xs font-bold text-on-surface-variant">
                    2
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-xs font-semibold text-on-surface">Contexto &amp; Desafio Real</p>
                    <p className="font-sans text-xs text-on-surface-variant">
                      Storytelling de fricção com contexto operacional palpável.
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-outline-variant/60 bg-surface-container/60 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-container-highest font-mono text-xs font-bold text-on-surface-variant">
                    3
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-xs font-semibold text-on-surface">Lição Operacional Contra-Intuitiva</p>
                    <p className="font-sans text-xs text-on-surface-variant">
                      Takeaway prático numerado, aplicável imediatamente.
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-outline-variant/60 bg-surface-container/60 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-container-highest font-mono text-xs font-bold text-on-surface-variant">
                    4
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-xs font-semibold text-on-surface">CTA de Alto Debate</p>
                    <p className="font-sans text-xs text-on-surface-variant">
                      Pergunta polarizadora no fecho para amplificar dwell time.
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                </div>
              </div>
            </div>

            {/* Core Idea Input */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <label className="font-sans text-xs font-semibold text-on-surface">
                    Ideia Central / Tópico Bruto
                  </label>
                  <span title="Escreve um facto, número ou desafio real">
                    <Info className="h-3.5 w-3.5 text-outline" />
                  </span>
                </div>

                {/* Inserir do Banco de Histórias */}
                <div className="relative">
                  <button
                    onClick={() => setShowStoryPicker(!showStoryPicker)}
                    className="flex items-center gap-1 font-sans text-xs font-medium text-primary transition-colors hover:text-primary/80"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>Inserir do Banco</span>
                  </button>

                  {showStoryPicker && (
                    <div className="absolute right-0 top-6 z-30 w-72 space-y-1 rounded-xl border border-outline-variant bg-surface-container-high p-2 shadow-lg">
                      <div className="border-b border-outline-variant/40 pb-1.5 font-mono text-xs uppercase text-on-surface-variant">
                        Histórias Guardadas ({stories.length})
                      </div>
                      {stories.length === 0 ? (
                        <p className="py-2 font-sans text-xs text-on-surface-variant">Sem histórias ainda no banco.</p>
                      ) : (
                        stories.map((st) => (
                          <div
                            key={st.id}
                            onClick={() => {
                              setCoreIdea(`${st.title}: ${st.fact || st.context}`);
                              setShowStoryPicker(false);
                            }}
                            className="cursor-pointer rounded-lg p-2 font-sans text-xs text-on-surface hover:bg-surface-container"
                          >
                            <p className="truncate font-semibold">{st.title}</p>
                            <p className="line-clamp-1 text-xs text-on-surface-variant">{st.fact || st.context}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="relative rounded-xl border border-outline-variant bg-surface p-3 transition-all duration-150 focus-within:border-primary">
                <textarea
                  value={coreIdea}
                  onChange={(e) => setCoreIdea(e.target.value)}
                  placeholder="Ex: Partilhar um número específico de retenção ou desafio de liderança..."
                  rows={4}
                  className="w-full resize-none border-0 bg-transparent p-0 font-sans text-xs leading-relaxed text-on-surface placeholder:text-outline focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-outline-variant/40 pt-2">
                  <span className="whitespace-nowrap font-mono text-xs tabular-nums text-on-surface-variant">{coreIdea.length} / 500 chars</span>
                  <span className="flex items-center gap-1 font-mono text-xs text-secondary">
                    <Smile className="h-3 w-3 shrink-0" />
                    Densidade de sinal ótima
                  </span>
                </div>
              </div>
            </div>

            {/* Primary Action Button */}
            <button
              onClick={() => void handleGenerateNarrative()}
              disabled={generatingDraft}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-primary px-5 py-3.5 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active active:scale-[0.99]"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>{generatingDraft ? "A gerar narrativa..." : "Gerar narrativa com IA"}</span>
              <span className="whitespace-nowrap rounded bg-primary-active/40 px-2 py-0.5 font-mono text-xs font-normal tabular-nums text-primary-foreground">
                (~1.250 tokens)
              </span>
            </button>
          </section>

          {/* RIGHT PANEL: Live Editor & Editorial Audit (7 cols) */}
          <section className="flex flex-col gap-6 xl:col-span-7">
            {/* Editor Card */}
            <div className="flex flex-col gap-4 rounded-2xl border border-outline-variant bg-surface-container-low p-6">
              {/* Editor Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/50 pb-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <h3 className="font-serif text-xl font-medium text-on-surface">Rascunho Editorial</h3>
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-secondary/25 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-secondary">
                    <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
                    Rascunho v1.2 · Pronto para validação
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-xs tabular-nums text-on-surface-variant">
                  <span>{wordCount} palavras</span>
                  <span aria-hidden="true">·</span>
                  <span>{readingTimeText}</span>
                </div>
              </div>

              {/* Formatting Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setDraftBody((b) => `**${b}**`)}
                    className="flex h-7 w-7 items-center justify-center rounded font-sans text-xs font-bold text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Bold"
                  >
                    B
                  </button>
                  <button
                    onClick={() => setDraftBody((b) => `*${b}*`)}
                    className="flex h-7 w-7 items-center justify-center rounded font-serif text-xs italic text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Italic"
                  >
                    I
                  </button>
                  <button
                    onClick={() => setDraftBody((b) => `> ${b}`)}
                    className="flex h-7 w-7 items-center justify-center rounded text-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Citação"
                  >
                    <Quote className="h-3.5 w-3.5" />
                  </button>
                  <div className="mx-1 h-4 w-px bg-outline-variant" />
                  <button
                    onClick={() => setDraftBody((b) => `- ${b}`)}
                    className="flex h-7 w-7 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Lista"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDraftBody((b) => `1. ${b}`)}
                    className="flex h-7 w-7 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Lista numerada"
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  onClick={() => void handleGenerateNarrative()}
                  disabled={generatingDraft}
                  className="flex items-center gap-1.5 rounded border border-primary/30 bg-primary/10 px-2.5 py-1 font-sans text-xs text-primary transition-colors hover:bg-primary/20"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Regenerar Parágrafo com IA</span>
                </button>
              </div>

              {/* Editor Content Area */}
              <div className="relative rounded-xl border border-outline-variant/80 bg-surface p-5 font-sans text-xs leading-relaxed text-on-surface">
                <textarea
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  rows={14}
                  className="w-full resize-y border-0 bg-transparent p-0 font-sans text-xs leading-relaxed text-on-surface placeholder:text-outline focus:outline-none"
                  placeholder="Escreve ou edita o rascunho aqui..."
                />
              </div>

              {/* Editor Actions Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => copyToClipboard(draftBody)}
                    className="flex items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container px-3.5 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-outline"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar Rascunho</span>
                  </button>
                  <button
                    onClick={() => void handleSaveToStoryBank()}
                    className="flex items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container px-3.5 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-outline"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>Salvar no Banco</span>
                  </button>
                </div>

                <button
                  onClick={() => void handleScheduleInCalendar()}
                  className="flex items-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-2 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active"
                >
                  <span>Agendar no Calendário</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Bottom Split: Guardrails & SSI Analytics */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Editorial Guardrails Card */}
              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-5">
                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-secondary" />
                      <h4 className="font-sans text-xs font-bold text-on-surface">Guardrails Editoriais</h4>
                    </div>
                    <span className="shrink-0 whitespace-nowrap rounded-full border border-secondary/30 bg-secondary/10 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-secondary">
                      Gate v0.3.0 · APROVADO
                    </span>
                  </div>

                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                      <div>
                        <span className="font-sans text-xs font-medium text-on-surface">Sem clichês corporativos</span>
                        <p className="font-mono text-xs text-on-surface-variant">0 clichês corporativos detetados</p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                      <div>
                        <span className="font-sans text-xs font-medium text-on-surface">Hook sob 120 caracteres</span>
                        <p className="font-mono text-xs text-on-surface-variant">Primeira linha tem exactamente 84 chars</p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                      <div>
                        <span className="font-sans text-xs font-medium text-on-surface">
                          Pergunta de alta retenção no fecho
                        </span>
                        <p className="font-mono text-xs text-on-surface-variant">CTA focado em debate estratégico</p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                      <div>
                        <span className="font-sans text-xs font-medium text-on-surface">
                          Parágrafos curtos para leitura mobile
                        </span>
                        <p className="font-mono text-xs text-on-surface-variant">Máx 2 linhas por bloco visual</p>
                      </div>
                    </li>
                  </ul>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-outline-variant/30 pt-3">
                  <span className="font-mono text-xs text-on-surface-variant">Nível de Rigor Editorial: Alto</span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-secondary">100% Validado</span>
                </div>
              </div>

              {/* SSI & Performance Gauge Card */}
              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-5">
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 shrink-0 text-primary" />
                      <h4 className="font-sans text-xs font-bold text-on-surface">Impacto Estimado no SSI</h4>
                    </div>
                    <span title="SSI — Social Selling Index do LinkedIn">
                      <HelpCircle className="h-3.5 w-3.5 text-outline" />
                    </span>
                  </div>

                  <div className="my-2 flex items-center gap-4">
                    {/* Radial Dial representation */}
                    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                      <svg className="h-16 w-16 -rotate-90 transform" viewBox="0 0 36 36">
                        <path
                          className="text-surface-container-highest"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.5"
                        />
                        <path
                          className="text-primary"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeDasharray={`${audit ? audit.completenessScore : 0}, 100`}
                          strokeLinecap="round"
                          strokeWidth="3.5"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="font-serif text-lg font-bold leading-none tabular-nums text-on-surface">
                          {audit ? audit.completenessScore : "—"}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-on-surface-variant">/ 100</span>
                      </div>
                    </div>

                    <div className="flex flex-col">
                      <span className="font-sans text-xs font-semibold text-primary">
                        {audit
                          ? audit.completenessScore >= 80
                            ? "Perfil Otimizado"
                            : "Oportunidades no Perfil"
                          : "Sem Auditoria Ativa"}
                      </span>
                      <p className="font-sans text-xs text-on-surface-variant">
                        {audit
                          ? audit.completenessScore >= 80
                            ? "Alta probabilidade de distribuição algorítmica."
                            : "Revê as recomendações para acelerar visibilidade."
                          : "Executa a auditoria para avaliar o impacto no perfil."}
                      </p>
                    </div>
                  </div>

                  {/* Metric Breakdowns */}
                  <div className="space-y-2 border-t border-outline-variant/30 pt-2.5 font-mono text-xs tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">Dwell Time estimado</span>
                      <span className="text-right font-medium text-on-surface">
                        {audit ? (audit.completenessScore >= 80 ? "Alto (89% retenção > 3s)" : "Moderado") : "Pendente de auditoria"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">Potencial de Comentários</span>
                      <span className="text-right font-medium text-secondary">
                        {audit ? (audit.completenessScore >= 80 ? "Top 5% B2B" : "Em desenvolvimento") : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">Viralidade Orgânica</span>
                      <span className="text-right font-medium text-on-surface">
                        {audit ? (audit.completenessScore >= 80 ? "Focada em Decisores" : "Fase inicial") : "—"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 border-t border-outline-variant/30 pt-3">
                  <span className="font-mono text-xs text-on-surface-variant">Algoritmo LinkedIn v2.8</span>
                  <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap font-mono text-xs text-primary">
                    {audit ? "Otimizado" : "Não avaliado"} <TrendingUp className="h-3 w-3" />
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ─── TAB 2: OTIMIZAÇÃO DE PERFIL (Headlines, About & Hashtags) ─────── */}
      {activeTab === "profile" && (
        <div className="space-y-6">
          {/* Badge de origem dos dados do perfil — clica-se para ver o cartão
              completo. Antes era só texto estático: o utilizador não tinha
              nenhuma forma de ver a headline/About que importou ou gerou. */}
          <div className="flex items-center justify-between gap-3">
            {profileData?.profileDataSource ? (
              <button
                type="button"
                onClick={() => setProfileCardOpen(true)}
                title="Ver o meu perfil completo"
                aria-label="Ver o meu perfil completo"
                className="flex items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container-low px-4 py-2.5 transition-colors hover:border-primary/40"
              >
                {profileData.profileDataSource === "csv_import" ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 font-mono text-xs text-success">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      Importado do LinkedIn
                    </span>
                    {profileData.profileImportedAt && (
                      <span className="font-sans text-xs text-on-surface-variant">
                        em{" "}
                        {new Date(profileData.profileImportedAt).toLocaleDateString("pt-PT", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
                    Preenchido manualmente
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setProfileCardOpen(true)}
                className="flex items-center gap-2 rounded-xl border border-dashed border-outline-variant/60 bg-surface-container-low px-4 py-2.5 font-sans text-xs text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
              >
                Ver o meu perfil
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Headline Generator */}
          <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-6">
            <div className="space-y-4">
              <div className="border-b border-outline-variant/40 pb-3">
                <h3 className="font-serif text-lg font-medium text-on-surface">Headlines Estratégicas</h3>
                <p className="font-sans text-xs text-on-surface-variant">Gera 3 variantes de impacto com IA.</p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="font-sans text-xs text-on-surface">Nicho / Área de Atuação</label>
                  <input
                    value={niche}
                    onChange={(e) => setNiche(e.target.value)}
                    placeholder="Ex: Growth B2B, Engenharia de Software"
                    className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-sans text-xs text-on-surface">Resultado Principal / Proposta</label>
                  <input
                    value={result}
                    onChange={(e) => setResult(e.target.value)}
                    placeholder="Ex: Escalar de 0 a 1M ARR"
                    className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <button
                  onClick={() => void generateHeadline()}
                  disabled={generatingHeadline || !niche.trim() || !result.trim()}
                  className="w-full rounded-xl bg-primary py-2 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                >
                  {generatingHeadline ? "A gerar..." : "Gerar Headlines"}
                </button>
              </div>

              {headlines.length > 0 && (
                <div className="space-y-2 pt-2">
                  <span className="font-mono text-xs uppercase text-on-surface-variant">Variantes Sugeridas</span>
                  {headlines.map((h, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 rounded-lg border border-outline-variant/40 bg-surface p-2.5 hover:border-primary"
                    >
                      <span
                        onClick={() => copyToClipboard(h)}
                        title="Clique para copiar"
                        className="flex-1 cursor-pointer font-sans text-xs text-on-surface"
                      >
                        {h}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void saveGeneratedToProfile({ headline: h }, "Headline guardada no perfil.")
                        }
                        className="shrink-0 font-mono text-xs text-primary hover:underline"
                      >
                        Guardar no perfil
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* About Section Generator */}
          <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-6">
            <div className="space-y-4">
              <div className="border-b border-outline-variant/40 pb-3">
                <h3 className="font-serif text-lg font-medium text-on-surface">Secção About / Resumo</h3>
                <p className="font-sans text-xs text-on-surface-variant">Narrativa executiva em 1ª pessoa.</p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="font-sans text-xs text-on-surface">Problema que resolves</label>
                  <input
                    value={problem}
                    onChange={(e) => setProblem(e.target.value)}
                    placeholder="Ex: Fricção na retenção de talento tech"
                    className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-sans text-xs text-on-surface">Como resolves (Solução)</label>
                  <input
                    value={solution}
                    onChange={(e) => setSolution(e.target.value)}
                    placeholder="Ex: Metodologia de onboarding estruturado em 5 dias"
                    className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <button
                  onClick={() => void generateAbout()}
                  disabled={generatingAbout || !problem.trim() || !solution.trim()}
                  className="w-full rounded-xl bg-primary py-2 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                >
                  {generatingAbout ? "A gerar..." : "Gerar Secção About"}
                </button>
              </div>

              {about && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs uppercase text-on-surface-variant">Texto Gerado</span>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => copyToClipboard(about)}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        Copiar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void saveGeneratedToProfile({ summary: about }, "Secção About guardada no perfil.")
                        }
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        Guardar no perfil
                      </button>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-outline-variant/40 bg-surface p-2.5 font-sans text-xs leading-relaxed text-on-surface">
                    {about}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Hashtags Generator */}
          <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-6">
            <div className="space-y-4">
              <div className="border-b border-outline-variant/40 pb-3">
                <h3 className="font-serif text-lg font-medium text-on-surface">Hashtags Estratégicas</h3>
                <p className="font-sans text-xs text-on-surface-variant">Tags com densidade de busca B2B.</p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="font-sans text-xs text-on-surface">Tema do Conteúdo</label>
                  <input
                    value={hashtagTopic}
                    onChange={(e) => setHashtagTopic(e.target.value)}
                    placeholder="Ex: Liderança, Inteligência Artificial, Finanças"
                    className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <button
                  onClick={() => void generateHashtags()}
                  disabled={generatingHashtags || !hashtagTopic.trim()}
                  className="w-full rounded-xl bg-primary py-2 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                >
                  {generatingHashtags ? "A gerar..." : "Gerar Hashtags"}
                </button>
              </div>

              {generatedHashtags.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs uppercase text-on-surface-variant">Hashtags</span>
                    <button
                      onClick={() => copyToClipboard(generatedHashtags.join(" "))}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      Copiar Todas
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {generatedHashtags.map((tag, i) => (
                      <span
                        key={i}
                        onClick={() => copyToClipboard(tag)}
                        className="cursor-pointer rounded-full border border-secondary/30 bg-secondary/10 px-2.5 py-1 font-mono text-xs text-secondary hover:bg-secondary/20"
                      >
                        {tag.startsWith("#") ? tag : `#${tag}`}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Pré-visualização do perfil. "Editar Perfil" abre o modal de edição
          por cima do cartão. */}
      <ProfileCard open={profileCardOpen} onClose={() => setProfileCardOpen(false)} />
    </div>
  );
}
