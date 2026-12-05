import { z } from "zod";

export const AiOperationSchema = z.enum([
  "audit_profile",
  "audit_profile_section",
  "generate_section_proposals",
  "generate_content",
  "suggest_story",
  "generate_calendar",
  "concierge_package",
  "maturity_coaching",
  // Fase B — networking (RF-4.3/4.4): geradores de mensagem + comentário estratégico.
  "generate_cold_connection",
  "generate_follow_up",
  "generate_post_connect_dm",
  "generate_dm_conversion",
  "generate_strategic_comment",
  // The Architect — otimização de perfil (headline, about, hashtags).
  "generate_headline",
  "generate_about",
  "generate_hashtags",
  // Multi-canal — adaptação de conteúdo para plataformas externas.
  "adapt_platform_variant",
]);
export type AiOperation = z.infer<typeof AiOperationSchema>;

export const AiRunStatusSchema = z.enum(["queued", "running", "succeeded", "failed"]);
export type AiRunStatus = z.infer<typeof AiRunStatusSchema>;

/**
 * Registo de uma execução de IA (auditoria, quota, custo).
 * Nenhum endpoint de IA sem autenticação e quota antes do primeiro token
 * (PLR secção 4). O AiRun persiste tokens usados por conta para a quota.
 */
export const AiRunSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  operation: AiOperationSchema,
  model: z.string().min(1).max(120),
  /** Versão do prompt usado (prompts versionados — Fase 3). */
  promptVersion: z.string().max(50).default("1.0.0"),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  status: AiRunStatusSchema.default("queued"),
  error: z.string().max(2000).nullable().default(null),
  /** Chave de idempotência da operação (persistida, nunca só em memória). */
  idempotencyKey: z.string().min(1).max(100).nullable().default(null),
  startedAt: z.string().datetime().nullable().default(null),
  completedAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
});
export type AiRun = z.infer<typeof AiRunSchema>;