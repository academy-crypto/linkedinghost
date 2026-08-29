import { z } from "zod";

/**
 * Estado de um ContentItem (RF-03).
 * - draft: rascunho em edição, nunca apresentado como pronto
 * - ready: passou no gate de validação (ContentGateResult aprovado associado)
 * - approved: aprovado explicitamente pelo utilizador (RF-05)
 * - scheduled: agendado no calendário
 * - published: publicado (manualmente pelo utilizador)
 * - rejected: reprovado pelo utilizador ou pelo gate sem correção
 */
export const ContentStatusSchema = z.enum([
  "draft",
  "ready",
  "approved",
  "scheduled",
  "published",
  "rejected",
]);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const ContentTypeSchema = z.enum(["post", "article", "carousel"]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

/**
 * Estrutura do conteúdo em três atos (exigência do gate).
 * hook: abertura nas duas primeiras linhas
 * development: desenvolvimento com número/caso/opinião
 * conclusion: fecho com CTA
 */
export const ThreeActStructureSchema = z.object({
  hook: z.string().min(1).max(300),
  development: z.string().min(1),
  conclusion: z.string().min(1).max(500),
});
export type ThreeActStructure = z.infer<typeof ThreeActStructureSchema>;

/**
 * Um item de conteúdo (post, artigo ou carrossel).
 * Um ContentItem só pode ser marcado como `ready` depois de um
 * ContentGateResult aprovado associado (PLR secção 3).
 */
export const ContentItemSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    type: ContentTypeSchema.default("post"),
    status: ContentStatusSchema.default("draft"),
    topic: z.string().min(1).max(300),
    structure: ThreeActStructureSchema.optional(),
    /** Corpo em markdown (export de TipTap) com hook + desenvolvimento + conclusão. */
    body: z.string().default(""),
    hashtags: z.array(z.string().max(60)).default([]),
    cta: z.string().max(300).optional(),
    keywordsUsed: z.array(z.string()).default([]),
    storyBankItemId: z.string().uuid().nullable().default(null),
    source: z.enum(["ai_generated", "template_offline", "user_written"]).default("ai_generated"),
    aiRunId: z.string().uuid().nullable().default(null),
    /** Id do último ContentGateResult associado a este item. */
    lastGateResultId: z.string().uuid().nullable().default(null),
    scheduledFor: z.string().datetime().nullable().default(null),
    publishedAt: z.string().datetime().nullable().default(null),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .superRefine((item, ctx) => {
    // RF-03: pronto (ready/approved/scheduled/published) exige gate aprovado.
    if (
      item.status !== "draft" &&
      item.status !== "rejected" &&
      item.lastGateResultId === null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lastGateResultId"],
        message:
          "Um ContentItem só pode sair de draft com um ContentGateResult aprovado associado (RF-03).",
      });
    }
  });

export type ContentItem = z.infer<typeof ContentItemSchema>;

/**
 * Versão de um ContentItem — histórico de edição (registo de versões).
 */
export const ContentVersionSchema = z.object({
  id: z.string().uuid(),
  contentItemId: z.string().uuid(),
  versionNumber: z.number().int().positive().default(1),
  body: z.string(),
  structure: ThreeActStructureSchema.optional(),
  hashtags: z.array(z.string()).default([]),
  cta: z.string().max(300).optional(),
  changedBy: z.string().uuid(),
  note: z.string().max(500).optional(),
  createdAt: z.string().datetime(),
});
export type ContentVersion = z.infer<typeof ContentVersionSchema>;