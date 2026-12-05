import type {
  AiOperation,
  ContentItem,
  Contact,
  Lead,
  PostEngagement,
} from "@ghost/domain";
import type {
  AiAnalytics,
  AnalyticsInput,
  ContactsAnalytics,
  DashboardMetrics,
  Distribution,
  LeadsAnalytics,
  PostsAnalytics,
  TimePoint,
  WorkspaceAnalytics,
} from "./types.js";

/**
 * Analytics offline (local-first, ADR-004): agregações determinísticas e puras
 * sobre os dados locais da workspace. Sem rede, sem charts — a UI desenha
 * barras/áreas simples a partir das Distributions e da série temporal.
 * Espelha as métricas do painel Analytics do sindicate_Linkedin, mas com os
 * dados que o Ghost realmente tem (posts, contactos, leads, uso de IA).
 */

const STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  ready: "Pronto",
  approved: "Aprovado",
  scheduled: "Agendado",
  published: "Publicado",
  rejected: "Rejeitado",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "#64748b",
  ready: "#0ea5e9",
  approved: "#22c55e",
  scheduled: "#f59e0b",
  published: "#16a34a",
  rejected: "#ef4444",
};

const LEAD_STATUS_LABELS: Record<string, string> = {
  new: "Descoberta",
  contacted: "Abordagem realizada",
  qualified: "Qualificado / Reunião",
  nurturing: "Em aquecimento",
  converted: "Convertido",
  lost: "Perdido",
};

const LEAD_STATUS_COLORS: Record<string, string> = {
  new: "#3b82f6",
  contacted: "#eab308",
  qualified: "#f97316",
  nurturing: "#06b6d4",
  converted: "#16a34a",
  lost: "#ef4444",
};

const LEAD_SOURCE_LABELS: Record<string, string> = {
  post_comment: "Comentário em post",
  dm_inbound: "DM recebida",
  connection_request: "Pedido de ligação",
  manual: "Manual",
  campaign: "Campanha",
};

const LEAD_SOURCE_COLORS: Record<string, string> = {
  post_comment: "#8b5cf6",
  dm_inbound: "#06b6d4",
  connection_request: "#3b82f6",
  manual: "#64748b",
  campaign: "#f59e0b",
};

const TIER_LABELS: Record<string, string> = {
  "1": "Tier 1",
  "2": "Tier 2",
  "3": "Tier 3",
};

const TIER_COLORS: Record<string, string> = {
  "1": "#8b5cf6",
  "2": "#0ea5e9",
  "3": "#94a3b8",
};

const PHASE_LABELS: Record<string, string> = {
  observing: "A observar",
  commenting: "Em aquecimento",
  connect_requested: "Ligação pedida",
  connected: "Ligado",
  relationship: "Relação ativa",
};

const PHASE_COLORS: Record<string, string> = {
  observing: "#94a3b8",
  commenting: "#f59e0b",
  connect_requested: "#3b82f6",
  connected: "#0ea5e9",
  relationship: "#16a34a",
};

const OPERATION_LABELS: Record<AiOperation, string> = {
  audit_profile: "Auditoria de perfil",
  audit_profile_section: "Auditoria de secção do perfil",
  generate_section_proposals: "Propostas de melhoria do perfil",
  generate_content: "Gerar conteúdo",
  suggest_story: "Sugerir história",
  generate_calendar: "Gerar calendário",
  concierge_package: "Pacote concierge",
  maturity_coaching: "Coaching de maturidade",
  generate_cold_connection: "Conexão fria",
  generate_follow_up: "Follow-up",
  generate_post_connect_dm: "DM pós-conexão",
  generate_dm_conversion: "DM de conversão",
  generate_strategic_comment: "Comentário estratégico",
  generate_headline: "Gerar headline",
  generate_about: "Gerar about",
  generate_hashtags: "Gerar hashtags",
  adapt_platform_variant: "Adaptar variante de plataforma",
};

