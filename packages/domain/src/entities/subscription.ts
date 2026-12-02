import { z } from "zod";

export const SubscriptionPlanSchema = z.enum([
  "free",
  "bronze",
  "silver",
  "gold",
  "platinum",
  "pro",
  "concierge",
]);
export type SubscriptionPlan = z.infer<typeof SubscriptionPlanSchema>;

export const SubscriptionStatusSchema = z.enum([
  "trialing",
  "active",
  "past_due",
  "canceled",
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

/**
 * Subscrição de billing (Fase 5 — modo concierge para P4).
 */
export const SubscriptionSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  plan: SubscriptionPlanSchema.default("free"),
  status: SubscriptionStatusSchema.default("active"),
  /** Referência no provedor de billing. */
  providerRef: z.string().max(300).nullable().default(null),
  currentPeriodStart: z.string().datetime().nullable().default(null),
  currentPeriodEnd: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Subscription = z.infer<typeof SubscriptionSchema>;

/**
 * Evento de auditoria de segurança (quem fez o quê, quando, com que IP/UA).
 * Usado para detetar vazamento de dados entre contas.
 */
export const AuditEventSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  actorId: z.string().uuid().nullable().default(null),
  action: z.string().min(1).max(200),
  resourceType: z.string().max(100).optional(),
  resourceId: z.string().uuid().nullable().default(null),
  metadata: z.record(z.unknown()).default({}),
  ipAddress: z.string().max(100).optional(),
  userAgent: z.string().max(500).optional(),
  createdAt: z.string().datetime(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;