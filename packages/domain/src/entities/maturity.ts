import { z } from "zod";

/**
 * Níveis de maturidade do roadmap "Escala Ghost".
 * Cada nível tem critérios de entrada que o computeMaturity verifica.
 */
export const MaturityLevelSchema = z.enum([
  "foundation",
  "solid_profile",
  "consistent_content",
  "topical_authority",
  "top_voice_eligible",
]);
export type MaturityLevel = z.infer<typeof MaturityLevelSchema>;

/**
 * Chave única de cada critério do computeMaturity.
 * É a única fonte de verdade — resolve a dispersão apontada no code-review
 * (v0.1 tinha critérios soltos na tabela, na prosa e no input).
 */
export const MaturityCriterionKeySchema = z.enum([
  "workspace_configured",          // nível 0
  "voice_configured",              // nível 0
  "audit_completeness_70",         // nível 1
  "cadence_met_6_weeks",           // nível 2
  "hook_diversity_3_of_4",         // nível 3
  "format_diversity_2_types",      // nível 3
  "stories_used_recently",         // nível 3
  "high_priority_contact_active",  // nível 3
  "audit_reaudit_85_90d",          // nível 3
  "self_nomination_submitted",     // nível 4
]);
export type MaturityCriterionKey = z.infer<typeof MaturityCriterionKeySchema>;

/**
 * Check individual de um critério de maturidade (segue o padrão do GateCheckSchema).
 */
export const MaturityCheckSchema = z.object({
  key: MaturityCriterionKeySchema,
  passed: z.boolean(),
  message: z.string().max(300),
});
export type MaturityCheck = z.infer<typeof MaturityCheckSchema>;

/**
 * Snapshot da maturidade num momento.
 * É histórico — não se sobrescreve, para permitir verificar evolução.
 */
export const MaturitySnapshotSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  level: MaturityLevelSchema,
  checks: z.array(MaturityCheckSchema),
  /** Versão do computeMaturity que produziu este snapshot (para auditoria histórica). */
  maturityVersion: z.string().min(1),
  selfReportedSSI: z.number().min(0).max(100).nullable().default(null),
  selfNominationSubmitted: z.boolean().default(false),
  computedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MaturitySnapshot = z.infer<typeof MaturitySnapshotSchema>;

/**
 * Recomendação acionável para o utilizador colmatar um critério em falta.
 * V1 determinística: mapa fixo critério → ação.
 * V2 (com ai-gateway real) pode personalizar e priorizar.
 */
export const MaturityRecommendationSchema = z.object({
  criterionKey: MaturityCriterionKeySchema,
  action: z.string().max(300),
  ctaHref: z.string().max(300).optional(),
});
export type MaturityRecommendation = z.infer<typeof MaturityRecommendationSchema>;