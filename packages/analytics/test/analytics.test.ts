import { describe, expect, it } from "vitest";
import { AiOperationSchema } from "@ghost/domain";
import {
  computeAiAnalytics,
  computeContactsAnalytics,
  computeLeadsAnalytics,
  computeMetrics,
  computePostsAnalytics,
  computeSeries,
  computeWorkspaceAnalytics,
} from "../src/index.js";
import type { AnalyticsInput } from "../src/types.js";

function iso(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

describe("computeMetrics — cards do dashboard", () => {
  it("conta posts publicados vs pendentes", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(2) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "draft", createdAt: iso(3) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "ready", createdAt: iso(4) },
      ] as never,
      engagements: [],
      contacts: [],
      leads: [],
      aiRuns: [],
    };
    const m = computeMetrics(input);
    expect(m.totalPosts).toBe(4);
    expect(m.publishedPosts).toBe(2);
    expect(m.pendingPosts).toBe(2);
  });

  it("usa a última leitura de engagement por post (não soma leituras repetidas)", () => {
    const ws = crypto.randomUUID();
    const postId = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [{ id: postId, workspaceId: ws, status: "published", createdAt: iso(1) }] as never,
      engagements: [
        { contentItemId: postId, recordedAt: iso(5), likes: 10, comments: 2, shares: 1 },
        { contentItemId: postId, recordedAt: iso(1), likes: 50, comments: 5, shares: 3 },
      ] as never,
      contacts: [],
      leads: [],
      aiRuns: [],
    };
    const m = computeMetrics(input);
    expect(m.totalEngagements).toBe(58); // apenas a leitura mais recente
    expect(m.avgEngagementRate).toBe(58);
  });

  it("calcula taxa de conversão de leads", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [],
      leads: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "converted", createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "new", createdAt: iso(2) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "converted", createdAt: iso(3) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "lost", createdAt: iso(4) },
      ] as never,
      aiRuns: [],
    };
    const m = computeMetrics(input);
    expect(m.totalLeads).toBe(4);
    expect(m.convertedLeads).toBe(2);
    expect(m.conversionRate).toBe(50);
  });

  it("calcula uso de IA: tokens e taxa de sucesso", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [],
      leads: [],
      aiRuns: [
        { id: crypto.randomUUID(), workspaceId: ws, operation: "audit_profile", status: "succeeded", inputTokens: 100, outputTokens: 50, createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, operation: "generate_content", status: "succeeded", inputTokens: 200, outputTokens: 100, createdAt: iso(2) },
        { id: crypto.randomUUID(), workspaceId: ws, operation: "generate_content", status: "failed", inputTokens: 10, outputTokens: 0, createdAt: iso(3) },
      ] as never,
    };
    const m = computeMetrics(input);
    expect(m.totalAiTokens).toBe(460);
    expect(m.aiSuccessRate).toBe(67); // 2/3 arredondado
  });
});

describe("computePostsAnalytics", () => {
  it("distribui por status", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(2) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "draft", createdAt: iso(3) },
      ] as never,
      engagements: [],
      contacts: [],
      leads: [],
      aiRuns: [],
    };
    const a = computePostsAnalytics(input);
    expect(a.total).toBe(3);
    const published = a.byStatus.find((d) => d.label === "Publicado");
    expect(published?.value).toBe(2);
    // zero-count statuses são filtrados
    expect(a.byStatus.every((d) => d.value > 0)).toBe(true);
  });
});

describe("computeLeadsAnalytics", () => {
  it("distribui por status, source e tier", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [],
      leads: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "converted", source: "post_comment", tier: 1, createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "new", source: "manual", tier: 2, createdAt: iso(2) },
      ] as never,
      aiRuns: [],
    };
    const a = computeLeadsAnalytics(input);
    expect(a.total).toBe(2);
    expect(a.conversionRate).toBe(50);
    expect(a.byStatus.find((d) => d.label === "Convertido")?.value).toBe(1);
    expect(a.bySource.find((d) => d.label === "Comentário em post")?.value).toBe(1);
    expect(a.byTier.find((d) => d.label === "Tier 1")?.value).toBe(1);
  });
});

