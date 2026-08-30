import { z } from "zod";

/**
 * Nível de prioridade do contacto (PRD CRM, lacuna 6 do mercado).
 * Adicionado na ronda de maturidade (Escala Ghost) — ver docs/roadmap-maturidade-spec-v0.2.md
 */
export const ContactPrioritySchema = z.enum(["standard", "high", "critical"]);
export type ContactPriority = z.infer<typeof ContactPrioritySchema>;

/**
 * Contacto do CRM de contactos (PRD P1).
 * Networking de alto nível: guarda contexto da relação para personalizar follow-up.
 */
export const ContactSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  name: z.string().min(1).max(200),
  company: z.string().max(200).optional(),
  role: z.string().max(200).optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  email: z.string().email().optional(),
  tags: z.array(z.string().max(60)).default([]),
  priority: ContactPrioritySchema.default("standard"),
  notes: z.string().max(5000).optional(),
  lastInteractionAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Contact = z.infer<typeof ContactSchema>;