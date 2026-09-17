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
  PromptEvidence,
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
  /**
   * Banco de evidências do workspace, encaminhado para o gate de cada rascunho.
   * Sem ele o pacote em bloco escapava ao check de números sem fonte — a mesma
   * verificação que o `ai-gateway` aplica no caminho do servidor.
   */
  evidence?: PromptEvidence[];
}

export interface PackageDraft {
  item: ContentItem;
  gateResult: ContentGateResult;
  correctionIterations: number;
}

/**
 * Entrada de calendário sugerida pelo pacote. Além do `Omit<CalendarEntry,
 * timestamps>` (pronto para `store.upsertCalendarEntry`), traz `storyId`: a
 * história que originou o tema — é a chave que permite à aprovação em bloco
 * ligar o rascunho aprovado à entrada correspondente (Jornada 3, PRD §7).
 */
export type PackageCalendarSuggestion = Omit<CalendarEntry, "createdAt" | "updatedAt"> & {
  storyId: string | null;
};

export interface ConciergePackage {
  audit: ProfileAudit;
  calendar: PackageCalendarSuggestion[];
  drafts: PackageDraft[];
  metadata: {
    storiesUsed: number;
    /** Ids das histórias efetivamente usadas, na ordem de uso (RF-06). */
    usedStoryIds: string[];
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
  // suggestionsToCalendarEntries transporta o storyId de origem em cada entrada —
  // é a chave que permite à aprovação em bloco ligar rascunho e tema sem joins
  // posicionais.
  const calendar = suggestionsToCalendarEntries(
    input.workspaceId,
    input.weekKey,
    topicSuggestions,
  );

  // 3. Rascunhos (com gate integrado)
  const count = input.draftCount ?? 5;
  const sortedStories = [...input.stories].sort((a, b) => a.reuseCount - b.reuseCount);
  const drafts: PackageDraft[] = [];
  const usedStoryIds: string[] = [];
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
      keywords,
      voice: input.voice,
      redactionRules: input.redactionRules,
      evidence: input.evidence,
    });
    // Proveniência: o item sabe de que história veio — é a chave que liga o
    // rascunho aprovado à entrada de calendário na aprovação em bloco.
    const item: ContentItem = { ...generated.item, storyBankItemId: story.id };
    drafts.push({
      item,
      gateResult: generated.gateResult,
      correctionIterations: generated.correctionIterations,
    });
    // RF-06: o pacote usou esta história; a UI regista o uso (registerStoryUse)
    // com esta lista em vez de duplicar o critério de ordenação do motor.
    usedStoryIds.push(story.id);
  }

  const approved = drafts.filter((d) => d.gateResult.status === "approved").length;
  const failed = drafts.filter((d) => d.gateResult.status === "failed").length;

  return {
    audit,
    calendar,
    drafts,
    metadata: {
      storiesUsed: usedCount,
      usedStoryIds,
      draftsApproved: approved,
      draftsFailed: failed,
      generatedAt: now,
      version: "1.1.0",
    },
  };
}