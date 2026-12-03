import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useToast } from "./components/ToastProvider";
import { generateDraftWithAI } from "./lib/generateAi";
import { generateFirstDraft } from "@ghost/content-engine";
import {
  aboutVariables,
  cleanHeadlineVariant,
  extractHashtags,
  hashtagsVariables,
  headlineVariables,
  runArchitectGenerator,
  splitLines,
} from "./lib/generateArchitect";
import type {
  ContentGateResult,
  KeywordProfile,
  PersonaType,
  Profile,
  PromptEvidence,
  RedactionRule,
  StoryBankItem,
} from "@ghost/domain";
import { PERSONA_PRESETS, runGate, validateWriting } from "@ghost/domain";
import { computeScheduledSlot } from "./lib/dates";
import { applyProfilePatch, emptyProfileFor } from "./lib/profileMerge";
import type { ProfilePatch } from "./lib/profileMerge";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileCard from "./components/ProfileCard";
import { PageHeader } from "./components/ui";
import { RotateCcw } from "lucide-react";
import {
  buildArchitectContentItem,
  buildThreeActTemplate,
  resolveAudienceOption,
  resolveToneStyle,
  TONE_OPTIONS,
  type ToneStyle,
} from "./components/architect/architectMeta";
import NarrativeConfigPanel from "./components/architect/NarrativeConfigPanel";
import EditorialDraftPanel from "./components/architect/EditorialDraftPanel";
import ProfileOptimizerTab from "./components/architect/ProfileOptimizerTab";

