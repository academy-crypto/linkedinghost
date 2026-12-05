import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore, type EditorialHandoffBundle } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { handleTabListKeyDown } from "./lib/dom";
import { useUndoRedo } from "./lib/useUndoRedo";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";
import {
  clearArchitectAutosave,
  loadArchitectAutosave,
  saveArchitectAutosave,
} from "./stores/draftAutosave";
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
import { HelpLink } from "./components/HelpLink";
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
  const handoffBundle = useAppStore((s) => s.handoffBundle);
  const user = useAppStore((s) => s.user);
  const setAudit = useAppStore((s) => s.setAudit);
  const setDraft = useAppStore((s) => s.setDraft);
  const setHandoffBundle = useAppStore((s) => s.setHandoffBundle);
  const setPage = useAppStore((s) => s.setPage);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const bgAiTasks = useBackgroundTasksStore((s) => s.aiTasks);
  const toast = useToast();

  const hydratedDraftIdRef = useRef<string | null>(null);
  const preservedHandoffRef = useRef<EditorialHandoffBundle | null>(null);
  const autosaveReadyRef = useRef(false);
  const dirtyAutosaveRef = useRef(false);
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);
  const scheduledEntryIdRef = useRef<string | null>(null);
  const sessionEpochRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const typingDebounceRef = useRef<number | null>(null);
  const typingPendingRef = useRef<{ baseValue: string; latestValue: string } | null>(null);
  const [hasPendingTyping, setHasPendingTyping] = useState(false);
  const [restoredFromAutosave, setRestoredFromAutosave] = useState(false);

  // Guards síncronos anti double-submit
  const generatingDraftRef = useRef(false);
  const savingDraftRef = useRef(false);
  const savingStoryRef = useRef(false);
  const schedulingRef = useRef(false);
  const runningAuditRef = useRef(false);
  const savingProfileRef = useRef(false);
  const savingHashtagsRef = useRef(false);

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
  const [scheduleTime, setScheduleTime] = useState("09:30");
  const [storyIdeaAction, setStoryIdeaAction] = useState<{
    storyTitle: string;
    storyText: string;
    previousIdea: string;
  } | null>(null);
  const [undoCoreIdea, setUndoCoreIdea] = useState<string | null>(null);
  const [savingStory, setSavingStory] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savingVoice, setSavingVoice] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingHashtags, setSavingHashtags] = useState(false);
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

  // P0-6: reset completo ao mudar de workspace + hidratação de tom/público da conta + autosave
  useEffect(() => {
    sessionEpochRef.current += 1;
    hydratedDraftIdRef.current = null;
    preservedHandoffRef.current = null;
    autosaveReadyRef.current = false;
    dirtyAutosaveRef.current = false;
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    typingPendingRef.current = null;
    setHasPendingTyping(false);
    scheduledEntryIdRef.current = null;
    generatingDraftRef.current = false;
    savingDraftRef.current = false;
    savingStoryRef.current = false;
    schedulingRef.current = false;
    runningAuditRef.current = false;

    const currentWs = useAppStore.getState().workspace;
    setSelectedTone(resolveToneStyle(currentWs?.voice.tone));
    setTargetAudience(
      resolveAudienceOption(currentWs?.profile?.audiencePriority || currentWs?.voice.audience),
    );
    setCoreIdea("");
    setStoryIdeaAction(null);
    setUndoCoreIdea(null);
    setScheduleTime("09:30");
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
    setRestoredFromAutosave(false);

    if (currentWs?.id) {
      const currentHandoff = useAppStore.getState().handoffBundle;
      const currentDraft = useAppStore.getState().draft;
      if (currentHandoff && currentHandoff.workspaceId === currentWs.id) {
        preservedHandoffRef.current = currentHandoff;
        hydratedDraftIdRef.current = currentHandoff.itemId;
        setDraftBody(currentHandoff.baseText);
        if (currentHandoff.topic) setCoreIdea(currentHandoff.topic);
        if (currentHandoff.selectedStoryId) setSelectedStoryId(currentHandoff.selectedStoryId);
        dirtyAutosaveRef.current = true;
        saveArchitectAutosave(currentWs.id, {
          coreIdea: currentHandoff.topic || "",
          draftBody: currentHandoff.baseText,
          selectedStoryId: currentHandoff.selectedStoryId ?? null,
          niche: currentWs.profile?.niche ?? "",
          result: "",
          problem: "",
          solution: "",
          about: "",
          hashtagTopic: "",
          generatedHashtags: [],
          headlines: [],
        });
        setHandoffBundle(null);
      } else {
        const savedLocal = loadArchitectAutosave(currentWs.id);
        const hasActiveAppDraft = Boolean(
          currentDraft?.item && currentDraft.item.workspaceId === currentWs.id,
        );
        if (savedLocal) {
          if (savedLocal.niche) setNiche(savedLocal.niche);
          setResult(savedLocal.result);
          setProblem(savedLocal.problem);
          setSolution(savedLocal.solution);
          setAbout(savedLocal.about);
          setHashtagTopic(savedLocal.hashtagTopic);
          setGeneratedHashtags(savedLocal.generatedHashtags ?? []);
          setHeadlines(savedLocal.headlines ?? []);
          if (!hasActiveAppDraft) {
            setCoreIdea(savedLocal.coreIdea);
            setDraftBody(savedLocal.draftBody);
            setSelectedStoryId(savedLocal.selectedStoryId);
            setRestoredFromAutosave(true);
          }
        }
      }
      autosaveReadyRef.current = true;
    }
  }, [ws?.id, setHandoffBundle]);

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
    if (handoffBundle && ws?.id && handoffBundle.workspaceId === ws.id) {
      preservedHandoffRef.current = handoffBundle;
      hydratedDraftIdRef.current = handoffBundle.itemId;
      scheduledEntryIdRef.current = null;
      setDraftBody(handoffBundle.baseText);
      if (handoffBundle.selectedStoryId) setSelectedStoryId(handoffBundle.selectedStoryId);
      const nextIdea = coreIdea.trim() ? coreIdea : handoffBundle.topic || "";
      if (handoffBundle.topic) setCoreIdea((prev) => (prev.trim() ? prev : handoffBundle.topic));
      setRestoredFromAutosave(false);
      dirtyAutosaveRef.current = true;
      saveArchitectAutosave(ws.id, {
        coreIdea: nextIdea,
        draftBody: handoffBundle.baseText,
        selectedStoryId: handoffBundle.selectedStoryId ?? null,
        niche,
        result,
        problem,
        solution,
        about,
        hashtagTopic,
        generatedHashtags,
        headlines,
      });
      setHandoffBundle(null);
      return;
    }
    const incoming = draft?.item;
    if (!ws?.id || !incoming?.body) return;
    if (incoming.workspaceId !== ws.id) return;
    if (hydratedDraftIdRef.current === incoming.id) return;
    hydratedDraftIdRef.current = incoming.id;
    scheduledEntryIdRef.current = null;
    setDraftBody(incoming.body);
    if (incoming.storyBankItemId) setSelectedStoryId(incoming.storyBankItemId);
    if (incoming.topic) setCoreIdea((prev) => (prev.trim() ? prev : incoming.topic));
  }, [ws?.id, draft?.item?.id, draft?.item?.body, draft?.item?.workspaceId, handoffBundle, setHandoffBundle]);

  const latestArchitectAutosaveRef = useRef<{
    workspaceId: string | undefined;
    payload: Parameters<typeof saveArchitectAutosave>[1];
  }>({
    workspaceId: ws?.id,
    payload: {
      coreIdea,
      draftBody,
      selectedStoryId,
      niche,
      result,
      problem,
      solution,
      about,
      hashtagTopic,
      generatedHashtags,
      headlines,
    },
  });
  latestArchitectAutosaveRef.current = {
    workspaceId: ws?.id,
    payload: {
      coreIdea,
      draftBody,
      selectedStoryId,
      niche,
      result,
      problem,
      solution,
      about,
      hashtagTopic,
      generatedHashtags,
      headlines,
    },
  };

  const flushArchitectAutosave = useCallback(() => {
    const cur = latestArchitectAutosaveRef.current;
    if (!cur.workspaceId || !autosaveReadyRef.current || !dirtyAutosaveRef.current) return;
    saveArchitectAutosave(cur.workspaceId, cur.payload);
  }, []);

  // Autosave universal com debounce de 500ms
  useEffect(() => {
    if (!ws?.id || !autosaveReadyRef.current) return;
    const p = latestArchitectAutosaveRef.current.payload;
    const hasContent = Boolean(
      p.coreIdea.trim() ||
        p.draftBody.trim() ||
        p.selectedStoryId ||
        p.niche.trim() ||
        p.result.trim() ||
        p.problem.trim() ||
        p.solution.trim() ||
        p.about.trim() ||
        p.hashtagTopic.trim() ||
        p.generatedHashtags.length > 0 ||
        p.headlines.length > 0,
    );
    if (hasContent) {
      dirtyAutosaveRef.current = true;
    }
    if (!dirtyAutosaveRef.current) return;
    const timer = window.setTimeout(() => {
      flushArchitectAutosave();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    ws?.id,
    coreIdea,
    draftBody,
    selectedStoryId,
    niche,
    result,
    problem,
    solution,
    about,
    hashtagTopic,
    generatedHashtags,
    headlines,
    flushArchitectAutosave,
  ]);

  useEffect(() => {
    window.addEventListener("beforeunload", flushArchitectAutosave);
    return () => {
      window.removeEventListener("beforeunload", flushArchitectAutosave);
      flushArchitectAutosave();
    };
  }, [flushArchitectAutosave]);

  const undoRedo = useUndoRedo(draftBody, setDraftBody);
  const undoRedoRef = useRef(undoRedo);
  undoRedoRef.current = undoRedo;

  const flushTypingSnapshot = useCallback(() => {
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    const pending = typingPendingRef.current;
    typingPendingRef.current = null;
    setHasPendingTyping(false);
    if (pending && pending.baseValue !== pending.latestValue) {
      undoRedoRef.current.recordSnapshot(pending.baseValue, pending.latestValue);
    }
  }, []);

  useEffect(
    () => () => {
      if (typingDebounceRef.current !== null) {
        window.clearTimeout(typingDebounceRef.current);
      }
    },
    [],
  );

  const handleDraftBodyChange = useCallback(
    (nextValue: string) => {
      dirtyAutosaveRef.current = true;
      const prevPending = typingPendingRef.current;
      if (!prevPending) {
        typingPendingRef.current = {
          baseValue: draftBody,
          latestValue: nextValue,
        };
      } else {
        prevPending.latestValue = nextValue;
      }
      setHasPendingTyping(true);
      setDraftBody(nextValue);

      if (typingDebounceRef.current !== null) {
        window.clearTimeout(typingDebounceRef.current);
      }
      typingDebounceRef.current = window.setTimeout(() => {
        flushTypingSnapshot();
      }, 450);
    },
    [draftBody, flushTypingSnapshot],
  );

  const handleUndo = useCallback(() => {
    flushTypingSnapshot();
    dirtyAutosaveRef.current = true;
    return undoRedoRef.current.undo();
  }, [flushTypingSnapshot]);

  const handleRedo = useCallback(() => {
    flushTypingSnapshot();
    dirtyAutosaveRef.current = true;
    return undoRedoRef.current.redo();
  }, [flushTypingSnapshot]);

  // Consome gerações de IA concluídas em segundo plano quando o utilizador regressa ao Arquiteto
  useEffect(() => {
    if (!ws?.id) return;
    const tasks = Object.values(bgAiTasks).filter(
      (t) => t.workspaceId === ws.id && t.targetPage === "architect" && !t.consumed,
    );
    const anyNarrativeRunning = tasks.some(
      (t) => t.kind === "architect_narrative" && t.status === "running",
    );
    const anyHeadlineRunning = tasks.some(
      (t) => t.kind === "architect_headline" && t.status === "running",
    );
    const anyAboutRunning = tasks.some(
      (t) => t.kind === "architect_about" && t.status === "running",
    );
    const anyHashtagRunning = tasks.some(
      (t) => t.kind === "architect_hashtags" && t.status === "running",
    );
    if (anyNarrativeRunning) setGeneratingDraft(true);
    if (anyHeadlineRunning) setGeneratingHeadline(true);
    if (anyAboutRunning) setGeneratingAbout(true);
    if (anyHashtagRunning) setGeneratingHashtags(true);

    for (const task of tasks) {
      if (task.status === "done" && task.result !== undefined) {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        if (task.kind === "architect_narrative") {
          const res = task.result as Awaited<ReturnType<typeof generateDraftWithAI>>;
          hydratedDraftIdRef.current = res.item.id;
          scheduledEntryIdRef.current = null;
          undoRedo.commit(res.item.body);
          setDraft({ item: res.item, gate: res.gateResult });
          setGeneratingDraft(false);
          toast.success("Narrativa gerada em segundo plano e pronta para revisão.");
        } else if (task.kind === "architect_headline") {
          const payload = task.result as { cleaned: string[] };
          setHeadlines(payload.cleaned);
          setGeneratingHeadline(false);
          toast.success("Headlines geradas em segundo plano.");
        } else if (task.kind === "architect_about") {
          const out = task.result as { text: string };
          setAbout(out.text);
          setGeneratingAbout(false);
          toast.success("Secção Sobre gerada em segundo plano.");
        } else if (task.kind === "architect_hashtags") {
          const out = task.result as { text: string };
          setGeneratedHashtags(extractHashtags(out.text));
          setGeneratingHashtags(false);
          toast.success("Hashtags geradas em segundo plano.");
        }
      } else if (task.status === "error") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        if (task.kind === "architect_narrative") setGeneratingDraft(false);
        if (task.kind === "architect_headline") setGeneratingHeadline(false);
        if (task.kind === "architect_about") setGeneratingAbout(false);
        if (task.kind === "architect_hashtags") setGeneratingHashtags(false);
        toast.error(errMsg(task.error, "Não foi possível concluir a geração em segundo plano."));
      }
    }
  }, [bgAiTasks, ws?.id, setDraft, toast, undoRedo]);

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
    const prevTone = selectedTone;
    setSelectedTone(toneId);
    if (!ws) return;
    const opt = TONE_OPTIONS.find((t) => t.id === toneId);
    if (!opt) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingVoice(true);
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
    } catch (e) {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSelectedTone(prevTone);
        toast.error(errMsg(e, "Não foi possível guardar a preferência de tom."));
      }
    } finally {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingVoice(false);
      }
    }
  };

  const handleChangeAudience = async (audience: string) => {
    const prevAudience = targetAudience;
    setTargetAudience(audience);
    if (!ws) return;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingVoice(true);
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
    } catch (e) {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setTargetAudience(prevAudience);
        toast.error(errMsg(e, "Não foi possível guardar o público-alvo."));
      }
    } finally {
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingVoice(false);
      }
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
    if (!ws || savingProfileRef.current) return;
    savingProfileRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingProfile(true);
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
    } finally {
      savingProfileRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingProfile(false);
      }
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

    undoRedo.commit(nextValue);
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

    const narrativeTaskId = `architect_narrative-${Date.now()}`;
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

      const res = await useBackgroundTasksStore.getState().runAiTask({
        id: narrativeTaskId,
        workspaceId: requestWsId,
        kind: "architect_narrative",
        targetPage: "architect",
        label: "A gerar narrativa",
        runner: () =>
          generateDraftWithAI(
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
          ),
      });

      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }

      useBackgroundTasksStore.getState().markAiTaskConsumed(narrativeTaskId);
      hydratedDraftIdRef.current = res.item.id;
      scheduledEntryIdRef.current = null;
      undoRedo.commit(res.item.body);
      setDraft({ item: res.item, gate: res.gateResult });

      if (attachedStory) {
        void store.registerStoryUse(attachedStory.id).catch(() => { });
      }

      if (res.source === "deterministic") {
        toast.info(res.fallbackReason ?? "Rascunho gerado com o motor determinístico local.");
      } else {
        toast.success("Narrativa gerada e validada no Gate Editorial.");
      }
    } catch (err) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(narrativeTaskId);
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
      undoRedo.commit(res.item.body);
      setDraft({ item: res.item, gate: res.gateResult });
      const rawMsg = err instanceof Error ? err.message : String(err ?? "");
      const isNetworkFailure =
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        /network|fetch|timeout|offline|failed to fetch/i.test(rawMsg);
      if (isNetworkFailure) {
        toast.info("Ligação indisponível; rascunho estruturado localmente com proteção de evidências.");
      } else {
        toast.warning(
          `${errMsg(err, "Não foi possível contactar o motor de IA.")} Rascunho estruturado localmente com proteção de evidências.`,
        );
      }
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
    const baseBundle = preservedHandoffRef.current;
    setHandoffBundle({
      workspaceId: ws.id,
      itemId: candidate.id,
      topic: coreIdea.trim() || baseBundle?.topic || candidate.topic,
      baseText: draftBody,
      overrides: baseBundle?.overrides ?? {},
      enabledPlatforms: baseBundle?.enabledPlatforms ?? ["linkedin"],
      mediaItems: baseBundle?.mediaItems ?? [],
      scheduleAt: baseBundle?.scheduleAt ?? "",
      selectedStoryId: selectedStoryId ?? baseBundle?.selectedStoryId ?? null,
    });
    toast.success("Rascunho aberto no Compositor Multi-Canal.");
    setPage("composer");
  };

  const handleOpenInConcierge = () => {
    if (!ws || !draftBody.trim()) return;
    const { candidate, gateResult } = buildCurrentCandidate();
    hydratedDraftIdRef.current = candidate.id;
    setDraft({ item: { ...candidate, status: "draft" }, gate: gateResult });
    const baseBundle = preservedHandoffRef.current;
    setHandoffBundle({
      workspaceId: ws.id,
      itemId: candidate.id,
      topic: coreIdea.trim() || baseBundle?.topic || candidate.topic,
      baseText: draftBody,
      overrides: baseBundle?.overrides ?? {},
      enabledPlatforms: baseBundle?.enabledPlatforms ?? ["linkedin"],
      mediaItems: baseBundle?.mediaItems ?? [],
      scheduleAt: baseBundle?.scheduleAt ?? "",
      selectedStoryId: selectedStoryId ?? baseBundle?.selectedStoryId ?? null,
    });
    toast.success("Rascunho enviado para o Editorial Concierge.");
    setPage("concierge");
  };

  const handleSaveDraft = async () => {
    if (!ws || !draftBody.trim() || savingDraftRef.current) return;
    flushTypingSnapshot();
    savingDraftRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingDraft(true);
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
      dirtyAutosaveRef.current = false;
      clearArchitectAutosave(requestWsId);
      setRestoredFromAutosave(false);
      toast.success("Rascunho guardado.");
    } catch (e) {
      if (useAppStore.getState().workspace?.id !== requestWsId) return;
      toast.error(errMsg(e, "Não foi possível guardar o rascunho."));
    } finally {
      savingDraftRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingDraft(false);
      }
    }
  };

  const handleScheduleInCalendar = async () => {
    if (!ws || !draftBody.trim() || schedulingRef.current) return;
    flushTypingSnapshot();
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
      dirtyAutosaveRef.current = false;
      clearArchitectAutosave(requestWsId);
      setRestoredFromAutosave(false);

      const timeMatch = /^(\d{2}):(\d{2})$/.exec(scheduleTime);
      const parsedHour = timeMatch ? Number(timeMatch[1]) : 9;
      const parsedMinute = timeMatch ? Number(timeMatch[2]) : 30;
      const hour =
        Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23 ? parsedHour : 9;
      const minute =
        Number.isInteger(parsedMinute) && parsedMinute >= 0 && parsedMinute <= 59
          ? parsedMinute
          : 30;
      const slot = computeScheduledSlot(new Date(), 1, hour, minute);
      const timeLabel = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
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
        `Rascunho agendado no Calendário (amanhã, ${timeLabel}). Podes publicar ou ajustar data no Compositor.`,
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
    const headlineTaskId = `architect_headline-${Date.now()}`;
    try {
      const { out, cleaned } = await useBackgroundTasksStore.getState().runAiTask({
        id: headlineTaskId,
        workspaceId: requestWsId,
        kind: "architect_headline",
        targetPage: "architect",
        label: "A gerar headlines",
        runner: async () => {
          const gen = await runArchitectGenerator(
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
          const lines = splitLines(gen.text)
            .map((line) => cleanHeadlineVariant(line))
            .filter(Boolean);
          return { out: gen, cleaned: lines };
        },
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      useBackgroundTasksStore.getState().markAiTaskConsumed(headlineTaskId);
      setHeadlines(cleaned);
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Headlines sugeridas localmente (modo demonstração).");
      } else {
        toast.success("Headlines geradas com IA.");
      }
    } catch (e) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(headlineTaskId);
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
    const aboutTaskId = `architect_about-${Date.now()}`;
    try {
      const out = await useBackgroundTasksStore.getState().runAiTask({
        id: aboutTaskId,
        workspaceId: requestWsId,
        kind: "architect_about",
        targetPage: "architect",
        label: "A gerar secção Sobre",
        runner: () =>
          runArchitectGenerator(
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
          ),
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      useBackgroundTasksStore.getState().markAiTaskConsumed(aboutTaskId);
      setAbout(out.text);
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Secção Sobre estruturada localmente (modo demonstração).");
      } else {
        toast.success("Secção Sobre gerada com IA.");
      }
    } catch (e) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(aboutTaskId);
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
    const hashtagsTaskId = `architect_hashtags-${Date.now()}`;
    try {
      const out = await useBackgroundTasksStore.getState().runAiTask({
        id: hashtagsTaskId,
        workspaceId: requestWsId,
        kind: "architect_hashtags",
        targetPage: "architect",
        label: "A gerar hashtags",
        runner: () =>
          runArchitectGenerator(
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
          ),
      });
      if (
        useAppStore.getState().workspace?.id !== requestWsId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return;
      }
      useBackgroundTasksStore.getState().markAiTaskConsumed(hashtagsTaskId);
      setGeneratedHashtags(extractHashtags(out.text));
      if (out.source === "deterministic") {
        toast.info(out.fallbackReason ?? "Hashtags sugeridas localmente (modo demonstração).");
      } else {
        toast.success("Hashtags estratégicas geradas com IA.");
      }
    } catch (e) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(hashtagsTaskId);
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
    if (!ws || generatedHashtags.length === 0 || savingHashtagsRef.current) return;
    savingHashtagsRef.current = true;
    const requestWsId = ws.id;
    const requestEpoch = sessionEpochRef.current;
    setSavingHashtags(true);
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
    } finally {
      savingHashtagsRef.current = false;
      if (
        useAppStore.getState().workspace?.id === requestWsId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setSavingHashtags(false);
      }
    }
  };

  const handleInsertHashtagsInDraft = () => {
    if (generatedHashtags.length === 0) return;
    const tagLine = generatedHashtags.join(" ");
    const trimmed = draftBody.trimEnd();
    undoRedo.commit(trimmed ? `${trimmed}\n\n${tagLine}` : tagLine);
    setActiveTab("narrative");
    toast.success("Hashtags inseridas no rascunho editorial.");
  };

  const latestSaveDraftRef = useRef(handleSaveDraft);
  const latestScheduleRef = useRef(handleScheduleInCalendar);
  const latestUndoRedoRef = useRef({
    canUndo: undoRedo.canUndo,
    canRedo: undoRedo.canRedo,
    hasPendingTyping,
    undo: handleUndo,
    redo: handleRedo,
  });
  latestSaveDraftRef.current = handleSaveDraft;
  latestScheduleRef.current = handleScheduleInCalendar;
  latestUndoRedoRef.current = {
    canUndo: undoRedo.canUndo,
    canRedo: undoRedo.canRedo,
    hasPendingTyping,
    undo: handleUndo,
    redo: handleRedo,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== "narrative") return;
      if (profileCardOpen || regenerateConfirmOpen || clearConfirmOpen) return;
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;

      const keyLower = e.key.toLowerCase();
      if (keyLower === "s") {
        e.preventDefault();
        if (hasDraftContent) {
          void latestSaveDraftRef.current();
        }
        return;
      }

      if (e.key === "Enter" && !e.defaultPrevented) {
        const activeEl = document.activeElement;
        const isCoreIdea = activeEl instanceof HTMLElement && activeEl.id === "architect-core-idea";
        const isOtherEditable =
          activeEl instanceof HTMLInputElement ||
          activeEl instanceof HTMLSelectElement ||
          (activeEl instanceof HTMLTextAreaElement && activeEl !== draftTextareaRef.current);
        if (!isCoreIdea && !isOtherEditable && hasDraftContent && !schedulingRef.current) {
          e.preventDefault();
          void latestScheduleRef.current();
        }
        return;
      }

      if (document.activeElement === draftTextareaRef.current) {
        const curUndo = latestUndoRedoRef.current;
        if (((keyLower === "z" && e.shiftKey) || keyLower === "y") && curUndo.canRedo) {
          e.preventDefault();
          curUndo.redo();
        } else if (keyLower === "z" && !e.shiftKey && (curUndo.canUndo || curUndo.hasPendingTyping)) {
          e.preventDefault();
          curUndo.undo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, hasDraftContent, profileCardOpen, regenerateConfirmOpen, clearConfirmOpen]);

  const executeClearActiveTab = () => {
    setClearConfirmOpen(false);
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    typingPendingRef.current = null;
    setHasPendingTyping(false);
    dirtyAutosaveRef.current = false;
    if (ws?.id) clearArchitectAutosave(ws.id);
    setRestoredFromAutosave(false);
    if (activeTab === "narrative") {
      hydratedDraftIdRef.current = null;
      scheduledEntryIdRef.current = null;
      preservedHandoffRef.current = null;
      setCoreIdea("");
      setStoryIdeaAction(null);
      setUndoCoreIdea(null);
      setScheduleTime("09:30");
      setSelectedStoryId(null);
      setDraftBody("");
      undoRedo.reset();
      useAppStore.setState({ draft: null, handoffBundle: null });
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
            <HelpLink moduleId="architect" />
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
                tabIndex={activeTab === "narrative" ? 0 : -1}
                onClick={() => setActiveTab("narrative")}
                onKeyDown={(e) =>
                  handleTabListKeyDown(e, ["narrative", "profile"] as const, "narrative", setActiveTab, (k) => `architect-tab-${k}`)
                }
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
                tabIndex={activeTab === "profile" ? 0 : -1}
                onClick={() => setActiveTab("profile")}
                onKeyDown={(e) =>
                  handleTabListKeyDown(e, ["narrative", "profile"] as const, "profile", setActiveTab, (k) => `architect-tab-${k}`)
                }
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

      {restoredFromAutosave && (
        <div
          role="status"
          data-testid="architect-autosave-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-xs text-on-surface"
        >
          <span>Rascunho e notas do Arquiteto recuperados automaticamente.</span>
          <button
            type="button"
            onClick={executeClearActiveTab}
            className="min-h-[36px] rounded-lg border border-outline-variant bg-surface px-2.5 py-1 font-medium text-on-surface hover:bg-surface-container-low"
          >
            Descartar
          </button>
        </div>
      )}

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
              const storySummary = `${st.title}: ${st.fact}`.slice(0, 500);
              setSelectedStoryId(st.id);
              setShowStoryPicker(false);
              if (!coreIdea.trim()) {
                setStoryIdeaAction(null);
                setUndoCoreIdea(null);
                setCoreIdea(storySummary);
              } else {
                setStoryIdeaAction({
                  storyTitle: st.title,
                  storyText: storySummary,
                  previousIdea: coreIdea,
                });
              }
            }}
            onClearSelectedStory={() => {
              setSelectedStoryId(null);
              setStoryIdeaAction(null);
            }}
            showStoryPicker={showStoryPicker}
            onToggleStoryPicker={() => setShowStoryPicker((v) => !v)}
            onCloseStoryPicker={() => setShowStoryPicker(false)}
            coreIdea={coreIdea}
            onChangeCoreIdea={(val) => {
              setCoreIdea(val);
              setStoryIdeaAction(null);
              setUndoCoreIdea(null);
            }}
            storyIdeaAction={storyIdeaAction}
            undoCoreIdea={undoCoreIdea}
            onAppendStoryToIdea={() => {
              if (!storyIdeaAction) return;
              const combined = `${storyIdeaAction.previousIdea.trimEnd()}\n${storyIdeaAction.storyText}`.slice(0, 500);
              setUndoCoreIdea(storyIdeaAction.previousIdea);
              setCoreIdea(combined);
              setStoryIdeaAction(null);
            }}
            onReplaceIdeaWithStory={() => {
              if (!storyIdeaAction) return;
              setUndoCoreIdea(storyIdeaAction.previousIdea);
              setCoreIdea(storyIdeaAction.storyText);
              setStoryIdeaAction(null);
            }}
            onDismissStoryIdeaAction={() => setStoryIdeaAction(null)}
            onUndoCoreIdea={() => {
              if (undoCoreIdea === null) return;
              setCoreIdea(undoCoreIdea);
              setUndoCoreIdea(null);
            }}
            hasDraftContent={hasDraftContent}
            draftBody={draftBody}
            liveGate={liveGate}
            generatingDraft={generatingDraft}
            onRequestGenerate={requestNarrativeGeneration}
            onInsertTemplate={() => undoRedo.commit(buildThreeActTemplate(coreIdea))}
            savingVoice={savingVoice}
          />

          <EditorialDraftPanel
            draftTextareaRef={draftTextareaRef}
            draftBody={draftBody}
            onChangeDraftBody={handleDraftBodyChange}
            hasDraftContent={hasDraftContent}
            wordCount={wordCount}
            readingTimeText={readingTimeText}
            liveGate={liveGate}
            liveApproved={liveApproved}
            liveWritingViolations={liveWritingViolations}
            liveBlockingWritingViolations={liveBlockingWritingViolations}
            audit={audit}
            generatingDraft={generatingDraft}
            savingDraft={savingDraft}
            savingStory={savingStory}
            scheduling={scheduling}
            onFormatSelection={applySelectionFormat}
            canUndo={undoRedo.canUndo || hasPendingTyping}
            canRedo={undoRedo.canRedo}
            onUndo={() => {
              handleUndo();
            }}
            onRedo={() => {
              handleRedo();
            }}
            onRegenerateDraft={requestNarrativeGeneration}
            onSaveDraft={() => void handleSaveDraft()}
            onCopyDraft={() => handleCopyText(draftBody, "Rascunho")}
            onSaveToStoryBank={() => void handleSaveToStoryBank()}
            onOpenInComposer={handleOpenInComposer}
            onOpenInConcierge={handleOpenInConcierge}
            scheduleTime={scheduleTime}
            onChangeScheduleTime={setScheduleTime}
            onScheduleInCalendar={() => void handleScheduleInCalendar()}
            onGoToProfileTab={() => {
              setSettingsTargetTab("account");
              setPage("settings");
            }}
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
            onOpenProfileStudio={() => {
              setSettingsTargetTab("account");
              setPage("settings");
            }}
            onRunAudit={() => void handleRunAudit()}
            runningAudit={runningAudit}
            savingProfile={savingProfile}
            savingHashtags={savingHashtags}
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
