import { z } from "zod";

/**
 * Interações recebidas num post publicado, registadas manualmente pelo
 * utilizador (v0.3). O domínio não tem API de analytics (ADR-004 limita a
 * via da API autorizada) — por isso o engagement é autorreportado, tal como
 * o `selfReportedSSI`. Pode haver várias leituras por post (recordedAt).
 */
export const PostEngagementSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  contentItemId: z.string().uuid(),
  likes: z.number().int().nonnegative().default(0),
  comments: z.number().int().nonnegative().default(0),
  shares: z.number().int().nonnegative().default(0),
  /** Impressões/alcançe, se o utilizador o souber (opcional, >= 0). */
  impressions: z.number().int().nonnegative().default(0),
  // RF-3.1 — qualidade do engagement (score ponderado + matriz de diagnóstico).
  /** Salvamentos do post (peso 5× no score ponderado). */
  saves: z.number().int().nonnegative().default(0),
  /** Comentários com 15+ palavras (peso 15× no score ponderado). */
  longComments: z.number().int().nonnegative().default(0),
  /** Respondeu a comentários em ≤90 min (multiplicador ×2.3). */
  repliedWithin90min: z.boolean().default(false),
  /** Momento em que esta leitura de interações foi registada. */
  recordedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PostEngagement = z.infer<typeof PostEngagementSchema>;
