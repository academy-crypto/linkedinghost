import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { rotuloGate, estadoGate, mensagemDeErro } from "./lib/copy";
import { useAppStore } from "./lib/appState";
import { formatDateLocal, weekKeyFromDateStr } from "./lib/dates";
import {
  buildUpdatedDraftItem,
  useEditorialCommandCenter,
  type CommandActionDescriptor,
} from "./lib/useEditorialCommandCenter";
import { useRetentionPreferencesStore } from "./stores/retentionPreferences";
import ConfirmDialog from "./components/ConfirmDialog";
import { useToast } from "./components/ToastProvider";
import { DraftEditor } from "./components/DraftEditor";
import { MediaGalleryPicker } from "./components/MediaGalleryPicker";
import OnboardingChecklist from "./components/OnboardingChecklist";
import WeeklyMomentumRing from "./components/WeeklyMomentumRing";
import EditorialEquityCard from "./components/EditorialEquityCard";
import MilestoneCelebration from "./components/MilestoneCelebration";
import QuickPostCard from "./components/QuickPostCard";
import { PublishDialog } from "./components/PublishDialog";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardList,
  Clock,
  FileText,
  History,
  Layers,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  computeDaysSinceLastActivity,
  computeWeeklyMomentum,
  type ContentGateResult,
  type ContentItem,
  type PostEngagement,
} from "@ghost/domain";

type PipelineFilter = "all" | "drafts" | "approved" | "scheduled" | "published";
const PIPELINE_TABS: readonly PipelineFilter[] = ["all", "drafts", "approved", "scheduled", "published"];
type RadarTab = "channels" | "profile" | "stories";
const RADAR_TABS: readonly RadarTab[] = ["channels", "profile", "stories"];

function getPortugueseWeekday(): string {
  const weekday = new Date().toLocaleDateString("pt-PT", { weekday: "long" });
  return weekday.toLowerCase();
}

function priorityPillClass(priority: CommandActionDescriptor["priority"]): string {
  if (priority === "P1") {
    return "border-error/30 bg-error/10 text-error";
  }
  if (priority === "P2") {
    return "border-warning/30 bg-warning/10 text-warning";
  }
  return "border-outline-variant bg-surface-container-low text-on-surface-variant";
}

function statusBadge(status: ContentItem["status"]): { label: string; className: string } {
  switch (status) {
    case "ready":
      return { label: "Validado pelo Gate", className: "border-secondary/30 bg-secondary/10 text-secondary" };
    case "approved":
      return { label: "Aprovado · Confirmação humana", className: "border-success/30 bg-success/10 text-success" };
    case "scheduled":
      return { label: "Agendado", className: "border-primary/30 bg-primary/10 text-primary" };
    case "published":
      return { label: "Publicado", className: "border-success/30 bg-success/10 text-success" };
    case "rejected":
      return { label: "Reprovado", className: "border-error/30 bg-error/10 text-error" };
    case "draft":
    default:
      return { label: "Rascunho Editorial", className: "border-warning/30 bg-warning/10 text-warning" };
  }
}