/** Converte um mapa key→count em Distributions ordenadas (só valores > 0). */
function toDistribution(
  labels: Record<string, string>,
  counts: Record<string, number>,
  colors: Record<string, string>,
): Distribution[] {
  return Object.entries(labels)
    .map(([key, label]) => ({
      label,
      value: counts[key] ?? 0,
      color: colors[key] ?? "#94a3b8",
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);
}

/** Conta ocorrências de `key` numa lista (aceita campos string ou number). */
function countBy<T, K extends keyof T>(items: T[], key: K): Record<string, number> {
  const acc: Record<string, number> = {};
  for (const item of items) {
    const v = item[key];
    if (typeof v === "string" || typeof v === "number") {
      acc[String(v)] = (acc[String(v)] ?? 0) + 1;
    }
  }
  return acc;
}

function calcPercentageChange(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

/** Fórmula canónica de interações num registo de engagement. */
export function countEngagementInteractions(
  e: Pick<PostEngagement, "likes" | "comments" | "shares"> & Partial<Pick<PostEngagement, "saves">>,
): number {
  return (e.likes ?? 0) + (e.comments ?? 0) + (e.shares ?? 0) + (e.saves ?? 0);
}

/** Métricas de resumo filtradas pela janela temporal `days` (vs período anterior). */
export function computeMetrics(input: AnalyticsInput, days = 30): DashboardMetrics {
  const { contents, engagements, contacts, leads, aiRuns } = input;

  const nowMs = Date.now();
  const safeDays = Math.max(1, days);
  const periodMs = safeDays * 24 * 60 * 60 * 1000;
  const currentStart = nowMs - periodMs;
  const prevStart = currentStart - periodMs;

  const inPeriod = (dateStr: string | null | undefined, start: number, end: number) => {
    if (!dateStr) return false;
    const t = new Date(dateStr).getTime();
    return Number.isFinite(t) && t >= start && t <= end;
  };

  const allPublished = contents.filter((c) => c.status === "published");
  const publishedPosts = allPublished.filter((c) =>
    inPeriod(c.publishedAt ?? c.updatedAt ?? c.createdAt, currentStart, nowMs + 1000),
  ).length;
  const pendingPosts = contents.filter(
    (c) => c.status === "draft" || c.status === "ready" || c.status === "approved" || c.status === "scheduled",
  ).length;

  // Engagement: usa a última leitura registada no período por post (não soma leituras repetidas).
  const latestByPost = new Map<string, PostEngagement>();
  for (const e of engagements) {
    if (!inPeriod(e.recordedAt, currentStart, nowMs + 1000)) continue;
    const current = latestByPost.get(e.contentItemId);
    if (!current || e.recordedAt > current.recordedAt) latestByPost.set(e.contentItemId, e);
  }
  const latest = [...latestByPost.values()];
  const totalImpressions = latest.reduce((acc, e) => acc + (e.impressions ?? 0), 0);
  const totalInteractions = latest.reduce((acc, e) => acc + countEngagementInteractions(e), 0);
  const avgEngagementRate =
    totalImpressions > 0
      ? Math.round((totalInteractions / totalImpressions) * 10000) / 100
      : latest.length > 0
      ? Math.round((totalInteractions / latest.length) * 100) / 100
      : 0;

  const leadsInPeriod = leads.filter((l) => inPeriod(l.createdAt, currentStart, nowMs + 1000));
  const totalLeads = leadsInPeriod.length;
  const convertedLeads = leadsInPeriod.filter((l) => l.status === "converted").length;
  const conversionRate = totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0;

  const aiInPeriod = aiRuns.filter((r) => inPeriod(r.createdAt, currentStart, nowMs + 1000));
  const totalAiTokens = aiInPeriod.reduce((acc, r) => acc + r.inputTokens + r.outputTokens, 0);
  const succeeded = aiInPeriod.filter((r) => r.status === "succeeded").length;
  const aiSuccessRate = aiInPeriod.length > 0 ? Math.round((succeeded / aiInPeriod.length) * 100) : 0;

  // Cálculo da variação temporal real: período atual vs período imediatamente anterior
  const currPosts = contents.filter((c) => inPeriod(c.createdAt, currentStart, nowMs + 1000)).length;
  const prevPosts = contents.filter((c) => inPeriod(c.createdAt, prevStart, currentStart - 1)).length;

  const currLeads = leadsInPeriod.length;
  const prevLeads = leads.filter((l) => inPeriod(l.createdAt, prevStart, currentStart - 1)).length;

  const currContacts = contacts.filter((c) => inPeriod(c.createdAt, currentStart, nowMs + 1000)).length;
  const prevContacts = contacts.filter((c) => inPeriod(c.createdAt, prevStart, currentStart - 1)).length;

  const currEngagements = engagements
    .filter((e) => inPeriod(e.recordedAt, currentStart, nowMs + 1000))
    .reduce((acc, e) => acc + countEngagementInteractions(e), 0);
  const prevEngagements = engagements
    .filter((e) => inPeriod(e.recordedAt, prevStart, currentStart - 1))
    .reduce((acc, e) => acc + countEngagementInteractions(e), 0);

  const currImpressions = engagements
    .filter((e) => inPeriod(e.recordedAt, currentStart, nowMs + 1000))
    .reduce((acc, e) => acc + (e.impressions ?? 0), 0);
  const prevImpressions = engagements
    .filter((e) => inPeriod(e.recordedAt, prevStart, currentStart - 1))
    .reduce((acc, e) => acc + (e.impressions ?? 0), 0);

  return {
    totalPosts: contents.length,
    publishedPosts,
    allTimePublishedPosts: allPublished.length,
    pendingPosts,
    totalImpressions,
    totalEngagements: totalInteractions,
    avgEngagementRate,
    totalContacts: contacts.length,
    connectedContacts: contacts.filter(
      (c) => c.connectionPhase === "connected" || c.connectionPhase === "relationship",
    ).length,
    totalLeads,
    allTimeTotalLeads: leads.length,
    convertedLeads,
    conversionRate,
    totalAiTokens,
    aiSuccessRate,
    changes: {
      postsChange: calcPercentageChange(currPosts, prevPosts),
      engagementsChange: calcPercentageChange(currEngagements, prevEngagements),
      impressionsChange: calcPercentageChange(currImpressions, prevImpressions),
      leadsChange: calcPercentageChange(currLeads, prevLeads),
      contactsChange: calcPercentageChange(currContacts, prevContacts),
    },
  };
}

export function computePostsAnalytics(input: AnalyticsInput): PostsAnalytics {
  const byStatus = countBy<ContentItem, "status">(input.contents, "status");
  return {
    byStatus: toDistribution(STATUS_LABELS, byStatus, STATUS_COLORS),
    total: input.contents.length,
  };
}

export function computeContactsAnalytics(input: AnalyticsInput): ContactsAnalytics {
  const byTier = countBy<Contact, "tier">(input.contacts, "tier");
  const byPhase = countBy<Contact, "connectionPhase">(input.contacts, "connectionPhase");
  return {
    byTier: toDistribution(TIER_LABELS, byTier, TIER_COLORS),
    byPhase: toDistribution(PHASE_LABELS, byPhase, PHASE_COLORS),
    total: input.contacts.length,
  };
}

export function computeLeadsAnalytics(input: AnalyticsInput): LeadsAnalytics {
  const byStatus = countBy<Lead, "status">(input.leads, "status");
  const bySource = countBy<Lead, "source">(input.leads, "source");
  const byTier = countBy<Lead, "tier">(input.leads, "tier");
  const total = input.leads.length;
  const converted = input.leads.filter((l) => l.status === "converted").length;
  return {
    byStatus: toDistribution(LEAD_STATUS_LABELS, byStatus, LEAD_STATUS_COLORS),
    bySource: toDistribution(LEAD_SOURCE_LABELS, bySource, LEAD_SOURCE_COLORS),
    byTier: toDistribution(TIER_LABELS, byTier, TIER_COLORS),
    total,
    conversionRate: total > 0 ? Math.round((converted / total) * 100) : 0,
  };
}

export function computeAiAnalytics(input: AnalyticsInput): AiAnalytics {
  const byOperation = countBy<{ operation: AiOperation }, "operation">(input.aiRuns, "operation");
  const withLabels: Distribution[] = Object.entries(byOperation)
    .map(([op, value]) => ({
      label: OPERATION_LABELS[op as AiOperation] ?? op,
      value,
      color: "#6366f1",
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);
  const succeeded = input.aiRuns.filter((r) => r.status === "succeeded").length;
  return {
    byOperation: withLabels,
    totalRuns: input.aiRuns.length,
    successCount: succeeded,
    totalTokens: input.aiRuns.reduce((acc, r) => acc + r.inputTokens + r.outputTokens, 0),
  };
}

/** Série temporal dos últimos `days` dias (7/30/90), ordenada por data. */
export function computeSeries(input: AnalyticsInput, days: number): TimePoint[] {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);

  const points = new Map<string, TimePoint>();
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    points.set(toDayKey(d), { date: toDayKey(d), posts: 0, contacts: 0, leads: 0, aiRuns: 0 });
  }

  const add = (key: string, field: keyof Omit<TimePoint, "date">) => {
    const p = points.get(key);
    if (p) p[field] = (p[field] ?? 0) + 1;
  };

  for (const c of input.contents) add(toDayKey(new Date(c.createdAt)), "posts");
  for (const c of input.contacts) add(toDayKey(new Date(c.createdAt)), "contacts");
  for (const l of input.leads) add(toDayKey(new Date(l.createdAt)), "leads");
  for (const r of input.aiRuns) add(toDayKey(new Date(r.createdAt)), "aiRuns");

  return [...points.values()];
}

function toDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Agregação completa — ponto único de entrada para a AnalyticsPage. */
export function computeWorkspaceAnalytics(input: AnalyticsInput, days = 30): WorkspaceAnalytics {
  return {
    metrics: computeMetrics(input, days),
    posts: computePostsAnalytics(input),
    contacts: computeContactsAnalytics(input),
    leads: computeLeadsAnalytics(input),
    ai: computeAiAnalytics(input),
    series: computeSeries(input, days),
  };
}