describe("computeContactsAnalytics", () => {
  it("distribui por tier e fase da relação", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [
        { id: crypto.randomUUID(), workspaceId: ws, tier: 3, connectionPhase: "relationship", createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, tier: 1, connectionPhase: "observing", createdAt: iso(2) },
      ] as never,
      leads: [],
      aiRuns: [],
    };
    const a = computeContactsAnalytics(input);
    expect(a.total).toBe(2);
    expect(a.byTier.find((d) => d.label === "Tier 3")?.value).toBe(1);
    expect(a.byPhase.find((d) => d.label === "Relação ativa")?.value).toBe(1);
  });

  it("filtra publishedPosts, totalLeads e engagements pela janela temporal days", () => {
    const ws = crypto.randomUUID();
    const recentPost = crypto.randomUUID();
    const oldPost = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [
        { id: recentPost, workspaceId: ws, status: "published", createdAt: iso(2), publishedAt: iso(2) },
        { id: oldPost, workspaceId: ws, status: "published", createdAt: iso(45), publishedAt: iso(45) },
      ] as never,
      engagements: [
        { contentItemId: recentPost, recordedAt: iso(1), likes: 10, comments: 2, shares: 1, saves: 2, impressions: 500 },
        { contentItemId: oldPost, recordedAt: iso(40), likes: 100, comments: 20, shares: 5, saves: 10, impressions: 5000 },
      ] as never,
      contacts: [],
      leads: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "converted", createdAt: iso(3) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "new", createdAt: iso(60) },
      ] as never,
      aiRuns: [],
    };
    const m7 = computeMetrics(input, 7);
    expect(m7.publishedPosts).toBe(1);
    expect(m7.allTimePublishedPosts).toBe(2);
    expect(m7.totalImpressions).toBe(500);
    expect(m7.totalEngagements).toBe(15); // 10 + 2 + 1 + 2
    expect(m7.totalLeads).toBe(1);
    expect(m7.allTimeTotalLeads).toBe(2);
    expect(m7.conversionRate).toBe(100);

    const m90 = computeMetrics(input, 90);
    expect(m90.publishedPosts).toBe(2);
    expect(m90.totalImpressions).toBe(5500);
    expect(m90.totalLeads).toBe(2);
    expect(m90.conversionRate).toBe(50);
  });
});

describe("computeAiAnalytics", () => {
  it("agrega por operação com labels legíveis", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [],
      leads: [],
      aiRuns: [
        { id: crypto.randomUUID(), workspaceId: ws, operation: "audit_profile", status: "succeeded", inputTokens: 10, outputTokens: 5, createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, operation: "audit_profile", status: "succeeded", inputTokens: 10, outputTokens: 5, createdAt: iso(2) },
      ] as never,
    };
    const a = computeAiAnalytics(input);
    expect(a.totalRuns).toBe(2);
    expect(a.successCount).toBe(2);
    expect(a.byOperation[0]?.label).toBe("Auditoria de perfil");
    expect(a.byOperation[0]?.value).toBe(2);
    expect(a.totalTokens).toBe(30);
  });

  it("mapeia adapt_platform_variant e todas as operações de AiOperationSchema para labels legíveis", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [],
      engagements: [],
      contacts: [],
      leads: [],
      aiRuns: AiOperationSchema.options.map((operation) => ({
        id: crypto.randomUUID(),
        workspaceId: ws,
        operation,
        status: "succeeded",
        inputTokens: 10,
        outputTokens: 5,
        createdAt: iso(1),
      })) as never,
    };
    const a = computeAiAnalytics(input);
    expect(a.totalRuns).toBe(AiOperationSchema.options.length);
    const labels = a.byOperation.map((d) => d.label);
    expect(labels).toContain("Adaptar variante de plataforma");
    expect(labels).not.toContain("adapt_platform_variant");
    for (const op of AiOperationSchema.options) {
      expect(labels).not.toContain(op);
    }
  });
});

describe("computeSeries — série temporal", () => {
  it("gera pontos para cada um dos últimos `days` dias", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(1) },
        { id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(2) },
      ] as never,
      engagements: [],
      contacts: [{ id: crypto.randomUUID(), workspaceId: ws, createdAt: iso(2) }] as never,
      leads: [],
      aiRuns: [],
    };
    const series = computeSeries(input, 7);
    expect(series).toHaveLength(7);
    // datas ordenadas
    for (let i = 1; i < series.length; i++) {
      expect(series[i]!.date > series[i - 1]!.date).toBe(true);
    }
    const totalPosts = series.reduce((a, p) => a + p.posts, 0);
    expect(totalPosts).toBe(2);
    const totalContacts = series.reduce((a, p) => a + p.contacts, 0);
    expect(totalContacts).toBe(1);
  });
});

describe("computeWorkspaceAnalytics — ponto único", () => {
  it("compõe todas as agregações", () => {
    const ws = crypto.randomUUID();
    const input: AnalyticsInput = {
      contents: [{ id: crypto.randomUUID(), workspaceId: ws, status: "published", createdAt: iso(1) }] as never,
      engagements: [],
      contacts: [{ id: crypto.randomUUID(), workspaceId: ws, tier: 2, connectionPhase: "connected", createdAt: iso(1) }] as never,
      leads: [{ id: crypto.randomUUID(), workspaceId: ws, status: "new", source: "manual", tier: 2, createdAt: iso(1) }] as never,
      aiRuns: [{ id: crypto.randomUUID(), workspaceId: ws, operation: "generate_content", status: "succeeded", inputTokens: 5, outputTokens: 5, createdAt: iso(1) }] as never,
    };
    const a = computeWorkspaceAnalytics(input, 30);
    expect(a.metrics.totalPosts).toBe(1);
    expect(a.posts.total).toBe(1);
    expect(a.contacts.total).toBe(1);
    expect(a.leads.total).toBe(1);
    expect(a.ai.totalRuns).toBe(1);
    expect(a.series).toHaveLength(30);
  });
});
