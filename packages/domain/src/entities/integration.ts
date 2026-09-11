import { z } from "zod";

export const IntegrationProviderSchema = z.enum(["linkedin"]);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const IntegrationStatusSchema = z.enum([
  "connected",
  "revoked",
  "expired",
  "error",
  "pending",
]);
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;

/**
 * Ligação a uma API autorizada (LinkedIn — Fase 4). Sem scraping, sem
 * automação de browser (ADR-004). O token é cifrado server-side; aqui só
 * guardamos referência ao segredo, nunca o valor.
 */
export const IntegrationConnectionSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  provider: IntegrationProviderSchema,
  status: IntegrationStatusSchema,
  scopes: z.array(z.string()).default([]),
  /** Referência ao segredo cifrado no cofre (ex.: chave no Secret Manager). */
  tokenRef: z.string().max(300).nullable().default(null),
  oauthState: z.string().nullable().optional(),
  codeVerifier: z.string().nullable().optional(),
  connectedAt: z.string().datetime().nullable().default(null),
  expiresAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type IntegrationConnection = z.infer<typeof IntegrationConnectionSchema>;