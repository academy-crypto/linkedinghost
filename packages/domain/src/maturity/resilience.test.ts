import { describe, expect, it } from "vitest";
import { computeMaturity } from "./compute.js";
import { computeDaysSinceLastActivity, computeWeeklyMomentum } from "./momentum.js";

const NOW = "2026-12-04T12:00:00.000Z";

function daysAgoIso(days: number): string {
  return new Date(new Date(NOW).getTime() - days * 86_400_000).toISOString();
}

const BASE_WORKSPACE = {
  persona: "P2" as const,
  voice: {
    tone: "direto e sóbrio",
    audience: "líderes",
    language: "pt-PT" as const,
    volume: "low" as const,
    preferredHook: null,
    offLimitsTopics: [],
  },
};

describe("Resiliência de maturidade e Momentum Semanal (Ponto 3)", () => {
  it("preserva peakLevelAchieved separado de currentPaceLevel e congela nível durante Modo Pausa", () => {
    const resNormal = computeMaturity({
      workspace: BASE_WORKSPACE,
      latestAudit: { completenessScore: 78, createdAt: daysAgoIso(20) },
      recentAudits: [],
      recentPublishedContent: [], // 0 posts nas últimas 6 semanas -> ritmo atual = solid_profile
      recentlyUsedStories: [],
      activeHighPriorityContacts: [],
      selfReportedSSI: null,
      selfNominationSubmitted: false,
      previousSnapshots: [
        { level: "topical_authority", computedAt: daysAgoIso(60) },
      ],
      lastActivityAt: daysAgoIso(21),
      now: NOW,
    });

    expect(resNormal.currentPaceLevel).toBe("solid_profile");
    expect(resNormal.peakLevelAchieved).toBe("topical_authority");
    expect(resNormal.level).toBe("solid_profile");
    expect(resNormal.isPaused).toBe(false);
    expect(resNormal.daysSinceLastActivity).toBe(21);
    expect(resNormal.needsWelcomeBack).toBe(true);

    // Com Modo Pausa ativo, o nível efetivo mantém o pico conquistado e não pede boas-vindas
    const resPaused = computeMaturity({
      workspace: BASE_WORKSPACE,
      latestAudit: { completenessScore: 78, createdAt: daysAgoIso(20) },
      recentAudits: [],
      recentPublishedContent: [],
      recentlyUsedStories: [],
      activeHighPriorityContacts: [],
      selfReportedSSI: null,
      selfNominationSubmitted: false,
      previousSnapshots: [
        { level: "topical_authority", computedAt: daysAgoIso(60) },
      ],
      pausedUntil: new Date(new Date(NOW).getTime() + 7 * 86_400_000).toISOString(),
      lastActivityAt: daysAgoIso(21),
      now: NOW,
    });

    expect(resPaused.isPaused).toBe(true);
    expect(resPaused.level).toBe("topical_authority");
    expect(resPaused.needsWelcomeBack).toBe(false);
  });

  it("computeWeeklyMomentum contabiliza micro-ações (<30s) dos últimos 7 dias", () => {
    const m = computeWeeklyMomentum({
      contacts: [
        { lastInteractionAt: daysAgoIso(2), lastDMAt: null },
        { lastInteractionAt: daysAgoIso(12), lastDMAt: null }, // fora da janela de 7d
      ],
      leads: [{ lastContactAt: daysAgoIso(1) }],
      stories: [{ createdAt: daysAgoIso(3), lastUsedAt: null }],
      contentItems: [{ status: "draft", createdAt: daysAgoIso(10), updatedAt: daysAgoIso(10), publishedAt: null }],
      weeklyGoal: 3,
      now: NOW,
    });

    expect(m.breakdown).toEqual({ networking: 2, stories: 1, editorial: 0 });
    expect(m.actionsCount).toBe(3);
    expect(m.progressPercent).toBe(100);
    expect(m.goalMet).toBe(true);
  });

  it("computeWeeklyMomentum conta múltiplas entradas de interactionHistory dentro dos 7 dias", () => {
    const m = computeWeeklyMomentum({
      contacts: [
        {
          lastInteractionAt: daysAgoIso(1),
          interactionHistory: [
            { at: daysAgoIso(1) },
            { at: daysAgoIso(4) },
            { at: daysAgoIso(15) },
          ],
        },
      ],
      weeklyGoal: 3,
      now: NOW,
    });

    expect(m.breakdown.networking).toBe(2);
    expect(m.actionsCount).toBe(2);
  });

  it("preserva peakLevelAchieved durante a janela de tolerância de 14 dias após pausedUntil expirar", () => {
    const resGrace = computeMaturity({
      workspace: BASE_WORKSPACE,
      latestAudit: { completenessScore: 78, createdAt: daysAgoIso(20) },
      recentAudits: [],
      recentPublishedContent: [],
      recentlyUsedStories: [],
      activeHighPriorityContacts: [],
      selfReportedSSI: null,
      selfNominationSubmitted: false,
      previousSnapshots: [
        { level: "topical_authority", computedAt: daysAgoIso(60) },
      ],
      pausedUntil: daysAgoIso(5),
      lastActivityAt: daysAgoIso(25),
      now: NOW,
    });

    expect(resGrace.isPaused).toBe(false);
    expect(resGrace.level).toBe("topical_authority");
    expect(resGrace.needsWelcomeBack).toBe(true);
  });

  it("computeDaysSinceLastActivity devolve null sem timestamps válidos e usa o mais recente", () => {
    expect(computeDaysSinceLastActivity({ now: NOW })).toBeNull();
    expect(
      computeDaysSinceLastActivity({
        contentItems: [{ publishedAt: null, updatedAt: null, createdAt: "invalid" }],
        stories: [{ lastUsedAt: null, createdAt: null }],
        contacts: [{ lastInteractionAt: null, lastDMAt: null }],
        leads: [{ lastContactAt: null }],
        now: NOW,
      }),
    ).toBeNull();

    // Contacto via lastDMAt mais recente (2 dias e 12h -> floor = 2)
    expect(
      computeDaysSinceLastActivity({
        contentItems: [
          { publishedAt: null, updatedAt: daysAgoIso(10), createdAt: daysAgoIso(20) },
          { publishedAt: daysAgoIso(5), updatedAt: daysAgoIso(3), createdAt: daysAgoIso(12) },
        ],
        stories: [{ lastUsedAt: null, createdAt: daysAgoIso(8) }],
        contacts: [{ lastInteractionAt: daysAgoIso(14), lastDMAt: daysAgoIso(2.5) }],
        leads: [{ lastContactAt: daysAgoIso(4) }],
        now: new Date(NOW),
      }),
    ).toBe(2);

    // Conteúdo usa publishedAt ?? updatedAt ?? createdAt
    expect(
      computeDaysSinceLastActivity({
        contentItems: [{ publishedAt: null, updatedAt: daysAgoIso(3), createdAt: daysAgoIso(9) }],
        now: NOW,
      }),
    ).toBe(3);
  });
});