const errMsg = (e: unknown, fallback: string) => mensagemDeErro(e, fallback);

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
  const scheduledEntryIdRef = useRef<string | null>(null);
  const sessionEpochRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  // Guards síncronos anti double-submit
  const generatingDraftRef = useRef(false);
  const savingStoryRef = useRef(false);
  const schedulingRef = useRef(false);
  const runningAuditRef = useRef(false);

  useEffect(
    () => () => {
      sessionEpochRef.current += 1;
      if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafRef.current);
      }
    },
    [],
  );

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

  const [activeTab, setActiveTab] = useState<"narrative" | "profile">("narrative");

  // Configuração da narrativa (hidratada de ws.voice / ws.profile)
  const [selectedTone, setSelectedTone] = useState<ToneStyle>(() =>
    resolveToneStyle(ws?.voice.tone),
  );
  const [targetAudience, setTargetAudience] = useState<string>(() =>
    resolveAudienceOption(ws?.profile?.audiencePriority || ws?.voice.audience),
  );
  const [coreIdea, setCoreIdea] = useState("");
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [showStoryPicker, setShowStoryPicker] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);

  // Editor de rascunho
  const [draftBody, setDraftBody] = useState("");
  const [savingStory, setSavingStory] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [runningAudit, setRunningAudit] = useState(false);

  // Geradores da aba Otimização de Perfil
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

  const [profileCardOpen, setProfileCardOpen] = useState(false);
  const [regenerateConfirmOpen, setRegenerateConfirmOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // P0-6: reset completo ao mudar de workspace + hidratação de tom/público da conta
  useEffect(() => {
    sessionEpochRef.current += 1;
    hydratedDraftIdRef.current = null;
    scheduledEntryIdRef.current = null;
    generatingDraftRef.current = false;
    savingStoryRef.current = false;
    schedulingRef.current = false;
    runningAuditRef.current = false;

    const currentWs = useAppStore.getState().workspace;
    setSelectedTone(resolveToneStyle(currentWs?.voice.tone));
    setTargetAudience(
      resolveAudienceOption(currentWs?.profile?.audiencePriority || currentWs?.voice.audience),
    );
    setCoreIdea("");
    setSelectedStoryId(null);
    setDraftBody("");
    setHeadlines([]);
    setAbout("");
    setGeneratedHashtags([]);
    setNiche(currentWs?.profile?.niche ?? "");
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
    setClearConfirmOpen(false);
    setGeneratingDraft(false);
    setGeneratingHeadline(false);
    setGeneratingAbout(false);
    setGeneratingHashtags(false);
    setError(null);
  }, [ws?.id]);

  // Carrega dados do workspace e pré-preenche campos vazios de otimização a partir do perfil
  const loadWorkspaceContext = useCallback(
    async (targetWsId: string, requestEpoch: number) => {
      const [loadedProfile, loadedStories, loadedKw, loadedRules, loadedEvidence] =
        await Promise.all([
          store.getProfile(targetWsId).catch(() => null),
          store.listStories(targetWsId).catch(() => [] as StoryBankItem[]),
          store.getKeywordProfile(targetWsId).catch(() => null),
          store.listRedactionRules(targetWsId).catch(() => [] as RedactionRule[]),
          store.listEvidence(targetWsId).catch(() => []),
        ]);
      if (
        useAppStore.getState().workspace?.id !== targetWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }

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

      const wsNiche = useAppStore.getState().workspace?.profile?.niche?.trim();
      const industryFallback = loadedProfile?.industry?.trim();
      if (wsNiche || industryFallback) {
        setNiche((prev) => (prev.trim() ? prev : (wsNiche || industryFallback || "")));
      }
      const firstKw = loadedKw?.priorityKeywords?.slice(0, 3).join(", ");
      if (firstKw) {
        setHashtagTopic((prev) => (prev.trim() ? prev : firstKw));
      }
    },
    [store],
  );

  useEffect(() => {
    if (!ws) return;
    const epoch = sessionEpochRef.current;
    void loadWorkspaceContext(ws.id, epoch);
  }, [ws?.id, loadWorkspaceContext]);

  // Hidrata rascunho de trabalho quando pertence ao workspace ativo
  useEffect(() => {
    const incoming = draft?.item;
    if (!ws?.id || !incoming?.body) return;
    if (incoming.workspaceId !== ws.id) return;
    if (hydratedDraftIdRef.current === incoming.id) return;
    hydratedDraftIdRef.current = incoming.id;
    scheduledEntryIdRef.current = null;
    setDraftBody(incoming.body);
    if (incoming.storyBankItemId) setSelectedStoryId(incoming.storyBankItemId);
    if (incoming.topic) setCoreIdea((prev) => (prev.trim() ? prev : incoming.topic));
  }, [ws?.id, draft?.item?.id, draft?.item?.body, draft?.item?.workspaceId]);

  const rf51Settings = useMemo(() => {
    if (!ws) return { employerReferenceLevel: 2 as const, blockedEmployerNames: [] as string[] };
    const sensitivity = PERSONA_PRESETS[ws.persona].sensitivity;
    const employerReferenceLevel: 0 | 1 | 2 =
      sensitivity === "high" || sensitivity === "critical" ? 0 : 2;
    const blockedEmployerNames = (profileData?.experience ?? [])
      .filter((exp) => exp.isCurrent && exp.company.trim())
      .map((exp) => exp.company.trim());
    return { employerReferenceLevel, blockedEmployerNames };
  }, [ws, profileData]);

  const wordCount = useMemo(() => {
    return draftBody.trim().split(/\s+/).filter(Boolean).length;
  }, [draftBody]);

  const readingTimeText = useMemo(() => {
    const secsTotal = Math.max(10, Math.round((wordCount / 200) * 60));
    const mins = Math.floor(secsTotal / 60);
    const secs = secsTotal % 60;
    return mins > 0 ? `${mins} min ${secs} seg` : `${secs} seg`;
  }, [wordCount]);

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
      storyBankItemId: selectedStoryId,
    });
    return runGate({
      content: candidate,
      keywordProfile: { priorityKeywords: keywordProfile?.priorityKeywords ?? [] },
      redactionRules,
      language: ws.voice.language ?? "pt-PT",
      employerReferenceLevel: rf51Settings.employerReferenceLevel,
      blockedEmployerNames: rf51Settings.blockedEmployerNames,
      evidence,
    });
  }, [
    hasDraftContent,
    ws,
    draftBody,
    coreIdea,
    draft?.item,
    keywordProfile,
    selectedStoryId,
    redactionRules,
    rf51Settings,
    evidence,
  ]);

  const liveApproved = Boolean(
    liveGate && liveGate.status === "approved" && liveBlockingWritingViolations.length === 0,
  );

  const handleSelectTone = async (toneId: ToneStyle) => {
    setSelectedTone(toneId);
    if (!ws) return;
    const opt = TONE_OPTIONS.find((t) => t.id === toneId);
    if (!opt) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    try {
      const updated = await store.updateWorkspace(requestWsId, {
        voice: { ...ws.voice, tone: opt.voiceDirective },
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setWorkspace(updated);
    } catch {
      // Falha não-bloqueante ao persistir preferência de tom
    }
  };

  const handleChangeAudience = async (audience: string) => {
    setTargetAudience(audience);
    if (!ws) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    try {
      const updated = await store.updateWorkspace(requestWsId, {
        voice: { ...ws.voice, audience },
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setWorkspace(updated);
    } catch {
      // Falha não-bloqueante ao persistir público-alvo
    }
  };

  const handleChangePersona = async (nextPersona: PersonaType) => {
    if (!ws) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    try {
      const updated = await store.updateWorkspace(requestWsId, { persona: nextPersona });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setWorkspace(updated);
      toast.info(`Persona atualizada para ${nextPersona}.`);
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível atualizar a persona."));
    }
  };

  const saveGeneratedToProfile = async (patch: ProfilePatch, okMessage: string) => {
    if (!ws) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setError(null);
    try {
      const now = new Date().toISOString();
      const current = await store.getProfile(requestWsId);
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      const base = emptyProfileFor(
        ws,
        { fullName: user?.name, photoUrl: user?.avatarUrl },
        now,
      );
      const boundedPatch: ProfilePatch = {
        ...patch,
        ...(patch.headline !== undefined ? { headline: patch.headline.trim().slice(0, 300) } : {}),
        ...(patch.summary !== undefined ? { summary: patch.summary.trim().slice(0, 5000) } : {}),
      };
      const next = applyProfilePatch(current, base, boundedPatch, "manual", now);
      await store.saveProfile(next);
      const audited = await store.auditProfile(next);
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setProfileData(next);
      setAudit(audited);
      toast.success(okMessage);
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      const msg = errMsg(e, "Não foi possível guardar no perfil. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
    }
  };

  const handleRunAudit = async () => {
    if (!ws || !profileData || runningAuditRef.current) return;
    runningAuditRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setRunningAudit(true);
    try {
      const audited = await store.auditProfile(profileData);
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setAudit(audited);
      toast.success(`Auditoria atualizada: ${audited.completenessScore}/100.`);
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível reauditar o perfil."));
    } finally {
      runningAuditRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setRunningAudit(false);
      }
    }
  };

  const applySelectionFormat = (kind: "ul" | "ol" | "quote" | "paragraph_break") => {
    const el = draftTextareaRef.current;
    const value = draftBody;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? start) : start;

    let nextValue = value;
    let nextStart = start;
    let nextEnd = end;

    if (kind === "quote") {
      const selected = value.slice(start, end);
      const inner = selected.length > 0 ? selected : "citação";
      nextValue = `${value.slice(0, start)}«${inner}»${value.slice(end)}`;
      nextStart = start + 1;
      nextEnd = nextStart + inner.length;
    } else if (kind === "paragraph_break") {
      nextValue = `${value.slice(0, start)}\n\n${value.slice(end)}`;
      nextStart = start + 2;
      nextEnd = nextStart;
    } else {
      const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
      const lineEndIdx = value.indexOf("\n", end);
      const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const block = value.slice(lineStart, lineEnd);
      const lines = block.split("\n");
      const formattedLines = lines.map((line, index) =>
        kind === "ul" ? `• ${line}` : `${index + 1}. ${line}`,
      );
      const replacement = formattedLines.join("\n");
      nextValue = `${value.slice(0, lineStart)}${replacement}${value.slice(lineEnd)}`;
      nextStart = lineStart;
      nextEnd = lineStart + replacement.length;
    }

    setDraftBody(nextValue);
    if (el) {
      rafRef.current = requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextStart, nextEnd);
      });
    }
  };

  const handleGenerateNarrative = async () => {
    if (!ws || !coreIdea.trim() || generatingDraftRef.current) return;
    generatingDraftRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setGeneratingDraft(true);
    setError(null);

    const toneOpt = TONE_OPTIONS.find((t) => t.id === selectedTone);
    const attachedStory = selectedStoryId
      ? stories.find((s) => s.id === selectedStoryId) ?? null
      : null;
    const effectiveVoice = {
      ...ws.voice,
      tone: toneOpt?.voiceDirective ?? ws.voice.tone,
      audience: targetAudience || ws.voice.audience,
    };

    try {
      const [kw, rules] = await Promise.all([
        store.getKeywordProfile(requestWsId),
        store.listRedactionRules(requestWsId),
      ]);
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }

      const keywords = kw?.priorityKeywords?.length
        ? kw.priorityKeywords
        : ["liderança", "estratégia", "negócios"];

      const storyInput = attachedStory
        ? {
          id: attachedStory.id,
          title: attachedStory.title,
          context: attachedStory.context,
          fact: attachedStory.fact,
          number: attachedStory.number,
          categories: attachedStory.categories,
        }
        : {
          title: coreIdea.trim(),
          context: coreIdea.trim(),
          fact: `Perspetiva estratégica para ${targetAudience}`,
          categories: ["win" as const],
        };

      const res = await generateDraftWithAI(
        store,
        ws,
        {
          workspaceId: requestWsId,
          topic: coreIdea.trim(),
          story: storyInput,
          keywords,
          voice: effectiveVoice,
          redactionRules: rules,
        },
        undefined,
        user?.accessToken,
      );

      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }

      hydratedDraftIdRef.current = res.item.id;
      scheduledEntryIdRef.current = null;
      setDraftBody(res.item.body);
      setDraft({ item: res.item, gate: res.gateResult });

      if (attachedStory) {
        void store.registerStoryUse(attachedStory.id).catch(() => { });
      }

      if (res.source === "deterministic") {
        toast.info(res.fallbackReason ?? "Rascunho gerado com o motor determinístico local.");
      } else {
        toast.success("Narrativa gerada e validada no Gate Editorial.");
      }
    } catch {
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }

      const fallbackKeywords = keywordProfile?.priorityKeywords?.length
        ? keywordProfile.priorityKeywords
        : ["liderança", "estratégia"];
      const res = generateFirstDraft({
        workspaceId: requestWsId,
        story: attachedStory
          ? {
            title: attachedStory.title,
            context: attachedStory.context,
            fact: attachedStory.fact,
            number: attachedStory.number,
            categories: attachedStory.categories,
          }
          : {
            title: coreIdea.trim(),
            context: coreIdea.trim(),
            fact: coreIdea.trim(),
            categories: ["win"],
          },
        keywords: fallbackKeywords,
        voice: effectiveVoice,
        redactionRules,
        evidence,
      });

      hydratedDraftIdRef.current = res.item.id;
      scheduledEntryIdRef.current = null;
      setDraftBody(res.item.body);
      setDraft({ item: res.item, gate: res.gateResult });
      toast.info("Ligação indisponível; rascunho estruturado localmente com proteção de evidências.");
    } finally {
      generatingDraftRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setGeneratingDraft(false);
      }
    }
  };

  const requestNarrativeGeneration = () => {
    if (!coreIdea.trim() || generatingDraftRef.current) return;
    if (hasDraftContent) {
      setRegenerateConfirmOpen(true);
      return;
    }
    void handleGenerateNarrative();
  };

  const handleCopyText = (text: string, label: string) => {
    if (!text.trim()) return;
    void Promise.resolve(navigator.clipboard?.writeText(text))
      .then(() => {
        toast.success(`${label} copiado.`);
      })
      .catch(() => {
        toast.error(`Não foi possível copiar ${label.toLowerCase()}.`);
      });
  };

  const handleSaveToStoryBank = async () => {
    if (!ws || !draftBody.trim() || savingStoryRef.current) return;
    savingStoryRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingStory(true);
    try {
      const paragraphs = draftBody
        .trim()
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      const firstBlock = paragraphs[0] ?? draftBody.trim();
      const factBlock = paragraphs.slice(1).join("\n\n").trim() || firstBlock;

      const created = await store.createStory({
        workspaceId: requestWsId,
        title: (coreIdea.trim() || firstBlock.slice(0, 80)).slice(0, 120),
        context: firstBlock.slice(0, 200),
        fact: factBlock.slice(0, 400),
        categories: ["learning"],
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setStories((prev) => [created, ...prev]);
      setSelectedStoryId(created.id);
      toast.success("História guardada no Banco de Histórias.");
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível guardar no Banco de Histórias."));
    } finally {
      savingStoryRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingStory(false);
      }
    }
  };

  const buildCurrentCandidate = () => {
    if (!ws) throw new Error("sem workspace ativo");
    const candidate = buildArchitectContentItem({
      body: draftBody.trim(),
      workspaceId: ws.id,
      coreIdea,
      base: draft?.item,
      defaultKeywords: keywordProfile?.priorityKeywords ?? [],
      storyBankItemId: selectedStoryId,
    });
    const gateResult = runGate({
      content: candidate,
      keywordProfile: { priorityKeywords: keywordProfile?.priorityKeywords ?? [] },
      redactionRules,
      language: ws.voice.language ?? "pt-PT",
      employerReferenceLevel: rf51Settings.employerReferenceLevel,
      blockedEmployerNames: rf51Settings.blockedEmployerNames,
      evidence,
    });
    return { candidate, gateResult };
  };

  const handleOpenInComposer = () => {
    if (!ws || !draftBody.trim()) return;
    const { candidate, gateResult } = buildCurrentCandidate();
    hydratedDraftIdRef.current = candidate.id;
    setDraft({ item: candidate, gate: gateResult });
    toast.success("Rascunho aberto no Compositor Multi-Canal.");
    setPage("composer");
  };

  const handleOpenInConcierge = () => {
    if (!ws || !draftBody.trim()) return;
    const { candidate, gateResult } = buildCurrentCandidate();
    hydratedDraftIdRef.current = candidate.id;
    setDraft({ item: { ...candidate, status: "draft" }, gate: gateResult });
    toast.success("Rascunho enviado para o Editorial Concierge.");
    setPage("concierge");
  };

  const handleScheduleInCalendar = async () => {
    if (!ws || !draftBody.trim() || schedulingRef.current) return;
    schedulingRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setScheduling(true);
    try {
      const { candidate, gateResult } = buildCurrentCandidate();
      const saved = await store.saveDraft({
        item: candidate,
        gateResult,
        correctionIterations: 0,
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      hydratedDraftIdRef.current = saved.item.id;
      setDraft({ item: saved.item, gate: saved.gate });

      const slot = computeScheduledSlot(new Date(), 1);
      const entryId = scheduledEntryIdRef.current ?? crypto.randomUUID();
      scheduledEntryIdRef.current = entryId;

      await store.upsertCalendarEntry({
        id: entryId,
        workspaceId: requestWsId,
        scheduledFor: slot.scheduledFor,
        weekKey: slot.weekKey,
        topic: saved.item.topic,
        status: "draft",
        contentItemId: saved.item.id,
        publishedAt: null,
        publishError: null,
      });

      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      toast.success(
        "Rascunho agendado no Calendário (amanhã, 09:30). Podes publicar ou ajustar data no Compositor.",
      );
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível agendar no Calendário."));
    } finally {
      schedulingRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setScheduling(false);
      }
    }
  };

  const generateHeadline = async () => {
    if (!ws || !niche.trim() || !result.trim() || generatingHeadline) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setGeneratingHeadline(true);
    setError(null);
    try {
      const out = await runArchitectGenerator(
        store,
        ws,
        {
          workspaceId: requestWsId,
          operation: "generate_headline",
          variables: headlineVariables({
            niche: niche.trim(),
            result: result.trim(),
            fullName: profileData?.fullName || user?.name || ws.name,
            currentRole: profileData?.headline || "",
          }),
        },
        undefined,
        user?.accessToken,
      );
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      const cleaned = splitLines(out.text)
        .map((line) => cleanHeadlineVariant(line))
        .filter(Boolean);
      setHeadlines(cleaned);
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Headlines sugeridas localmente (modo demonstração).");
      } else {
        toast.success("Headlines geradas com IA.");
      }
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      setError(errMsg(e, "Não foi possível gerar headlines."));
    } finally {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setGeneratingHeadline(false);
      }
    }
  };

  const generateAbout = async () => {
    if (!ws || !problem.trim() || !solution.trim() || generatingAbout) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setGeneratingAbout(true);
    setError(null);
    try {
      const out = await runArchitectGenerator(
        store,
        ws,
        {
          workspaceId: requestWsId,
          operation: "generate_about",
          variables: aboutVariables({
            problem: problem.trim(),
            solution: solution.trim(),
            fullName: profileData?.fullName || user?.name || ws.name,
            currentRole: profileData?.headline || "",
          }),
        },
        undefined,
        user?.accessToken,
      );
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setAbout(out.text);
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Secção Sobre estruturada localmente (modo demonstração).");
      } else {
        toast.success("Secção Sobre gerada com IA.");
      }
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      setError(errMsg(e, "Não foi possível gerar a secção Sobre."));
    } finally {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setGeneratingAbout(false);
      }
    }
  };

  const generateHashtags = async () => {
    if (!ws || !hashtagTopic.trim() || generatingHashtags) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setGeneratingHashtags(true);
    setError(null);
    try {
      const out = await runArchitectGenerator(
        store,
        ws,
        {
          workspaceId: requestWsId,
          operation: "generate_hashtags",
          variables: hashtagsVariables({
            topic: hashtagTopic.trim(),
            niche: niche.trim() || ws.profile?.niche || profileData?.industry || "",
            keywords: keywordProfile?.priorityKeywords ?? [],
          }),
        },
        undefined,
        user?.accessToken,
      );
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setGeneratedHashtags(extractHashtags(out.text));
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Hashtags sugeridas localmente (modo demonstração).");
      } else {
        toast.success("Hashtags estratégicas geradas com IA.");
      }
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      setError(errMsg(e, "Não foi possível gerar hashtags."));
    } finally {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setGeneratingHashtags(false);
      }
    }
  };

  const handleSaveHashtagsToKeywords = async () => {
    if (!ws || generatedHashtags.length === 0) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    try {
      const cleaned = generatedHashtags
        .map((t) => t.replace(/^#/, "").trim())
        .filter(Boolean);
      const currentPriority = keywordProfile?.priorityKeywords ?? [];
      const merged = Array.from(new Set([...currentPriority, ...cleaned])).slice(0, 20);
      const updated = await store.updateKeywordProfile(requestWsId, {
        priorityKeywords: merged,
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      setKeywordProfile(updated);
      toast.success("Hashtags guardadas nas keywords prioritárias do workspace.");
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível guardar as hashtags nas keywords."));
    }
  };

  const handleInsertHashtagsInDraft = () => {
    if (generatedHashtags.length === 0) return;
    const tagLine = generatedHashtags.join(" ");
    setDraftBody((prev) => {
      const trimmed = prev.trimEnd();
      return trimmed ? `${trimmed}\n\n${tagLine}` : tagLine;
    });
    setActiveTab("narrative");
    toast.success("Hashtags inseridas no rascunho editorial.");
  };

  const executeClearActiveTab = () => {
    setClearConfirmOpen(false);
    if (activeTab === "narrative") {
      hydratedDraftIdRef.current = null;
      scheduledEntryIdRef.current = null;
      setCoreIdea("");
      setSelectedStoryId(null);
      setDraftBody("");
      useAppStore.setState({ draft: null });
      toast.info("Rascunho e campos da narrativa limpos.");
      return;
    }
    setHeadlines([]);
    setAbout("");
    setGeneratedHashtags([]);
    setResult("");
    setProblem("");
    setSolution("");
    toast.info("Sugestões de otimização de perfil limpas.");
  };

  const handleRequestClear = () => {
    if (activeTab === "narrative" && hasDraftContent) {
      setClearConfirmOpen(true);
      return;
    }
    executeClearActiveTab();
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Arquiteto Editorial"
        subtitle="Reconstrução estrutural de narrativas em 3 atos e otimização 360º do perfil executivo."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Áreas do Arquiteto Editorial"
              className="flex items-center bg-surface-container border border-outline-variant p-1 rounded-xl gap-1"
            >
              <button
                id="architect-tab-narrative"
                type="button"
                role="tab"
                aria-selected={activeTab === "narrative"}
                aria-controls="architect-panel-narrative"
                onClick={() => setActiveTab("narrative")}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${activeTab === "narrative"
                    ? "bg-surface-container-high text-on-surface shadow-sm"
                    : "text-on-surface-variant hover:text-on-surface"
                  }`}
              >
                Narrativa &amp; Ghostwriter
              </button>
              <button
                id="architect-tab-profile"
                type="button"
                role="tab"
                aria-selected={activeTab === "profile"}
                aria-controls="architect-panel-profile"
                onClick={() => setActiveTab("profile")}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${activeTab === "profile"
                    ? "bg-surface-container-high text-on-surface shadow-sm"
                    : "text-on-surface-variant hover:text-on-surface"
                  }`}
              >
                Otimização de Perfil
              </button>
            </div>

            <button
              type="button"
              onClick={handleRequestClear}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface-variant hover:text-on-surface hover:border-outline transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar</span>
            </button>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-xs text-error"
        >
          {error}
        </div>
      )}

      {activeTab === "narrative" ? (
        <div
          id="architect-panel-narrative"
          role="tabpanel"
          aria-labelledby="architect-tab-narrative"
          className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch"
        >
          <NarrativeConfigPanel
            selectedTone={selectedTone}
            onSelectTone={(tone) => void handleSelectTone(tone)}
            persona={ws?.persona ?? "P2"}
            onChangePersona={(p) => void handleChangePersona(p)}
            targetAudience={targetAudience}
            onChangeAudience={(aud) => void handleChangeAudience(aud)}
            stories={stories}
            selectedStoryId={selectedStoryId}
            onSelectStory={(st) => {
              setSelectedStoryId(st.id);
              setCoreIdea(`${st.title}: ${st.fact}`.slice(0, 500));
              setShowStoryPicker(false);
            }}
            onClearSelectedStory={() => setSelectedStoryId(null)}
            showStoryPicker={showStoryPicker}
            onToggleStoryPicker={() => setShowStoryPicker((v) => !v)}
            onCloseStoryPicker={() => setShowStoryPicker(false)}
            coreIdea={coreIdea}
            onChangeCoreIdea={setCoreIdea}
            hasDraftContent={hasDraftContent}
            draftBody={draftBody}
            liveGate={liveGate}
            generatingDraft={generatingDraft}
            onRequestGenerate={requestNarrativeGeneration}
            onInsertTemplate={() => setDraftBody(buildThreeActTemplate(coreIdea))}
          />

          <EditorialDraftPanel
            draftTextareaRef={draftTextareaRef}
            draftBody={draftBody}
            onChangeDraftBody={setDraftBody}
            hasDraftContent={hasDraftContent}
            wordCount={wordCount}
            readingTimeText={readingTimeText}
            liveGate={liveGate}
            liveApproved={liveApproved}
            liveWritingViolations={liveWritingViolations}
            liveBlockingWritingViolations={liveBlockingWritingViolations}
            audit={audit}
            generatingDraft={generatingDraft}
            savingStory={savingStory}
            scheduling={scheduling}
            onFormatSelection={applySelectionFormat}
            onRegenerateDraft={requestNarrativeGeneration}
            onCopyDraft={() => handleCopyText(draftBody, "Rascunho")}
            onSaveToStoryBank={() => void handleSaveToStoryBank()}
            onOpenInComposer={handleOpenInComposer}
            onOpenInConcierge={handleOpenInConcierge}
            onScheduleInCalendar={() => void handleScheduleInCalendar()}
            onGoToProfileTab={() => setActiveTab("profile")}
          />
        </div>
      ) : (
        <div
          id="architect-panel-profile"
          role="tabpanel"
          aria-labelledby="architect-tab-profile"
        >
          <ProfileOptimizerTab
            profileData={profileData}
            audit={audit}
            niche={niche}
            onChangeNiche={setNiche}
            result={result}
            onChangeResult={setResult}
            headlines={headlines}
            generatingHeadline={generatingHeadline}
            onGenerateHeadline={() => void generateHeadline()}
            onSaveHeadline={(headline) =>
              void saveGeneratedToProfile(
                { headline },
                "Headline guardada e auditoria atualizada.",
              )
            }
            problem={problem}
            onChangeProblem={setProblem}
            solution={solution}
            onChangeSolution={setSolution}
            about={about}
            onChangeAbout={setAbout}
            generatingAbout={generatingAbout}
            onGenerateAbout={() => void generateAbout()}
            onSaveAbout={(summary) =>
              void saveGeneratedToProfile(
                { summary },
                "Secção Sobre guardada e auditoria atualizada.",
              )
            }
            hashtagTopic={hashtagTopic}
            onChangeHashtagTopic={setHashtagTopic}
            generatedHashtags={generatedHashtags}
            generatingHashtags={generatingHashtags}
            onGenerateHashtags={() => void generateHashtags()}
            onSaveHashtagsToKeywords={() => void handleSaveHashtagsToKeywords()}
            onInsertHashtagsInDraft={handleInsertHashtagsInDraft}
            onCopyText={handleCopyText}
            onOpenProfileCard={() => setProfileCardOpen(true)}
            onRunAudit={() => void handleRunAudit()}
            runningAudit={runningAudit}
          />
        </div>
      )}

      <ProfileCard
        open={profileCardOpen}
        onClose={() => {
          setProfileCardOpen(false);
          if (ws) {
            const epoch = sessionEpochRef.current;
            void loadWorkspaceContext(ws.id, epoch);
            void store.getLatestAudit(ws.id).then((latest) => {
              if (
                latest &&
                latest.workspaceId === ws.id &&
                sessionEpochRef.current === epoch
              ) {
                setAudit(latest);
              }
            });
          }
        }}
      />

      <ConfirmDialog
        open={regenerateConfirmOpen}
        title="Substituir rascunho atual?"
        description="Já tens texto no editor do Arquiteto. Gerar uma nova narrativa vai substituir o conteúdo atual no editor."
        variant="warning"
        confirmLabel="Substituir rascunho"
        cancelLabel="Manter texto atual"
        onConfirm={() => {
          setRegenerateConfirmOpen(false);
          void handleGenerateNarrative();
        }}
        onCancel={() => setRegenerateConfirmOpen(false)}
      />

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Limpar rascunho atual?"
        description="O texto atual no editor e a associação ao rascunho anterior serão limpos para começares um novo rascunho do zero."
        variant="warning"
        confirmLabel="Limpar rascunho"
        cancelLabel="Manter rascunho"
        onConfirm={executeClearActiveTab}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
}
