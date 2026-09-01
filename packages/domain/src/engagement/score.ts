import type { PostEngagement } from "../entities/engagement.js";

/**
 * Score ponderado de um post publicado (RF-3.1) — métrica principal do
 * dashboard, em vez das métricas brutas isoladas.
 *
 * Fórmula (documentada para a UI):
 *   base = likes + regularComments + longComments × 15 + saves × 5
 *   onde regularComments = comments − longComments  (comentários curtos valem 1×)
 *   total = repliedWithin90min ? base × 2.3 : base
 *
 * Fundamentos (SSI Multiplier Engine, RF-6.2): save ≈ 5× curtida, comentário
 * com 15+ palavras ≈ 15× (visibilidade futura), resposta ≤90min ≈ ×2.3
 * (visualizações).
 */

/** Pesos do score ponderado (RF-3.1) — exportados para a UI mostrar. */
export const WEIGHTS = {
  /** Valor de um save (≈5× uma curtida). */
  save: 5,
  /** Valor de um comentário longo (15+ palavras, ≈15×). */
  longComment: 15,
  /** Valor de uma curtida/comentário curto (base). */
  regularComment: 1,
  /** Multiplicador por resposta a comentário em ≤90 min (×2.3). */
  reply90minMultiplier: 2.3,
} as const;

/** Fórmula legível para mostrar na UI. */
export const SCORE_FORMULA =
  "base = likes + (comments − longComments) + longComments×15 + saves×5; repliedWithin90min ? base×2.3 : base";

export type WeightedScoreInput = Pick<
  PostEngagement,
  "likes" | "comments" | "shares" | "saves" | "longComments" | "repliedWithin90min"
>;

export function weightedScore(e: WeightedScoreInput): number {
  const regularComments = Math.max(0, e.comments - e.longComments);
  const base =
    e.likes * WEIGHTS.regularComment +
    regularComments * WEIGHTS.regularComment +
    e.longComments * WEIGHTS.longComment +
    e.saves * WEIGHTS.save;
  return e.repliedWithin90min ? base * WEIGHTS.reply90minMultiplier : base;
}
