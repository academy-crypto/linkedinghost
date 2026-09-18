import type { StoryBankItem, CalendarEntry, KeywordProfile } from "@ghost/domain";

/**
 * Sugestões de temas para o calendário editorial (Jornada 2).
 * Combina as keywords prioritárias da conta com as histórias menos usadas
 * para propor temas semanais. O utilizador pode aceitar, rejeitar ou propor
 * os seus próprios temas.
 */

export interface SuggestTopicsInput {
  workspaceId: string;
  weekKey: string; // ISO string "yyyy-mm-dd" (segunda-feira)
  keywordProfile: Pick<KeywordProfile, "priorityKeywords" | "differentiationKeywords">;
  /** Histórias disponíveis para a semana (as menos usadas primeiro). */
  stories: Pick<StoryBankItem, "id" | "title" | "context" | "categories" | "reuseCount">[];
  /** Número de temas a sugerir (padrão: 3). */
  count?: number;
}

export interface TopicSuggestion {
  topic: string;
  rationale: string;
  /** História sugerida como base, se aplicável. */
  storyId: string | null;
}

/**
 * Sugere temas para a semana, combinando keywords com as histórias
 * menos usadas. Prioriza histórias da categoria "win" ou "vision" para
 * dar mais impacto, e usa keywords de diferenciação para variedade.
 */
export function suggestCalendarTopics(input: SuggestTopicsInput): TopicSuggestion[] {
  const count = input.count ?? 3;
  const suggestions: TopicSuggestion[] = [];

  // 1. Temas baseados em histórias (menos usadas primeiro).
  const sorted = [...input.stories].sort((a, b) => a.reuseCount - b.reuseCount);
  for (const story of sorted) {
    if (suggestions.length >= count) break;
    const topic = story.title.length > 80 ? story.title.slice(0, 77) + "..." : story.title;
    const rationale = `Baseado na história "${story.title}" (${story.categories.join(", ")}).`;
    suggestions.push({ topic, rationale, storyId: story.id });
  }

  // 2. Se ainda faltam temas, usar keywords de diferenciação.
  const diffKeywords = (input.keywordProfile.differentiationKeywords ?? []).filter(
    (k) => !suggestions.some((s) => s.topic.toLowerCase().includes(k.toLowerCase())),
  );
  for (const kw of diffKeywords) {
    if (suggestions.length >= count) break;
    suggestions.push({
      topic: `O que aprendi sobre ${kw.toLowerCase()}`,
      rationale: `Tema baseado na keyword de diferenciação "${kw}".`,
      storyId: null,
    });
  }

  // 3. Se ainda faltam, usar keywords prioritárias.
  const prioKeywords = (input.keywordProfile.priorityKeywords ?? []).filter(
    (k) =>
      !suggestions.some(
        (s) => s.topic.toLowerCase().includes(k.toLowerCase()),
      ),
  );
  for (const kw of prioKeywords) {
    if (suggestions.length >= count) break;
    suggestions.push({
      topic: `Como ${kw.toLowerCase()} molda o teu dia a dia`,
      rationale: `Tema sugerido pela keyword prioritária "${kw}".`,
      storyId: null,
    });
  }

  return suggestions.slice(0, count);
}

/**
 * Cria entradas de calendário para um conjunto de sugestões.
 * Útil para a UI gerar a semana de uma vez. Cada entrada transporta o
 * `storyId` da sugestão de origem: é a chave que permite à aprovação em bloco
 * do Concierge ligar o rascunho aprovado ao tema (sem joins por índice).
 */
export function suggestionsToCalendarEntries(
  workspaceId: string,
  weekKey: string,
  suggestions: TopicSuggestion[],
): (Omit<CalendarEntry, "createdAt" | "updatedAt"> & { storyId: string | null })[] {
  // Distribui as sugestões ao longo da semana (segunda a sexta).
  const baseDate = new Date(weekKey);
  return suggestions.map((s, i) => {
    const day = new Date(baseDate);
    day.setDate(day.getDate() + i);
    return {
      id: crypto.randomUUID(),
      workspaceId,
      scheduledFor: day.toISOString(),
      weekKey,
      topic: s.topic,
      status: "draft" as const,
      contentItemId: null,
      publishedAt: null,
      publishError: null,
      publishClaimId: null,
      publishClaimedAt: null,
      publishAttemptCount: 0,
      storyId: s.storyId,
    };
  });
}