export default function DashboardPage() {
  const cmd = useEditorialCommandCenter();
  const store = useAppStore((s) => s.store);
  const user = useAppStore((s) => s.user);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const setHandoffBundle = useAppStore((s) => s.setHandoffBundle);
  const pausedUntilMap = useRetentionPreferencesStore((s) => s.pausedUntilByWorkspace);
  const celebratedMilestonesMap = useRetentionPreferencesStore(
    (s) => s.celebratedMilestonesByWorkspace,
  );
  const dismissWelcomeBack = useRetentionPreferencesStore((s) => s.dismissWelcomeBack);
  const isWelcomeBackDismissedRecently = useRetentionPreferencesStore((s) => s.isWelcomeBackDismissedRecently);
  const toast = useToast();

  const [hasRedactionRules, setHasRedactionRules] = useState(false);
  const [activeFilter, setActiveFilter] = useState<PipelineFilter>("all");
  const [radarTab, setRadarTab] = useState<RadarTab>("channels");
  const [showAllActions, setShowAllActions] = useState(false);
  const [showP4Details, setShowP4Details] = useState(false);
  const [showPassedChecks, setShowPassedChecks] = useState(false);
  const [publishingItem, setPublishingItem] = useState<ContentItem | null>(null);
  const [editingItem, setEditingItem] = useState<ContentItem | null>(null);
  const [editBody, setEditBody] = useState("");
  const [discardInlineConfirmOpen, setDiscardInlineConfirmOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [engagementInputs, setEngagementInputs] = useState<
    Record<string, { likes: string; comments: string }>
  >({});

  const goToProfileStudio = () => {
    setSettingsTargetTab("account");
    cmd.navigate("settings");
  };

  const gateSectionRef = useRef<HTMLElement>(null);
  const coverageSectionRef = useRef<HTMLElement>(null);

  // Fecha editor ao trocar de workspace
  useEffect(() => {
    setEditingItem(null);
    setEditBody("");
    setDiscardInlineConfirmOpen(false);
    setPublishingItem(null);
    setShowPassedChecks(false);
  }, [cmd.workspace?.id]);

  // Verifica se o workspace já tem regras NDA configuradas para o checklist inicial
  useEffect(() => {
    const wsId = cmd.workspace?.id;
    if (!wsId || typeof store?.listRedactionRules !== "function") {
      setHasRedactionRules(false);
      return;
    }
    let cancelled = false;
    void store
      .listRedactionRules(wsId)
      .then((rules) => {
        if (!cancelled) {
          setHasRedactionRules(Array.isArray(rules) && rules.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) setHasRedactionRules(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cmd.workspace?.id, store]);

  // Escape para cancelar edição inline protegendo alterações não guardadas
  useEffect(() => {
    if (!editingItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editBody !== editingItem.body) {
          setDiscardInlineConfirmOpen(true);
          return;
        }
        setEditingItem(null);
        setEditBody("");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editingItem, editBody]);

  // Pré-visualização reativa do Gate enquanto edita no buffer local
  const liveEditingGate: ContentGateResult | null = useMemo(() => {
    if (!editingItem) return null;
    const previewItem = buildUpdatedDraftItem(editingItem, editBody);
    return cmd.evaluateGateForItem(previewItem);
  }, [editingItem, editBody, cmd.evaluateGateForItem]);

  const effectiveGateItem = editingItem ?? cmd.gateFocus.item;
  const effectiveGate = editingItem ? liveEditingGate : cmd.gateFocus.gate;
  const isGateApproved = effectiveGate?.status === "approved";
  const failedChecks = effectiveGate ? effectiveGate.checks.filter((c) => !c.passed) : [];
  const passedChecks = effectiveGate ? effectiveGate.checks.filter((c) => c.passed) : [];

  const scrollSectionIntoView = (el: HTMLElement | null) => {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView?.({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  };

  const openInlineEditor = (item: ContentItem) => {
    setEditingItem(item);
    setEditBody(item.body);
    scrollSectionIntoView(gateSectionRef.current);
  };

  const handleCancelEditing = () => {
    setEditingItem(null);
    setEditBody("");
  };

  const handleFinishEditing = async (): Promise<{ item: ContentItem; gate: ContentGateResult } | null> => {
    const target = editingItem ?? cmd.activeDraft?.item ?? cmd.gateFocus.item;
    if (!target) {
      setEditingItem(null);
      return null;
    }
    setSavingDraft(true);
    try {
      const updatedItem = buildUpdatedDraftItem(target, editBody);
      const saved = await cmd.persistAndValidateDraft(updatedItem);
      setEditingItem(null);
      setEditBody("");
      if (saved.gate.status === "approved") {
        toast.success("Rascunho guardado e validado pelo Gate.");
      } else {
        toast.info("Rascunho guardado, mas ainda tem critérios do Gate por cumprir.");
      }
      return saved;
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar o rascunho."));
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRequestPublish = async (targetItem: ContentItem) => {
    if (!cmd.workspace) return;
    let itemToPublish = targetItem;
    let gateStatus: ContentGateResult["status"] | undefined =
      cmd.activeDraft?.item.id === targetItem.id ? cmd.activeDraft.gate?.status : undefined;

    if (editingItem && editingItem.id === targetItem.id) {
      const saved = await handleFinishEditing();
      if (!saved) return;
      itemToPublish = saved.item;
      gateStatus = saved.gate.status;
    } else if (cmd.activeDraft?.item.id === targetItem.id) {
      if (gateStatus === undefined) {
        const saved = await cmd.persistAndValidateDraft(targetItem);
        itemToPublish = saved.item;
        gateStatus = saved.gate.status;
      }
    } else {
      const freshGate = cmd.evaluateGateForItem(targetItem);
      gateStatus = freshGate.status;
    }

    if (gateStatus !== "approved") {
      toast.error("Publicação bloqueada: o rascunho não passou no Gate editorial.");
      return;
    }
    setPublishingItem(itemToPublish);
  };

  const handleApproveDraft = async (item: ContentItem) => {
    try {
      await cmd.approveDraftForScheduling(item.id);
      toast.success("Rascunho aprovado para a fila e pronto para agendar.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível aprovar o rascunho."));
    }
  };

  const handleSyncClick = async () => {
    const summary = await cmd.syncNow();
    if (summary.error) {
      toast.error(summary.error);
    } else if (summary.sent > 0) {
      toast.success(`${summary.sent} alteração(ões) sincronizada(s).`);
    } else {
      toast.info("Tudo sincronizado com a cloud.");
    }
  };

  const handleReanalyzeProfile = async () => {
    if (!cmd.profile) {
      goToProfileStudio();
      return;
    }
    setReanalyzing(true);
    try {
      const audited = await cmd.reanalyzeProfile();
      if (audited) {
        toast.success(`Perfil reavaliado: ${audited.completenessScore}/100.`);
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível reavaliar o perfil."));
    } finally {
      setReanalyzing(false);
    }
  };

  const handleRecordEngagement = async (itemId: string) => {
    const input = engagementInputs[itemId];
    const likes = Number(input?.likes ?? "0");
    const comments = Number(input?.comments ?? "0");
    if (Number.isNaN(likes) || Number.isNaN(comments) || likes < 0 || comments < 0) return;
    await cmd.recordEngagement(itemId, likes, comments);
    setEngagementInputs((prev) => ({ ...prev, [itemId]: { likes: "", comments: "" } }));
    toast.success("Interações registadas.");
  };

  const handleExecuteAction = async (action: CommandActionDescriptor) => {
    switch (action.kind) {
      case "fix_sync_or_dead_outbox":
        await handleSyncClick();
        return;
      case "retry_failed_target":
        if (action.targetId) {
          try {
            await cmd.retryTarget(action.targetId);
            toast.success("Entrega reagendada para nova tentativa.");
          } catch (e) {
            toast.error(mensagemDeErro(e, "Não foi possível reagendar a entrega."));
          }
        } else {
          cmd.navigate("queue");
        }
        return;
      case "fix_blocked_gate_draft":
        if (cmd.gateFocus.item) {
          openInlineEditor(cmd.gateFocus.item);
        }
        return;
      case "approve_or_schedule_ready":
        if (cmd.gateFocus.item) {
          await handleApproveDraft(cmd.gateFocus.item);
        }
        return;
      case "complete_profile_audit":
        goToProfileStudio();
        return;
      case "review_concierge_batch":
        useAppStore.getState().setConciergeTargetTab("package");
        cmd.navigate("concierge");
        return;
      default:
        if (action.targetPage) {
          cmd.navigate(action.targetPage);
        }
    }
  };

  const handleSecondaryAction = (action: CommandActionDescriptor) => {
    if (action.kind === "fix_blocked_gate_draft" && cmd.gateFocus.item) {
      const evaluatedGate = cmd.evaluateGateForItem(cmd.gateFocus.item);
      cmd.setDraft({ item: cmd.gateFocus.item, gate: evaluatedGate });
      cmd.navigate("architect");
      return;
    }
    if (action.kind === "approve_or_schedule_ready" && cmd.gateFocus.item) {
      const evaluatedGate = cmd.evaluateGateForItem(cmd.gateFocus.item);
      cmd.setDraft({ item: cmd.gateFocus.item, gate: evaluatedGate });
      cmd.navigate("composer");
      return;
    }
    if (action.targetPage) {
      cmd.navigate(action.targetPage);
    }
  };

  const handleFixCheckAction = (checkKey: string, item: ContentItem) => {
    if (checkKey === "no_redaction_terms" || checkKey === "no_employer_reference") {
      setSettingsTargetTab("nda");
      cmd.navigate("settings");
      return;
    }
    if (checkKey === "evidence_sourced") {
      const evaluatedGate = cmd.evaluateGateForItem(item);
      cmd.setDraft({ item, gate: evaluatedGate });
      cmd.navigate("architect");
      return;
    }
    openInlineEditor(item);
  };

  const filteredItems = useMemo(() => {
    if (activeFilter === "drafts") return cmd.displayItems.filter((i) => i.status === "draft");
    if (activeFilter === "approved") {
      return cmd.displayItems.filter((i) => i.status === "ready" || i.status === "approved");
    }
    if (activeFilter === "scheduled") return cmd.displayItems.filter((i) => i.status === "scheduled");
    if (activeFilter === "published") return cmd.displayItems.filter((i) => i.status === "published");
    return cmd.displayItems;
  }, [cmd.displayItems, activeFilter]);

  const draftsCount = useMemo(
    () => cmd.displayItems.filter((i) => i.status === "draft").length,
    [cmd.displayItems],
  );
  const approvedCount = useMemo(
    () => cmd.displayItems.filter((i) => i.status === "ready" || i.status === "approved").length,
    [cmd.displayItems],
  );
  const scheduledCount = useMemo(
    () => cmd.displayItems.filter((i) => i.status === "scheduled").length,
    [cmd.displayItems],
  );
  const publishedFilterCount = useMemo(
    () => cmd.displayItems.filter((i) => i.status === "published").length,
    [cmd.displayItems],
  );

  const visibleActions = showAllActions ? cmd.actionQueue : cmd.actionQueue.slice(0, 4);
  const hiddenActionsCount = Math.max(0, cmd.actionQueue.length - 4);
  const unapprovedDraftsCount = cmd.displayItems.filter(
    (i) => i.status !== "published" && cmd.evaluateGateForItem(i).status !== "approved",
  ).length;

  const syncPendingTotal = Math.max(cmd.radar.sync.pendingOutbox, cmd.radar.sync.lastFailedCount);
  const activeNdaCount = cmd.redactionRules.filter((r) => r.isActive).length;
  const effectiveNdaActive = hasRedactionRules || activeNdaCount > 0;
  const isExecutiveP4 = cmd.personaKey === "P4";
  const isPrivacySensitive = cmd.personaKey === "P1" || cmd.personaKey === "P5";
  const readyForBatchCount = cmd.displayItems.filter(
    (i) => i.status === "draft" || i.status === "ready" || i.status === "approved",
  ).length;

  const weeklyMomentum = useMemo(
    () =>
      computeWeeklyMomentum({
        contacts: cmd.contacts,
        leads: cmd.leads,
        stories: cmd.stories,
        contentItems: cmd.displayItems,
      }),
    [cmd.contacts, cmd.leads, cmd.stories, cmd.displayItems],
  );

  const daysSinceLastActivity = useMemo(
    () =>
      computeDaysSinceLastActivity({
        contentItems: cmd.displayItems,
        stories: cmd.stories,
        contacts: cmd.contacts,
        leads: cmd.leads,
      }),
    [cmd.displayItems, cmd.stories, cmd.contacts, cmd.leads],
  );

  const effectivePausedUntil = cmd.workspace?.id
    ? cmd.workspace.voice.pausedUntil !== undefined
      ? cmd.workspace.voice.pausedUntil
      : (pausedUntilMap[cmd.workspace.id] ?? null)
    : null;
  const wsPaused = Boolean(
    effectivePausedUntil && new Date(effectivePausedUntil).getTime() > Date.now(),
  );
  const showWelcomeBackCard =
    Boolean(cmd.workspace?.id) &&
    daysSinceLastActivity !== null &&
    daysSinceLastActivity >= 14 &&
    !wsPaused &&
    !isWelcomeBackDismissedRecently(cmd.workspace!.id);

  const voiceConfiguredForChecklist = Boolean(
    cmd.workspace?.voice.tone?.trim() && cmd.workspace?.voice.audience?.trim(),
  );
  const onboardingAllDone = Boolean(
    cmd.workspace &&
      voiceConfiguredForChecklist &&
      cmd.displayItems.length > 0 &&
      cmd.radar.linkedin.uiState === "active" &&
      (effectiveNdaActive || Boolean(cmd.audit)),
  );
  const currentWeekKey = weekKeyFromDateStr(formatDateLocal(new Date()));
  const weeklyGoalMetKey = `weekly-momentum:${currentWeekKey}`;
  const celebratedList = cmd.workspace?.id
    ? (celebratedMilestonesMap[cmd.workspace.id] ?? [])
    : [];
  const showOnboardingMilestone =
    onboardingAllDone && !celebratedList.includes("onboarding-4-of-4");
  const activeMilestone = useMemo(() => {
    if (!cmd.workspace) return null;
    const candidates = [
      cmd.displayItems.some((i) => i.status === "published")
        ? {
            milestoneKey: "first-publish",
            title: "Primeira publicação no LinkedIn concluída",
            description: "O teu primeiro marco público está no ar com controlo humano RF-05.",
            icon: "award" as const,
          }
        : null,
      cmd.displayItems.some((i) => cmd.evaluateGateForItem(i).status === "approved")
        ? {
            milestoneKey: "first-gate-passed",
            title: "Primeiro rascunho aprovado no Gate Editorial",
            description: "Estrutura em 3 atos, evidências e proteção NDA validadas sem clichês.",
            icon: "check" as const,
          }
        : null,
      weeklyMomentum.goalMet
        ? {
            milestoneKey: weeklyGoalMetKey,
            title: "Meta semanal de ritmo cumprida",
            description: "Mantiveste a cadência editorial desta semana com ações rápidas.",
            icon: "check" as const,
          }
        : null,
      showOnboardingMilestone
        ? {
            milestoneKey: "onboarding-4-of-4",
            title: "Workspace pronto: 4/4 passos concluídos",
            description: "Voz configurada, primeiro conteúdo criado, LinkedIn ligado e proteção editorial ativa.",
            icon: "check" as const,
          }
        : null,
    ].filter((m): m is NonNullable<typeof m> => m !== null);
    return candidates.find((m) => !celebratedList.includes(m.milestoneKey)) ?? null;
  }, [
    cmd.workspace,
    cmd.displayItems,
    cmd.evaluateGateForItem,
    weeklyMomentum.goalMet,
    weeklyGoalMetKey,
    showOnboardingMilestone,
    celebratedList,
  ]);

  const openConciergePackage = () => {
    useAppStore.getState().setConciergeTargetTab("package");
    cmd.navigate("concierge");
  };

  const handlePipelineTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, current: PipelineFilter) => {
    const idx = PIPELINE_TABS.indexOf(current);
    if (idx === -1) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % PIPELINE_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + PIPELINE_TABS.length) % PIPELINE_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = PIPELINE_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = PIPELINE_TABS[nextIdx]!;
      setActiveFilter(target);
      document.getElementById(`dashboard-pipeline-tab-${target}`)?.focus();
    }
  };

  const handleRadarTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, current: RadarTab) => {
    const idx = RADAR_TABS.indexOf(current);
    if (idx === -1) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % RADAR_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + RADAR_TABS.length) % RADAR_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = RADAR_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = RADAR_TABS[nextIdx]!;
      setRadarTab(target);
      document.getElementById(`dashboard-radar-tab-${target}`)?.focus();
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {/* ─── Bloco 1: Cabeçalho Situacional + Faixa de Estado Enxuta ──────── */}
      <section aria-label="Cabeçalho e resumo operacional" className="space-y-4">
        <header className="flex flex-col justify-between gap-4 border-b border-outline-variant/40 pb-5 md:flex-row md:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-on-surface md:text-4xl">
                Mesa Editorial
              </h1>
              <button
                type="button"
                onClick={() => void handleSyncClick()}
                disabled={cmd.syncing}
                title={
                  cmd.radar.sync.lastError
                    ? `${cmd.radar.sync.lastError} Clica para tentar de novo.`
                    : cmd.radar.sync.status !== "ok"
                      ? `${syncPendingTotal} alteração(ões) por sincronizar. Clica para enviar.`
                      : "Clica para sincronizar agora"
                }
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs transition-colors ${
                  cmd.radar.sync.status === "error"
                    ? "border-error/40 bg-error/10 text-error hover:bg-error/15"
                    : cmd.radar.sync.status === "pending"
                      ? "border-warning/40 bg-warning/10 text-warning hover:bg-warning/15"
                      : "border-secondary/30 bg-secondary/10 text-secondary hover:bg-secondary/15"
                }`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${cmd.syncing ? "animate-spin" : ""}`} />
                <span>
                  {cmd.syncing
                    ? "A sincronizar..."
                    : cmd.radar.sync.status === "error"
                      ? `${Math.max(1, syncPendingTotal)} erro de sync`
                      : cmd.radar.sync.status === "pending"
                        ? `${syncPendingTotal} por sincronizar`
                        : "Tudo sincronizado"}
                </span>
              </button>
            </div>
            <p className="mt-1.5 font-sans text-sm text-on-surface-variant">
              Hoje, {getPortugueseWeekday()} ·{" "}
              <span className="font-medium text-on-surface">
                {cmd.coverage7Days.scheduledNext7Days} agendado{cmd.coverage7Days.scheduledNext7Days === 1 ? "" : "s"} nos próximos 7 dias
              </span>{" "}
              · {unapprovedDraftsCount} por validar no Gate
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {cmd.isPlatformAdmin && cmd.pendingRequests > 0 && (
              <button
                type="button"
                onClick={() => cmd.navigate("admin")}
                title={`${cmd.pendingRequests} pedido(s) de subscrição pendente(s)`}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 font-mono text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
              >
                <ClipboardList className="h-4 w-4" />
                <span>{cmd.pendingRequests} pendente{cmd.pendingRequests === 1 ? "" : "s"}</span>
              </button>
            )}

            {/* Identidade canónica do workspace ativo (troca feita na Sidebar) */}
            <div
              data-testid="dashboard-active-workspace-pill"
              className="flex min-h-[36px] items-center gap-2 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5"
            >
              <FileText className="h-4 w-4 text-outline" aria-hidden="true" />
              <span className="font-sans text-xs font-semibold text-on-surface">
                {cmd.workspace?.name
                  ? `${cmd.credits.planLabel} · ${cmd.workspace.name}`
                  : `${cmd.credits.planLabel} · Novo Workspace`}
              </span>
              <span className="hidden sm:inline font-mono text-xs text-on-surface-variant">
                · {cmd.personaLabel}
              </span>
            </div>

            {/* CTA Primário adaptado à persona (One-Ink Accent: P4 destaca o herói abaixo) */}
            <button
              type="button"
              onClick={() => (isExecutiveP4 ? openConciergePackage() : cmd.navigate("architect"))}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-4 py-2 font-sans text-xs font-semibold transition-colors ${
                isExecutiveP4
                  ? "border border-outline-variant bg-surface-container text-on-surface hover:border-primary/40"
                  : "bg-primary text-primary-foreground hover:bg-primary-active"
              }`}
            >
              {isExecutiveP4 ? <Layers className="h-4 w-4 text-primary" /> : <Plus className="h-4 w-4" />}
              <span>{isExecutiveP4 ? "Revisar Lote Concierge" : "Novo Rascunho"}</span>
            </button>
          </div>
        </header>

        {cmd.workspace && showWelcomeBackCard && (
          <div
            data-testid="dashboard-welcome-back-card"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-outline-variant bg-surface-container-low px-4 py-3 text-xs"
          >
            <div className="space-y-0.5">
              <p className="font-serif text-base font-medium text-on-surface">
                Bom ter-te de volta após {daysSinceLastActivity} dias!
              </p>
              <p className="font-sans text-xs text-on-surface-variant">
                Retoma sem culpa em 30 segundos: regista 1 comentário num contacto ou guarda 1 história rápida.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => cmd.navigate("network")}
                className="min-h-[36px] rounded-md bg-primary px-3 py-1.5 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active"
              >
                Registar 1 comentário
              </button>
              <button
                type="button"
                onClick={() => dismissWelcomeBack(cmd.workspace!.id)}
                className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-1 font-sans text-xs text-on-surface-variant hover:text-on-surface"
              >
                Dispensar
              </button>
            </div>
          </div>
        )}

        {cmd.workspace && activeMilestone && (
          <MilestoneCelebration
            workspaceId={cmd.workspace.id}
            milestoneKey={activeMilestone.milestoneKey}
            title={activeMilestone.title}
            description={activeMilestone.description}
            icon={activeMilestone.icon}
          />
        )}

        {cmd.workspace && (
          <OnboardingChecklist
            workspaceId={cmd.workspace.id}
            persona={cmd.personaKey}
            voiceConfigured={voiceConfiguredForChecklist}
            hasAnyPost={cmd.displayItems.length > 0}
            linkedinConnected={cmd.radar.linkedin.uiState === "active"}
            hasRedactionRules={effectiveNdaActive}
            hasProfileAudit={Boolean(cmd.audit)}
            hideCompletedBanner={showOnboardingMilestone}
            onNavigate={cmd.navigate}
          />
        )}

        {/* Faixa Unificada de Telemetria Operacional */}
        <div
          aria-label="Resumo operacional"
          className="grid grid-cols-2 divide-y divide-outline-variant overflow-hidden rounded-md border border-outline-variant bg-surface-container sm:grid-cols-4 sm:divide-x sm:divide-y-0"
        >
          <button
            type="button"
            onClick={() => scrollSectionIntoView(coverageSectionRef.current)}
            className="flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-container-low"
          >
            <div>
              <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Cobertura 7d
              </span>
              <span className="font-serif text-xl font-normal tabular-nums text-on-surface">
                {cmd.coverage7Days.coveredCount}/{cmd.weeklyGoal}
              </span>
            </div>
            <CalendarDays className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => scrollSectionIntoView(gateSectionRef.current)}
            className={`flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
              unapprovedDraftsCount > 0
                ? "bg-warning/5 hover:bg-warning/10"
                : "hover:bg-surface-container-low"
            }`}
          >
            <div>
              <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Gate Editorial
              </span>
              <span className="font-serif text-xl font-normal tabular-nums text-on-surface">
                {unapprovedDraftsCount} por validar
              </span>
            </div>
            <ShieldCheck className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() =>
              cmd.radar.deliveries.failed + cmd.radar.deliveries.ambiguous > 0
                ? cmd.navigate("queue")
                : void handleSyncClick()
            }
            className={`flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
              cmd.radar.sync.status === "error" || cmd.radar.deliveries.failed + cmd.radar.deliveries.ambiguous > 0
                ? "bg-error/5 hover:bg-error/10"
                : "hover:bg-surface-container-low"
            }`}
          >
            <div className="min-w-0">
              <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Fila &amp; Entregas
              </span>
              <span className="block truncate font-serif text-xl font-normal tabular-nums text-on-surface">
                {cmd.radar.deliveries.ambiguous > 0
                  ? "Confirmação humana pendente"
                  : cmd.radar.deliveries.failed > 0
                    ? `${cmd.radar.deliveries.failed} alerta(s)`
                    : `${cmd.weeklySummary.publishedThisWeek} pub./sem`}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRadarTab("profile")}
            className="flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-container-low"
          >
            <div className="min-w-0">
              <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Perfil &amp; Plano
              </span>
              <span className="block truncate font-serif text-xl font-normal tabular-nums text-on-surface">
                {cmd.audit ? `${cmd.audit.completenessScore}/100` : "—/100"}
                <span className="ml-1.5 font-mono text-xs text-on-surface-variant">
                  · {cmd.credits.unlimited ? "Ilimitado" : `${cmd.credits.balance} cr.`}
                </span>
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* ─── Captura Rápida em 30 Segundos (Entrada sem fricção) ────────────── */}
      {cmd.workspace && (
        <QuickPostCard
          workspace={cmd.workspace}
          store={store}
          accessToken={user?.accessToken}
          leastUsedStory={cmd.radar.storyBank.leastUsed}
          activeNdaCount={activeNdaCount}
          onDraftCreated={(item) => cmd.persistAndValidateDraft(item)}
          onOpenComposer={({ item, topic, body }) => {
            if (!cmd.workspace) return;
            if (item) {
              cmd.setDraft({ item, gate: cmd.evaluateGateForItem(item) });
            } else {
              setHandoffBundle({
                workspaceId: cmd.workspace.id,
                itemId: crypto.randomUUID(),
                topic,
                baseText: body,
                overrides: {},
                enabledPlatforms: ["linkedin"],
                mediaItems: [],
                scheduleAt: "",
                selectedStoryId: null,
              });
            }
            cmd.navigate("composer");
          }}
          onEditInline={(item) => openInlineEditor(item)}
          onOpenArchitect={() => cmd.navigate("architect")}
        />
      )}

      {/* ─── Bloco 2: Hero por Persona + Ação Necessária + Cobertura 7 Dias ─ */}
      <section
        aria-label="Foco editorial e ação necessária"
        className="space-y-4 overflow-hidden rounded-md border border-outline-variant bg-surface-container"
      >
        {isExecutiveP4 && (
          <div
            data-testid="dashboard-p4-concierge-hero"
            className="flex flex-col justify-between gap-4 border-b border-outline-variant bg-surface-container-low px-5 py-4 sm:flex-row sm:items-center"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-xs font-medium text-primary">
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  Modo Concierge · Entrega em Lote
                </span>
                <span className="font-mono text-xs text-on-surface-variant">
                  {activeNdaCount > 0
                    ? `Escudo NDA ativo (${activeNdaCount} regra(s))`
                    : "Escudo NDA pronto a configurar"}
                </span>
              </div>
              <h2 className="font-serif text-xl font-medium text-on-surface">
                Resumo de Lote Executivo
              </h2>
              <p className="font-sans text-xs text-on-surface-variant">
                {readyForBatchCount > 0
                  ? `${readyForBatchCount} publicação(ões) pronta(s) para revisão consolidada e aprovação num único bloco.`
                  : "Gera o teu pacote semanal completo (auditoria, calendário e rascunhos validados) numa única revisão."}
              </p>
            </div>
            <button
              type="button"
              onClick={openConciergePackage}
              className="min-h-[44px] shrink-0 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
            >
              Revisar e aprovar lote
            </button>
          </div>
        )}

        {isPrivacySensitive && (
          <div
            data-testid="dashboard-privacy-hero-banner"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/60 bg-surface-container-low px-5 py-3"
          >
            <div className="flex items-center gap-2.5 text-xs">
              <Lock className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span className="text-on-surface">
                <strong>Proteção de empregador e NDA:</strong>{" "}
                {activeNdaCount > 0
                  ? `${activeNdaCount} regra(s) de confidencialidade aplicada(s) antes de qualquer geração ou publicação.`
                  : "Configura termos confidenciais e empregador atual para blindar todas as publicações."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettingsTargetTab("nda");
                cmd.navigate("settings");
              }}
              className="min-h-[36px] shrink-0 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Gerir Escudo NDA
            </button>
          </div>
        )}

        {isExecutiveP4 && (
          <div className="flex items-center justify-between gap-2 border-b border-outline-variant/50 bg-surface-container px-5 py-2.5 text-xs">
            <span className="text-on-surface-variant">
              Vista executiva focalizada no lote ({cmd.actionQueue.length} decisão(ões) em fila).
            </span>
            <button
              type="button"
              onClick={() => setShowP4Details((v) => !v)}
              aria-expanded={showP4Details}
              className="min-h-[36px] shrink-0 font-semibold text-primary hover:underline"
            >
              {showP4Details ? "Ocultar triagem e agenda 7d" : "Ver triagem e agenda 7d"}
            </button>
          </div>
        )}

        {(!isExecutiveP4 || showP4Details) && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/60 bg-surface-container-low px-5 py-3.5">
          <div>
            <h2 className="font-serif text-xl font-normal text-on-surface">Ação Necessária</h2>
            <p className="font-sans text-xs text-on-surface-variant">
              Triagem por prioridade · Nenhuma publicação sai sem a tua aprovação explícita
            </p>
          </div>
          {cmd.actionQueue.length > 0 && (
            <span className="rounded-full border border-outline-variant bg-surface-container px-2.5 py-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
              {cmd.actionQueue.length} decisão(ões)
            </span>
          )}
        </div>

        {cmd.actionQueue.length === 0 ? (
          <div className="flex items-center justify-between gap-4 px-5 py-5">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
              <div>
                <p className="font-sans text-sm font-medium text-on-surface">
                  Operação editorial em dia
                </p>
                <p className="font-sans text-xs text-on-surface-variant">
                  Sem bloqueios no Gate, falhas de entrega ou lacunas de cobertura nos próximos 7 dias.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (isExecutiveP4 ? openConciergePackage() : cmd.navigate("architect"))}
              className="min-h-[36px] shrink-0 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
            >
              {isExecutiveP4 ? "Abrir Concierge" : "Preparar próximo post"}
            </button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-outline-variant/50">
              {visibleActions.map((action) => (
                <li
                  key={action.id}
                  className="flex flex-col justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-container-low/60 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3 sm:items-center">
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${priorityPillClass(action.priority)}`}
                    >
                      {action.badge}
                    </span>
                    <div className="min-w-0">
                      <p className="font-sans text-sm font-medium text-on-surface">{action.title}</p>
                      <p className="truncate font-sans text-xs text-on-surface-variant">{action.summary}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {action.secondaryLabel && (
                      <button
                        type="button"
                        onClick={() => handleSecondaryAction(action)}
                        className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        {action.secondaryLabel}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleExecuteAction(action)}
                      className={`min-h-[36px] rounded-lg px-3.5 py-1.5 font-sans text-xs font-semibold transition-colors ${
                        action.priority === "P1"
                          ? "bg-primary text-primary-foreground hover:bg-primary-active"
                          : "border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container-high"
                      }`}
                    >
                      {action.primaryLabel}
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {hiddenActionsCount > 0 && (
              <div className="border-t border-outline-variant/50 bg-surface-container-low/60 px-5 py-2 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllActions((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 font-sans text-xs font-semibold text-primary hover:underline"
                >
                  {showAllActions ? (
                    <>
                      <span>Mostrar menos ações</span>
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Ver mais {hiddenActionsCount} oportunidade(s)</span>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}

        {/* Cobertura Editorial (Próximos 7 Dias) integrada ao bloco de cadência */}
        <div
          ref={coverageSectionRef as React.RefObject<HTMLDivElement>}
          aria-label="Cobertura editorial dos próximos 7 dias"
          className="border-t border-outline-variant/60 bg-surface-container-low/40 p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" />
              <h3 className="font-serif text-base font-medium text-on-surface">
                Cobertura Editorial (Próximos 7 Dias)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => cmd.navigate("calendar")}
              className="min-h-[36px] rounded-lg px-2.5 py-1 font-sans text-xs font-semibold text-primary hover:bg-primary/5"
            >
              Abrir calendário
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
            {cmd.coverage7Days.slots.map((slot) => {
              const stateLabel =
                slot.state === "published"
                  ? "Publicado"
                  : slot.state === "scheduled"
                    ? "Agendado"
                    : slot.state === "attention"
                      ? "Atenção"
                      : "+ Agendar";
              const stateClass =
                slot.state === "published"
                  ? "bg-success/15 text-success border-success/30"
                  : slot.state === "scheduled"
                    ? "bg-primary text-primary-foreground border-primary"
                    : slot.state === "attention"
                      ? "bg-error/10 text-error border-error/30"
                      : "border-dashed border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary/40 hover:text-primary";
              return (
                <button
                  key={slot.dateStr}
                  type="button"
                  onClick={() => cmd.navigate(slot.state === "empty" ? "composer" : "calendar")}
                  aria-label={`${slot.dayShort} ${slot.dayNum}: ${stateLabel}${slot.topic ? ` — ${slot.topic}` : ""}`}
                  title={slot.topic ? `${slot.dayShort} ${slot.dayNum}: ${slot.topic}` : `${slot.dayShort} ${slot.dayNum}: ${stateLabel}`}
                  className={`flex min-h-[68px] flex-col items-center justify-between rounded-lg border p-2 transition-colors ${
                    slot.isToday ? "border-primary/60 bg-surface-container-low" : "border-outline-variant bg-surface"
                  }`}
                >
                  <span className="font-mono text-xs text-on-surface-variant">
                    {slot.dayShort} <strong className="text-on-surface">{slot.dayNum}</strong>
                  </span>
                  <span className={`w-full truncate rounded-md border px-1.5 py-0.5 text-center font-mono text-xs font-semibold ${stateClass}`}>
                    {stateLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
          </>
        )}
      </section>

      {/* ─── Blocos 3 e 4: Gate & Pipeline (8) + Radar & Escudo NDA (4) ──── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Bloco 3: Gate + Pipeline */}
        <div className="space-y-6 lg:col-span-8">
          <section
            ref={gateSectionRef}
            aria-label="Validação pelo Gate editorial"
            className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-6"
          >
            {!effectiveGateItem ? (
              <div className="my-auto flex flex-col items-center justify-center px-4 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-outline-variant bg-surface-container-low text-primary">
                  <FileText className="h-6 w-6" />
                </div>
                <h2 className="font-serif text-lg font-medium text-on-surface">Nenhum rascunho em validação</h2>
                <p className="mt-1 max-w-md font-sans text-xs text-on-surface-variant">
                  Ainda não tens rascunhos criados. Cria uma publicação no Arquiteto ou parte de uma história do teu banco.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => cmd.navigate("architect")}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Criar com Arquiteto
                  </button>
                  <button
                    type="button"
                    onClick={() => cmd.navigate("stories")}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                  >
                    Banco de Histórias
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-xl font-medium text-on-surface">
                        {isGateApproved ? "Último rascunho aprovado" : "Rascunho por validar pelo Gate"}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
                        <Sparkles className="h-3 w-3" />
                        {effectiveGateItem.source === "ai_generated" ? "Gerado por IA" : "Autoria própria"}
                      </span>
                    </div>
                    {effectiveGate ? (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                          isGateApproved
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-warning/30 bg-warning/10 text-warning"
                        }`}
                      >
                        Gate editorial: {estadoGate(effectiveGate.status)}
                      </span>
                    ) : (
                      <span className="rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-0.5 font-mono text-xs font-semibold text-on-surface-variant">
                        Gate editorial: Por validar
                      </span>
                    )}
                  </div>

                  {/* Pré-visualização ou Editor Inline com Buffer Local */}
                  {editingItem ? (
                    <div className="mb-4 rounded-md border border-primary/30 bg-surface-container-low p-4">
                      <DraftEditor
                        initialText={editBody}
                        outputType="post"
                        label="Editar Rascunho Executivo"
                        onChange={(t) => setEditBody(t)}
                      />
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleFinishEditing()}
                          disabled={savingDraft}
                          className="min-h-[36px] rounded-lg bg-primary px-3.5 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
                        >
                          {savingDraft ? "A guardar..." : "Concluir Edição"}
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelEditing}
                          disabled={savingDraft}
                          className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                      </div>
                      <MediaGalleryPicker
                        workspaceId={editingItem.workspaceId}
                        postId={editingItem.id}
                      />
                    </div>
                  ) : (
                    <div className="mb-4 space-y-2 rounded-xl border border-outline-variant/60 bg-surface-container-low p-4">
                      {effectiveGateItem.topic && (
                        <h3 className="mb-1 font-serif text-sm font-semibold text-primary">
                          {effectiveGateItem.topic}
                        </h3>
                      )}
                      <p className="whitespace-pre-line font-sans text-sm leading-relaxed text-on-surface">
                        {effectiveGateItem.body || "Sem conteúdo de texto."}
                      </p>
                      {(() => {
                        if (!effectiveGateItem.hashtags || effectiveGateItem.hashtags.length === 0) return null;
                        const bodyHashtags = new Set(
                          (effectiveGateItem.body.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.toLowerCase()),
                        );
                        const extraHashtags = effectiveGateItem.hashtags.filter(
                          (ht) => !bodyHashtags.has(`#${ht.replace(/^#/, "").toLowerCase()}`),
                        );
                        if (extraHashtags.length === 0) return null;
                        return (
                          <div className="flex flex-wrap gap-2 pt-2">
                            {extraHashtags.map((ht) => (
                              <span key={ht} className="font-mono text-xs text-primary">
                                #{ht.replace(/^#/, "")}
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Divulgação Progressiva do Gate: Falhas em destaque + Aprovados colapsados */}
                  {effectiveGate && effectiveGate.checks.length > 0 && (
                    <div className="space-y-3">
                      {failedChecks.length > 0 && (
                        <div className="overflow-hidden rounded-xl border border-warning/35 bg-warning/5">
                          <div className="border-b border-warning/20 px-3.5 py-2">
                            <span className="font-mono text-xs font-semibold text-warning">
                              {failedChecks.length} critério(s) a corrigir antes de publicar
                            </span>
                          </div>
                          <ul className="divide-y divide-warning/15">
                            {failedChecks.map((chk) => (
                              <li
                                key={chk.key}
                                className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center"
                              >
                                <div className="flex items-start gap-2 text-xs">
                                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                                  <span className="text-on-surface-variant">
                                    <strong className="text-on-surface">{rotuloGate(chk.key)}:</strong> {chk.message}
                                  </span>
                                </div>
                                {!editingItem && (
                                  <button
                                    type="button"
                                    onClick={() => handleFixCheckAction(chk.key, effectiveGateItem)}
                                    className="min-h-[36px] shrink-0 rounded-lg border border-outline-variant bg-surface-container px-2.5 py-1 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                                  >
                                    {chk.key === "no_redaction_terms" || chk.key === "no_employer_reference"
                                      ? "Rever Redação"
                                      : chk.key === "evidence_sourced"
                                        ? "Adicionar Evidência"
                                        : "Corrigir no Editor"}
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {passedChecks.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowPassedChecks((v) => !v)}
                            aria-expanded={showPassedChecks}
                            className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-mono text-xs text-success transition-colors hover:bg-surface-container-high"
                          >
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>{passedChecks.length} critério(s) cumprido(s)</span>
                            {showPassedChecks ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {showPassedChecks && (
                            <div className="mt-2 grid grid-cols-1 gap-2 font-sans text-xs text-on-surface-variant md:grid-cols-2">
                              {passedChecks.map((chk) => (
                                <div
                                  key={chk.key}
                                  className="flex items-center gap-2 rounded-lg border border-outline-variant/60 bg-surface-container-low p-2.5"
                                >
                                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                                  <span>
                                    <strong className="text-on-surface">{rotuloGate(chk.key)}:</strong> {chk.message}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/40 pt-4">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${isGateApproved ? "bg-success" : "bg-warning"}`} />
                    <span className="font-mono text-xs text-on-surface-variant">
                      {isGateApproved ? "Pronto para aprovação ou publicação" : "Rascunho por validar pelo Gate"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {effectiveGateItem.status !== "published" && !editingItem && (
                      <button
                        type="button"
                        onClick={() => openInlineEditor(effectiveGateItem)}
                        disabled={savingDraft}
                        className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-50"
                      >
                        Editar
                      </button>
                    )}

                    {isGateApproved && effectiveGateItem.status === "draft" && (
                      <button
                        type="button"
                        onClick={() => void handleApproveDraft(effectiveGateItem)}
                        className="min-h-[36px] rounded-lg border border-success/40 bg-success/10 px-3.5 py-1.5 font-sans text-xs font-semibold text-success transition-colors hover:bg-success/15"
                      >
                        Aprovar para Fila
                      </button>
                    )}

                    {isGateApproved && effectiveGateItem.status !== "published" && (
                      <button
                        type="button"
                        onClick={() => {
                          cmd.setDraft({ item: effectiveGateItem, gate: effectiveGate ?? undefined });
                          cmd.navigate("composer");
                        }}
                        className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        Agendar
                      </button>
                    )}

                    {effectiveGateItem.status !== "published" && (
                      <button
                        type="button"
                        onClick={() => void handleRequestPublish(effectiveGateItem)}
                        disabled={!isGateApproved || savingDraft}
                        title={
                          !isGateApproved
                            ? "O Gate editorial tem de estar aprovado antes de publicar."
                            : undefined
                        }
                        className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Publicar
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Pipeline Ativo de Publicações */}
          <section aria-label="Pipeline ativo de publicações" className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <h2 className="font-serif text-2xl font-normal text-on-surface">
                  Pipeline Ativo de Publicações
                </h2>
                <span className="rounded-full bg-surface-container-low px-2.5 py-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
                  {cmd.displayItems.length} {cmd.displayItems.length === 1 ? "item" : "itens"}
                </span>
              </div>

              <div
                role="tablist"
                aria-label="Filtrar pipeline editorial"
                className="flex flex-wrap items-center gap-1 rounded-xl border border-outline-variant bg-surface-container-low p-1"
              >
                {(
                  [
                    { key: "all", label: `Todos (${cmd.displayItems.length})` },
                    { key: "drafts", label: `Rascunhos (${draftsCount})` },
                    { key: "approved", label: `Aprovados (${approvedCount})` },
                    { key: "scheduled", label: `Agendados (${scheduledCount})` },
                    { key: "published", label: `Publicados (${publishedFilterCount})` },
                  ] as const
                ).map((tab) => {
                  const selected = activeFilter === tab.key;
                  return (
                    <button
                      id={`dashboard-pipeline-tab-${tab.key}`}
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setActiveFilter(tab.key)}
                      onKeyDown={(e) => handlePipelineTabKeyDown(e, tab.key)}
                      className={`min-h-[36px] rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${
                        selected
                          ? "border border-outline-variant bg-surface-container text-primary"
                          : "border border-transparent text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-10 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-outline-variant bg-surface-container text-outline">
                  <Clock className="h-6 w-6" />
                </div>
                <h3 className="font-serif text-lg font-medium text-on-surface">
                  Ainda sem publicações neste filtro
                </h3>
                <p className="mt-1 max-w-sm font-sans text-xs text-on-surface-variant">
                  Cria uma nova publicação no Arquiteto Editorial ou muda o filtro acima.
                </p>
                <button
                  type="button"
                  onClick={() => cmd.navigate("architect")}
                  className="mt-4 flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Criar Primeira Publicação
                </button>
              </div>
            ) : (
              <div className="divide-y divide-outline-variant/50 overflow-hidden rounded-md border border-outline-variant bg-surface-container">
                {filteredItems.map((item) => {
                  const badge = statusBadge(item.status);
                  const evalGate =
                    cmd.activeDraft?.item.id === item.id && cmd.activeDraft.gate
                      ? cmd.activeDraft.gate
                      : cmd.evaluateGateForItem(item);
                  const passedCount = evalGate.checks.filter((c) => c.passed).length;
                  const totalChecks = evalGate.checks.length;
                  const itemGateApproved = evalGate.status === "approved";

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-surface-container-low/50 md:flex-row md:items-center"
                    >
                      <div className="min-w-0 max-w-2xl space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded border px-2 py-0.5 font-mono text-xs ${badge.className}`}>
                            {badge.label}
                          </span>
                          {item.status !== "published" && totalChecks > 0 && (
                            <span
                              className={`rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
                                itemGateApproved
                                  ? "border-success/30 bg-success/10 text-success"
                                  : "border-warning/30 bg-warning/10 text-warning"
                              }`}
                            >
                              {passedCount}/{totalChecks} Gate
                            </span>
                          )}
                          <span className="flex items-center gap-1 font-mono text-xs text-on-surface-variant">
                            {item.status === "scheduled" ? (
                              <>
                                <Clock className="h-3 w-3" />{" "}
                                {item.scheduledFor
                                  ? `Agendado · ${new Date(item.scheduledFor).toLocaleDateString("pt-PT")}`
                                  : "Agendado"}
                              </>
                            ) : (
                              <>
                                <History className="h-3 w-3" />{" "}
                                {new Date(item.updatedAt).toLocaleDateString("pt-PT")}
                              </>
                            )}
                          </span>
                        </div>

                        <h3 className="font-serif text-lg text-on-surface">{item.topic}</h3>
                        <p className="line-clamp-2 font-sans text-xs text-on-surface-variant">{item.body}</p>

                        {item.status === "published" && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 pt-2">
                            <label htmlFor={`dashboard-likes-${item.id}`} className="sr-only">
                              Likes de {item.topic}
                            </label>
                            <input
                              id={`dashboard-likes-${item.id}`}
                              value={engagementInputs[item.id]?.likes ?? ""}
                              onChange={(e) =>
                                setEngagementInputs((prev) => ({
                                  ...prev,
                                  [item.id]: { likes: e.target.value, comments: prev[item.id]?.comments ?? "" },
                                }))
                              }
                              placeholder="Likes"
                              type="number"
                              min={0}
                              className="min-h-[36px] w-20 rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface"
                            />
                            <label htmlFor={`dashboard-comments-${item.id}`} className="sr-only">
                              Comentários de {item.topic}
                            </label>
                            <input
                              id={`dashboard-comments-${item.id}`}
                              value={engagementInputs[item.id]?.comments ?? ""}
                              onChange={(e) =>
                                setEngagementInputs((prev) => ({
                                  ...prev,
                                  [item.id]: { likes: prev[item.id]?.likes ?? "", comments: e.target.value },
                                }))
                              }
                              placeholder="Comentários"
                              type="number"
                              min={0}
                              className="min-h-[36px] w-24 rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRecordEngagement(item.id)}
                              className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
                            >
                              Registar
                            </button>
                            <EngagementSummary itemId={item.id} engagements={cmd.engagements} />
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            cmd.setDraft({ item, gate: evalGate });
                            cmd.navigate("architect");
                          }}
                          className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-secondary/30 bg-secondary/10 px-3 py-1.5 font-sans text-xs font-semibold text-secondary transition-colors hover:bg-secondary/20"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Revisar com IA</span>
                        </button>

                        {item.status !== "published" && (
                          <>
                            <button
                              type="button"
                              onClick={() => openInlineEditor(item)}
                              aria-label={`Editar ${item.topic}`}
                              className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRequestPublish(item)}
                              disabled={!itemGateApproved || savingDraft}
                              title={
                                !itemGateApproved
                                  ? "O Gate editorial tem de estar aprovado antes de publicar."
                                  : undefined
                              }
                              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3.5 py-1.5 font-sans text-xs font-semibold text-primary transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Publicar</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Bloco 4: Radar de Saúde, Momentum Semanal & Escudo NDA */}
        <aside aria-label="Radar de saúde e guardrails" className="space-y-4 lg:col-span-4">
          <WeeklyMomentumRing
            momentum={weeklyMomentum}
            compact
            persona={cmd.personaKey}
            onNavigate={cmd.navigate}
          />

          <EditorialEquityCard compact onNavigate={cmd.navigate} />

          <div
            data-testid="dashboard-nda-shield"
            className="rounded-md border border-outline-variant bg-surface-container p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
                  activeNdaCount > 0
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-warning/30 bg-warning/10 text-warning"
                }`}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="font-sans text-xs font-semibold text-on-surface">
                  {activeNdaCount > 0 ? "Escudo NDA Ativo" : "Escudo NDA por configurar"}
                </p>
                <p className="truncate font-mono text-xs text-on-surface-variant">
                  {activeNdaCount > 0
                    ? `${activeNdaCount} regra(s) de proteção ativa(s)`
                    : "Sem regras NDA configuradas"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettingsTargetTab("nda");
                cmd.navigate("settings");
              }}
              className="min-h-[36px] shrink-0 rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1 font-sans text-xs font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Gerir
            </button>
          </div>

          <div className="overflow-hidden rounded-md border border-outline-variant bg-surface-container">
            <div className="border-b border-outline-variant/60 bg-surface-container-low px-5 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-medium text-on-surface">
                  Radar de Saúde &amp; Guardrails
                </h2>
                <ShieldCheck className="h-4 w-4 text-outline" />
              </div>

              <div
                role="tablist"
                aria-label="Separadores do radar de saúde"
                className="mt-3 grid grid-cols-3 gap-1 rounded-lg border border-outline-variant bg-surface-container p-1"
              >
                {(
                  [
                    { key: "channels", label: "Canais" },
                    { key: "profile", label: "Perfil" },
                    { key: "stories", label: "Histórias" },
                  ] as const
                ).map((t) => {
                  const selected = radarTab === t.key;
                  return (
                    <button
                      id={`dashboard-radar-tab-${t.key}`}
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setRadarTab(t.key)}
                      onKeyDown={(e) => handleRadarTabKeyDown(e, t.key)}
                      className={`min-h-[36px] rounded-md px-2 py-1 font-sans text-xs font-semibold transition-colors ${
                        selected
                          ? "bg-surface-container-low text-primary"
                          : "text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-5">
              {radarTab === "channels" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-sans font-semibold text-on-surface">LinkedIn OAuth</span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-xs ${
                          cmd.radar.linkedin.uiState === "active"
                            ? "bg-success/10 text-success"
                            : cmd.radar.linkedin.uiState === "expiring_soon"
                              ? "bg-warning/10 text-warning"
                              : "bg-surface-container-low text-on-surface-variant"
                        }`}
                      >
                        {cmd.radar.linkedin.uiState === "active"
                          ? "Ligado"
                          : cmd.radar.linkedin.uiState === "expiring_soon"
                            ? "Expira em breve"
                            : cmd.radar.linkedin.uiState === "needs_reconnect"
                              ? "Reautenticar"
                              : "Desligado"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="font-sans font-semibold text-on-surface">Entregas multicanal</span>
                      <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                        {cmd.radar.deliveries.published} env. · {cmd.radar.deliveries.scheduled} ag.
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {cmd.radar.channels.map((ch) => (
                        <span
                          key={ch.platform}
                          className={`rounded border px-2 py-0.5 font-mono text-xs ${
                            ch.status === "connected"
                              ? "border-success/30 bg-success/10 text-success"
                              : ch.status === "error" || ch.status === "expired" || ch.status === "revoked"
                                ? "border-error/30 bg-error/10 text-error"
                                : "border-outline-variant bg-surface-container-low text-on-surface-variant"
                          }`}
                        >
                          {ch.platform}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-outline-variant/50 pt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-sans font-semibold text-on-surface">Sincronização Cloud</span>
                      <span className="font-mono text-xs text-on-surface-variant">
                        {cmd.radar.sync.status === "ok"
                          ? "Sem pendências"
                          : `${Math.max(1, syncPendingTotal)} pendente(s)`}
                      </span>
                    </div>
                    {cmd.radar.sync.lastError && (
                      <p className="mt-1 font-sans text-xs text-error">{cmd.radar.sync.lastError}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSyncClick()}
                        disabled={cmd.syncing}
                        className="min-h-[36px] flex-1 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-50"
                      >
                        Sincronizar
                      </button>
                      <button
                        type="button"
                        onClick={() => cmd.navigate("settings")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Canais</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {radarTab === "profile" && (
                <div className="space-y-4">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <span className="font-serif text-3xl font-semibold tabular-nums text-primary">
                        {cmd.audit ? cmd.audit.completenessScore : "—"}
                      </span>
                      <span className="ml-1 font-mono text-xs text-on-surface-variant">/ 100</span>
                    </div>
                    {cmd.radar.maturity.level && (
                      <span className="rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
                        Maturidade{" "}
                        {
                          (
                            {
                              foundation: "M1 · Fundação do Perfil",
                              solid_profile: "M2 · Consistência Editorial",
                              consistent_content: "M3 · Autoridade Reconhecida",
                              topical_authority: "M4 · Alavanca & Inbound",
                              top_voice_eligible: "M5 · Elegível para Top Voice",
                            } as Record<string, string>
                          )[cmd.radar.maturity.level] ?? cmd.radar.maturity.level
                        }
                      </span>
                    )}
                  </div>

                  {cmd.profile === null ? (
                    <div className="space-y-2 text-xs text-on-surface-variant">
                      <p>Preenche o teu perfil para calcular a auditoria editorial.</p>
                      <button
                        type="button"
                        onClick={goToProfileStudio}
                        className="min-h-[36px] rounded-lg bg-primary px-3.5 py-1.5 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active"
                      >
                        Abrir Estúdio de Perfil
                      </button>
                    </div>
                  ) : (
                    <ul className="space-y-2 font-sans text-xs text-on-surface-variant">
                      <li className="flex items-center gap-2">
                        {cmd.profile.headline && cmd.profile.headline.length > 20 ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span>Headline preenchida</span>
                      </li>
                      <li className="flex items-center gap-2">
                        {cmd.profile.summary && cmd.profile.summary.length > 100 ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span>Resumo preenchido</span>
                      </li>
                      <li className="flex items-center gap-2">
                        {(cmd.profile.skills?.length ?? 0) >= 3 ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span>Competências adicionadas</span>
                      </li>
                      <li className="flex items-center gap-2">
                        {cmd.audit?.weaknesses?.[0] ? (
                          <Circle className="h-4 w-4 shrink-0 text-warning" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                        )}
                        <span>{cmd.audit?.weaknesses?.[0] ?? "Experiência com métricas de impacto"}</span>
                      </li>
                    </ul>
                  )}

                  <div className="flex flex-wrap gap-2 border-t border-outline-variant/50 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleReanalyzeProfile()}
                      disabled={reanalyzing}
                      className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${reanalyzing ? "animate-spin" : ""}`} />
                      <span>{reanalyzing ? "A avaliar..." : "Re-analisar perfil"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={goToProfileStudio}
                      className="min-h-[36px] rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                    >
                      Abrir Estúdio de Perfil
                    </button>
                  </div>
                </div>
              )}

              {radarTab === "stories" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-sans text-on-surface-variant">Histórias registadas</span>
                    <span className="font-mono font-semibold tabular-nums text-on-surface">
                      {cmd.radar.storyBank.total} ({cmd.radar.storyBank.unusedCount} por estrear)
                    </span>
                  </div>

                  {cmd.radar.storyBank.leastUsed ? (
                    <div className="rounded-lg border border-outline-variant/60 bg-surface-container-low p-3">
                      <div className="flex items-center gap-1.5 font-mono text-xs text-primary">
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Sugestão de rotação</span>
                      </div>
                      <p className="mt-1 font-serif text-sm font-medium text-on-surface">
                        {cmd.radar.storyBank.leastUsed.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 font-sans text-xs text-on-surface-variant">
                        {cmd.radar.storyBank.leastUsed.context}
                      </p>
                    </div>
                  ) : (
                    <p className="font-sans text-xs text-on-surface-variant">
                      Ainda não tens histórias guardadas. Regista casos reais para ancorar os teus textos.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => cmd.navigate("stories")}
                    className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                  >
                    <span>Gerir Banco de Histórias</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* ─── Modais: Publicação, Descarte de Edição e Perfil ──────────────── */}
      {publishingItem && (
        <PublishDialog
          item={publishingItem}
          accessToken={cmd.user?.accessToken}
          workspaceName={cmd.workspace?.name}
          targetAccountLabel={
            cmd.radar.linkedin.uiState === "active"
              ? "LinkedIn (conta ligada)"
              : "LinkedIn (simulação)"
          }
          activeNdaRulesCount={activeNdaCount}
          onClose={() => setPublishingItem(null)}
          onPublishedReal={() => {
            void cmd.markItemPublished(publishingItem.id);
            toast.success("Publicado no LinkedIn com sucesso!");
          }}
          onConfirmedManual={(id) => {
            void cmd.markItemPublished(id);
            toast.success("Publicação confirmada e registada.");
          }}
          onGoToSettings={() => cmd.navigate("settings")}
        />
      )}

      <ConfirmDialog
        open={discardInlineConfirmOpen}
        title="Descartar alterações no rascunho?"
        description="Tens alterações não guardadas neste rascunho. Se saíres agora, serão perdidas."
        confirmLabel="Descartar alterações"
        cancelLabel="Continuar a editar"
        variant="warning"
        onConfirm={() => {
          setDiscardInlineConfirmOpen(false);
          setEditingItem(null);
          setEditBody("");
        }}
        onCancel={() => setDiscardInlineConfirmOpen(false)}
      />
    </div>
  );
}

function EngagementSummary({ itemId, engagements }: { itemId: string; engagements: PostEngagement[] }) {
  const mine = engagements.filter((e) => e.contentItemId === itemId);
  if (mine.length === 0) {
    return <span className="font-mono text-xs text-on-surface-variant">sem interações registadas</span>;
  }
  const sorted = [...mine].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const latest = sorted[0]!;
  const latestTotal = latest.likes + latest.comments + latest.shares;
  return (
    <span className="font-mono text-xs tabular-nums text-on-surface-variant" role="status">
      {latest.likes} likes · {latest.comments} coment. · {latest.shares} partilhas ({latestTotal} total)
    </span>
  );
}
