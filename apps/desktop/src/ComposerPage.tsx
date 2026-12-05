import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { HelpLink } from "./components/HelpLink";
import { buildAvatarCandidates } from "./lib/avatarFallback";
import {
  PERSONA_PRESETS,
  runGate,
  validateWriting,
  type ContentGateResult,
  type ContentItem,
  type KeywordProfile,
  type Profile,
  type PromptEvidence,
  type RedactionRule,
  type StoryBankItem,
} from "@ghost/domain";
import {
  THREAD_DELIMITER,
  countGraphemes,
  splitTextIntoSegments,
  type PlatformId,
} from "@ghost/publishers";
import {
  AlertTriangle,
  BookOpen,
  Compass,
  Layers,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Send,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wand2,
} from "lucide-react";
import ConfirmDialog from "./components/ConfirmDialog";
import Icon from "./components/Icon";
import { useToast } from "./components/ToastProvider";
import { Button, EmptyState, PageHeader } from "./components/ui";
import { GateSidebarPanel } from "./components/composer/GateSidebarPanel";
import {
  MediaAttachmentBar,
  computeMediaValidationError,
} from "./components/composer/MediaAttachmentBar";
import { PlatformTabs } from "./components/composer/PlatformTabs";
import { ThreadPreview } from "./components/composer/ThreadPreview";
import {
  COMPOSER_PLATFORMS,
  PLATFORM_SPECS,
  measurePlatformLength,
  type ComposerMediaItem,
  type ComposerTab,
} from "./components/composer/types";
import { useAppStore } from "./lib/appState";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";
import { getSupabaseClient } from "./lib/authService";
import {
  adaptPlatformVariant,
  createPublishTargetsForDraft,
  loadContentVariants,
  loadPostMediaForComposer,
  persistContentVariants,
  persistPostMedia,
  type ContentVariantDraft,
} from "./lib/composerService";
import { estadoGate, mensagemDeErro, ROTULOS_ROTAS } from "./lib/copy";
import { formatWeekKey } from "./lib/dates";
import { runSync, type SyncSummary } from "./lib/syncService";
import { useUndoRedo } from "./lib/useUndoRedo";
import {
  clearComposerAutosave,
  loadComposerAutosave,
  saveComposerAutosave,
  type ComposerAutosaveDraft,
} from "./stores/draftAutosave";

type RightPanelTab = "preview" | "gate" | "stories";
const RIGHT_TABS: RightPanelTab[] = ["preview", "gate", "stories"];

/**
 * Regras estruturais long-form do LinkedIn que não bloqueiam adaptações curtas
 * de microblogging (X, Threads, Bluesky, Mastodon). Regras de segurança
 * (redação, empregador, clichês, evidências) mantêm-se sempre bloqueantes.
 */
const SHORT_CHANNEL_LONGFORM_KEYS = new Set<string>([
  "three_acts",
  "min_keywords",
  "cta_specific",
  "hook_present",
]);

function extractCtaAndHashtags(body: string): { cta?: string; hashtags: string[] } {
  const hashtags = Array.from(new Set(body.match(/#[\p{L}\p{N}_]+/gu) ?? []));
  const lines = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && line !== "---");
  const lastLine = lines[lines.length - 1];
  const cta = lastLine && lastLine.includes("?") ? lastLine : undefined;
  return { cta, hashtags };
}

function parseValidFutureSchedule(raw: string): Date | null {
  if (!raw.trim()) return null;
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime()) || d.getTime() <= Date.now()) {
    return null;
  }
  return d;
}

function toDateTimeLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function shouldPreferAutosaveOverAppDraft(
  savedLocal: ComposerAutosaveDraft | null,
  draftItem: ContentItem,
): boolean {
  if (!savedLocal) return false;
  if (savedLocal.lastSavedId !== draftItem.id) return false;
  const localTime = Date.parse(savedLocal.updatedAt);
  const draftTime = Date.parse(draftItem.updatedAt);
  if (!Number.isFinite(localTime)) return false;
  if (!Number.isFinite(draftTime) || localTime > draftTime) return true;
  if (localTime === draftTime) {
    return (
      savedLocal.baseText !== (draftItem.body || "") ||
      savedLocal.topic !== (draftItem.topic || "") ||
      savedLocal.scheduleAt !== toDateTimeLocalInput(draftItem.scheduledFor)
    );
  }
  return false;
}

function isEditableInputTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function ComposerPage() {
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const store = useAppStore((s) => s.store);
  const appDraft = useAppStore((s) => s.draft);
  const handoffBundle = useAppStore((s) => s.handoffBundle);
  const setDraft = useAppStore((s) => s.setDraft);
  const setHandoffBundle = useAppStore((s) => s.setHandoffBundle);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();
  const publishInFlightRef = useRef(false);
  const saveInFlightRef = useRef(false);
  const hydratedDraftKeyRef = useRef<string | null>(null);
  const autosaveReadyRef = useRef(false);
  const dirtySincePersistRef = useRef(false);
  const typingDebounceRef = useRef<number | null>(null);
  const typingPendingRef = useRef<{
    tab: ComposerTab;
    baseValue: string;
    latestValue: string;
  } | null>(null);
  const [hasPendingTyping, setHasPendingTyping] = useState(false);
  const [restoredFromAutosave, setRestoredFromAutosave] = useState(false);

  const [activeTab, setActiveTab] = useState<ComposerTab>("base");
  const [rightTab, setRightTab] = useState<RightPanelTab>("preview");
  const [enabledPlatforms, setEnabledPlatforms] = useState<PlatformId[]>(["linkedin"]);
  const [topic, setTopic] = useState("");
  const [baseText, setBaseText] = useState("");
  const [overrides, setOverrides] = useState<Partial<Record<PlatformId, string>>>({});
  const [mediaItems, setMediaItems] = useState<ComposerMediaItem[]>([]);
  const [scheduleAt, setScheduleAt] = useState("");
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);

  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [evidence, setEvidence] = useState<PromptEvidence[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [adaptationNotice, setAdaptationNotice] = useState<{
    kind: "ai" | "offline" | "warning";
    message: string;
  } | null>(null);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);

  // Carrega dados de contexto do workspace + restaura handoffBundle ou autosave
  useEffect(() => {
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    typingPendingRef.current = null;
    setHasPendingTyping(false);
    hydratedDraftKeyRef.current = null;
    autosaveReadyRef.current = false;
    dirtySincePersistRef.current = false;
    setRestoredFromAutosave(false);
    setActiveTab("base");
    setTopic("");
    setBaseText("");
    setOverrides({});
    setMediaItems([]);
    setScheduleAt("");
    setSelectedStoryId(null);
    setEnabledPlatforms(["linkedin"]);
    setStories([]);
    setKeywordProfile(null);
    setRedactionRules([]);
    setEvidence([]);
    setProfile(null);
    setConfirmOpen(false);
    setAdaptationNotice(null);
    setLastSavedId(null);

    if (!workspace) return;
    let cancelled = false;

    const currentHandoff = useAppStore.getState().handoffBundle;
    const currentAppDraft = useAppStore.getState().draft;
    if (currentHandoff && currentHandoff.workspaceId === workspace.id) {
      hydratedDraftKeyRef.current = `${workspace.id}:${currentHandoff.itemId}`;
      setTopic(currentHandoff.topic);
      setBaseText(currentHandoff.baseText);
      setOverrides(currentHandoff.overrides);
      setEnabledPlatforms(
        currentHandoff.enabledPlatforms.length > 0 ? currentHandoff.enabledPlatforms : ["linkedin"],
      );
      setMediaItems(currentHandoff.mediaItems);
      setScheduleAt(currentHandoff.scheduleAt);
      setSelectedStoryId(currentHandoff.selectedStoryId);
      setLastSavedId(currentHandoff.itemId);
      dirtySincePersistRef.current = true;
      saveComposerAutosave(workspace.id, {
        topic: currentHandoff.topic,
        baseText: currentHandoff.baseText,
        overrides: currentHandoff.overrides,
        enabledPlatforms:
          currentHandoff.enabledPlatforms.length > 0 ? currentHandoff.enabledPlatforms : ["linkedin"],
        mediaItems: currentHandoff.mediaItems,
        scheduleAt: currentHandoff.scheduleAt,
        selectedStoryId: currentHandoff.selectedStoryId,
        lastSavedId: currentHandoff.itemId,
      });
      setHandoffBundle(null);
    } else {
      const savedLocal = loadComposerAutosave(workspace.id);
      const hasMatchingAppDraft = Boolean(
        currentAppDraft?.item && currentAppDraft.item.workspaceId === workspace.id,
      );
      const shouldRestoreAutosave =
        Boolean(savedLocal) &&
        (!hasMatchingAppDraft ||
          shouldPreferAutosaveOverAppDraft(savedLocal, currentAppDraft!.item));

      if (savedLocal && shouldRestoreAutosave) {
        if (hasMatchingAppDraft && currentAppDraft?.item) {
          hydratedDraftKeyRef.current = `${workspace.id}:${currentAppDraft.item.id}`;
        }
        setTopic(savedLocal.topic);
        setBaseText(savedLocal.baseText);
        setOverrides(savedLocal.overrides ?? {});
        setEnabledPlatforms(
          savedLocal.enabledPlatforms?.length ? savedLocal.enabledPlatforms : ["linkedin"],
        );
        setMediaItems(savedLocal.mediaItems ?? []);
        setScheduleAt(savedLocal.scheduleAt ?? "");
        setSelectedStoryId(savedLocal.selectedStoryId ?? null);
        setLastSavedId(savedLocal.lastSavedId ?? null);
        setRestoredFromAutosave(true);
        dirtySincePersistRef.current = true;
      }
    }
    autosaveReadyRef.current = true;

    void Promise.all([
      store.listStories(workspace.id),
      store.getKeywordProfile(workspace.id),
      store.listRedactionRules(workspace.id),
      store.listEvidence(workspace.id).catch(() => []),
      store.getProfile(workspace.id).catch(() => null),
    ]).then(([loadedStories, loadedKw, loadedRules, loadedEvidence, loadedProfile]) => {
      if (cancelled) return;
      setStories(loadedStories);
      setKeywordProfile(loadedKw);
      setRedactionRules(loadedRules);
      setProfile(loadedProfile);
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
  }, [workspace?.id, store]);

  // P0: Hidrata rascunho ativo de appState.draft / handoffBundle (vindo do Dashboard / Fila / Concierge / Architect)
  useEffect(() => {
    if (!workspace) return;
    if (handoffBundle && handoffBundle.workspaceId === workspace.id) {
      hydratedDraftKeyRef.current = `${workspace.id}:${handoffBundle.itemId}`;
      setTopic(handoffBundle.topic);
      setBaseText(handoffBundle.baseText);
      setOverrides(handoffBundle.overrides);
      setEnabledPlatforms(
        handoffBundle.enabledPlatforms.length > 0 ? handoffBundle.enabledPlatforms : ["linkedin"],
      );
      setMediaItems(handoffBundle.mediaItems);
      setScheduleAt(handoffBundle.scheduleAt);
      setSelectedStoryId(handoffBundle.selectedStoryId);
      setLastSavedId(handoffBundle.itemId);
      setRestoredFromAutosave(false);
      dirtySincePersistRef.current = true;
      saveComposerAutosave(workspace.id, {
        topic: handoffBundle.topic,
        baseText: handoffBundle.baseText,
        overrides: handoffBundle.overrides,
        enabledPlatforms:
          handoffBundle.enabledPlatforms.length > 0 ? handoffBundle.enabledPlatforms : ["linkedin"],
        mediaItems: handoffBundle.mediaItems,
        scheduleAt: handoffBundle.scheduleAt,
        selectedStoryId: handoffBundle.selectedStoryId,
        lastSavedId: handoffBundle.itemId,
      });
      setHandoffBundle(null);
      return;
    }

    if (!appDraft?.item) return;
    if (appDraft.item.workspaceId !== workspace.id) return;

    const key = `${workspace.id}:${appDraft.item.id}`;
    if (hydratedDraftKeyRef.current === key) return;
    hydratedDraftKeyRef.current = key;
    dirtySincePersistRef.current = false;
    setRestoredFromAutosave(false);

    const item = appDraft.item;
    setTopic(item.topic || "");
    setBaseText(item.body || "");
    setLastSavedId(item.id);
    setSelectedStoryId(item.storyBankItemId ?? null);
    setScheduleAt(toDateTimeLocalInput(item.scheduledFor));

    let cancelled = false;
    void Promise.all([
      loadContentVariants(workspace.id, item.id),
      loadPostMediaForComposer(workspace.id, item.id),
    ]).then(([loadedVariants, loadedMedia]) => {
      if (cancelled) return;
      if (loadedVariants.length > 0) {
        const nextOverrides: Partial<Record<PlatformId, string>> = {};
        const nextPlatforms: PlatformId[] = [];
        for (const v of loadedVariants) {
          nextPlatforms.push(v.platform);
          const adapted = Boolean(v.optionsJson?.adapted);
          if (adapted || v.body !== item.body) {
            nextOverrides[v.platform] = v.body;
          }
        }
        if (nextPlatforms.length > 0) {
          setEnabledPlatforms(Array.from(new Set(nextPlatforms)));
        }
        setOverrides(nextOverrides);
      }
      if (loadedMedia.length > 0) {
        setMediaItems(loadedMedia);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [workspace?.id, appDraft?.item, handoffBundle, setHandoffBundle]);

  const latestAutosaveRef = useRef<{
    workspaceId: string | undefined;
    payload: Omit<ComposerAutosaveDraft, "updatedAt">;
  }>({
    workspaceId: workspace?.id,
    payload: {
      topic,
      baseText,
      overrides,
      enabledPlatforms,
      mediaItems,
      scheduleAt,
      selectedStoryId,
      lastSavedId,
    },
  });
  latestAutosaveRef.current = {
    workspaceId: workspace?.id,
    payload: {
      topic,
      baseText,
      overrides,
      enabledPlatforms,
      mediaItems,
      scheduleAt,
      selectedStoryId,
      lastSavedId,
    },
  };

  const flushComposerAutosave = useCallback(() => {
    const cur = latestAutosaveRef.current;
    if (!cur.workspaceId || !autosaveReadyRef.current || !dirtySincePersistRef.current) return;
    saveComposerAutosave(cur.workspaceId, cur.payload);
  }, []);

  // Autosave universal com debounce de 500ms em localStorage por utilizador/workspace
  useEffect(() => {
    if (!workspace?.id || !autosaveReadyRef.current || !dirtySincePersistRef.current) return;
    const timer = window.setTimeout(() => {
      flushComposerAutosave();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    workspace?.id,
    topic,
    baseText,
    overrides,
    enabledPlatforms,
    mediaItems,
    scheduleAt,
    selectedStoryId,
    lastSavedId,
    flushComposerAutosave,
  ]);

  // Flush síncrono ao sair (unmount) e em beforeunload para nunca perder edições recentes
  useEffect(() => {
    window.addEventListener("beforeunload", flushComposerAutosave);
    return () => {
      window.removeEventListener("beforeunload", flushComposerAutosave);
      flushComposerAutosave();
    };
  }, [flushComposerAutosave]);

  const activeText = activeTab === "base" ? baseText : (overrides[activeTab] ?? baseText);
  const previewPlatform: PlatformId =
    activeTab === "base" ? (enabledPlatforms[0] ?? "linkedin") : activeTab;

  const setActiveText = useCallback(
    (nextText: string) => {
      dirtySincePersistRef.current = true;
      if (activeTab === "base") {
        setBaseText(nextText);
        return;
      }
      setOverrides((prev) => ({ ...prev, [activeTab]: nextText }));
    },
    [activeTab],
  );

  const undoRedo = useUndoRedo(activeText, setActiveText, 50, activeTab);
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
      undoRedoRef.current.recordSnapshot(pending.baseValue, pending.latestValue, pending.tab);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (typingDebounceRef.current !== null) {
        window.clearTimeout(typingDebounceRef.current);
      }
    };
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: ComposerTab) => {
      flushTypingSnapshot();
      setActiveTab(nextTab);
    },
    [flushTypingSnapshot],
  );

  const handleEditorChange = (nextValue: string) => {
    const prevPending = typingPendingRef.current;
    if (!prevPending || prevPending.tab !== activeTab) {
      if (prevPending) flushTypingSnapshot();
      typingPendingRef.current = {
        tab: activeTab,
        baseValue: activeText,
        latestValue: nextValue,
      };
    } else {
      prevPending.latestValue = nextValue;
    }
    setHasPendingTyping(true);
    setActiveText(nextValue);

    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
    }
    typingDebounceRef.current = window.setTimeout(() => {
      flushTypingSnapshot();
    }, 450);
  };

  const handleUndo = useCallback(() => {
    flushTypingSnapshot();
    return undoRedoRef.current.undo();
  }, [flushTypingSnapshot]);

  const handleRedo = useCallback(() => {
    flushTypingSnapshot();
    return undoRedoRef.current.redo();
  }, [flushTypingSnapshot]);

  const bgAiTasks = useBackgroundTasksStore((s) => s.aiTasks);

  const handleRequestResetNewDraft = () => {
    const hasUnsavedState = Boolean(
      baseText.trim() ||
        topic.trim() ||
        Object.values(overrides).some((v) => Boolean(v?.trim())) ||
        mediaItems.length > 0 ||
        scheduleAt.trim() ||
        lastSavedId !== null,
    );
    if (hasUnsavedState) {
      setConfirmResetOpen(true);
      return;
    }
    handleResetNewDraft();
  };

  const handleResetNewDraft = () => {
    setConfirmResetOpen(false);
    if (typingDebounceRef.current !== null) {
      window.clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    typingPendingRef.current = null;
    setHasPendingTyping(false);
    dirtySincePersistRef.current = false;
    hydratedDraftKeyRef.current = null;
    useAppStore.setState({ draft: null, handoffBundle: null });
    if (workspace?.id) {
      clearComposerAutosave(workspace.id);
      useBackgroundTasksStore.getState().dismissCompletedUploadsForWorkspace(workspace.id);
    }
    setRestoredFromAutosave(false);
    setActiveTab("base");
    setTopic("");
    setBaseText("");
    setOverrides({});
    setMediaItems([]);
    setScheduleAt("");
    setSelectedStoryId(null);
    setAdaptationNotice(null);
    setLastSavedId(null);
    undoRedo.resetAll();
    toast.info("Novo rascunho iniciado.");
  };

  const handleMediaItemsChange = useCallback((nextMedia: ComposerMediaItem[]) => {
    dirtySincePersistRef.current = true;
    setMediaItems(nextMedia);
  }, []);

  const togglePlatform = (platform: PlatformId) => {
    dirtySincePersistRef.current = true;
    setEnabledPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  };

  const handleAutoSplit = () => {
    if (!activeText.trim()) return;
    flushTypingSnapshot();
    const targetPlatform: PlatformId =
      activeTab === "base"
        ? (enabledPlatforms.find((p) => PLATFORM_SPECS[p].supportsThreads) ?? "x")
        : activeTab;
    const segments = splitTextIntoSegments(
      activeText,
      PLATFORM_SPECS[targetPlatform].supportsThreads ? targetPlatform : 280,
    );
    if (segments.length <= 1) {
      toast.info("O texto já cabe num único segmento.");
      return;
    }
    undoRedo.commit(segments.join(THREAD_DELIMITER));
    toast.success(`Texto dividido em ${segments.length} segmentos para ${PLATFORM_SPECS[targetPlatform].label}.`);
  };

  const handlePrepareAdaptation = async () => {
    if (!workspace || !baseText.trim()) {
      toast.info("Escreve primeiro o rascunho base para preparar adaptações.");
      return;
    }

    const targets: PlatformId[] = activeTab === "base" ? enabledPlatforms : [activeTab];
    if (targets.length === 0) {
      toast.info("Seleciona pelo menos um canal de destino.");
      return;
    }

    const targetWorkspaceId = workspace.id;
    const taskId = `composer_adapt-${Date.now()}`;
    setAdapting(true);
    setAdaptationNotice(null);
    try {
      const results = await useBackgroundTasksStore.getState().runAiTask({
        id: taskId,
        workspaceId: targetWorkspaceId,
        kind: "composer_adapt",
        targetPage: "composer",
        label: `A adaptar para ${targets.length} canal(is)`,
        runner: () =>
          Promise.all(
            targets.map(async (platform) => {
              const spec = PLATFORM_SPECS[platform];
              const res = await adaptPlatformVariant({
                workspaceId: targetWorkspaceId,
                accessToken: user?.accessToken,
                sourceBody: baseText,
                targetPlatform: platform,
                maxChars: spec.maxChars,
                threadMode: spec.supportsThreads ? "thread" : "single",
              });
              return { platform, res };
            }),
          ),
      });

      if (useAppStore.getState().workspace?.id !== targetWorkspaceId) return;
      useBackgroundTasksStore.getState().markAiTaskConsumed(taskId);

      flushTypingSnapshot();
      dirtySincePersistRef.current = true;
      if (activeTab !== "base") {
        const adaptedText = results.find((r) => r.platform === activeTab)?.res.text;
        if (adaptedText !== undefined) {
          undoRedo.commit(adaptedText, overrides[activeTab] ?? baseText);
        }
      }
      for (const { platform, res } of results) {
        if (platform !== activeTab) {
          undoRedo.recordSnapshot(overrides[platform] ?? baseText, res.text, platform);
        }
      }
      setOverrides((prev) => {
        const next = { ...prev };
        for (const { platform, res } of results) {
          next[platform] = res.text;
        }
        return next;
      });

      const warningResult = results.find(
        (r) =>
          r.res.source === "fallback" &&
          (r.res.errorCode === "unsupported_evidence" || r.res.errorCode === "quota") &&
          Boolean(r.res.warning),
      );

      if (warningResult && warningResult.res.source === "fallback" && warningResult.res.warning) {
        toast.warning(warningResult.res.warning);
        setAdaptationNotice({ kind: "warning", message: warningResult.res.warning });
        return;
      }

      const allAi = results.every((r) => r.res.source === "ai");
      const scopeLabel =
        activeTab === "base"
          ? `${targets.length} canal(is)`
          : PLATFORM_SPECS[targets[0]!].label;
      const message = allAi
        ? `Adaptado via IA para ${scopeLabel}.`
        : `Adaptado localmente (offline) para ${scopeLabel}.`;

      if (allAi) {
        toast.success(message);
        setAdaptationNotice({ kind: "ai", message });
      } else {
        toast.info(message);
        setAdaptationNotice({ kind: "offline", message });
      }
    } catch (e) {
      useBackgroundTasksStore.getState().markAiTaskConsumed(taskId);
      const message = mensagemDeErro(e, "Não foi possível preparar a adaptação.");
      toast.error(message);
      setAdaptationNotice({ kind: "warning", message });
    } finally {
      setAdapting(false);
    }
  };

  useEffect(() => {
    if (!workspace?.id) return;
    const tasks = Object.values(bgAiTasks).filter(
      (t) =>
        t.workspaceId === workspace.id &&
        t.targetPage === "composer" &&
        t.kind === "composer_adapt" &&
        !t.consumed,
    );
    if (tasks.some((t) => t.status === "running")) {
      setAdapting(true);
    }
    for (const task of tasks) {
      if (task.status === "done" && Array.isArray(task.result)) {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        const results = task.result as Array<{
          platform: PlatformId;
          res: Awaited<ReturnType<typeof adaptPlatformVariant>>;
        }>;
        setOverrides((prev) => {
          const next = { ...prev };
          for (const { platform, res } of results) {
            next[platform] = res.text;
          }
          return next;
        });
        setAdapting(false);
        toast.success("Adaptação multi-canal concluída em segundo plano.");
      } else if (task.status === "error") {
        useBackgroundTasksStore.getState().markAiTaskConsumed(task.id);
        setAdapting(false);
        toast.error(mensagemDeErro(task.error, "Não foi possível preparar a adaptação."));
      }
    }
  }, [bgAiTasks, workspace?.id, toast]);

  const handleInsertStory = (story: StoryBankItem) => {
    flushTypingSnapshot();
    const parts = [story.context.trim(), story.fact.trim()];
    if (story.number?.trim()) {
      parts.push(`Resultado registado: ${story.number.trim()}`);
    }
    const block = parts.join("\n\n");
    const next = activeText.trim() ? `${activeText.trim()}\n\n${block}` : block;
    undoRedo.commit(next);
    dirtySincePersistRef.current = true;
    setSelectedStoryId(story.id);
    if (!topic.trim()) {
      setTopic(story.title);
    }
    toast.success(`História "${story.title}" inserida no rascunho.`);
  };

  const buildCandidateItem = useCallback(
    (bodyText: string, itemId: string): ContentItem => {
      const now = new Date().toISOString();
      const { cta, hashtags } = extractCtaAndHashtags(bodyText);
      const wsId = workspace?.id ?? "00000000-0000-4000-8000-000000000000";
      const parsedSchedule = parseValidFutureSchedule(scheduleAt);
      return {
        id: itemId,
        workspaceId: wsId,
        type: "post",
        status: "draft",
        topic: topic.trim() || "Publicação multi-canal",
        body: bodyText,
        hashtags,
        cta,
        keywordsUsed: keywordProfile?.priorityKeywords ?? [],
        storyBankItemId: selectedStoryId,
        source: "user_written",
        aiRunId: null,
        lastGateResultId: null,
        scheduledFor: parsedSchedule ? parsedSchedule.toISOString() : null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
    },
    [workspace?.id, topic, keywordProfile, selectedStoryId, scheduleAt],
  );

  const evaluateTextWithGate = useCallback(
    (
      bodyText: string,
      itemId = lastSavedId ?? "00000000-0000-4000-8000-000000000001",
      targetPlatform?: PlatformId,
    ) => {
      const item = buildCandidateItem(bodyText, itemId);
      const writingViolations = validateWriting(bodyText, "post");
      const blockingWritingCount = writingViolations.filter((v) => v.blocking).length;
      const rawGate: ContentGateResult = runGate({
        content: item,
        keywordProfile: { priorityKeywords: keywordProfile?.priorityKeywords ?? [] },
        redactionRules,
        language: workspace?.voice.language ?? "pt-PT",
        evidence,
      });

      const isShortMicroblog = Boolean(targetPlatform && targetPlatform !== "linkedin");
      const gate: ContentGateResult = isShortMicroblog
        ? (() => {
          const checks = rawGate.checks.map((chk) =>
            SHORT_CHANNEL_LONGFORM_KEYS.has(chk.key) && bodyText.trim().length > 0
              ? { ...chk, passed: true, blocking: false, message: "Dispensado para formato curto." }
              : chk,
          );
          const failed = checks.filter((c) => !c.passed && c.blocking !== false);
          return {
            ...rawGate,
            checks,
            failedReasons: failed.map((c) => c.message),
            status: failed.length === 0 ? "approved" : "failed",
          };
        })()
        : rawGate;

      const blocked = !bodyText.trim() || gate.status !== "approved" || blockingWritingCount > 0;
      return { item, gate, writingViolations, blockingWritingCount, blocked };
    },
    [buildCandidateItem, lastSavedId, keywordProfile, redactionRules, workspace?.voice.language, evidence],
  );

  const baseValidation = useMemo(
    () => evaluateTextWithGate(baseText),
    [evaluateTextWithGate, baseText],
  );

  const platformValidations = useMemo(() => {
    const map = {} as Record<PlatformId, ReturnType<typeof evaluateTextWithGate>>;
    for (const platform of COMPOSER_PLATFORMS) {
      map[platform] = evaluateTextWithGate(overrides[platform] ?? baseText, undefined, platform);
    }
    return map;
  }, [evaluateTextWithGate, overrides, baseText]);

  const activeValidation = activeTab === "base" ? baseValidation : platformValidations[activeTab];
  const writingViolations = activeValidation.writingViolations;
  const gateResult = activeValidation.gate;

  const mediaError = useMemo(
    () => computeMediaValidationError(mediaItems, enabledPlatforms),
    [mediaItems, enabledPlatforms],
  );

  const pendingMediaReason = useMemo(() => {
    if (mediaItems.some((m) => m.uploadStatus === "probing" || m.uploadStatus === "uploading")) {
      return "Aguarda a conclusão do upload de media.";
    }
    if (mediaItems.some((m) => m.uploadStatus === "paused")) {
      return "Retoma ou cancela o upload de media pausado antes de publicar.";
    }
    if (mediaItems.some((m) => m.uploadStatus === "error")) {
      return "Resolve o erro no upload de media antes de publicar.";
    }
    return null;
  }, [mediaItems]);

  const platformMetrics = useMemo(() => {
    return enabledPlatforms.map((platform) => {
      const text = overrides[platform] ?? baseText;
      return {
        platform,
        ...measurePlatformLength(platform, text),
      };
    });
  }, [enabledPlatforms, overrides, baseText]);

  const anyPlatformOverLimit = platformMetrics.some((m) => m.overLimit);
  const activeMetrics = measurePlatformLength(previewPlatform, activeText);

  const blockedEnabledPlatforms = useMemo(
    () => enabledPlatforms.filter((platform) => platformValidations[platform].blocked),
    [enabledPlatforms, platformValidations],
  );

  const scheduleError = useMemo(() => {
    if (!scheduleAt.trim()) return null;
    const d = new Date(scheduleAt);
    if (!Number.isFinite(d.getTime())) {
      return "Data e hora de agendamento inválidas.";
    }
    if (d.getTime() <= Date.now()) {
      return "A data de agendamento tem de ser no futuro.";
    }
    return null;
  }, [scheduleAt]);

  const hasText = baseText.trim().length > 0;
  const hasGateBlock = hasText && (baseValidation.blocked || blockedEnabledPlatforms.length > 0);
  const isPublishBlocked =
    !workspace ||
    !hasText ||
    enabledPlatforms.length === 0 ||
    hasGateBlock ||
    anyPlatformOverLimit ||
    mediaError !== null ||
    pendingMediaReason !== null ||
    scheduleError !== null;

  const blockReason = useMemo(() => {
    if (!hasText) return "Escreve o rascunho base antes de agendar ou enviar.";
    if (enabledPlatforms.length === 0) return "Seleciona pelo menos um canal de destino.";
    if (scheduleError) return scheduleError;
    if (anyPlatformOverLimit) {
      const over = platformMetrics.find((m) => m.overLimit);
      return over
        ? `Limite de caracteres excedido em ${PLATFORM_SPECS[over.platform].label}.`
        : "Limite de caracteres excedido.";
    }
    if (mediaError) return mediaError;
    if (pendingMediaReason) return pendingMediaReason;
    if (baseValidation.blockingWritingCount > 0) {
      return `Rascunho base com ${baseValidation.blockingWritingCount} violação(ões) bloqueante(s) de escrita.`;
    }
    if (baseValidation.gate.status !== "approved") {
      return "O Content Gate do rascunho base tem critérios por cumprir.";
    }
    if (blockedEnabledPlatforms.length > 0) {
      const labels = blockedEnabledPlatforms.map((p) => PLATFORM_SPECS[p].label).join(", ");
      return `Gate bloqueado em: ${labels}.`;
    }
    return null;
  }, [
    hasText,
    enabledPlatforms.length,
    scheduleError,
    anyPlatformOverLimit,
    platformMetrics,
    mediaError,
    pendingMediaReason,
    baseValidation.blockingWritingCount,
    baseValidation.gate.status,
    blockedEnabledPlatforms,
  ]);

  const buildPersistedDraft = () => {
    if (!workspace) throw new Error("Workspace não carregado.");
    const itemId = lastSavedId ?? crypto.randomUUID();
    const evaluated = evaluateTextWithGate(baseText || activeText, itemId);
    return { item: evaluated.item, gateResult: evaluated.gate, correctionIterations: 0 };
  };

  const buildVariantsPayload = (): ContentVariantDraft[] => {
    const platformsToPersist = Array.from(
      new Set<PlatformId>([
        ...enabledPlatforms,
        ...(Object.keys(overrides) as PlatformId[]).filter((p) => overrides[p] !== undefined),
      ]),
    );
    const fallbackBody = baseText || activeText;
    return platformsToPersist.map((platform) => ({
      platform,
      body: overrides[platform] ?? fallbackBody,
      optionsJson: {
        adapted: overrides[platform] !== undefined,
        threadMode: PLATFORM_SPECS[platform].supportsThreads ? "thread" : "single",
      },
    }));
  };

  const flushCloudOutboxIfNeeded = async (): Promise<SyncSummary | null> => {
    if (!user || user.demo) return null;
    let hasClient = false;
    try {
      hasClient = Boolean(getSupabaseClient());
    } catch {
      hasClient = false;
    }
    if (!hasClient) return null;
    const summary = await runSync(store, user);
    useAppStore.getState().setLastSync({
      sent: summary.sent,
      failed: summary.failed,
      error: summary.error,
    });
    return summary;
  };

  const handleOpenInModule = (destination: "concierge" | "architect") => {
    if (!workspace) return;
    flushTypingSnapshot();
    const text = (baseText || activeText).trim();
    if (!text) return;
    const itemId = lastSavedId ?? crypto.randomUUID();
    const evaluated = evaluateTextWithGate(text, itemId);
    setDraft({
      item: { ...evaluated.item, status: "draft" },
      gate: evaluated.gate,
    });
    setHandoffBundle({
      workspaceId: workspace.id,
      itemId,
      topic: topic.trim() || evaluated.item.topic,
      baseText: baseText || activeText,
      overrides,
      enabledPlatforms,
      mediaItems,
      scheduleAt,
      selectedStoryId,
    });
    toast.success(
      destination === "concierge"
        ? `Rascunho enviado para o ${ROTULOS_ROTAS.concierge}.`
        : `Rascunho aberto no ${ROTULOS_ROTAS.architect}.`,
    );
    setPage(destination);
  };

  const handleSaveDraft = async () => {
    if (!workspace || !activeText.trim() || saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    flushTypingSnapshot();
    setSaving(true);
    try {
      const saved = await store.saveDraft(buildPersistedDraft());
      hydratedDraftKeyRef.current = `${workspace.id}:${saved.item.id}`;
      setLastSavedId(saved.item.id);
      const syncSummary = await flushCloudOutboxIfNeeded();
      const gateResultId = saved.gate.status === "approved" ? saved.gate.id : null;
      const variantRes = await persistContentVariants(
        workspace.id,
        saved.item.id,
        buildVariantsPayload(),
        gateResultId,
      );
      await persistPostMedia(workspace.id, saved.item.id, mediaItems);
      setDraft(saved);
      dirtySincePersistRef.current = false;
      clearComposerAutosave(workspace.id);
      useBackgroundTasksStore.getState().dismissCompletedUploadsForWorkspace(workspace.id);
      setRestoredFromAutosave(false);
      if (syncSummary && syncSummary.failed > 0) {
        toast.warning(
          syncSummary.error
            ? `Rascunho guardado localmente, mas a sincronização cloud falhou: ${syncSummary.error}`
            : `Rascunho guardado localmente, mas ${syncSummary.failed} alteração(ões) falharam ao sincronizar na cloud.`,
        );
      } else {
        toast.success(
          variantRes.count > 0
            ? `Rascunho guardado (${variantRes.count} variante(s) · ${variantRes.persisted === "cloud" ? "cloud" : "local"}).`
            : "Rascunho guardado.",
        );
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar o rascunho."));
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const latestKeyActionsRef = useRef({
    saving,
    confirmOpen,
    activeText,
    isPublishBlocked,
    hasPendingTyping,
    handleSaveDraft,
    setConfirmOpen,
    handleUndo,
    handleRedo,
    undoRedo,
  });
  latestKeyActionsRef.current = {
    saving,
    confirmOpen,
    activeText,
    isPublishBlocked,
    hasPendingTyping,
    handleSaveDraft,
    setConfirmOpen,
    handleUndo,
    handleRedo,
    undoRedo,
  };

  // Atalhos de teclado: Ctrl/Cmd+S (guardar), Ctrl/Cmd+Enter (confirmar publicação), Ctrl/Cmd+Z / Shift+Z (só em #composer-body)
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      const cur = latestKeyActionsRef.current;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const isComposerBody =
        target?.id === "composer-body" || activeEl?.id === "composer-body";

      if (key === "s") {
        e.preventDefault();
        if (!cur.saving && cur.activeText.trim()) {
          void cur.handleSaveDraft();
        }
      } else if (key === "enter") {
        if (
          !cur.confirmOpen &&
          !cur.saving &&
          !cur.isPublishBlocked &&
          (isComposerBody || !isEditableInputTarget(target))
        ) {
          e.preventDefault();
          cur.setConfirmOpen(true);
        }
      } else if (key === "z" && !e.shiftKey) {
        if (isComposerBody && (cur.undoRedo.canUndo || cur.hasPendingTyping)) {
          e.preventDefault();
          cur.handleUndo();
        }
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        if (isComposerBody && cur.undoRedo.canRedo) {
          e.preventDefault();
          cur.handleRedo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleConfirmPublish = async () => {
    if (!workspace || publishInFlightRef.current) return;
    publishInFlightRef.current = true;
    try {
      let targetScheduleDate: Date | null = null;
      if (scheduleAt.trim()) {
        const parsed = new Date(scheduleAt);
        if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) {
          setConfirmOpen(false);
          toast.error("A data de agendamento é inválida ou já passou. Escolhe uma data futura.");
          return;
        }
        targetScheduleDate = parsed;
      }

      const baseCheck = evaluateTextWithGate(baseText);
      const variantChecks = enabledPlatforms.map((platform) => ({
        platform,
        ...evaluateTextWithGate(overrides[platform] ?? baseText, undefined, platform),
      }));
      const blockedVariantLabels = variantChecks
        .filter((v) => v.blocked)
        .map((v) => PLATFORM_SPECS[v.platform].label);

      if (
        isPublishBlocked ||
        !baseText.trim() ||
        enabledPlatforms.length === 0 ||
        baseCheck.blocked ||
        blockedVariantLabels.length > 0 ||
        anyPlatformOverLimit ||
        mediaError !== null ||
        pendingMediaReason !== null
      ) {
        setConfirmOpen(false);
        toast.error(
          blockedVariantLabels.length > 0
            ? `Publicação bloqueada pelo Gate em: ${blockedVariantLabels.join(", ")}.`
            : "Publicação bloqueada pelo Content Gate ou regras de escrita.",
        );
        return;
      }

      setConfirmOpen(false);
      setSaving(true);
      const saved = await store.saveDraft(buildPersistedDraft());
      hydratedDraftKeyRef.current = `${workspace.id}:${saved.item.id}`;
      setLastSavedId(saved.item.id);
      let finalItem = await store.updateContentStatus(saved.item.id, "approved");

      const calendarEntryId = targetScheduleDate ? crypto.randomUUID() : null;
      const scheduledIso = targetScheduleDate ? targetScheduleDate.toISOString() : null;

      const syncSummary = await flushCloudOutboxIfNeeded();

      const gateResultId = saved.gate.status === "approved" ? saved.gate.id : null;
      const variantRes = await persistContentVariants(
        workspace.id,
        saved.item.id,
        buildVariantsPayload(),
        gateResultId,
      );
      await persistPostMedia(workspace.id, saved.item.id, mediaItems);

      const targetsRes = await createPublishTargetsForDraft(workspace.id, {
        contentItemId: saved.item.id,
        platforms: enabledPlatforms,
        gatePassed:
          !baseCheck.blocked &&
          blockedVariantLabels.length === 0 &&
          saved.gate.status === "approved",
        calendarEntryId,
        scheduledFor: scheduledIso,
        variantIds: variantRes.variantIds,
      });

      // Evita criar entradas órfãs no Calendário quando nenhuma conta OAuth está ligada em cloud
      if (targetsRes.mode === "cloud" && targetsRes.created === 0 && targetsRes.missingPlatforms.length > 0) {
        const missingLabels = targetsRes.missingPlatforms
          .map((p) => PLATFORM_SPECS[p].label)
          .join(", ");
        setDraft({ item: finalItem, gate: saved.gate });
        dirtySincePersistRef.current = false;
        clearComposerAutosave(workspace.id);
        setRestoredFromAutosave(false);
        toast.warning(
          `Nenhuma conta ligada para ${missingLabels}. O rascunho foi guardado — liga uma conta nas Definições antes de agendar.`,
        );
        return;
      }

      if (targetScheduleDate && calendarEntryId && scheduledIso) {
        finalItem = await store.updateContentStatus(saved.item.id, "scheduled");
        await store.upsertCalendarEntry({
          id: calendarEntryId,
          workspaceId: workspace.id,
          scheduledFor: scheduledIso,
          weekKey: formatWeekKey(targetScheduleDate),
          topic: saved.item.topic,
          status: "scheduled",
          contentItemId: saved.item.id,
          publishedAt: null,
          publishError: null,
        });
      }

      if (selectedStoryId) {
        await store.registerStoryUse(selectedStoryId);
      }

      setDraft({ item: finalItem, gate: saved.gate });
      dirtySincePersistRef.current = false;
      clearComposerAutosave(workspace.id);
      useBackgroundTasksStore.getState().dismissCompletedUploadsForWorkspace(workspace.id);
      setRestoredFromAutosave(false);
      const channelNames = enabledPlatforms.map((p) => PLATFORM_SPECS[p].label).join(", ");
      const baseMsg = targetScheduleDate
        ? `Agendado com confirmação para ${channelNames} (${targetsRes.created} alvo(s) criado(s)).`
        : `Aprovado e enviado para a Fila de Entregas (${channelNames} · ${targetsRes.created} alvo(s) criado(s)).`;

      if (syncSummary && syncSummary.failed > 0) {
        toast.warning(
          syncSummary.error
            ? `${baseMsg} A sincronização cloud falhou: ${syncSummary.error}`
            : `${baseMsg} ${syncSummary.failed} alteração(ões) pendentes na cloud.`,
        );
      } else if (targetsRes.missingPlatforms.length > 0) {
        const missingLabels = targetsRes.missingPlatforms
          .map((p) => PLATFORM_SPECS[p].label)
          .join(", ");
        toast.warning(`${baseMsg} Sem conta ligada em: ${missingLabels}.`);
      } else {
        toast.success(baseMsg);
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível confirmar a publicação."));
    } finally {
      publishInFlightRef.current = false;
      setSaving(false);
    }
  };

  if (!workspace) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Compositor Multi-Canal"
          subtitle="Seleciona ou cria um workspace para redigir publicações multi-canal."
        />
        <EmptyState message="Nenhum workspace ativo." />
      </div>
    );
  }

  const authorName =
    (!user?.demo && user?.name?.trim()) ||
    profile?.fullName?.trim() ||
    workspace.name;
  const authorAvatarUrl =
    buildAvatarCandidates(profile?.photoUrl, !user?.demo ? user?.avatarUrl : undefined)[0] ?? null;
  const personaLabel = PERSONA_PRESETS[workspace.persona]?.label ?? workspace.persona;
  const authorSubtitle =
    profile?.headline?.trim() ||
    workspace.profile?.niche?.trim() ||
    personaLabel;
  const selectedChannelNames = enabledPlatforms.map((p) => PLATFORM_SPECS[p].label).join(", ");
  const hasScheduleInput = scheduleAt.trim().length > 0;

  const platformGateBlockedMap: Partial<Record<PlatformId, boolean>> = {};
  for (const platform of COMPOSER_PLATFORMS) {
    const text = overrides[platform] ?? baseText;
    const isTarget = enabledPlatforms.includes(platform);
    const hasOverride = overrides[platform] !== undefined;
    platformGateBlockedMap[platform] =
      text.trim().length > 0 && (isTarget || hasOverride) && platformValidations[platform].blocked;
  }

  const handleRightTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: RightPanelTab) => {
    const idx = RIGHT_TABS.indexOf(current);
    if (idx === -1) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % RIGHT_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + RIGHT_TABS.length) % RIGHT_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = RIGHT_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = RIGHT_TABS[nextIdx]!;
      setRightTab(target);
      document.getElementById(`composer-right-tab-${target}`)?.focus();
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-4">
      <PageHeader
        title="Compositor Multi-Canal"
        subtitle="Redige o rascunho base, adapta por plataforma e valida o Content Gate antes da confirmação."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <HelpLink moduleId="composer" />
            {(hasText || topic.trim().length > 0 || lastSavedId) && (
              <>
                {hasText && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenInModule("concierge")}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-medium text-on-surface transition-colors hover:border-primary hover:bg-surface-container-low cursor-pointer"
                    >
                      <Icon icon={Sparkles} size={14} className="text-primary" />
                      <span>Refinar no Concierge</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenInModule("architect")}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-medium text-on-surface transition-colors hover:border-primary hover:bg-surface-container-low cursor-pointer"
                    >
                      <Icon icon={Compass} size={14} />
                      <span>Abrir no {ROTULOS_ROTAS.architect}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleRequestResetNewDraft}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low cursor-pointer"
                >
                  <Icon icon={Plus} size={14} />
                  <span>Novo rascunho</span>
                </button>
              </>
            )}
          </div>
        }
      />

      {restoredFromAutosave && (
        <div
          role="status"
          data-testid="composer-autosave-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2 text-xs text-on-surface"
        >
          <span>Rascunho não guardado recuperado automaticamente.</span>
          <button
            type="button"
            onClick={handleResetNewDraft}
            className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1 font-medium text-on-surface hover:bg-surface-container-low"
          >
            Descartar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <section
          aria-label="Área de edição"
          className="space-y-4 rounded-xl border border-outline-variant bg-surface-container p-5"
        >
          <PlatformTabs
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            enabledPlatforms={enabledPlatforms}
            onTogglePlatform={togglePlatform}
            baseText={baseText}
            overrides={overrides}
            baseGateBlocked={hasText && baseValidation.blocked}
            platformGateBlocked={platformGateBlockedMap}
          />

          <div
            id="composer-editor-tabpanel"
            role="tabpanel"
            aria-labelledby={`composer-tab-${activeTab}`}
            className="space-y-3"
          >
            <div>
              <label htmlFor="composer-topic" className="sr-only">
                Assunto do rascunho
              </label>
              <input
                id="composer-topic"
                type="text"
                value={topic}
                onChange={(e) => {
                  dirtySincePersistRef.current = true;
                  setTopic(e.target.value);
                }}
                placeholder="Assunto ou tese principal do rascunho"
                aria-label="Assunto do rascunho"
                className="min-h-[36px] w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface transition-colors focus:border-primary"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-outline-variant/70 bg-surface-container-low px-2.5 py-2">
              <Button
                variant="outline"
                size="sm"
                className="min-h-[36px]"
                onClick={handleAutoSplit}
                disabled={!activeText.trim()}
                aria-describedby={!activeText.trim() ? "composer-block-reason" : undefined}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Icon icon={Scissors} size={13} />
                  <span>Auto-dividir em thread</span>
                </span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[36px]"
                onClick={() => void handlePrepareAdaptation()}
                disabled={adapting || !baseText.trim()}
                aria-describedby={!baseText.trim() ? "composer-block-reason" : undefined}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Icon icon={Wand2} size={13} />
                  <span>{adapting ? "A adaptar..." : "Preparar adaptação"}</span>
                </span>
              </Button>
              {activeTab !== "base" && overrides[activeTab] !== undefined && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[36px]"
                  onClick={() => {
                    flushTypingSnapshot();
                    const prevTabText = overrides[activeTab] ?? "";
                    undoRedo.recordSnapshot(prevTabText, baseText);
                    dirtySincePersistRef.current = true;
                    setOverrides((prev) => {
                      const next = { ...prev };
                      delete next[activeTab];
                      return next;
                    });
                  }}
                >
                  <span className="inline-flex items-center gap-1">
                    <Icon icon={RotateCcw} size={13} />
                    <span>Repor texto Base</span>
                  </span>
                </Button>
              )}
              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[36px]"
                  onClick={() => handleUndo()}
                  disabled={!undoRedo.canUndo && !hasPendingTyping}
                  aria-label="Desfazer alteração no rascunho"
                >
                  <Icon icon={Undo2} size={13} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[36px]"
                  onClick={() => handleRedo()}
                  disabled={!undoRedo.canRedo}
                  aria-label="Refazer alteração no rascunho"
                >
                  <Icon icon={Redo2} size={13} />
                </Button>
              </div>
            </div>

            {adaptationNotice && (
              <div
                data-testid="composer-adaptation-notice"
                role="status"
                aria-live="polite"
                className={`rounded-lg border px-3 py-2 text-xs ${adaptationNotice.kind === "warning"
                    ? "border-error/30 bg-error/5 text-error"
                    : adaptationNotice.kind === "ai"
                      ? "border-success/30 bg-success/5 text-success"
                      : "border-outline-variant bg-surface text-on-surface-variant"
                  }`}
              >
                {adaptationNotice.message}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-on-surface-variant">
                <label htmlFor="composer-body" className="font-medium text-on-surface">
                  {activeTab === "base"
                    ? "Rascunho base"
                    : `Adaptação para ${PLATFORM_SPECS[activeTab].label}`}
                </label>
                <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                  {activeTab === "base"
                    ? `${countGraphemes(activeText)} caracteres`
                    : `${activeMetrics.current} / ${activeMetrics.max} (${activeMetrics.segmentsCount} seg.)`}
                </span>
              </div>

              <textarea
                id="composer-body"
                rows={12}
                value={activeText}
                onChange={(e) => handleEditorChange(e.target.value)}
                placeholder="Escreve a narrativa em três atos: abertura direta, caso concreto e pergunta específica no fecho. Usa --- numa linha isolada para criar segmentos."
                aria-label="Conteúdo da publicação"
                aria-description={
                  activeTab === "base"
                    ? "Rascunho base"
                    : `Adaptação para ${PLATFORM_SPECS[activeTab].label}`
                }
                className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-3 text-sm leading-relaxed text-on-surface transition-colors focus:border-primary"
              />
            </div>

            <MediaAttachmentBar
              items={mediaItems}
              onChange={handleMediaItemsChange}
              validationError={mediaError}
              workspaceId={workspace.id}
              draftKey={lastSavedId ?? appDraft?.item?.id ?? "new"}
              accessToken={user?.accessToken}
            />
          </div>
        </section>

        <aside
          aria-label="Preview, Gate e Histórias"
          className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container"
        >
          <div
            role="tablist"
            aria-label="Painéis de contexto"
            className="grid grid-cols-3 border-b border-outline-variant bg-surface-container-low"
          >
            {(
              [
                { key: "preview", label: "Preview Real", icon: Layers },
                { key: "gate", label: "Content Gate & Voz", icon: ShieldCheck },
                { key: "stories", label: "Histórias", icon: BookOpen },
              ] as const
            ).map((tab) => {
              const selected = rightTab === tab.key;
              return (
                <button
                  id={`composer-right-tab-${tab.key}`}
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="composer-right-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setRightTab(tab.key)}
                  onKeyDown={(e) => handleRightTabKeyDown(e, tab.key)}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${selected
                      ? "border-primary bg-surface-container text-primary"
                      : "border-transparent text-on-surface-variant hover:text-on-surface"
                    }`}
                >
                  <Icon icon={tab.icon} size={14} />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div
            id="composer-right-tabpanel"
            role="tabpanel"
            aria-labelledby={`composer-right-tab-${rightTab}`}
            className="space-y-4 p-4"
          >
            {rightTab === "preview" && (
              <>
                <ThreadPreview
                  platform={previewPlatform}
                  text={overrides[previewPlatform] ?? activeText}
                  authorName={authorName}
                  authorSubtitle={authorSubtitle}
                  authorAvatarUrl={authorAvatarUrl}
                  media={mediaItems}
                />

                {hasGateBlock && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-error/30 bg-error/5 px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2 text-error">
                      <Icon icon={AlertTriangle} size={14} className="shrink-0" />
                      <span className="font-medium">Existem critérios do Gate por cumprir.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRightTab("gate")}
                      className="min-h-[36px] shrink-0 rounded-lg border border-error/30 bg-surface-container px-2.5 py-1 font-sans text-xs font-semibold text-error hover:bg-error/10"
                    >
                      Rever e corrigir
                    </button>
                  </div>
                )}
              </>
            )}

            {rightTab === "gate" && (
              <GateSidebarPanel
                gate={gateResult}
                writingViolations={writingViolations}
                voice={workspace.voice}
                text={activeText}
              />
            )}

            {rightTab === "stories" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-on-surface-variant">
                  <span>Banco de Histórias</span>
                  <span className="font-mono tabular-nums text-on-surface-variant">
                    {stories.length} disponível(eis)
                  </span>
                </div>

                {stories.length === 0 ? (
                  <div className="space-y-3">
                    <EmptyState message="Sem histórias registadas no Banco de Histórias." />
                    <button
                      type="button"
                      onClick={() => setPage("stories")}
                      className="min-h-[36px] w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-container-high"
                    >
                      Abrir Banco de Histórias
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface">
                    {stories.map((story) => (
                      <li key={story.id} className="space-y-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-semibold text-on-surface">{story.title}</p>
                              {story.sensitive && (
                                <span
                                  title="História marcada como sensível / NDA — revê confidencialidade antes de publicar"
                                  className="inline-flex items-center rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono text-xs font-semibold text-on-surface"
                                >
                                  NDA
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-xs text-on-surface-variant">
                              {story.categories.join(", ")}
                              {story.number ? ` · ${story.number}` : ""}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-h-[36px]"
                            onClick={() => handleInsertStory(story)}
                          >
                            <span className="inline-flex items-center gap-1">
                              <Icon icon={Plus} size={12} />
                              <span>Inserir</span>
                            </span>
                          </Button>
                        </div>
                        <p className="text-xs leading-relaxed text-on-surface-variant">
                          {story.context} {story.fact}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      <footer
        aria-label="Barra de estado e publicação"
        className="sticky bottom-0 z-20 rounded-xl border border-outline-variant bg-surface-container px-4 py-3 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-xs ${!hasText
                  ? "border-outline-variant bg-surface-container-low text-on-surface-variant"
                  : hasGateBlock
                    ? "border-error/30 bg-error/5 text-error"
                    : "border-success/30 bg-success/5 text-success"
                }`}
            >
              {!hasText
                ? "Gate: Aguarda rascunho"
                : `Gate: ${hasGateBlock ? "Bloqueado" : estadoGate(gateResult.status)}`}
            </span>

            <span
              data-testid="composer-char-counter"
              className={`font-mono text-xs tabular-nums ${activeMetrics.overLimit || anyPlatformOverLimit
                  ? "font-semibold text-error"
                  : "text-on-surface-variant"
                }`}
            >
              {activeMetrics.current} / {activeMetrics.max} · {PLATFORM_SPECS[previewPlatform].label}
            </span>

            {hasGateBlock && (
              <button
                type="button"
                onClick={() => setRightTab("gate")}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-error/30 bg-error/5 px-3 py-1 text-xs font-medium text-error transition-colors hover:bg-error/10"
              >
                <Icon icon={ShieldCheck} size={13} />
                <span>Ver Gate</span>
              </button>
            )}

            {blockReason && (
              <span id="composer-block-reason" className="text-xs text-on-surface-variant">
                {blockReason}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div>
              <label htmlFor="composer-schedule-at" className="sr-only">
                Data e hora opcional para agendamento
              </label>
              <input
                id="composer-schedule-at"
                type="datetime-local"
                value={scheduleAt}
                onChange={(e) => {
                  dirtySincePersistRef.current = true;
                  setScheduleAt(e.target.value);
                }}
                aria-label="Data e hora opcional para agendamento"
                aria-invalid={scheduleError ? "true" : "false"}
                aria-describedby={scheduleError ? "composer-block-reason" : undefined}
                className={`min-h-[36px] rounded-lg border bg-surface px-2.5 font-mono text-xs tabular-nums text-on-surface transition-colors focus:border-primary ${scheduleError ? "border-error" : "border-outline-variant"
                  }`}
              />
            </div>
            <Button
              variant="outline"
              size="md"
              className="min-h-[36px]"
              onClick={() => void handleSaveDraft()}
              disabled={saving || !activeText.trim()}
            >
              {saving ? "A guardar..." : "Guardar rascunho"}
            </Button>
            <Button
              variant="primary"
              size="md"
              className="min-h-[36px]"
              onClick={() => setConfirmOpen(true)}
              disabled={saving || isPublishBlocked}
              aria-describedby={blockReason ? "composer-block-reason" : undefined}
            >
              <span className="inline-flex items-center gap-1.5">
                <Icon icon={Send} size={14} />
                <span>{hasScheduleInput ? "Agendar publicação" : "Enviar para fila"}</span>
              </span>
            </Button>
          </div>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Iniciar novo rascunho?"
        description="O rascunho atual, adaptações por canal, anexos e agendamento ainda não guardados serão descartados."
        variant="warning"
        confirmLabel="Descartar e iniciar novo"
        cancelLabel="Continuar a editar"
        onConfirm={handleResetNewDraft}
        onCancel={() => setConfirmResetOpen(false)}
      />

      <ConfirmDialog
        open={confirmOpen}
        title={hasScheduleInput ? "Confirmar agendamento multi-canal?" : "Confirmar envio para a Fila de Entregas?"}
        description={(() => {
          const validDate = parseValidFutureSchedule(scheduleAt);
          const previewSource = (baseText || activeText).replace(/\s+/g, " ").trim();
          const previewSnippet =
            previewSource.length > 140 ? `${previewSource.slice(0, 137)}…` : previewSource;
          const channels = selectedChannelNames || "nenhum";
          return validDate
            ? `Canais: ${channels} · Agendamento: ${validDate.toLocaleString("pt-PT")}. Pré-visualização: "${previewSnippet}"`
            : `Canais: ${channels} · Aprovação e envio imediato para a Fila de Entregas. Pré-visualização: "${previewSnippet}"`;
        })()}
        variant="warning"
        confirmLabel={hasScheduleInput ? "Confirmar agendamento" : "Confirmar envio"}
        cancelLabel="Rever"
        onConfirm={() => void handleConfirmPublish()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
