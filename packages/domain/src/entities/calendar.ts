import { z } from "zod";

export const CalendarEntryStatusSchema = z.enum([
  "draft", // tema proposto, ainda sem conteúdo
  "scheduled", // conteúdo aprovado e agendado (publicação manual)
  "published",
  "skipped",
]);
export type CalendarEntryStatus = z.infer<typeof CalendarEntryStatusSchema>;

/**
 * Entrada do calendário editorial (Jornada 2).
 * A semana ativa é verificada; o sistema propõe tema ou o utilizador propõe.
 */
export const CalendarEntrySchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  /** Data alvo da publicação. */
  scheduledFor: z.string().datetime(),
  /** Data (ISO yyyy-mm-dd) da semana do calendário a que pertence. */
  weekKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  topic: z.string().min(1).max(300).nullable().default(null),
  status: CalendarEntryStatusSchema.default("draft"),
  contentItemId: z.string().uuid().nullable().default(null),
  /** Preenchido pelo ciclo de agendamento quando a publicação é bem-sucedida. */
  publishedAt: z.string().datetime().nullable().default(null),
  /** Mensagem de erro da última tentativa (entrada mantém scheduled para retry). */
  publishError: z.string().max(1000).nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CalendarEntry = z.infer<typeof CalendarEntrySchema>;