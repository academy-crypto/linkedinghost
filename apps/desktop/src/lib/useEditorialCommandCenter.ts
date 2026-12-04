import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PERSONA_PRESETS,
  PLANS,
  VOLUME_TARGET_POSTS_PER_WEEK,
  runGate,
  type CalendarEntry,
  type Contact,
  type ContentGateResult,
  type ContentItem,
  type IntegrationConnection,
  type KeywordProfile,
  type Lead,
  type MaturityLevel,
  type PersonaType,
  type PlanTier,
  type PostEngagement,
  type Profile,
  type ProfileAudit,
  type PromptEvidence,
  type RedactionRule,
  type StoryBankItem,
  type Workspace,
} from "@ghost/domain";
import { useAppStore, type Page, type SessionUser } from "./appState";
import { LEAD_STATUS_LABELS_PT } from "./urlSafety";
import {
  CHANNEL_PLATFORMS,
  computeDeliveryInsights,
  listChannelConnections,
  listPublishTargets,
  retryPublishTarget,
  type ChannelConnection,
  type ChannelConnectionStatus,
  type ChannelPlatform,
  type ChannelTransport,
  type DeliveryInsights,
  type PublishTargetRecord,
} from "./multichannelService";
import { isDeliveryWorkerConfigured, listLiveConnections } from "./channelOAuthService";
import { formatDateLocal, mondayOfLocalWeek, weekKeyFromDateStr } from "./dates";
import { linkedInConnectionState, type LinkedInConnectionUiState } from "./linkedinConnect";
import { suggestNextAction } from "./networkingSuggestions";
import { listUnrecoverableOutboxEntries, type AppStore } from "./store";
import { friendlySyncError } from "./syncErrors";
import { runSync } from "./syncService";
import { useRetentionPreferencesStore } from "../stores/retentionPreferences";

export type ActionPriority = "P1" | "P2" | "P3";

export type CommandActionKind =
  | "resolve_ambiguous_target"
  | "resolve_ambiguous_calendar"
  | "retry_failed_target"
  | "fix_sync_or_dead_outbox"
  | "reconnect_linkedin"
  | "fix_channel_connection"
  | "fix_blocked_gate_draft"
  | "fill_7d_coverage_gap"
  | "approve_or_schedule_ready"
  | "review_concierge_batch"
  | "complete_profile_audit"
  | "refill_credits_or_quota"
  | "connect_warmed_contact"
  | "followup_priority_lead"
  | "draft_from_least_used_story";

export interface CommandActionDescriptor {
  id: string;
  priority: ActionPriority;
  kind: CommandActionKind;
  badge: string;
  title: string;
  summary: string;
  primaryLabel: string;
  secondaryLabel?: string;
  targetId?: string;
  targetPage?: Page;
}

export interface DayCoverageSlot {
  dateStr: string;
  dayShort: string;
  dayNum: string;
  isToday: boolean;
  state: "published" | "scheduled" | "attention" | "empty";
  entriesCount: number;
  topic: string | null;
}

export interface Engagement30dSummary {
  hasImpressions: boolean;
  ratePercent: string | null;
  avgInteractionsPerPost: string | null;
  trackedPostsCount: number;
  totalInteractions: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
}

export interface EditorialGateFocus {
  item: ContentItem | null;
  gate: ContentGateResult | null;
  failedChecks: ContentGateResult["checks"];
  passedChecks: ContentGateResult["checks"];
  isGateApproved: boolean;
}

export interface HealthChannelsRadar {
  sync: {
    pendingOutbox: number;
    deadOutboxCount: number;
    unrecoverableCount: number;
    lastFailedCount: number;
    lastError: string | null;
    status: "ok" | "pending" | "error";
  };
  linkedin: {
    uiState: LinkedInConnectionUiState;
    expiresAt: string | null;
    profileName: string | null;
  };
  channels: Array<{
    platform: ChannelPlatform;
    status: ChannelConnectionStatus | "disconnected";
    transport: ChannelTransport | null;
    handle: string | null;
  }>;
  deliveries: DeliveryInsights;
  maturity: {
    level: MaturityLevel | null;
    auditScore: number | null;
    ssi: number | null;
    missingCriteriaCount: number;
  };
  storyBank: {
    total: number;
    unusedCount: number;
    leastUsed: StoryBankItem | null;
  };
}

