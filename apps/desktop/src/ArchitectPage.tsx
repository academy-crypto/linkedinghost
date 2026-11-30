import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { estadoGate, mensagemDeErro, rotuloGate } from "./lib/copy";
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
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Circle,
  Copy,
  HelpCircle,
  Info,
  List,
  ListOrdered,
  Quote,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UnfoldVertical,
} from "lucide-react";
import type {
  ContentGateResult,
  ContentItem,
  KeywordProfile,
  PersonaType,
  Profile,
  PromptEvidence,
  RedactionRule,
  StoryBankItem,
  StoryCategory,
} from "@ghost/domain";
import { GATE_VERSION, PERSONA_PRESETS, runGate, validateWriting } from "@ghost/domain";
import { computeScheduledSlot } from "./lib/dates";
import { applyProfilePatch, emptyProfileFor } from "./lib/profileMerge";
import type { ProfilePatch } from "./lib/profileMerge";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileCard from "./components/ProfileCard";

type ToneStyle = "thought_leader" | "contrarian" | "analytical" | "storyteller" | "tactical";

function extractArchitectCta(body: string, base?: ContentItem): string {
  if (base && base.body === body && base.cta?.trim()) {
    return base.cta.trim().slice(0, 300);
  }
  const lines = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const lastLine = lines[lines.length - 1] ?? "";
  return lastLine.includes("?") ? lastLine.slice(0, 300) : "";
}

function buildArchitectContentItem(params: {
  body: string;
  workspaceId: string;
  coreIdea: string;
  base?: ContentItem;
  defaultKeywords: string[];
}): ContentItem {
  const { body, workspaceId, coreIdea, base, defaultKeywords } = params;
  const paragraphs = body.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const hook = paragraphs[0] ?? body;
  const conclusion = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1]! : hook;
  const development = paragraphs.length > 2 ? paragraphs.slice(1, -1).join("\n\n") : hook;
  const now = new Date().toISOString();
  const sameWorkspaceBase = base && base.workspaceId === workspaceId ? base : undefined;

  return {
    id: sameWorkspaceBase?.id ?? crypto.randomUUID(),
    workspaceId,
    type: "post",
    status: "draft",
    topic: (coreIdea.trim() || sameWorkspaceBase?.topic || "Publicação Executiva The Architect").slice(0, 300),
    structure: {
      hook: hook.slice(0, 300),
      development: development.slice(0, 4000),
      conclusion: conclusion.slice(0, 500),
    },
    body,
    hashtags: body.match(/#[\p{L}\p{N}_]+/gu)?.map((t) => t.slice(0, 60)) ?? [],
    cta: extractArchitectCta(body, sameWorkspaceBase),
    keywordsUsed: sameWorkspaceBase?.keywordsUsed ?? defaultKeywords,
    storyBankItemId: sameWorkspaceBase?.storyBankItemId ?? null,
    source: sameWorkspaceBase && sameWorkspaceBase.body === body ? sameWorkspaceBase.source : "user_written",
    aiRunId: sameWorkspaceBase?.aiRunId ?? null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: sameWorkspaceBase?.createdAt ?? now,
    updatedAt: now,
  };
}

