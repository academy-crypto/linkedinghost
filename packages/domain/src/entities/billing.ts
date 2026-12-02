import { z } from "zod";

/**
 * Tipos de plano no mercado angolano (KZ).
 * FREE → BRONZE → SILVER → GOLD → PLATINUM.
 */
export const PlanTierSchema = z.enum(["free", "bronze", "silver", "gold", "platinum"]);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export const BillingCycleSchema = z.enum(["monthly", "annual"]);
export type BillingCycle = z.infer<typeof BillingCycleSchema>;

export const PaymentMethodSchema = z.enum(["transferencia", "multicaixa_express", "unitel_money", "referencia"]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum(["pending", "approved", "rejected", "canceled"]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const BillingRequestTypeSchema = z.enum(["plan", "booster", "plan_and_booster"]);
export type BillingRequestType = z.infer<typeof BillingRequestTypeSchema>;

export const BoosterIdSchema = z.enum(["mini", "pro", "master"]);
export type BoosterId = z.infer<typeof BoosterIdSchema>;

const OptionalHttpsUrlSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    }
    return value;
  },
  z
    .string()
    .url("Indica um endereço https:// válido.")
    .refine((u) => /^https:\/\//i.test(u), {
      message: "O URL do comprovativo tem de começar por https://.",
    })
    .optional(),
);

/**
 * Pedido de upgrade/subscrição (Billing).
 * Criado quando o utilizador solicita um plano pago e escolhe um método de
 * pagamento. O admin (painel) aprova ou rejeita.
 */
export const BillingRequestSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  requestType: BillingRequestTypeSchema.default("plan"),
  plan: PlanTierSchema,
  billingCycle: BillingCycleSchema.default("monthly"),
  boosterId: BoosterIdSchema.nullable().optional(),
  paymentMethod: PaymentMethodSchema,
  /** Referência única de pagamento gerada (ex: GP-XXXXXXXX-XXXX). */
  paymentRef: z.string().min(1).max(60),
  /** Preço proposto no momento do pedido. */
  amountKz: z.number().int().nonnegative(),
  status: PaymentStatusSchema.default("pending"),
  receiptUrl: OptionalHttpsUrlSchema,
  receiptStoragePath: z.string().max(500).optional(),
  /** Notas opcionais do utilizador. */
  notes: z.string().max(2000).optional(),
  /** Motivo de rejeição registado pelo admin. */
  rejectionReason: z.string().max(1000).nullable().optional(),
  /** Utilizador que submeteu o pedido (alinhado com `billing_requests.requested_by`). */
  requestedBy: z.string().uuid().nullable().optional(),
  /** Quem decidiu (atualizado no approve/reject). */
  decidedBy: z.string().uuid().nullable().default(null),
  decidedAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type BillingRequest = z.infer<typeof BillingRequestSchema>;

/**
 * Transação de crédito (Ledger) para auditoria e controlo transacional.
 */
export const CreditTransactionSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  userId: z.string().uuid().nullable().default(null),
  amount: z.number().int(),
  balanceAfter: z.number().int().nonnegative(),
  reason: z.string().min(1).max(255),
  clientOperationId: z.string().uuid().nullable().optional(),
  createdAt: z.string().datetime(),
});
export type CreditTransaction = z.infer<typeof CreditTransactionSchema>;