const PT_DAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function buildUpdatedDraftItem(item: ContentItem, bodyText: string): ContentItem {
  const trimmed = bodyText.trim();
  const paragraphs = trimmed.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const hook = paragraphs[0] ?? trimmed;
  const conclusion = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1]! : hook;
  const development = paragraphs.length > 2 ? paragraphs.slice(1, -1).join("\n\n") : hook;
  const lines = trimmed
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const lastLine = lines[lines.length - 1] ?? "";
  const cta = lastLine.includes("?") ? lastLine : (item.cta ?? "");
  const hashtags = Array.from(new Set(trimmed.match(/#[\p{L}\p{N}_]+/gu) ?? []));
  return {
    ...item,
    body: bodyText,
    structure: trimmed
      ? {
          hook: hook.slice(0, 300),
          development: development.slice(0, 4000),
          conclusion: conclusion.slice(0, 500),
        }
      : item.structure,
    cta: cta.slice(0, 300),
    hashtags,
    updatedAt: new Date().toISOString(),
  };
}

/** Calcula publicações da semana atual vs semana anterior (hora local). */
export function computeWeeklySummary(items: ContentItem[], now: Date = new Date()) {
  const monday = mondayOfLocalWeek(now);
  const startOfLastWeek = new Date(monday);
  startOfLastWeek.setDate(startOfLastWeek.getDate() - 7);
  const nextMonday = new Date(monday);
  nextMonday.setDate(nextMonday.getDate() + 7);

  let publishedThisWeek = 0;
  let publishedLastWeek = 0;

  for (const item of items) {
    if (item.status !== "published" || !item.publishedAt) continue;
    const d = new Date(item.publishedAt);
    if (Number.isNaN(d.getTime())) continue;
    if (d >= monday && d < nextMonday) {
      publishedThisWeek += 1;
    } else if (d >= startOfLastWeek && d < monday) {
      publishedLastWeek += 1;
    }
  }

  return {
    publishedThisWeek,
    publishedLastWeek,
    weekTrend: publishedThisWeek - publishedLastWeek,
  };
}

/** Calcula métricas dos últimos 30 dias deduplicando pela leitura mais recente por post. */
export function computeEngagement30d(
  engagements: PostEngagement[],
  now: Date = new Date(),
): Engagement30dSummary {
  const cutoffMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const latestByItem = new Map<string, PostEngagement>();

  for (const row of engagements) {
    const t = new Date(row.recordedAt).getTime();
    if (Number.isNaN(t) || t < cutoffMs) continue;
    const existing = latestByItem.get(row.contentItemId);
    if (!existing || new Date(existing.recordedAt).getTime() < t) {
      latestByItem.set(row.contentItemId, row);
    }
  }

  const deduped = [...latestByItem.values()];
  if (deduped.length === 0) {
    return {
      hasImpressions: false,
      ratePercent: null,
      avgInteractionsPerPost: null,
      trackedPostsCount: 0,
      totalInteractions: 0,
      totalLikes: 0,
      totalComments: 0,
      totalShares: 0,
    };
  }

  let totalLikes = 0;
  let totalComments = 0;
  let totalShares = 0;
  let totalImpressions = 0;

  for (const e of deduped) {
    totalLikes += e.likes ?? 0;
    totalComments += e.comments ?? 0;
    totalShares += e.shares ?? 0;
    totalImpressions += e.impressions ?? 0;
  }

  const totalInteractions = totalLikes + totalComments + totalShares;
  const hasImpressions = totalImpressions > 0;

  return {
    hasImpressions,
    ratePercent: hasImpressions ? ((totalInteractions / totalImpressions) * 100).toFixed(1) : null,
    avgInteractionsPerPost: !hasImpressions ? (totalInteractions / deduped.length).toFixed(1) : null,
    trackedPostsCount: deduped.length,
    totalInteractions,
    totalLikes,
    totalComments,
    totalShares,
  };
}

/** Constrói janela móvel de 7 dias [hoje .. hoje+6] combinando calendário, targets e itens publicados. */
export function buildCoverage7Days(params: {
  now?: Date;
  items: ContentItem[];
  calendarEntries: CalendarEntry[];
  publishTargets: PublishTargetRecord[];
}): {
  slots: DayCoverageSlot[];
  scheduledNext7Days: number;
  coveredCount: number;
  attentionCount: number;
} {
  const base = params.now ?? new Date();
  const todayStr = formatDateLocal(base);

  const slots: DayCoverageSlot[] = [];
  let scheduledNext7Days = 0;
  let coveredCount = 0;
  let attentionCount = 0;

  for (let offset = 0; offset < 7; offset += 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    const dateStr = formatDateLocal(d);
    const dayShort = PT_DAYS_SHORT[d.getDay()] ?? "";
    const dayNum = String(d.getDate()).padStart(2, "0");

    const dayEntries = params.calendarEntries.filter((e) => formatDateLocal(e.scheduledFor) === dateStr);
    const dayTargets = params.publishTargets.filter(
      (t) => t.scheduledFor && formatDateLocal(t.scheduledFor) === dateStr && t.status !== "canceled",
    );
    const dayPublishedItems = params.items.filter(
      (i) => i.status === "published" && i.publishedAt && formatDateLocal(i.publishedAt) === dateStr,
    );
    const dayScheduledItems = params.items.filter(
      (i) => i.status === "scheduled" && i.scheduledFor && formatDateLocal(i.scheduledFor) === dateStr,
    );

    const hasAttention =
      dayEntries.some((e) => Boolean(e.publishError)) ||
      dayTargets.some((t) => t.status === "failed" || t.status === "ambiguous");
    const hasPublished =
      dayPublishedItems.length > 0 ||
      dayEntries.some((e) => e.status === "published") ||
      dayTargets.some((t) => t.status === "published");
    const hasScheduled =
      dayScheduledItems.length > 0 ||
      dayEntries.some((e) => e.status === "scheduled" || e.status === "draft") ||
      dayTargets.some((t) => t.status === "scheduled" || t.status === "pending" || t.status === "publishing");

    let state: DayCoverageSlot["state"] = "empty";
    if (hasAttention) {
      state = "attention";
      attentionCount += 1;
    } else if (hasPublished) {
      state = "published";
      coveredCount += 1;
    } else if (hasScheduled) {
      state = "scheduled";
      scheduledNext7Days += 1;
      coveredCount += 1;
    }

    const topic =
      dayEntries[0]?.topic ??
      dayTargets[0]?.contentTopic ??
      dayPublishedItems[0]?.topic ??
      dayScheduledItems[0]?.topic ??
      null;

    slots.push({
      dateStr,
      dayShort,
      dayNum,
      isToday: dateStr === todayStr,
      state,
      entriesCount: Math.max(dayEntries.length, dayTargets.length, dayPublishedItems.length, dayScheduledItems.length),
      topic,
    });
  }

  return { slots, scheduledNext7Days, coveredCount, attentionCount };
}

/** Seleciona o rascunho em foco para o Gate (respeitando draft em memória e recuperando após F5). */
export function selectGateFocus(params: {
  activeDraft: { item: ContentItem; gate?: ContentGateResult } | null;
  items: ContentItem[];
  evaluateGate: (item: ContentItem) => ContentGateResult;
}): EditorialGateFocus {
  if (params.activeDraft?.item) {
    const gate = params.activeDraft.gate ?? params.evaluateGate(params.activeDraft.item);
    return {
      item: params.activeDraft.item,
      gate,
      failedChecks: gate.checks.filter((c) => !c.passed),
      passedChecks: gate.checks.filter((c) => c.passed),
      isGateApproved: gate.status === "approved",
    };
  }

  const nonPublished = params.items
    .filter((i) => i.status !== "published")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const candidate = nonPublished[0] ?? params.items[0] ?? null;

  if (!candidate) {
    return {
      item: null,
      gate: null,
      failedChecks: [],
      passedChecks: [],
      isGateApproved: false,
    };
  }

  const gate = params.evaluateGate(candidate);
  return {
    item: candidate,
    gate,
    failedChecks: gate.checks.filter((c) => !c.passed),
    passedChecks: gate.checks.filter((c) => c.passed),
    isGateApproved: gate.status === "approved",
  };
}

/** Gera fila de ações priorizadas (P1 -> P2 -> P3) sem nunca automatizar publicação (RF-05). */
export function buildActionQueue(params: {
  persona: PersonaType;
  weeklyGoal: number;
  covered7Days: number;
  gateFocus: EditorialGateFocus;
  publishTargets: PublishTargetRecord[];
  dueEntries: CalendarEntry[];
  sync: HealthChannelsRadar["sync"];
  linkedinUiState: LinkedInConnectionUiState;
  channels: HealthChannelsRadar["channels"];
  auditScore: number | null;
  profile: Profile | null;
  credits: { unlimited: boolean; balance: number };
  contacts: Contact[];
  leads: Lead[];
  stories: StoryBankItem[];
  pausedUntil?: string | null;
  nowIso?: string;
}): CommandActionDescriptor[] {
  const queue: CommandActionDescriptor[] = [];
  const nowIso = params.nowIso ?? new Date().toISOString();
  const pausedUntilMs = params.pausedUntil ? new Date(params.pausedUntil).getTime() : NaN;
  const nowMs = new Date(nowIso).getTime();
  const isPaused =
    Number.isFinite(pausedUntilMs) && Number.isFinite(nowMs) && pausedUntilMs > nowMs;

  // P1: Entregas ambíguas (RF-05 confirmação humana obrigatória)
  const ambiguousTarget = params.publishTargets.find((t) => t.status === "ambiguous");
  if (ambiguousTarget) {
    queue.push({
      id: `ambiguous-target-${ambiguousTarget.id}`,
      priority: "P1",
      kind: "resolve_ambiguous_target",
      badge: "Prioritário · Confirmação",
      title: `Confirmar entrega incerta (${ambiguousTarget.platform})`,
      summary: ambiguousTarget.contentTopic
        ? `"${ambiguousTarget.contentTopic}" precisa da tua confirmação manual antes de reenviar.`
        : "Uma entrega ficou em estado incerto e aguarda confirmação humana.",
      primaryLabel: "Rever na Fila",
      targetId: ambiguousTarget.id,
      targetPage: "queue",
    });
  }

  const ambiguousCal = params.dueEntries.find((e) => Boolean(e.publishError) || (e.publishAttemptCount ?? 0) >= 5);
  if (ambiguousCal) {
    queue.push({
      id: `ambiguous-cal-${ambiguousCal.id}`,
      priority: "P1",
      kind: "resolve_ambiguous_calendar",
      badge: "Prioritário · Calendário",
      title: ambiguousCal.topic ? `Entrega bloqueada: "${ambiguousCal.topic}"` : "Entrada agendada com erro",
      summary: ambiguousCal.publishError ?? "Excedeu tentativas de envio no calendário e aguarda decisão.",
      primaryLabel: "Abrir Calendário",
      targetId: ambiguousCal.id,
      targetPage: "calendar",
    });
  }

  // P1: Entrega falhada na fila
  const failedTarget = params.publishTargets.find((t) => t.status === "failed");
  if (failedTarget) {
    queue.push({
      id: `failed-target-${failedTarget.id}`,
      priority: "P1",
      kind: "retry_failed_target",
      badge: "Prioritário · Entrega",
      title: `Falha ao entregar para ${failedTarget.platform}`,
      summary: failedTarget.errorMessage ?? "O envio falhou. Podes tentar novamente ou reagendar na Fila.",
      primaryLabel: "Tentar de novo",
      secondaryLabel: "Ver Fila",
      targetId: failedTarget.id,
      targetPage: "queue",
    });
  }

  // P1: Sync pendente ou erro de outbox
  if (params.sync.status !== "ok") {
    const pendingTotal = Math.max(params.sync.pendingOutbox, params.sync.lastFailedCount);
    const deadTotal = params.sync.deadOutboxCount + params.sync.unrecoverableCount;
    queue.push({
      id: "sync-issue",
      priority: "P1",
      kind: "fix_sync_or_dead_outbox",
      badge: "Prioritário",
      title:
        deadTotal > 0
          ? `${deadTotal} alteração(ões) com falha permanente de sincronização`
          : `${pendingTotal} alteração(ões) local(is) por sincronizar`,
      summary: params.sync.lastError ?? "Sincroniza agora para manter os dados alinhados entre desktop e cloud.",
      primaryLabel: "Sincronizar agora",
    });
  }

  // P1: LinkedIn OAuth ou outros canais desconectados/expirados
  if (params.linkedinUiState === "needs_reconnect" || params.linkedinUiState === "expiring_soon") {
    queue.push({
      id: "linkedin-oauth",
      priority: "P1",
      kind: "reconnect_linkedin",
      badge: "Prioritário · Canal",
      title:
        params.linkedinUiState === "expiring_soon"
          ? "Ligação ao LinkedIn expira em menos de 24 horas"
          : "Ligação ao LinkedIn precisa de reautenticação",
      summary: "Renova a autorização nas Definições para evitar bloqueios ao publicar ou agendar.",
      primaryLabel: "Reconectar LinkedIn",
      targetPage: "settings",
    });
  }

  const brokenChannel = params.channels.find(
    (c) => c.status === "error" || c.status === "expired" || c.status === "revoked",
  );
  if (brokenChannel) {
    queue.push({
      id: `channel-${brokenChannel.platform}`,
      priority: "P1",
      kind: "fix_channel_connection",
      badge: "Prioritário · Multicanal",
      title: `Canal ${brokenChannel.platform} em estado ${brokenChannel.status}`,
      summary: "Liga novamente este canal antes de agendar variantes multicanal.",
      primaryLabel: "Gerir canais",
      targetPage: "settings",
    });
  }

  // P1: Rascunho ativo bloqueado no Gate
  if (params.gateFocus.item && params.gateFocus.item.status !== "published" && !params.gateFocus.isGateApproved) {
    const failsCount = params.gateFocus.failedChecks.length;
    queue.push({
      id: `gate-draft-${params.gateFocus.item.id}`,
      priority: "P1",
      kind: "fix_blocked_gate_draft",
      badge: "Prioritário · Gate",
      title: `"${params.gateFocus.item.topic || "Rascunho atual"}" retido por ${failsCount || "alguns"} critério(s)`,
      summary:
        params.gateFocus.failedChecks[0]?.message ??
        "Rever critérios editoriais e evidências para desbloquear aprovação e publicação.",
      primaryLabel: "Corrigir no Editor",
      secondaryLabel: "Refinar com IA",
      targetId: params.gateFocus.item.id,
    });
  }

  // P2: Cobertura de 7 dias abaixo da meta semanal (suprimido em Modo Pausa ativo)
  if (!isPaused && params.covered7Days < params.weeklyGoal) {
    const missing = params.weeklyGoal - params.covered7Days;
    queue.push({
      id: "coverage-7d-gap",
      priority: "P2",
      kind: "fill_7d_coverage_gap",
      badge: "Cobertura semanal",
      title: `Próximos 7 dias com ${params.covered7Days} de ${params.weeklyGoal} publicações`,
      summary: `Falta(m) ${missing} slot(s) para cumprir a cadência semanal configurada.`,
      primaryLabel: "Agendar no Calendário",
      targetPage: "calendar",
    });
  }

  // P2: Rascunho aprovado pelo Gate mas ainda em estado "draft" (RF-05)
  if (
    params.gateFocus.item &&
    params.gateFocus.item.status === "draft" &&
    params.gateFocus.isGateApproved
  ) {
    queue.push({
      id: `ready-to-approve-${params.gateFocus.item.id}`,
      priority: "P2",
      kind: "approve_or_schedule_ready",
      badge: "Pronto para aprovar",
      title: `"${params.gateFocus.item.topic}" passou no Gate editorial`,
      summary: "Podes aprovar para a fila ou agendar a publicação com confirmação humana.",
      primaryLabel: "Aprovar para Fila",
      secondaryLabel: "Agendar",
      targetId: params.gateFocus.item.id,
    });
  }

  // P2: Modo Concierge para P4/P5 (entrega em lote)
  if (PERSONA_PRESETS[params.persona]?.deliveryMode === "bulk" && params.covered7Days < params.weeklyGoal) {
    queue.push({
      id: "concierge-batch",
      priority: "P2",
      kind: "review_concierge_batch",
      badge: "P2 · Concierge",
      title: "Preparar lote editorial semanal no Modo Concierge",
      summary: "Gera e revê calendário e rascunhos da semana numa única aprovação consolidada.",
      primaryLabel: "Abrir Concierge",
      targetPage: "concierge",
    });
  }

  // P2: Perfil incompleto ou auditoria < 70
  if (params.profile === null || (params.auditScore !== null && params.auditScore < 70)) {
    queue.push({
      id: "profile-audit",
      priority: "P2",
      kind: "complete_profile_audit",
      badge: "P2 · Perfil",
      title:
        params.profile === null
          ? "Perfil executivo por preencher"
          : `Auditoria do perfil a ${params.auditScore}/100`,
      summary: "Completa headline, resumo, competências e evidências para reforçar o posicionamento.",
      primaryLabel: "Completar perfil",
    });
  }

  // P2: Créditos baixos (apenas planos com limite)
  if (!params.credits.unlimited && params.credits.balance <= 2) {
    queue.push({
      id: "low-credits",
      priority: "P2",
      kind: "refill_credits_or_quota",
      badge: "P2 · Créditos",
      title: `Saldo reduzido (${params.credits.balance} créditos restantes)`,
      summary: "Carrega créditos ou revê o plano para não travar gerações no Arquiteto.",
      primaryLabel: "Gerir créditos",
      targetPage: "billing",
    });
  }

  // P3: Contactos prontos para convite de ligação
  const readyContacts = params.contacts.filter((c) => {
    if (c.connectionPhase !== "commenting" && c.connectionPhase !== "observing") return false;
    return suggestNextAction(c, nowIso).allowed;
  });
  if (readyContacts.length > 0) {
    queue.push({
      id: "contacts-ready",
      priority: "P3",
      kind: "connect_warmed_contact",
      badge: "P3 · Rede",
      title: `${readyContacts.length} contacto(s) prontos para pedido de ligação`,
      summary: `Ex.: ${readyContacts[0]!.name} cumpriu os critérios de abordagem ética.`,
      primaryLabel: "Abrir Rede & Pipeline",
      targetPage: "contacts",
    });
  }

  // P3: Leads Tier 1 ativos
  const hotLeads = params.leads.filter(
    (l) => l.tier === 1 && (l.status === "new" || l.status === "nurturing" || l.status === "qualified"),
  );
  if (hotLeads.length > 0) {
    queue.push({
      id: "leads-tier1",
      priority: "P3",
      kind: "followup_priority_lead",
      badge: "P3 · CRM",
      title: `${hotLeads.length} lead(s) prioritária(s) aguarda(m) seguimento`,
      summary: `${hotLeads[0]!.name} está na etapa "${LEAD_STATUS_LABELS_PT[hotLeads[0]!.status]}".`,
      primaryLabel: "Abrir Pipeline",
      targetPage: "leads",
    });
  }

  // P3: Histórias por estrear no Story Bank
  const unusedStories = params.stories.filter((s) => s.reuseCount === 0);
  if (unusedStories.length > 0) {
    queue.push({
      id: "unused-stories",
      priority: "P3",
      kind: "draft_from_least_used_story",
      badge: "P3 · Histórias",
      title: `${unusedStories.length} história(s) por estrear no Banco de Histórias`,
      summary: `Sugestão pronta: "${unusedStories[0]!.title}".`,
      primaryLabel: "Criar com História",
      targetPage: "stories",
    });
  }

  return queue;
}

export function useEditorialCommandCenter() {
  const store: AppStore = useAppStore((s) => s.store);
  const workspace = useAppStore((s) => s.workspace);
  const user: SessionUser | null = useAppStore((s) => s.user);
  const activeDraftState = useAppStore((s) => s.draft);
  const auditInStore = useAppStore((s) => s.audit);
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const lastSync = useAppStore((s) => s.lastSync);
  const setAudit = useAppStore((s) => s.setAudit);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const setLastSync = useAppStore((s) => s.setLastSync);
  const setWorkspace = useAppStore((s) => s.setWorkspace);

  const epochRef = useRef(0);

  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [activePlan, setActivePlan] = useState<PlanTier>("free");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [latestAudit, setLatestAudit] = useState<ProfileAudit | null>(null);
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [evidence, setEvidence] = useState<PromptEvidence[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>([]);
  const [dueEntries, setDueEntries] = useState<CalendarEntry[]>([]);
  const [publishTargets, setPublishTargets] = useState<PublishTargetRecord[]>([]);
  const [linkedinConn, setLinkedinConn] = useState<IntegrationConnection | null>(null);
  const [channelConnections, setChannelConnections] = useState<ChannelConnection[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [maturityLevel, setMaturityLevel] = useState<MaturityLevel | null>(null);
  const [ssiScore, setSsiScore] = useState<number | null>(null);
  const [missingCriteriaCount, setMissingCriteriaCount] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);

  const activeDraft = activeDraftState && activeDraftState.item.workspaceId === workspace?.id
    ? activeDraftState
    : null;

  const loadWorkspaceData = useCallback(async () => {
    const epoch = ++epochRef.current;
    // Reset síncrono imediato para evitar fuga visual entre workspaces
    setItems([]);
    setEngagements([]);
    setCreditBalance(0);
    setActivePlan("free");
    setProfile(null);
    setLatestAudit(null);
    setKeywordProfile(null);
    setRedactionRules([]);
    setEvidence([]);
    setCalendarEntries([]);
    setDueEntries([]);
    setPublishTargets([]);
    setLinkedinConn(null);
    setChannelConnections([]);
    setContacts([]);
    setLeads([]);
    setStories([]);
    setMaturityLevel(null);
    setSsiScore(null);
    setMissingCriteriaCount(0);

    if (!workspace) {
      setWorkspaces([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const wsId = workspace.id;
    const now = new Date();
    const todayStr = formatDateLocal(now);
    const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6);
    const weekKeys = Array.from(
      new Set([weekKeyFromDateStr(todayStr), weekKeyFromDateStr(formatDateLocal(endDate))]),
    );
    const nowIso = now.toISOString();

    if (workspace.voice.pausedUntil !== undefined) {
      useRetentionPreferencesStore
        .getState()
        .syncPauseFromWorkspace(wsId, workspace.voice.pausedUntil);
    }
    const pausedUntil =
      workspace.voice.pausedUntil ??
      useRetentionPreferencesStore.getState().pausedUntilByWorkspace[wsId] ??
      null;

    const useLiveWorker = isDeliveryWorkerConfigured() && !user?.demo;

    const settled = await Promise.allSettled([
      store.listContent(wsId),
      store.listEngagements(wsId),
      store.getCreditBalance(wsId),
      store.getActivePlan(wsId),
      store.getProfile(wsId),
      store.getLatestAudit(wsId),
      store.getKeywordProfile(wsId),
      store.listRedactionRules(wsId),
      store.listEvidence(wsId),
      store.listAllWorkspaces(),
      Promise.all(weekKeys.map((wk) => store.listCalendarWeek(wsId, wk))),
      store.entriesDue(wsId, nowIso),
      listPublishTargets(wsId),
      store.getLinkedInConnection(wsId),
      useLiveWorker
        ? listLiveConnections(wsId, user?.accessToken ? { accessToken: user.accessToken } : undefined).catch(() =>
            listChannelConnections(wsId),
          )
        : listChannelConnections(wsId),
      store.listContacts(wsId),
      store.listLeads(wsId),
      store.listStories(wsId),
      store.getMaturityPrefs(wsId),
      store.computeMaturity(wsId, { now: nowIso, pausedUntil }),
    ]);

    if (epochRef.current !== epoch) return;

    const val = <T,>(idx: number, fallback: T): T => {
      const res = settled[idx];
      return res && res.status === "fulfilled" ? (res.value as T) : fallback;
    };

    const loadedItems = val<ContentItem[]>(0, []);
    const loadedEngagements = val<PostEngagement[]>(1, []);
    const loadedBalance = val<number>(2, 0);
    const loadedPlan = val<PlanTier>(3, "free");
    const loadedProfile = val<Profile | null>(4, null);
    const loadedAudit = val<ProfileAudit | null>(5, null);
    const loadedKw = val<KeywordProfile | null>(6, null);
    const loadedRules = val<RedactionRule[]>(7, []);
    const loadedEvidence = val<Array<{ claim: string; number: string; source: string; date: string }>>(8, []);
    const loadedWorkspaces = val<Workspace[]>(9, []);
    const localWorkspaces = typeof store.listLocalWorkspaces === "function" ? store.listLocalWorkspaces() : [];
    const workspaceMap = new Map<string, Workspace>();
    for (const w of [workspace, ...localWorkspaces, ...loadedWorkspaces]) {
      if (w) workspaceMap.set(w.id, w);
    }
    const mergedWorkspaces = [...workspaceMap.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-PT"));
    const loadedWeekMatrix = val<CalendarEntry[][]>(10, []);
    const loadedDue = val<CalendarEntry[]>(11, []);
    const loadedTargets = val<PublishTargetRecord[]>(12, []);
    const loadedLinkedIn = val<IntegrationConnection | null>(13, null);
    const loadedChannels = val<ChannelConnection[]>(14, []);
    const loadedContacts = val<Contact[]>(15, []);
    const loadedLeads = val<Lead[]>(16, []);
    const loadedStories = val<StoryBankItem[]>(17, []);
    const loadedMaturityPrefs = val<{ selfReportedSSI: number | null }>(18, { selfReportedSSI: null });
    const loadedMaturity = val<{ level: MaturityLevel; missingToNext: string[] } | null>(19, null);

    setItems(loadedItems);
    setEngagements(loadedEngagements);
    setCreditBalance(loadedBalance);
    setActivePlan(loadedPlan);
    setProfile(loadedProfile);
    setLatestAudit(loadedAudit);
    if (loadedAudit && !useAppStore.getState().audit) {
      setAudit(loadedAudit);
    }
    setKeywordProfile(loadedKw);
    setRedactionRules(loadedRules);
    setEvidence(
      loadedEvidence.map((e) => ({
        claim: e.claim,
        number: e.number,
        source: e.source,
        date: e.date,
      })),
    );
    setWorkspaces(mergedWorkspaces);

    const calMap = new Map<string, CalendarEntry>();
    for (const list of loadedWeekMatrix) {
      for (const entry of list) calMap.set(entry.id, entry);
    }
    setCalendarEntries([...calMap.values()]);
    setDueEntries(loadedDue);
    setPublishTargets(loadedTargets);
    setLinkedinConn(loadedLinkedIn);
    setChannelConnections(loadedChannels);
    setContacts(loadedContacts);
    setLeads(loadedLeads);
    setStories(loadedStories);
    setSsiScore(loadedMaturityPrefs.selfReportedSSI);
    setMaturityLevel(loadedMaturity?.level ?? null);
    setMissingCriteriaCount(loadedMaturity?.missingToNext?.length ?? 0);
    setLoading(false);
  }, [workspace?.id, user?.id, user?.demo, user?.accessToken, store, setAudit]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!isPlatformAdmin) {
      setPendingRequests(0);
      return;
    }
    let cancelled = false;
    store
      .listBillingRequests()
      .then((reqs) => {
        if (!cancelled) setPendingRequests(reqs.filter((r) => r.status === "pending").length);
      })
      .catch(() => {
        if (!cancelled) setPendingRequests(0);
      });
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin, workspace?.id, store]);

  const effectiveAudit = useMemo(() => {
    if (auditInStore && auditInStore.workspaceId === workspace?.id) return auditInStore;
    return latestAudit;
  }, [auditInStore, latestAudit, workspace?.id]);

  const displayItems: ContentItem[] = useMemo(() => {
    if (items.length > 0) return items;
    if (activeDraft?.item) return [activeDraft.item];
    return [];
  }, [items, activeDraft?.item]);

  const evaluateGateForItem = useCallback(
    (
      item: ContentItem,
      kw: KeywordProfile | null = keywordProfile,
      rules: RedactionRule[] = redactionRules,
      ev: PromptEvidence[] = evidence,
    ): ContentGateResult => {
      return runGate({
        content: item,
        keywordProfile: { priorityKeywords: kw?.priorityKeywords ?? [] },
        redactionRules: rules,
        language: workspace?.voice.language ?? "pt-PT",
        evidence: ev,
      });
    },
    [keywordProfile, redactionRules, evidence, workspace?.voice.language],
  );

  const gateFocus = useMemo(
    () =>
      selectGateFocus({
        activeDraft,
        items: displayItems,
        evaluateGate: evaluateGateForItem,
      }),
    [activeDraft, displayItems, evaluateGateForItem],
  );

  const weeklySummary = useMemo(() => computeWeeklySummary(displayItems), [displayItems]);
  const engagement30d = useMemo(() => computeEngagement30d(engagements), [engagements]);

  const coverage7Days = useMemo(
    () =>
      buildCoverage7Days({
        items: displayItems,
        calendarEntries,
        publishTargets,
      }),
    [displayItems, calendarEntries, publishTargets],
  );

  const personaKey: PersonaType = (workspace?.persona as PersonaType) || "P2";
  const personaLabel = PERSONA_PRESETS[personaKey]?.label ?? "Gestor de nível médio";
  const weeklyGoal = VOLUME_TARGET_POSTS_PER_WEEK[workspace?.voice.volume ?? "medium"] ?? 2;

  const credits = useMemo(() => {
    const limit = PLANS[activePlan].limits.aiCredits;
    const unlimited = limit < 0;
    const percentAvailable = unlimited
      ? null
      : limit > 0
        ? Math.max(0, Math.min(100, Math.round((creditBalance / limit) * 100)))
        : 0;
    return {
      unlimited,
      balance: creditBalance,
      percentAvailable,
      planLabel: PLANS[activePlan].label,
    };
  }, [activePlan, creditBalance]);

  const radar: HealthChannelsRadar = useMemo(() => {
    const unrecoverable = listUnrecoverableOutboxEntries(user?.id ?? null);
    const pendingOutbox = store.outboxCount;
    const deadOutboxCount = store.deadOutbox.length;
    const lastFailedCount = lastSync?.failed ?? 0;
    const friendlyErr = lastSync?.error ? (friendlySyncError(lastSync.error)?.message ?? lastSync.error) : null;

    let syncStatus: HealthChannelsRadar["sync"]["status"] = "ok";
    if (deadOutboxCount > 0 || unrecoverable.length > 0 || lastFailedCount > 0 || friendlyErr) {
      syncStatus = "error";
    } else if (pendingOutbox > 0) {
      syncStatus = "pending";
    }

    const liState = linkedInConnectionState(
      linkedinConn
        ? {
            status: linkedinConn.status,
            expiresAt: linkedinConn.expiresAt,
          }
        : null,
    );

    const channels = CHANNEL_PLATFORMS.map((platform) => {
      const conn = channelConnections.find((c) => c.provider === platform);
      return {
        platform,
        status: conn?.status ?? ("disconnected" as const),
        transport: conn?.transport ?? null,
        handle: conn?.handle ?? null,
      };
    });

    const sortedStories = [...stories].sort((a, b) => a.reuseCount - b.reuseCount);
    const unusedCount = stories.filter((s) => s.reuseCount === 0).length;

    return {
      sync: {
        pendingOutbox,
        deadOutboxCount,
        unrecoverableCount: unrecoverable.length,
        lastFailedCount,
        lastError: friendlyErr,
        status: syncStatus,
      },
      linkedin: {
        uiState: liState,
        expiresAt: linkedinConn?.expiresAt ?? null,
        profileName: linkedinConn?.displayName ?? profile?.fullName ?? null,
      },
      channels,
      deliveries: computeDeliveryInsights(publishTargets),
      maturity: {
        level: maturityLevel,
        auditScore: effectiveAudit?.completenessScore ?? null,
        ssi: ssiScore,
        missingCriteriaCount,
      },
      storyBank: {
        total: stories.length,
        unusedCount,
        leastUsed: sortedStories[0] ?? null,
      },
    };
  }, [
    user?.id,
    store.outboxCount,
    store.deadOutbox.length,
    lastSync,
    linkedinConn,
    profile?.fullName,
    channelConnections,
    publishTargets,
    maturityLevel,
    effectiveAudit?.completenessScore,
    ssiScore,
    missingCriteriaCount,
    stories,
  ]);

  const pausedUntilInStore = useRetentionPreferencesStore((s) =>
    workspace?.id ? (s.pausedUntilByWorkspace[workspace.id] ?? null) : null,
  );
  const activePausedUntil = workspace?.voice.pausedUntil ?? pausedUntilInStore ?? null;

  const actionQueue = useMemo(
    () =>
      buildActionQueue({
        persona: personaKey,
        weeklyGoal,
        covered7Days: coverage7Days.coveredCount,
        gateFocus,
        publishTargets,
        dueEntries,
        sync: radar.sync,
        linkedinUiState: radar.linkedin.uiState,
        channels: radar.channels,
        auditScore: effectiveAudit?.completenessScore ?? null,
        profile,
        credits,
        contacts,
        leads,
        stories,
        pausedUntil: activePausedUntil,
      }),
    [
      personaKey,
      weeklyGoal,
      coverage7Days.coveredCount,
      gateFocus,
      publishTargets,
      dueEntries,
      radar,
      effectiveAudit?.completenessScore,
      profile,
      credits,
      contacts,
      leads,
      stories,
      activePausedUntil,
    ],
  );

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const summary = await runSync(store, user);
      setLastSync({ sent: summary.sent, failed: summary.failed, error: summary.error });
      return summary;
    } finally {
      setSyncing(false);
    }
  }, [store, user, setLastSync]);

  const persistAndValidateDraft = useCallback(
    async (itemToSave: ContentItem): Promise<{ item: ContentItem; gate: ContentGateResult }> => {
      if (!workspace) throw new Error("Workspace não carregado.");
      const [kw, rules, rawEv] = await Promise.all([
        store.getKeywordProfile(workspace.id).catch(() => keywordProfile),
        store.listRedactionRules(workspace.id).catch(() => redactionRules),
        store.listEvidence(workspace.id).catch(() => []),
      ]);
      const ev: PromptEvidence[] =
        rawEv.length > 0
          ? rawEv.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date }))
          : evidence;
      const freshGate = evaluateGateForItem(itemToSave, kw, rules, ev);
      const saved = await store.saveDraft({
        item: itemToSave,
        gateResult: freshGate,
        correctionIterations: 0,
      });
      setDraft({ item: saved.item, gate: saved.gate });
      setItems((prev) =>
        prev.some((i) => i.id === saved.item.id)
          ? prev.map((i) => (i.id === saved.item.id ? saved.item : i))
          : [saved.item, ...prev],
      );
      return saved;
    },
    [workspace, store, keywordProfile, redactionRules, evidence, evaluateGateForItem, setDraft],
  );

  const approveDraftForScheduling = useCallback(
    async (itemId: string) => {
      const updated = await store.updateContentStatus(itemId, "approved");
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      if (activeDraft?.item.id === updated.id) {
        setDraft({ item: updated, gate: activeDraft.gate ?? evaluateGateForItem(updated) });
      }
      return updated;
    },
    [store, activeDraft, setDraft, evaluateGateForItem],
  );

  const reanalyzeProfile = useCallback(async (): Promise<ProfileAudit | null> => {
    if (!workspace) return null;
    const current = profile ?? (await store.getProfile(workspace.id));
    if (!current) return null;
    const audited = await store.auditProfile(current);
    setLatestAudit(audited);
    setAudit(audited);
    return audited;
  }, [workspace, profile, store, setAudit]);

  const recordEngagement = useCallback(
    async (
      itemId: string,
      likes: number,
      comments: number,
      extras?: {
        shares?: number;
        impressions?: number;
        saves?: number;
        longComments?: number;
        repliedWithin90min?: boolean;
      },
    ) => {
      if (!workspace) return null;
      const eng = await store.recordEngagement({
        id: crypto.randomUUID(),
        workspaceId: workspace.id,
        contentItemId: itemId,
        likes,
        comments,
        shares: extras?.shares ?? 0,
        impressions: extras?.impressions ?? 0,
        saves: extras?.saves ?? 0,
        longComments: extras?.longComments ?? 0,
        repliedWithin90min: extras?.repliedWithin90min ?? false,
        recordedAt: new Date().toISOString(),
      });
      setEngagements((prev) => [eng, ...prev]);
      return eng;
    },
    [workspace, store],
  );

  const retryTarget = useCallback(
    async (targetId: string) => {
      if (!workspace) return null;
      const updated = await retryPublishTarget(workspace.id, targetId);
      setPublishTargets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      return updated;
    },
    [workspace],
  );

  const markItemPublished = useCallback(
    async (id: string) => {
      const updated = await store.updateContentStatus(id, "published");
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      if (activeDraft?.item.id === updated.id) {
        setDraft({ item: updated, gate: activeDraft.gate });
      }
      return updated;
    },
    [store, activeDraft, setDraft],
  );

  const handleProfileUpdated = useCallback(
    (saved: Profile) => {
      setProfile(saved);
      void store.auditProfile(saved).then((audited) => {
        setLatestAudit(audited);
        setAudit(audited);
      }).catch(() => {
        // Ignora erro silencioso se auditoria automática falhar
      });
    },
    [store, setAudit],
  );

  return {
    loading,
    syncing,
    workspace,
    workspaces,
    user,
    isPlatformAdmin,
    pendingRequests,
    personaKey,
    personaLabel,
    activePlan,
    credits,
    weeklyGoal,
    weeklySummary,
    engagement30d,
    engagements,
    coverage7Days,
    radar,
    profile,
    audit: effectiveAudit,
    displayItems,
    activeDraft,
    gateFocus,
    actionQueue,
    redactionRules,
    contacts,
    leads,
    stories,
    evidence,
    evaluateGateForItem,
    persistAndValidateDraft,
    approveDraftForScheduling,
    reanalyzeProfile,
    recordEngagement,
    retryTarget,
    markItemPublished,
    handleProfileUpdated,
    syncNow,
    reload: loadWorkspaceData,
    switchWorkspace: setWorkspace,
    navigate: setPage,
    setDraft,
  };
}
