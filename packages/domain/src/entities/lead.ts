import { z } from "zod";
import { InteractionEventSchema } from "./contact.js";

/**
 * Estágio do funil de captação de leads (Lead Magnet).
 * Fluxo: new → contacted → qualified → nurturing → converted (ou lost).
 */
export const LeadStatusSchema = z.enum([
  "new",
  "contacted",
  "qualified",
  "nurturing",
  "converted",
  "lost",
]);
export type LeadStatus = z.infer<typeof LeadStatusSchema>;

/**
 * Tier do lead — potencial/prioridade.
 * 1 = alto potencial, 2 = médio, 3 = a monitorizar.
 */
export const LeadTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type LeadTier = z.infer<typeof LeadTierSchema>;

/**
 * Origem do lead (onde foi captado).
 */
export const LeadSourceSchema = z.enum([
  "post_comment",
  "dm_inbound",
  "connection_request",
  "manual",
  "campaign",
]);
export type LeadSource = z.infer<typeof LeadSourceSchema>;

/**
 * Lead — pessoa em funil de captação (Lead Magnet).
 * Distinto do Contact (CRM de networking): o lead é uma oportunidade de
 * negócio em estágios de conversão; o contact é uma relação de rede.
 */
export const LeadSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  contactId: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(200),
  email: z.string().email().max(320).optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  company: z.string().max(200).optional(),
  position: z.string().max(200).optional(),
  status: LeadStatusSchema.default("new"),
  tier: LeadTierSchema.default(2),
  source: LeadSourceSchema.default("manual"),
  notes: z.string().max(5000).optional(),
  lastContactAt: z.string().datetime().nullable().default(null),
  interactionHistory: z.array(InteractionEventSchema).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Lead = z.infer<typeof LeadSchema>;
