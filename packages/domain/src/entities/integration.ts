import { z } from "zod";

export const IntegrationProviderSchema = z.enum([
  "linkedin",
  "x",
  "threads",
  "bluesky",
  "mastodon",
]);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const IntegrationTransportSchema = z.enum(["direct", "zernio"]);
export type IntegrationTransport = z.infer<typeof IntegrationTransportSchema>;

export const IntegrationStatusSchema = z.enum([
  "connected",
  "revoked",
  "expired",
  "error",
  "pending",
]);
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;

/**
 * Snapshot da identidade devolvida por `GET https://api.linkedin.com/v2/userinfo`
 * (OpenID Connect — produto "Sign In with LinkedIn using OpenID Connect").
 * Contém APENAS campos que a API oficial expõe com os escopos `openid profile
 * email`. Headline, experiência, ligações e métricas NÃO constam aqui porque
 * o endpoint não os devolve — a UI tem de os mostrar como "indisponível",
 * nunca inventados (invariante PLR/PRD).
 */
export const LinkedInProfileSnapshotSchema = z.object({
  sub: z.string().optional(),
  name: z.string().optional(),
  picture: z.string().url().optional(),
  /**
   * AUDITORIA 2026-09-19: o `/v2/userinfo` do LinkedIn devolve `locale` ora
   * como texto ("en-US"), tal como a documentação oficial o descreve, ora como
   * objecto ({country, language}), que é o que aparece na maioria das respostas
   * reais. Aceitar só uma das formas fazia o schema rejeitar o snapshot INTEIRO
   * por causa de um campo decorativo — e a UI passava a mostrar "indisponível"
   * para o nome e a foto que tinham chegado sem problema nenhum.
   */
  locale: z
    .union([
      z.string().max(50),
      z.object({
        country: z.string().optional(),
        language: z.string().optional(),
      }),
    ])
    .optional(),
  email: z.string().optional(),
  emailVerified: z.boolean().optional(),
  /** proveniência obrigatória: a UI mostra a fonte e a data em cada campo. */
  source: z.literal("linkedin_oidc_userinfo"),
  fetchedAt: z.string().datetime(),
});
export type LinkedInProfileSnapshot = z.infer<typeof LinkedInProfileSnapshotSchema>;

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
  /**
   * LINK-01: instantâneo de identidade obtido server-side no callback OAuth.
   * `null` = ainda não apanhado (ligação anterior a LINK-01 ou falha do
   * endpoint); nunca confundir com "sem perfil LinkedIn".
   */
  profileSnapshot: LinkedInProfileSnapshotSchema.nullable().optional(),
  snapshotSyncedAt: z.string().datetime().nullable().optional(),
  /** Transporte de publicação multi-canal (`direct` ou `zernio`). */
  transport: IntegrationTransportSchema.optional(),
  /** Handle da conta no canal (ex.: `@utilizador`, `user.bsky.social`). */
  handle: z.string().max(255).nullable().optional(),
  /** Nome de exibição da conta ligada. */
  displayName: z.string().max(255).nullable().optional(),
  /** URL do avatar da conta ligada. */
  avatarUrl: z.string().url().max(2000).nullable().optional(),
  /** URL da instância (ex.: Mastodon ou PDS Bluesky). */
  instanceUrl: z.string().url().max(500).nullable().optional(),
  /** Metadados livres do provedor/transporte (alinhado com `meta_json`). */
  metaJson: z.record(z.unknown()).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type IntegrationConnection = z.infer<typeof IntegrationConnectionSchema>;