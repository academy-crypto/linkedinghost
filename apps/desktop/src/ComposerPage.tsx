import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  runGate,
  validateWriting,
  type ContentGateResult,
  type ContentItem,
  type KeywordProfile,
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
  Check,
  Layers,
  Plus,
  RotateCcw,
  Scissors,
  Send,
  ShieldCheck,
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
import { ThreadPreview } from "./components/composer/ThreadPreview";
import {
  COMPOSER_PLATFORMS,
  PLATFORM_SPECS,
  measurePlatformLength,
  type ComposerMediaItem,
  type ComposerTab,
} from "./components/composer/types";
import { useAppStore } from "./lib/appState";
import { getSupabaseClient } from "./lib/authService";
import {
  adaptPlatformVariant,
  createPublishTargetsForDraft,
  persistContentVariants,
  persistPostMedia,
  type ContentVariantDraft,
} from "./lib/composerService";
import { estadoGate } from "./lib/copy";
import { formatWeekKey } from "./lib/dates";
import { runSync } from "./lib/syncService";

type RightPanelTab = "preview" | "gate" | "stories";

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

export default function ComposerPage() {
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const store = useAppStore((s) => s.store);
  const setDraft = useAppStore((s) => s.setDraft);
  const toast = useToast();
  const publishInFlightRef = useRef(false);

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

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [adaptationNotice, setAdaptationNotice] = useState<{
    kind: "ai" | "offline" | "warning";
    message: string;
  } | null>(null);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab("base");
    setTopic("");
    setBaseText("");
    setOverrides({});
    setMediaItems([]);
    setScheduleAt("");
    setSelectedStoryId(null);
    setStories([]);
    setKeywordProfile(null);
    setRedactionRules([]);
    setEvidence([]);
    setConfirmOpen(false);
    setAdaptationNotice(null);
    setLastSavedId(null);

    if (!workspace) return;
    let cancelled = false;

    void Promise.all([
      store.listStories(workspace.id),
      store.getKeywordProfile(workspace.id),
      store.listRedactionRules(workspace.id),
      store.listEvidence(workspace.id).catch(() => []),
    ]).then(([loadedStories, loadedKw, loadedRules, loadedEvidence]) => {
      if (cancelled) return;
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
  }, [workspace?.id, store]);

  const activeText = activeTab === "base" ? baseText : (overrides[activeTab] ?? baseText);
  const previewPlatform: PlatformId =
    activeTab === "base" ? (enabledPlatforms[0] ?? "linkedin") : activeTab;

  const setActiveText = (nextText: string) => {
    if (activeTab === "base") {
      setBaseText(nextText);
      return;
    }
    setOverrides((prev) => ({ ...prev, [activeTab]: nextText }));
  };

  const togglePlatform = (platform: PlatformId) => {
    setEnabledPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  };

  const handleAutoSplit = () => {
    if (!activeText.trim()) return;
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
    setActiveText(segments.join(THREAD_DELIMITER));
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

    setAdapting(true);
    setAdaptationNotice(null);
    try {
      const results = await Promise.all(
        targets.map(async (platform) => {
          const spec = PLATFORM_SPECS[platform];
          const res = await adaptPlatformVariant({
            workspaceId: workspace.id,
            accessToken: user?.accessToken,
            sourceBody: baseText,
            targetPlatform: platform,
            maxChars: spec.maxChars,
            threadMode: spec.supportsThreads ? "thread" : "single",
          });
          return { platform, res };
        }),
      );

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
      const message = `Erro ao preparar adaptação: ${(e as Error).message}`;
      toast.error(message);
      setAdaptationNotice({ kind: "warning", message });
    } finally {
      setAdapting(false);
    }
  };

  const handleInsertStory = (story: StoryBankItem) => {
    const parts = [story.context.trim(), story.fact.trim()];
    if (story.number?.trim()) {
      parts.push(`Resultado registado: ${story.number.trim()}`);
    }
    const block = parts.join("\n\n");
    const next = activeText.trim() ? `${activeText.trim()}\n\n${block}` : block;
    setActiveText(next);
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
    (bodyText: string, itemId = lastSavedId ?? "00000000-0000-4000-8000-000000000001") => {
      const item = buildCandidateItem(bodyText, itemId);
      const writingViolations = validateWriting(bodyText, "post");
      const blockingWritingCount = writingViolations.filter((v) => v.blocking).length;
      const gate: ContentGateResult = runGate({
        content: item,
        keywordProfile: { priorityKeywords: keywordProfile?.priorityKeywords ?? [] },
        redactionRules,
        language: workspace?.voice.language ?? "pt-PT",
        evidence,
      });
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
      map[platform] = evaluateTextWithGate(overrides[platform] ?? baseText);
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

  const hasGateBlock = baseValidation.blocked || blockedEnabledPlatforms.length > 0;
  const isPublishBlocked =
    !workspace ||
    !baseText.trim() ||
    enabledPlatforms.length === 0 ||
    hasGateBlock ||
    anyPlatformOverLimit ||
    mediaError !== null ||
    pendingMediaReason !== null ||
    scheduleError !== null;

  const blockReason = useMemo(() => {
    if (!baseText.trim()) return "Escreve o rascunho base antes de publicar.";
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
    baseText,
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

  const flushCloudOutboxIfNeeded = async () => {
    if (!user || user.demo) return;
    let hasClient = false;
    try {
      hasClient = Boolean(getSupabaseClient());
    } catch {
      hasClient = false;
    }
    if (hasClient) {
      await runSync(store, user);
    }
  };

  const handleSaveDraft = async () => {
    if (!workspace || !activeText.trim()) return;
    setSaving(true);
    try {
      const saved = await store.saveDraft(buildPersistedDraft());
      setLastSavedId(saved.item.id);
      await flushCloudOutboxIfNeeded();
      const gateResultId = saved.gate.status === "approved" ? saved.gate.id : null;
      const variantRes = await persistContentVariants(
        workspace.id,
        saved.item.id,
        buildVariantsPayload(),
        gateResultId,
      );
      await persistPostMedia(workspace.id, saved.item.id, mediaItems);
      setDraft(saved);
      toast.success(
        variantRes.count > 0
          ? `Rascunho guardado (${variantRes.count} variante(s) · ${variantRes.persisted === "cloud" ? "cloud" : "local"}).`
          : "Rascunho guardado.",
      );
    } catch (e) {
      toast.error(`Erro ao guardar rascunho: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!workspace || publishInFlightRef.current) return;
    publishInFlightRef.current = true;
    try {
      // Validação estrita de scheduleAt (P2-7) no momento da confirmação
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

      // Revalidação estrita (runGate + validateWriting) sobre baseText e TODAS as variantes efetivas antes de qualquer escrita/promoção.
      const baseCheck = evaluateTextWithGate(baseText);
      const variantChecks = enabledPlatforms.map((platform) => ({
        platform,
        ...evaluateTextWithGate(overrides[platform] ?? baseText),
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
      setLastSavedId(saved.item.id);
      let finalItem = await store.updateContentStatus(saved.item.id, "approved");

      let calendarEntryId: string | null = null;
      let scheduledIso: string | null = null;
      if (targetScheduleDate) {
        scheduledIso = targetScheduleDate.toISOString();
        finalItem = await store.updateContentStatus(saved.item.id, "scheduled");
        const calendarEntry = await store.upsertCalendarEntry({
          id: crypto.randomUUID(),
          workspaceId: workspace.id,
          scheduledFor: scheduledIso,
          weekKey: formatWeekKey(targetScheduleDate),
          topic: saved.item.topic,
          status: "scheduled",
          contentItemId: saved.item.id,
          publishedAt: null,
          publishError: null,
        });
        calendarEntryId = calendarEntry.id;
      }

      await flushCloudOutboxIfNeeded();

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

      if (selectedStoryId) {
        await store.registerStoryUse(selectedStoryId);
      }

      setDraft({ item: finalItem, gate: saved.gate });
      const channelNames = enabledPlatforms.map((p) => PLATFORM_SPECS[p].label).join(", ");
      const baseMsg = targetScheduleDate
        ? `Agendado com confirmação para ${channelNames} (${targetsRes.created} alvo(s) criado(s)).`
        : `Publicação aprovada e preparada para ${channelNames} (${targetsRes.created} alvo(s) criado(s)).`;

      if (targetsRes.missingPlatforms.length > 0) {
        const missingLabels = targetsRes.missingPlatforms
          .map((p) => PLATFORM_SPECS[p].label)
          .join(", ");
        toast.warning(`${baseMsg} Sem conta ligada em: ${missingLabels}.`);
      } else {
        toast.success(baseMsg);
      }
    } catch (e) {
      toast.error(`Falha ao confirmar publicação: ${(e as Error).message}`);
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

  const authorName = user?.name || workspace.name;
  const authorSubtitle = `${workspace.persona} · ${workspace.name}`;
  const selectedChannelNames = enabledPlatforms.map((p) => PLATFORM_SPECS[p].label).join(", ");

  return (
    <div className="flex flex-col gap-6 pb-4">
      <PageHeader
        title="Compositor Multi-Canal"
        subtitle="Redige o rascunho base, adapta por plataforma e valida o Content Gate antes da confirmação."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <section
          aria-label="Área de edição"
          className="rounded-md border border-outline-variant bg-surface-container p-5 space-y-4"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-on-surface-variant">Destinos ativos:</span>
              {COMPOSER_PLATFORMS.map((platform) => {
                const checked = enabledPlatforms.includes(platform);
                const spec = PLATFORM_SPECS[platform];
                return (
                  <button
                    key={platform}
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() => togglePlatform(platform)}
                    className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors ${checked
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface"
                      }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded-xs border ${checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-outline-variant bg-surface"
                        }`}
                      aria-hidden="true"
                    >
                      {checked && <Icon icon={Check} size={10} />}
                    </span>
                    <span>{spec.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              role="tablist"
              aria-label="Separadores de edição por plataforma"
              className="flex flex-wrap items-center gap-1 border-b border-outline-variant pb-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "base"}
                data-gate-blocked={baseText.trim().length > 0 && baseValidation.blocked ? "true" : "false"}
                onClick={() => setActiveTab("base")}
                className={`inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors ${activeTab === "base"
                    ? "border-primary bg-surface-container text-primary"
                    : baseText.trim().length > 0 && baseValidation.blocked
                      ? "border-error/40 bg-error/5 text-error"
                      : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                  }`}
              >
                <span>Base</span>
                {baseText.trim().length > 0 && baseValidation.blocked && (
                  <span
                    aria-hidden="true"
                    title="Rascunho base bloqueado pelo Gate"
                    className="inline-flex items-center gap-1 rounded-xs border border-error/30 bg-error/10 px-1.5 py-0.5 font-mono text-xs text-error"
                  >
                    <Icon icon={AlertTriangle} size={10} />
                    <span>Gate</span>
                  </span>
                )}
              </button>

              {COMPOSER_PLATFORMS.map((platform) => {
                const spec = PLATFORM_SPECS[platform];
                const text = overrides[platform] ?? baseText;
                const hasOverride = overrides[platform] !== undefined;
                const metrics = measurePlatformLength(platform, text);
                const isSelected = activeTab === platform;
                const isTarget = enabledPlatforms.includes(platform);
                const isGateBlocked =
                  text.trim().length > 0 && (isTarget || hasOverride) && platformValidations[platform].blocked;

                return (
                  <button
                    key={platform}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-gate-blocked={isGateBlocked ? "true" : "false"}
                    aria-label={`${spec.label} (${metrics.current}/${metrics.max})${isGateBlocked ? " · Gate bloqueado" : ""
                      }`}
                    onClick={() => setActiveTab(platform)}
                    className={`inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors ${isSelected
                        ? isGateBlocked
                          ? "border-error bg-surface-container text-error"
                          : "border-primary bg-surface-container text-primary"
                        : isGateBlocked
                          ? "border-error/40 bg-error/5 text-error hover:bg-error/10"
                          : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                      } ${!isTarget && !isSelected ? "opacity-75" : ""}`}
                  >
                    <span>{spec.label}</span>
                    <span
                      className={`font-mono text-xs tabular-nums ${metrics.overLimit ? "text-error font-semibold" : "text-outline"
                        }`}
                    >
                      {metrics.current}/{metrics.max}
                    </span>
                    {hasOverride && (
                      <span className="rounded-xs bg-surface-container-low px-1.5 py-0.5 text-xs text-on-surface-variant">
                        Adaptado
                      </span>
                    )}
                    {isGateBlocked && (
                      <span
                        title={`Gate bloqueado em ${spec.label}`}
                        className="inline-flex items-center gap-1 rounded-xs border border-error/30 bg-error/10 px-1.5 py-0.5 font-mono text-xs text-error"
                      >
                        <Icon icon={AlertTriangle} size={10} />
                        <span>Bloqueado</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <input
              id="composer-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Assunto ou tese principal do rascunho"
              aria-label="Assunto do rascunho"
              className="w-full rounded-sm border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary transition-colors"
            />

            <div className="flex flex-wrap items-center gap-2 rounded-sm border border-outline-variant/60 bg-surface-container-low px-2.5 py-1.5">
              <Button variant="outline" size="sm" onClick={handleAutoSplit} disabled={!activeText.trim()}>
                <span className="inline-flex items-center gap-1.5">
                  <Icon icon={Scissors} size={13} />
                  <span>Auto-dividir em thread</span>
                </span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handlePrepareAdaptation()}
                disabled={adapting || !baseText.trim()}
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
                  onClick={() =>
                    setOverrides((prev) => {
                      const next = { ...prev };
                      delete next[activeTab];
                      return next;
                    })
                  }
                >
                  <span className="inline-flex items-center gap-1">
                    <Icon icon={RotateCcw} size={13} />
                    <span>Repor texto Base</span>
                  </span>
                </Button>
              )}
            </div>
          </div>

          {adaptationNotice && (
            <div
              data-testid="composer-adaptation-notice"
              role="status"
              aria-live="polite"
              className={`rounded-sm border px-3 py-2 text-xs ${adaptationNotice.kind === "warning"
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
              <span className="font-mono text-xs tabular-nums text-outline">
                {activeTab === "base"
                  ? `${countGraphemes(activeText)} caracteres`
                  : `${activeMetrics.current} / ${activeMetrics.max} (${activeMetrics.segmentsCount} seg.)`}
              </span>
            </div>

            <textarea
              id="composer-body"
              rows={12}
              value={activeText}
              onChange={(e) => setActiveText(e.target.value)}
              placeholder="Escreve a narrativa em três atos: abertura direta, caso concreto e pergunta específica no fecho. Usa --- numa linha isolada para criar segmentos."
              aria-label="Conteúdo da publicação"
              className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-3 text-sm leading-relaxed text-on-surface focus:border-primary transition-colors"
            />
          </div>

          <MediaAttachmentBar
            items={mediaItems}
            onChange={setMediaItems}
            validationError={mediaError}
            workspaceId={workspace.id}
            accessToken={user?.accessToken}
          />
        </section>

        <aside
          aria-label="Preview, Gate e Histórias"
          className="rounded-md border border-outline-variant bg-surface-container overflow-hidden"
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
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setRightTab(tab.key)}
                  className={`flex items-center justify-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${selected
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

          <div className="p-4">
            {rightTab === "preview" && (
              <ThreadPreview
                platform={previewPlatform}
                text={overrides[previewPlatform] ?? activeText}
                authorName={authorName}
                authorSubtitle={authorSubtitle}
                media={mediaItems}
              />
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
                  <span className="font-mono tabular-nums text-outline">
                    {stories.length} disponível(eis)
                  </span>
                </div>

                {stories.length === 0 ? (
                  <EmptyState message="Sem histórias registadas no Story Bank." />
                ) : (
                  <ul className="divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface">
                    {stories.map((story) => (
                      <li key={story.id} className="p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-semibold text-on-surface">{story.title}</p>
                              {story.sensitive && (
                                <span
                                  title="História marcada como sensível / NDA — revê confidencialidade antes de publicar"
                                  className="inline-flex items-center rounded-xs border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-xs font-medium text-warning"
                                >
                                  NDA
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-xs text-outline">
                              {story.categories.join(", ")}
                              {story.number ? ` · ${story.number}` : ""}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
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
        className="sticky bottom-0 z-20 -mx-3 border-t border-outline-variant bg-surface-container px-4 py-3 sm:-mx-6 sm:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center rounded-xs border px-2 py-1 font-mono text-xs ${hasGateBlock
                  ? "border-error/30 bg-error/5 text-error"
                  : "border-success/30 bg-success/5 text-success"
                }`}
            >
              Gate: {hasGateBlock ? "Bloqueado" : estadoGate(gateResult.status)}
            </span>

            <span
              data-testid="composer-char-counter"
              className={`font-mono text-xs tabular-nums ${activeMetrics.overLimit || anyPlatformOverLimit
                  ? "text-error font-semibold"
                  : "text-on-surface-variant"
                }`}
            >
              {activeMetrics.current} / {activeMetrics.max} · {PLATFORM_SPECS[previewPlatform].label}
            </span>

            {hasGateBlock && (
              <button
                type="button"
                onClick={() => setRightTab("gate")}
                className="inline-flex items-center gap-1 rounded-xs border border-error/30 bg-error/5 px-2.5 py-1 text-xs font-medium text-error transition-colors hover:bg-error/10"
              >
                <Icon icon={ShieldCheck} size={12} />
                <span>Ver Gate</span>
              </button>
            )}

            {blockReason && (
              <span className="truncate text-xs text-on-surface-variant">{blockReason}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
              aria-label="Data e hora opcional para agendamento"
              aria-invalid={scheduleError ? "true" : "false"}
              className={`h-9 rounded-sm border bg-surface px-2.5 font-mono text-xs tabular-nums text-on-surface focus:border-primary transition-colors ${scheduleError ? "border-error" : "border-outline-variant"
                }`}
            />
            <Button
              variant="outline"
              size="md"
              onClick={() => void handleSaveDraft()}
              disabled={saving || !activeText.trim()}
            >
              Guardar rascunho
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => setConfirmOpen(true)}
              disabled={saving || isPublishBlocked}
            >
              <span className="inline-flex items-center gap-1.5">
                <Icon icon={Send} size={14} />
                <span>Agendar / Publicar</span>
              </span>
            </Button>
          </div>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmOpen}
        title={scheduleAt ? "Confirmar agendamento multi-canal?" : "Confirmar publicação multi-canal?"}
        description={(() => {
          const validDate = parseValidFutureSchedule(scheduleAt);
          return validDate
            ? `Vais agendar esta publicação para ${validDate.toLocaleString("pt-PT")} nos canais: ${selectedChannelNames || "nenhum"}.`
            : `Vais aprovar e preparar esta publicação imediata nos canais: ${selectedChannelNames || "nenhum"}.`;
        })()}
        variant="warning"
        confirmLabel={scheduleAt ? "Confirmar agendamento" : "Confirmar e publicar"}
        cancelLabel="Rever"
        onConfirm={() => void handleConfirmPublish()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
