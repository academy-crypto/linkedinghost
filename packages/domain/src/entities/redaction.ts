import { z } from "zod";

/**
 * Regra de redação de dados sensíveis: termo proibido definido pelo utilizador
 * e o termo genérico substituto sugerido (PRD funcionalidade P0).
 * Utilizada pelo gate de validação (check `no_redaction_terms`).
 */
export const RedactionRuleSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  /** Termo proibido (ex.: "nome do cliente X"). */
  forbiddenTerm: z.string().min(1).max(200),
  /** Termo genérico substituto (ex.: "um cliente do setor Y"). */
  substituteTerm: z.string().min(1).max(200),
  isActive: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type RedactionRule = z.infer<typeof RedactionRuleSchema>;

/**
 * Conjunto de keywords prioritárias e de diferenciação por conta (PRD P0).
 * Com preset inicial sugerido por persona (P1..P5).
 */
export const KeywordProfileSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  /** Keywords que o conteúdo DEVE conter (mínimo de 2 por post — check do gate). */
  priorityKeywords: z.array(z.string().min(1).max(100)).default([]),
  /** Keywords que diferenciam esta conta de concorrentes. */
  differentiationKeywords: z.array(z.string().min(1).max(100)).default([]),
  /**
   * Preset inicial sugerido pela persona da conta.
   * Ex.: P1-keywords, P3-keywords, etc. Opcional — o utilizador pode personalizar.
   */
  preset: z.string().max(50).nullable().default(null),
  isActive: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type KeywordProfile = z.infer<typeof KeywordProfileSchema>;

/**
 * Guia carregado pelo utilizador (branding, SEO, indústria, voz) que o motor
 * de geração consulta antes de escrever (PRD P1, MVP versão simples).
 */
export const ReferenceDocumentSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  /** Categoria do documento. */
  contentType: z.enum(["branding", "seo", "industry", "voice"]).default("industry"),
  /** URL do ficheiro no Supabase Storage. */
  fileUrl: z.string().url().max(2000),
  /** Tamanho em bytes. */
  sizeBytes: z.number().int().nonnegative().default(0),
  isActive: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ReferenceDocument = z.infer<typeof ReferenceDocumentSchema>;