import { z } from "zod";

export const AuditStatusSchema = z.enum(["queued", "running", "completed", "failed"]);
export type AuditStatus = z.infer<typeof AuditStatusSchema>;

/**
 * Auditoria do perfil (Jornada 1, passo 2): pontos fortes, lacunas,
 * oportunidades e recomendações. Score de completude 0–100.
 */
export const ProfileAuditSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  profileId: z.string().uuid(),
  status: AuditStatusSchema.default("queued"),
  completenessScore: z.number().min(0).max(100).default(0),
  strengths: z.array(z.string()).default([]),
  weaknesses: z.array(z.string()).default([]),
  opportunities: z.array(z.string()).default([]),
  recommendations: z.array(z.string()).default([]),
  aiRunId: z.string().uuid().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type ProfileAudit = z.infer<typeof ProfileAuditSchema>;