export interface WeeklyMomentumInput {
  contacts: ReadonlyArray<{ lastInteractionAt?: string | null; lastDMAt?: string | null }>;
  leads: ReadonlyArray<{ lastContactAt?: string | null }>;
  stories: ReadonlyArray<{ createdAt?: string | null; lastUsedAt?: string | null }>;
  contentItems: ReadonlyArray<{
    status?: string;
    createdAt?: string | null;
    updatedAt?: string | null;
    publishedAt?: string | null;
  }>;
  weeklyGoal?: number;
  now?: string;
}

export interface WeeklyMomentumResult {
  actionsCount: number;
  goal: number;
  progressPercent: number;
  goalMet: boolean;
  breakdown: {
    networking: number;
    stories: number;
    editorial: number;
  };
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function inLast7Days(iso: string | null | undefined, nowMs: number): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return false;
  return t >= nowMs - SEVEN_DAYS_MS && t <= nowMs;
}

/**
 * Calcula o Momentum Semanal de baixo atrito: qualquer micro-ação (<30s)
 * nos últimos 7 dias conta para manter o hábito editorial sem exigir um post
 * completo todos os dias.
 */
export function computeWeeklyMomentum(input: WeeklyMomentumInput): WeeklyMomentumResult {
  const nowMs = new Date(input.now ?? new Date().toISOString()).getTime();
  const goal = Math.max(1, input.weeklyGoal ?? 3);

  let networking = 0;
  for (const c of input.contacts) {
    if (inLast7Days(c.lastInteractionAt, nowMs) || inLast7Days(c.lastDMAt, nowMs)) {
      networking += 1;
    }
  }
  for (const l of input.leads) {
    if (inLast7Days(l.lastContactAt, nowMs)) {
      networking += 1;
    }
  }

  let stories = 0;
  for (const s of input.stories) {
    if (inLast7Days(s.lastUsedAt, nowMs) || inLast7Days(s.createdAt, nowMs)) {
      stories += 1;
    }
  }

  let editorial = 0;
  for (const item of input.contentItems) {
    if (
      inLast7Days(item.publishedAt, nowMs) ||
      inLast7Days(item.updatedAt, nowMs) ||
      inLast7Days(item.createdAt, nowMs)
    ) {
      editorial += 1;
    }
  }

  const actionsCount = networking + stories + editorial;
  const progressPercent = Math.min(100, Math.round((actionsCount / goal) * 100));

  return {
    actionsCount,
    goal,
    progressPercent,
    goalMet: actionsCount >= goal,
    breakdown: {
      networking,
      stories,
      editorial,
    },
  };
}
