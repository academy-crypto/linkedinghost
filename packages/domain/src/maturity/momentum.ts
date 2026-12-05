export interface WeeklyMomentumInput {
  contacts?: ReadonlyArray<{
    lastInteractionAt?: string | null;
    lastDMAt?: string | null;
    interactionHistory?: ReadonlyArray<{ at: string }>;
  }>;
  leads?: ReadonlyArray<{
    lastContactAt?: string | null;
    interactionHistory?: ReadonlyArray<{ at: string }>;
  }>;
  stories?: ReadonlyArray<{ createdAt?: string | null; lastUsedAt?: string | null }>;
  contentItems?: ReadonlyArray<{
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

const DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * DAY_MS;

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

function inLast7Days(iso: string | null | undefined, nowMs: number): boolean {
  const t = parseIsoMs(iso);
  if (t === null) return false;
  return t >= nowMs - SEVEN_DAYS_MS && t <= nowMs;
}

export interface LastActivityInput {
  contentItems?: ReadonlyArray<{
    publishedAt?: string | null;
    updatedAt?: string | null;
    createdAt?: string | null;
  }>;
  stories?: ReadonlyArray<{
    lastUsedAt?: string | null;
    createdAt?: string | null;
  }>;
  contacts?: ReadonlyArray<{
    lastInteractionAt?: string | null;
    lastDMAt?: string | null;
  }>;
  leads?: ReadonlyArray<{
    lastContactAt?: string | null;
  }>;
  now?: Date | string;
}

/**
 * Calcula os dias inteiros decorridos desde a atividade mais recente entre
 * conteúdo (`publishedAt ?? updatedAt ?? createdAt`), histórias
 * (`lastUsedAt ?? createdAt`), contactos (`lastInteractionAt` e `lastDMAt`)
 * e leads (`lastContactAt`). Devolve `null` se não houver timestamp válido.
 */
export function computeDaysSinceLastActivity(input: LastActivityInput): number | null {
  const nowMs =
    input.now instanceof Date
      ? input.now.getTime()
      : new Date(input.now ?? new Date().toISOString()).getTime();
  if (!Number.isFinite(nowMs)) return null;

  let latestMs: number | null = null;
  const consider = (iso: string | null | undefined) => {
    const t = parseIsoMs(iso);
    if (t !== null && (latestMs === null || t > latestMs)) {
      latestMs = t;
    }
  };

  for (const item of input.contentItems ?? []) {
    consider(item.publishedAt ?? item.updatedAt ?? item.createdAt);
  }
  for (const story of input.stories ?? []) {
    consider(story.lastUsedAt ?? story.createdAt);
  }
  for (const contact of input.contacts ?? []) {
    consider(contact.lastInteractionAt);
    consider(contact.lastDMAt);
  }
  for (const lead of input.leads ?? []) {
    consider(lead.lastContactAt);
  }

  if (latestMs === null) return null;
  return Math.max(0, Math.floor((nowMs - latestMs) / DAY_MS));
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
  for (const c of input.contacts ?? []) {
    if (c.interactionHistory && c.interactionHistory.length > 0) {
      const recentCount = c.interactionHistory.filter((ev) => inLast7Days(ev.at, nowMs)).length;
      if (recentCount > 0) {
        networking += recentCount;
      } else if (inLast7Days(c.lastInteractionAt, nowMs) || inLast7Days(c.lastDMAt, nowMs)) {
        networking += 1;
      }
    } else if (inLast7Days(c.lastInteractionAt, nowMs) || inLast7Days(c.lastDMAt, nowMs)) {
      networking += 1;
    }
  }
  for (const l of input.leads ?? []) {
    if (l.interactionHistory && l.interactionHistory.length > 0) {
      const recentCount = l.interactionHistory.filter((ev) => inLast7Days(ev.at, nowMs)).length;
      if (recentCount > 0) {
        networking += recentCount;
      } else if (inLast7Days(l.lastContactAt, nowMs)) {
        networking += 1;
      }
    } else if (inLast7Days(l.lastContactAt, nowMs)) {
      networking += 1;
    }
  }

  let stories = 0;
  for (const s of input.stories ?? []) {
    if (inLast7Days(s.lastUsedAt, nowMs) || inLast7Days(s.createdAt, nowMs)) {
      stories += 1;
    }
  }

  let editorial = 0;
  for (const item of input.contentItems ?? []) {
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