export default function ArchitectPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const audit = useAppStore((s) => s.audit);
  const draft = useAppStore((s) => s.draft);
  const user = useAppStore((s) => s.user);
  const setAudit = useAppStore((s) => s.setAudit);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const toast = useToast();

  const hydratedDraftIdRef = useRef<string | null>(null);
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if ((!audit || audit.workspaceId !== ws?.id) && ws?.id) {
      let cancelled = false;
      void store.getLatestAudit(ws.id).then((latest) => {
        if (!cancelled && latest && latest.workspaceId === ws.id) {
          setAudit(latest);
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [audit, ws?.id, store, setAudit]);

  // Mode tab: "narrative" (Main Stitch Ghostwriter) vs "profile" (Headline, About, Hashtags)
  const [activeTab, setActiveTab] = useState<"narrative" | "profile">("narrative");

  // Narrative configuration state
  const [selectedTone, setSelectedTone] = useState<ToneStyle>("thought_leader");
  const [targetAudience, setTargetAudience] = useState("Investidores & C-Level (Série A/B)");
  const [coreIdea, setCoreIdea] = useState("");
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [showStoryPicker, setShowStoryPicker] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);

  // Generated draft state (arranca vazio até geração ou hidratação explícita).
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
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [evidence, setEvidence] = useState<PromptEvidence[]>([]);

  // Pré-visualização do cartão de perfil (badge clicável deste tab).
  const [profileCardOpen, setProfileCardOpen] = useState(false);
  // Confirmação antes de sobrescrever o rascunho atual com regeneração IA (P1-11).
  const [regenerateConfirmOpen, setRegenerateConfirmOpen] = useState(false);

  // P0-6: reset completo do estado específico do workspace sempre que ws?.id mudar.
  useEffect(() => {
    hydratedDraftIdRef.current = null;
    setCoreIdea("");
    setDraftBody("");
    setHeadlines([]);
    setAbout("");
    setGeneratedHashtags([]);
    setNiche("");
    setResult("");
    setProblem("");
    setSolution("");
    setHashtagTopic("");
    setStories([]);
    setProfileData(null);
    setKeywordProfile(null);
    setRedactionRules([]);
    setEvidence([]);
    setShowStoryPicker(false);
    setProfileCardOpen(false);
    setRegenerateConfirmOpen(false);
    setError(null);
  }, [ws?.id]);

  // Carregar dados de perfil, histórias, keywords, regras e evidências do workspace ativo
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    void Promise.all([
      store.getProfile(ws.id).catch(() => null),
      store.listStories(ws.id).catch(() => [] as StoryBankItem[]),
      store.getKeywordProfile(ws.id).catch(() => null),
      store.listRedactionRules(ws.id).catch(() => [] as RedactionRule[]),
      store.listEvidence(ws.id).catch(() => []),
    ]).then(([loadedProfile, loadedStories, loadedKw, loadedRules, loadedEvidence]) => {
      if (cancelled) return;
      setProfileData(loadedProfile);
      setStories(loadedStories);
      setKeywordProfile(loadedKw);
      setRedactionRules(loadedRules);
      setEvidence(
        loadedEvidence.map((item) => ({
          claim: item.claim,
          number: item.number,
          source: item.source,
          date: item.date,
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  /**
   * Guarda um campo gerado pela IA no perfil do workspace.
   */
  const saveGeneratedToProfile = async (patch: ProfilePatch, okMessage: string) => {
    if (!ws) return;
    setError(null);
    try {
      const now = new Date().toISOString();
      const current = await store.getProfile(ws.id);
      const base = emptyProfileFor(
        ws,
        { fullName: user?.name, photoUrl: user?.avatarUrl },
        now,
      );
      const next = applyProfilePatch(current, base, patch, "manual", now);
      await store.saveProfile(next);
      setProfileData(next);
      toast.success(okMessage);
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível guardar no perfil. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    }
  };

  /**
   * Hidrata o editor a partir do rascunho de trabalho (`draft`),
   * verificando sempre que pertence ao workspace ativo (P0-6).
   */
  useEffect(() => {
    const incoming = draft?.item;
    if (!ws?.id || !incoming?.body) return;
    if (incoming.workspaceId !== ws.id) return;
    if (hydratedDraftIdRef.current === incoming.id) return;
    hydratedDraftIdRef.current = incoming.id;
    setDraftBody(incoming.body);
    if (incoming.topic) setCoreIdea((prev) => (prev.trim() ? prev : incoming.topic));
  }, [ws?.id, draft?.item?.id, draft?.item?.body, draft?.item?.workspaceId]);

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

  const hasDraftContent = draftBody.trim().length > 0;

  const liveWritingViolations = useMemo(
    () => (hasDraftContent ? validateWriting(draftBody, "post") : []),
    [draftBody, hasDraftContent],
  );

  const liveBlockingWritingViolations = useMemo(
    () => liveWritingViolations.filter((v) => v.blocking),
    [liveWritingViolations],
  );

  const liveGate = useMemo<ContentGateResult | null>(() => {
    if (!hasDraftContent || !ws) return null;
    const candidate = buildArchitectContentItem({
      body: draftBody.trim(),
      workspaceId: ws.id,
      coreIdea,
      base: draft?.item,
      defaultKeywords: keywordProfile?.priorityKeywords ?? [],
    });
    return runGate({
      content: candidate,
      keywordProfile: { priorityKeywords: keywordProfile?.priorityKeywords ?? [] },
      redactionRules,
      language: ws.voice.language ?? "pt-PT",
      evidence,
    });
  }, [hasDraftContent, ws, draftBody, coreIdea, draft?.item, keywordProfile, redactionRules, evidence]);

  const liveApproved = Boolean(
    liveGate && liveGate.status === "approved" && liveBlockingWritingViolations.length === 0,
  );

  // Formatação localizada apenas sobre a seleção/linha ativa do <textarea> (P1-11).
  const applySelectionFormat = (kind: "bold" | "italic" | "quote" | "ul" | "ol") => {
    const el = draftTextareaRef.current;
    const value = draftBody;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? start) : start;

    let nextValue = value;
    let nextStart = start;
    let nextEnd = end;

    if (kind === "bold" || kind === "italic") {
      const marker = kind === "bold" ? "**" : "*";
      const selected = value.slice(start, end);
      const inner = selected.length > 0 ? selected : "texto";
      nextValue = `${value.slice(0, start)}${marker}${inner}${marker}${value.slice(end)}`;
      nextStart = start + marker.length;
      nextEnd = nextStart + inner.length;
    } else {
      const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
      const lineEndIdx = value.indexOf("\n", end);
      const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const block = value.slice(lineStart, lineEnd);
      const lines = block.split("\n");
      const formattedLines = lines.map((line, index) => {
        if (kind === "quote") return `> ${line}`;
        if (kind === "ul") return `- ${line}`;
        return `${index + 1}. ${line}`;
      });
      const replacement = formattedLines.join("\n");
      nextValue = `${value.slice(0, lineStart)}${replacement}${value.slice(lineEnd)}`;
      nextStart = lineStart;
      nextEnd = lineStart + replacement.length;
    }

    setDraftBody(nextValue);
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextStart, nextEnd);
      });
    }
  };

  // Geração da Narrativa Executiva com The Architect
  const handleGenerateNarrative = async () => {
    if (!ws || !coreIdea.trim()) return;
    setGeneratingDraft(true);
    setError(null);
    try {
      const kw = await store.getKeywordProfile(ws.id);
      const rules = await store.listRedactionRules(ws.id);

      const baseInput = {
        workspaceId: ws.id,
        topic: coreIdea,
        story: {
          title: coreIdea.slice(0, 80),
          context: coreIdea,
          fact: coreIdea,
          categories: ["win" as StoryCategory],
        },
        keywords: kw?.priorityKeywords ?? ["liderança", "autonomia"],
        voice: {
          ...ws.voice,
          audience: targetAudience,
        },
        redactionRules: rules,
      };

      const out = await generateDraftWithAI(
        store,
        ws,
        baseInput,
        undefined,
        user?.accessToken,
      );
      setDraftBody(out.item.body);
      setDraft({ item: out.item, gate: out.gateResult });
      if (out.source === "ai") {
        toast.success("Narrativa gerada com IA.");
      } else {
        toast.info(
          out.fallbackReason
            ? `Narrativa gerada localmente: ${out.fallbackReason}`
            : "Narrativa gerada com o motor de reserva, sem IA.",
        );
      }
    } catch {
      // Fallback determinístico offline se houver exceção não tratada
      const kw = await store.getKeywordProfile(ws.id);
      const rules = await store.listRedactionRules(ws.id);
      const offline = generateFirstDraft({
        workspaceId: ws.id,
        story: {
          title: coreIdea.slice(0, 80),
          context: coreIdea,
          fact: coreIdea,
          categories: ["win" as StoryCategory],
        },
        keywords: kw?.priorityKeywords ?? ["liderança", "autonomia"],
        voice: {
          ...ws.voice,
          audience: targetAudience,
        },
        redactionRules: rules,
      });
      setDraftBody(offline.item.body);
      setDraft({ item: offline.item, gate: offline.gateResult });
      toast.info("Narrativa gerada com o motor de reserva, sem IA.");
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleRequestRegenerate = () => {
    if (!ws || !coreIdea.trim() || generatingDraft) return;
    if (draftBody.trim().length > 0) {
      setRegenerateConfirmOpen(true);
      return;
    }
    void handleGenerateNarrative();
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      toast.success("Texto copiado para a área de transferência!");
    });
  };

  const handleSaveToStoryBank = async () => {
    if (!ws || !draftBody.trim()) return;
    try {
      await store.createStory({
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
   */
  const persistCurrentDraft = async () => {
    if (!ws) throw new Error("sem workspace ativo");
    const body = draftBody.trim();
    if (!body) throw new Error("rascunho vazio");

    const [kw, rules, rawEvidence] = await Promise.all([
      store.getKeywordProfile(ws.id),
      store.listRedactionRules(ws.id),
      store.listEvidence(ws.id).catch((err) => {
        console.warn("[ArchitectPage] banco de evidências indisponível:", err);
        return [];
      }),
    ]);

    const item = buildArchitectContentItem({
      body,
      workspaceId: ws.id,
      coreIdea,
      base: draft?.item,
      defaultKeywords: kw?.priorityKeywords ?? [],
    });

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

    const saved = await store.saveDraft({ item, gateResult, correctionIterations: 0 });
    hydratedDraftIdRef.current = saved.item.id;
    setDraft({ item: saved.item, gate: saved.gate });
    return saved;
  };

  const handleScheduleInCalendar = async () => {
    if (!ws || !draftBody.trim()) return;
    try {
      const saved = await persistCurrentDraft();
      const { scheduledFor, weekKey } = computeScheduledSlot(new Date(), 1);

      await store.upsertCalendarEntry({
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
      setPage("calendar");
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
        store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_headline",
          variables: headlineVariables({ niche, result, fullName: ws.name }),
        },
        undefined,
        user?.accessToken,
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
        store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_about",
          variables: aboutVariables({ problem, solution, fullName: ws.name }),
        },
        undefined,
        user?.accessToken,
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
        store,
        ws,
        {
          workspaceId: ws.id,
          operation: "generate_hashtags",
          variables: hashtagsVariables({ topic: hashtagTopic, niche: ws.voice.audience }),
        },
        undefined,
        user?.accessToken,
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
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${activeTab === "narrative"
                  ? "bg-surface-container-high text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
                }`}
            >
              Narrativa &amp; Ghostwriter
            </button>
            <button
              onClick={() => setActiveTab("profile")}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${activeTab === "profile"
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
                <span id="architect-tone-label" className="font-sans text-xs font-semibold text-on-surface">
                  Tom &amp; Voz Executiva
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs text-on-surface-variant">Persona Ativa</span>
              </div>
              <div role="group" aria-labelledby="architect-tone-label" className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTone("thought_leader")}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${selectedTone === "thought_leader"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Thought Leader
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTone("contrarian")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${selectedTone === "contrarian"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                >
                  Contrarian
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTone("analytical")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${selectedTone === "analytical"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                >
                  Analytical
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTone("storyteller")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${selectedTone === "storyteller"
                      ? "border border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                >
                  Storyteller
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTone("tactical")}
                  className={`rounded-full px-3 py-1.5 font-sans text-xs font-medium transition-colors ${selectedTone === "tactical"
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
                <label htmlFor="architect-persona" className="font-sans text-xs font-medium text-on-surface-variant">
                  Persona
                </label>
                <div className="relative">
                  <select
                    id="architect-persona"
                    value={ws?.persona ?? "P2"}
                    onChange={(e) => {
                      if (!ws) return;
                      const nextPersona = e.target.value as PersonaType;
                      void store
                        .updateWorkspace(ws.id, { persona: nextPersona })
                        .then((updated) => {
                          setWorkspace(updated);
                        })
                        .catch((err) => {
                          toast.error(mensagemDeErro(err, "Não foi possível atualizar a persona."));
                        });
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
                <label htmlFor="architect-audience" className="font-sans text-xs font-medium text-on-surface-variant">
                  Público-alvo
                </label>
                <div className="relative">
                  <select
                    id="architect-audience"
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

            {/* Narrative Framework (Estrutura 3 Atos) */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-xs font-semibold text-on-surface">
                  Estrutura Narrativa (Framework)
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs text-secondary">ESTRUTURA 3 ATOS</span>
              </div>
              <div className="space-y-2">
                {[
                  {
                    step: 1,
                    title: "Hook de Tensão",
                    desc: 'Primeiras 2 linhas para quebrar o feed e forçar "ver mais".',
                    passed: liveGate?.checks.find((c) => c.key === "hook_present")?.passed ?? false,
                  },
                  {
                    step: 2,
                    title: "Desenvolvimento & Lição Real",
                    desc: "Contexto operacional palpável com takeaway prático contra-intuitivo.",
                    passed: liveGate?.checks.find((c) => c.key === "three_acts")?.passed ?? false,
                  },
                  {
                    step: 3,
                    title: "Fecho & CTA de Alto Debate",
                    desc: "Conclusão clara e pergunta específica no fecho para gerar resposta qualificada.",
                    passed: liveGate?.checks.find((c) => c.key === "cta_specific")?.passed ?? false,
                  },
                ].map((act) => (
                  <div
                    key={act.step}
                    className="flex items-start gap-3 rounded-xl border border-outline-variant/60 bg-surface-container/60 p-2.5"
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${act.step === 1
                          ? "bg-primary/15 text-primary"
                          : "bg-surface-container-highest text-on-surface-variant"
                        }`}
                    >
                      {act.step}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-sans text-xs font-semibold text-on-surface">{act.title}</p>
                      <p className="font-sans text-xs text-on-surface-variant">{act.desc}</p>
                    </div>
                    {hasDraftContent ? (
                      act.passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-outline" />
                      )
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-outline/60" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Core Idea Input */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="architect-core-idea" className="font-sans text-xs font-semibold text-on-surface">
                    Ideia Central / Tópico Bruto
                  </label>
                  <span title="Escreve um facto, número ou desafio real">
                    <Info className="h-3.5 w-3.5 text-outline" />
                  </span>
                </div>

                {/* Inserir do Banco de Histórias */}
                <div className="relative">
                  <button
                    type="button"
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
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              setCoreIdea(`${st.title}: ${st.fact || st.context}`);
                              setShowStoryPicker(false);
                            }}
                            className="w-full cursor-pointer rounded-lg p-2 text-left font-sans text-xs text-on-surface hover:bg-surface-container"
                          >
                            <p className="truncate font-semibold">{st.title}</p>
                            <p className="line-clamp-1 text-xs text-on-surface-variant">{st.fact || st.context}</p>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="relative rounded-xl border border-outline-variant bg-surface p-3 transition-all duration-150 focus-within:border-primary">
                <textarea
                  id="architect-core-idea"
                  value={coreIdea}
                  onChange={(e) => setCoreIdea(e.target.value)}
                  placeholder="Ex: Partilhar um número específico de retenção ou desafio de liderança..."
                  rows={4}
                  className="w-full resize-none border-0 bg-transparent p-0 font-sans text-xs leading-relaxed text-on-surface placeholder:text-outline focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-outline-variant/40 pt-2">
                  <span className="whitespace-nowrap font-mono text-xs tabular-nums text-on-surface-variant">{coreIdea.length} / 500 chars</span>
                  <span className="font-mono text-xs text-on-surface-variant">
                    {!coreIdea.trim()
                      ? "Por preencher"
                      : coreIdea.trim().length < 40
                        ? "Adiciona mais contexto"
                        : "Contexto pronto"}
                  </span>
                </div>
              </div>
            </div>

            {/* Primary Action Button */}
            <button
              type="button"
              onClick={() => void handleGenerateNarrative()}
              disabled={generatingDraft || !coreIdea.trim()}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-primary px-5 py-3.5 font-sans text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-active active:scale-[0.99] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>{generatingDraft ? "A gerar narrativa..." : "Gerar narrativa com IA"}</span>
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
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-xs ${!hasDraftContent
                        ? "border-outline-variant bg-surface-container text-on-surface-variant"
                        : liveApproved
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-warning/30 bg-warning/10 text-warning"
                      }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${!hasDraftContent
                          ? "bg-outline"
                          : liveApproved
                            ? "bg-success"
                            : "bg-warning"
                        }`}
                    />
                    {!hasDraftContent
                      ? "Por validar"
                      : liveApproved
                        ? "Gate aprovado"
                        : "Gate por rever"}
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
                    type="button"
                    onClick={() => applySelectionFormat("bold")}
                    className="flex h-7 w-7 items-center justify-center rounded font-sans text-xs font-bold text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Negrito (na seleção)"
                    aria-label="Negrito"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => applySelectionFormat("italic")}
                    className="flex h-7 w-7 items-center justify-center rounded font-serif text-xs italic text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Itálico (na seleção)"
                    aria-label="Itálico"
                  >
                    I
                  </button>
                  <button
                    type="button"
                    onClick={() => applySelectionFormat("quote")}
                    className="flex h-7 w-7 items-center justify-center rounded text-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Citação (na linha selecionada)"
                    aria-label="Citação"
                  >
                    <Quote className="h-3.5 w-3.5" />
                  </button>
                  <div className="mx-1 h-4 w-px bg-outline-variant" />
                  <button
                    type="button"
                    onClick={() => applySelectionFormat("ul")}
                    className="flex h-7 w-7 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Lista (na linha selecionada)"
                    aria-label="Lista"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applySelectionFormat("ol")}
                    className="flex h-7 w-7 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    title="Lista numerada (na linha selecionada)"
                    aria-label="Lista numerada"
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRequestRegenerate}
                  disabled={generatingDraft || !coreIdea.trim()}
                  className="flex items-center gap-1.5 rounded border border-primary/30 bg-primary/10 px-2.5 py-1 font-sans text-xs text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Regenerar Parágrafo com IA</span>
                </button>
              </div>

              {/* Editor Content Area */}
              <div className="relative rounded-xl border border-outline-variant/80 bg-surface p-5 font-sans text-xs leading-relaxed text-on-surface transition-colors focus-within:border-primary">
                <textarea
                  ref={draftTextareaRef}
                  id="architect-draft-body"
                  aria-label="Rascunho Editorial"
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

            {/* Bottom Split: Real-time Guardrails & Profile/Editorial Signals */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Editorial Guardrails Card (ligado a runGate + validateWriting reais) */}
              {(() => {
                const checks = liveGate?.checks ?? [];
                const passedChecks = checks.filter((c) => c.passed).length;
                const totalChecks = checks.length;
                const passPercent = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 0;
                return (
                  <div
                    data-testid="architect-guardrails-card"
                    className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-5"
                  >
                    <div>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <ShieldCheck
                            className={`h-4 w-4 shrink-0 ${!hasDraftContent
                                ? "text-outline"
                                : liveApproved
                                  ? "text-success"
                                  : "text-error"
                              }`}
                          />
                          <h4 className="font-sans text-xs font-bold text-on-surface">Guardrails Editoriais</h4>
                        </div>
                        <span
                          data-testid="architect-gate-badge"
                          className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${!hasDraftContent || !liveGate
                              ? "border-outline-variant bg-surface-container text-on-surface-variant"
                              : liveApproved
                                ? "border-success/30 bg-success/10 text-success"
                                : "border-error/30 bg-error/10 text-error"
                            }`}
                        >
                          {hasDraftContent && liveGate
                            ? `Gate v${GATE_VERSION} · ${estadoGate(liveApproved ? "approved" : "failed")}`
                            : "Por validar"}
                        </span>
                      </div>

                      {!hasDraftContent || !liveGate ? (
                        <p className="py-4 font-sans text-xs leading-relaxed text-on-surface-variant">
                          Por validar — escreve ou gera um rascunho para verificar em tempo real o Content Gate, regras de redação e evidências.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {liveWritingViolations.length > 0 && (
                            <ul className="space-y-1.5">
                              {liveWritingViolations.map((v, idx) => (
                                <li
                                  key={`${v.position}-${idx}`}
                                  className="flex items-start gap-2 rounded-lg border border-error/25 bg-error/5 px-2.5 py-1.5"
                                >
                                  <AlertTriangle
                                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${v.blocking ? "text-error" : "text-warning"
                                      }`}
                                  />
                                  <span className="font-sans text-xs text-on-surface">{v.message}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          <ul className="space-y-2">
                            {checks.map((chk) => (
                              <li key={chk.key} className="flex items-start gap-2.5">
                                {chk.passed ? (
                                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                                ) : (
                                  <AlertTriangle
                                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${chk.blocking === false ? "text-warning" : "text-error"
                                      }`}
                                  />
                                )}
                                <div className="min-w-0">
                                  <span className="font-sans text-xs font-medium text-on-surface">
                                    {rotuloGate(chk.key)}
                                  </span>
                                  <p className="font-mono text-xs text-on-surface-variant">{chk.message}</p>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-outline-variant/30 pt-3">
                      <span className="font-mono text-xs text-on-surface-variant">
                        {hasDraftContent && liveGate
                          ? `${liveBlockingWritingViolations.length} bloqueio(s) de escrita`
                          : "Validação em tempo real"}
                      </span>
                      <span
                        className={`shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums ${!hasDraftContent || !liveGate
                            ? "text-on-surface-variant"
                            : liveApproved
                              ? "text-success"
                              : "text-error"
                          }`}
                      >
                        {hasDraftContent && liveGate
                          ? `${passedChecks}/${totalChecks} critérios (${passPercent}%)`
                          : "Por validar"}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Profile Audit & Real Editorial Signals Card */}
              {(() => {
                const firstLineChars = (draftBody.split(/\r?\n/)[0] ?? "").trim().length;
                const ctaCheck = liveGate?.checks.find((c) => c.key === "cta_specific");
                const passedCount = liveGate ? liveGate.checks.filter((c) => c.passed).length : 0;
                const totalCount = liveGate ? liveGate.checks.length : 0;
                return (
                  <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-low p-5">
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2 border-b border-outline-variant/40 pb-3">
                        <div className="flex items-center gap-2">
                          <TrendingUp className="h-4 w-4 shrink-0 text-primary" />
                          <h4 className="font-sans text-xs font-bold text-on-surface">Auditoria &amp; Sinais do Rascunho</h4>
                        </div>
                        <span title="Pontuação real da auditoria de perfil e métricas medidas do texto">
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
                              ? `${audit.weaknesses.length} lacuna(s) e ${audit.recommendations.length} recomendação(ões) registadas.`
                              : "Executa a auditoria do perfil para medir a completude."}
                          </p>
                        </div>
                      </div>

                      {/* Real Measured Breakdowns */}
                      <div className="space-y-2 border-t border-outline-variant/30 pt-2.5 font-mono text-xs tabular-nums">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-on-surface-variant">Primeira linha</span>
                          <span className="text-right font-medium text-on-surface">
                            {hasDraftContent ? `${firstLineChars} chars` : "Por validar"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-on-surface-variant">Critérios do Gate</span>
                          <span className="text-right font-medium text-on-surface">
                            {hasDraftContent && liveGate ? `${passedCount}/${totalCount} aprovados` : "Por validar"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-on-surface-variant">CTA no fecho</span>
                          <span className="text-right font-medium text-on-surface">
                            {hasDraftContent && liveGate
                              ? ctaCheck?.passed
                                ? "Pergunta específica"
                                : "Por definir"
                              : "Por validar"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-outline-variant/30 pt-3">
                      <span className="font-mono text-xs text-on-surface-variant">Leitura medida</span>
                      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-xs text-primary">
                        {hasDraftContent ? `${wordCount} palavras · ${readingTimeText}` : "Por validar"}
                      </span>
                    </div>
                  </div>
                );
              })()}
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
                    <label htmlFor="architect-niche" className="font-sans text-xs text-on-surface">
                      Nicho / Área de Atuação
                    </label>
                    <input
                      id="architect-niche"
                      value={niche}
                      onChange={(e) => setNiche(e.target.value)}
                      placeholder="Ex: Growth B2B, Engenharia de Software"
                      className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="architect-result" className="font-sans text-xs text-on-surface">
                      Resultado Principal / Proposta
                    </label>
                    <input
                      id="architect-result"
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
                    <label htmlFor="architect-problem" className="font-sans text-xs text-on-surface">
                      Problema que resolves
                    </label>
                    <input
                      id="architect-problem"
                      value={problem}
                      onChange={(e) => setProblem(e.target.value)}
                      placeholder="Ex: Fricção na retenção de talento tech"
                      className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="architect-solution" className="font-sans text-xs text-on-surface">
                      Como resolves (Solução)
                    </label>
                    <input
                      id="architect-solution"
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
                    <label htmlFor="architect-hashtag-topic" className="font-sans text-xs text-on-surface">
                      Tema do Conteúdo
                    </label>
                    <input
                      id="architect-hashtag-topic"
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

      {/* Confirmação antes de sobrescrever o texto atual do editor ao regenerar com IA */}
      <ConfirmDialog
        open={regenerateConfirmOpen}
        title="Substituir rascunho atual?"
        description="Regenerar com IA vai substituir o texto que está atualmente no editor. Queres continuar?"
        variant="warning"
        confirmLabel="Substituir rascunho"
        cancelLabel="Manter texto atual"
        onConfirm={() => {
          setRegenerateConfirmOpen(false);
          void handleGenerateNarrative();
        }}
        onCancel={() => setRegenerateConfirmOpen(false)}
      />
    </div>
  );
}
