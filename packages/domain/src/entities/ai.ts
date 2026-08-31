import { z } from "zod";

export const AiOperationSchema = z.enum([
  "audit_profile",
  "generate_content",
  "suggest_story",
  "generate_calendar",
  "concierge_package",
  "generate_cold_connection",
  "generate_follow_up",
  "generate_post_connect_dm",
  "generate_dm_conversion",
  "generate_strategic_comment",
  "maturity_coaching",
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

/**
 * Pedido para a Edge Function ai-gateway (R5).
 * Espelha o body esperado em POST /functions/v1/ai-gateway.
 */
export const AiGatewayRequestSchema = z.object({
  workspaceId: z.string().uuid(),
  operation: AiOperationSchema,
  variables: z.record(z.string(), z.string()),
  idempotencyKey: z.string().min(1).max(100).optional(),
});
export type AiGatewayRequest = z.infer<typeof AiGatewayRequestSchema>;

/**
 * Resposta da Edge Function ai-gateway (200 OK).
 */
export const AiGatewayResponseSchema = z.object({
  text: z.string().min(1),
  runId: z.string().uuid(),
  promptVersion: z.string().min(1).max(50),
});
export type AiGatewayResponse = z.infer<typeof AiGatewayResponseSchema>;