import { z } from "zod";

/**
 * Personas do produto (PRD secção 4).
 * P1..P5 — cada uma tem presets de voz, keywords, volume e sensibilidade.
 */
export const PersonaTypeSchema = z.enum(["P1", "P2", "P3", "P4", "P5"]);
export type PersonaType = z.infer<typeof PersonaTypeSchema>;

/**
 * Volume de publicação esperado para a conta (afeta o calendário editorial).
 */
export const ContentVolumeSchema = z.enum(["low", "medium", "high"]);
export type ContentVolume = z.infer<typeof ContentVolumeSchema>;

/**
 * Sensibilidade de exposição: controla quanto do contexto real (empregador,
 * dados sensíveis) pode aparecer no conteúdo. P1 exige sensibilidade máxima
 * (não expor empregador atual); P4/P5 têm risco reputacional alto.
 */
export const SensitivityLevelSchema = z.enum([
  "standard", // P2, P3 — contexto geral sem segredos
  "high", // P1 — não expor empregador atual
  "critical", // P4, P5 — risco reputacional, revisão extra
]);
export type SensitivityLevel = z.infer<typeof SensitivityLevelSchema>;

/**
 * Configuração de voz da conta (RF-07: trocar voz/público/volume não exige
 * alteração de código — é configuração por conta, nunca hardcoded).
 */
export const VoiceConfigSchema = z.object({
  /** Tom dominante, ex.: "próximo", "direto", "autoridade calma". */
  tone: z.string().min(1).max(80),
  /** Público-alvo da conta, ex.: "gestores de produto em scale-ups". */
  audience: z.string().min(1).max(200),
  /** Idioma do conteúdo. Português inicial; preparado para inglês. */
  language: z.enum(["pt-PT", "pt-BR", "en-US"]).default("pt-PT"),
  /** Frequência alvo de publicação. */
  volume: ContentVolumeSchema.default("medium"),
  /**
   * Estilo de abertura preferido (uma das quatro estruturas de hook do gate).
   * null = sem preferência, o motor escolhe.
   */
  preferredHook: z.enum(["contradiction", "number_result", "story_open", "question_challenge", "polarizing_statement"]).nullable().default(null),
  /** Tópicos a evitar por política da conta. */
  offLimitsTopics: z.array(z.string()).default([]),
});

/**
 * Quota mensal padrão de tokens de IA para workspaces NOVOS — fonte única de
 * verdade (DATA-01). Unificada em **100.000** para não reduzir a quota de quem
 * já corria com esse valor em MemoryStore/authService/quotaLoader (evitar
 * regressão silenciosa). O enforcement real lê `workspaces.ai_quota_monthly_tokens`
 * da DB (ai-gateway); esta constante é só o valor inicial/fallback.
 * "Quota por plano" (não constante) é trabalho futuro — TASK-06.
 */
export const DEFAULT_AI_QUOTA_MONTHLY_TOKENS = 100_000;

/**
 * Uma conta (workspace) do Ghost Profile.
 * Todas as entidades de dados do utilizador estão isoladas por workspace_id
 * (RF-02) e protegidas por RLS com teste positivo e negativo.
 */
export const WorkspaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  persona: PersonaTypeSchema,
  voice: VoiceConfigSchema,
  /** Quota mensal de tokens de IA (usada pelo ai-gateway — PLR secção 4; default unificado — ver DEFAULT_AI_QUOTA_MONTHLY_TOKENS). */
  aiQuotaMonthlyTokens: z.number().int().nonnegative().default(DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
  aiQuotaUsedTokens: z.number().int().nonnegative().default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;
export type Workspace = z.infer<typeof WorkspaceSchema>;

/**
 * Config de voz neutra usada como fallback por MemoryStore e pela reconstrução
 * cloud (CLEAN-02: elimina o literal duplicado entre `store.ts` e `authService.ts`).
 * Não passa pelo parse do schema (o `audience` pode arrancar vazio); é só o ponto
 * de partida editável pelo utilizador no onboarding.
 */
export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  tone: "neutro",
  audience: "",
  language: "pt-PT",
  volume: "medium",
  preferredHook: null,
  offLimitsTopics: [],
};

/**
 * Papéis de utilizadores dentro de um workspace (RBAC).
 * owner: controlo total, faturação e gestão de membros.
 * approver: autorização de pedidos de upgrade e moderação.
 * member: criação e agendamento de conteúdos.
 */
export const WorkspaceRoleSchema = z.enum(["owner", "approver", "member"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const WorkspaceMemberSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  userId: z.string().uuid(),
  email: z.string().email().optional(),
  name: z.string().optional(),
  role: WorkspaceRoleSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
