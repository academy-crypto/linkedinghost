import { z } from "zod";

/**
 * Nível de prioridade do contacto (PRD CRM, lacuna 6 do mercado).
 * Adicionado na ronda de maturidade (Escala Ghost) — ver docs/roadmap-maturidade-spec-v0.2.md
 */
export const ContactPrioritySchema = z.enum(["high", "medium", "low"]);
export type ContactPriority = z.infer<typeof ContactPrioritySchema>;

/**
 * Tier do contacto (RF-4.1) — nível de profundidade da relação.
 * 1 = Elite (alvos estratégicos C-Level; exige 14 dias de comentário prévio),
 * 2 = Nicho (pares/influenciadores; exige 14 dias),
 * 3 = Suporte (comunidade que já amplifica o conteúdo; relação quente —
 *     dispensa o ciclo de comentários, ver approachGuard).
 */
export const ContactTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type ContactTier = z.infer<typeof ContactTierSchema>;

/**
 * Fase do ciclo de relação no LinkedIn (RF-4.1):
 * observing → commenting → connect_requested → connected → relationship.
 */
export const ContactConnectionPhaseSchema = z.enum([
  "observing",
  "commenting",
  "connect_requested",
  "connected",
  "relationship",
]);
export type ContactConnectionPhase = z.infer<typeof ContactConnectionPhaseSchema>;

/**
 * Contacto do CRM de contactos (PRD P1).
 * Networking de alto nível: guarda contexto da relação para personalizar follow-up.
 */
export const InteractionEventTypeSchema = z.enum([
  "comment",
  "dm",
  "meeting",
  "note",
  "status_change",
]);
export type InteractionEventType = z.infer<typeof InteractionEventTypeSchema>;

export const InteractionEventSchema = z.object({
  id: z.string(),
  type: InteractionEventTypeSchema,
  at: z.string().datetime(),
  note: z.string().max(1000).optional(),
});
export type InteractionEvent = z.infer<typeof InteractionEventSchema>;

export const ContactSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  name: z.string().min(1).max(200),
  company: z.string().max(200).optional(),
  role: z.string().max(200).optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  email: z.string().email().optional(),
  tags: z.array(z.string().max(60)).default([]),
  priority: ContactPrioritySchema.default("medium"),
  // RF-4.1 — extensão do Contact (motor ghost de gestão de contactos).
  tier: ContactTierSchema.default(2),
  connectionPhase: ContactConnectionPhaseSchema.default("observing"),
  lastDMAt: z.string().datetime().nullable().default(null),
  commentActivityStartedAt: z.string().datetime().nullable().default(null),
  linkedinSsiRelevance: z.number().min(0).max(100).optional(),
  notes: z.string().max(5000).optional(),
  lastInteractionAt: z.string().datetime().nullable().default(null),
  interactionHistory: z.array(InteractionEventSchema).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Contact = z.infer<typeof ContactSchema>;