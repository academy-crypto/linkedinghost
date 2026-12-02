import type { AiRun, Contact, ContentItem, Lead, PostEngagement } from "@ghost/domain";

/** Input agregado da UI: todos os dados locais da workspace. */
export interface AnalyticsInput {
  contents: ContentItem[];
  engagements: PostEngagement[];
  contacts: Contact[];
  leads: Lead[];
  aiRuns: AiRun[];
}

/** Ponto de série temporal (um dia). */
export interface TimePoint {
  date: string; // YYYY-MM-DD
  posts: number;
  contacts: number;
  leads: number;
  aiRuns: number;
}

/** Métricas de resumo do dashboard com variação temporal real (vs período anterior). */
export interface DashboardMetrics {
  totalPosts: number;
  publishedPosts: number;
  allTimePublishedPosts?: number;
  pendingPosts: number;
  totalImpressions: number;
  totalEngagements: number;
  avgEngagementRate: number;
  totalContacts: number;
  connectedContacts: number;
  totalLeads: number;
  allTimeTotalLeads?: number;
  convertedLeads: number;
  conversionRate: number;
  totalAiTokens: number;
  aiSuccessRate: number;
  changes: {
    postsChange: number;
    engagementsChange: number;
    impressionsChange: number;
    leadsChange: number;
    contactsChange: number;
  };
}

/** Distribuição por status/tier/fase — para barras. */
export interface Distribution {
  label: string;
  value: number;
  color: string;
}

export interface PostsAnalytics {
  byStatus: Distribution[];
  total: number;
}

export interface ContactsAnalytics {
  byTier: Distribution[];
  byPhase: Distribution[];
  total: number;
}

export interface LeadsAnalytics {
  byStatus: Distribution[];
  bySource: Distribution[];
  byTier: Distribution[];
  total: number;
  conversionRate: number;
}

export interface AiAnalytics {
  byOperation: Distribution[];
  totalRuns: number;
  successCount: number;
  totalTokens: number;
}

/** Resultado completo da agregação — alimenta a AnalyticsPage. */
export interface WorkspaceAnalytics {
  metrics: DashboardMetrics;
  posts: PostsAnalytics;
  contacts: ContactsAnalytics;
  leads: LeadsAnalytics;
  ai: AiAnalytics;
  series: TimePoint[];
}
