import {
  auditProfile,
  generateFirstDraft,
  suggestCalendarTopics,
  suggestionsToCalendarEntries,
} from "@ghost/content-engine";
import type {
  Profile,
  ProfileAudit,
  StoryBankItem,
  CalendarEntry,
  KeywordProfile,
  ContentItem,
  ContentGateResult,
  RedactionRule,
  VoiceConfig,
} from "@ghost/domain";

/**
 * Pacote mensal do Concierge (P1/P2): auditoria + calendário + rascunhos
 * com gate integrado e prompts versionados.
 */

export interface ConciergePackageInput {
  workspaceId: string;
  profile: Profile;
  keywordProfile: KeywordProfile;
  stories: Pick<StoryBankItem, "id" | "title" | "context" | "fact" | "number" | "categories" | "reuseCount">[];
  voice: VoiceConfig;
  redactionRules?: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[];
  /** Número de rascunhos a gerar (padrão: 5). */
  draftCount?: number;
  /** Semana de início do calendário. */
  weekKey: string;
}

export interface PackageDraft {
  item: ContentItem;
  gateResult: ContentGateResult;
  correctionIterations: number;
}

export interface ConciergePackage {
  audit: ProfileAudit;
  calendar: Omit<CalendarEntry, "createdAt" | "updatedAt">[];
  drafts: PackageDraft[];
  metadata: {
    storiesUsed: number;
    draftsApproved: number;
    draftsFailed: number;
    generatedAt: string;
    version: string;
  };
}

/**
 * Gera o pacote mensal completo.
 * 1. Auditoria do perfil.
 * 2. Sugestões de calendário para a semana.
 * 3. Geração de rascunhos (usa as histórias menos usadas primeiro).
 * 4. Gate integrado em cada rascunho.
 */
export function generateConciergePackage(input: ConciergePackageInput): ConciergePackage {
  const now = new Date().toISOString();

  // 1. Auditoria
  const audit = auditProfile(input.profile);

  // 2. Calendário
  const topicSuggestions = suggestCalendarTopics({
    workspaceId: input.workspaceId,
    weekKey: input.weekKey,
    keywordProfile: input.keywordProfile,
    stories: input.stories,
    count: Math.min(3, input.stories.length),
  });
  const calendar = suggestionsToCalendarEntries(input.workspaceId, input.weekKey, topicSuggestions);

  // 3. Rascunhos (com gate integrado)
  const count = input.draftCount ?? 5;
  const sortedStories = [...input.stories].sort((a, b) => a.reuseCount - b.reuseCount);
  const drafts: PackageDraft[] = [];
  const keywords = [
    ...(input.keywordProfile.priorityKeywords ?? []),
    ...(input.keywordProfile.differentiationKeywords ?? []),
  ].filter(Boolean);

  const usedCount = Math.min(count, sortedStories.length);
  for (let i = 0; i < usedCount; i++) {
    const story = sortedStories[i]!;
    const generated = generateFirstDraft({
      workspaceId: input.workspaceId,
      story,
      keywords: keywords.length > 0 ? keywords : ["crescimento", "aprendizagem"],
      voice: input.voice,
      redactionRules: input.redactionRules,
    });
    drafts.push({
      item: generated.item,
      gateResult: generated.gateResult,
      correctionIterations: generated.correctionIterations,
    });
  }

  const approved = drafts.filter((d) => d.gateResult.status === "approved").length;
  const failed = drafts.filter((d) => d.gateResult.status === "failed").length;

  return {
    audit,
    calendar,
    drafts,
    metadata: {
      storiesUsed: usedCount,
      draftsApproved: approved,
      draftsFailed: failed,
      generatedAt: now,
      version: "1.0.0",
    },
  };
}