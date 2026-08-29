import { z } from "zod";

export const StoryCategorySchema = z.enum([
  "learning", // aprendizagem (P1)
  "decision", // decisão tomada (P2, P3)
  "team", // liderança de equipa (P2)
  "failure", // erro/lição
  "win", // resultado/número (P3)
  "vision", // visão/estratégia (P4)
  "brand", // representação de marca (P5)
]);
export type StoryCategory = z.infer<typeof StoryCategorySchema>;

/**
 * História real do utilizador (Jornada 4).
 * Composta por contexto (situação), facto (o que aconteceu) e número
 * (resultado mensurável quando aplicável). O sistema regista o uso de cada
 * história (RF-06) e sugere primeiro as menos usadas.
 */
export const StoryBankItemSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  title: z.string().min(1).max(200),
  context: z.string().min(1).max(3000),
  fact: z.string().min(1).max(3000),
  /** Resultado mensurável opcional (ex.: "+32% de conversão"). */
  number: z.string().max(300).optional(),
  categories: z.array(StoryCategorySchema).min(1),
  /** Contador de reutilização — RF-06. */
  reuseCount: z.number().int().nonnegative().default(0),
  lastUsedAt: z.string().datetime().nullable().default(null),
  /** Sensibilidade de exposição (P1: não expor empregador atual). */
  sensitive: z.boolean().default(false),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type StoryBankItem = z.infer<typeof StoryBankItemSchema>;

/**
 * Sugestão de história menos usada (Jornada 4, passo 2).
 * Guarda de idempotência: "história já sugerida hoje" persiste em BD (PLR secção 4).
 */
export const StorySuggestionSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  storyBankItemId: z.string().uuid(),
  /** Chave de idempotência ex.: `2026-02-27` — impede sugerir a mesma no mesmo dia. */
  idempotencyKey: z.string().min(1).max(50),
  suggestedAt: z.string().datetime(),
});
export type StorySuggestion = z.infer<typeof StorySuggestionSchema>;