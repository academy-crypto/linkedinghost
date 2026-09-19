/**
 * Cliente da LinkedIn API autorizada.
 *
 * RF-05: NUNCA publica sem confirmação explícita — `createPost` exige que o
 * chamador passe `confirmed: true`; caso contrário devolve um erro. O token de
 * acesso é fornecido pelo chamador server-side (nunca armazenado no cliente).
 */

const POSTS_URL = "https://api.linkedin.com/rest/posts";
const ME_URL = "https://api.linkedin.com/v2/userinfo";

/**
 * Versão da LinkedIn API REST a usar nos pedidos.
 * O LinkedIn depreca versões periodicamente — actualizar aqui para todos
 * os endpoints de uma só vez. Formato: YYYYMM.
 *
 * Open Permissions (self-serve) — limites desta versão:
 *  - /v2/userinfo devolve apenas: sub, name, given_name, family_name, picture,
 *    locale e, com scope `email`, o email.
 *  - /rest/posts permite publicar, editar e apagar posts do membro autenticado.
 *  - Sem acesso a página de empresa, feed, conexões ou dados de perfil além dos acima.
 *  - Sem refresh token neste nível de acesso; tokens duram 60 dias.
 */
export const LINKEDIN_API_VERSION = "202501";
export const RESTLI_PROTOCOL_VERSION = "2.0.0";

export interface LinkedInConfig {
  accessToken: string;
  /** URI da imagem da pessoa/empresa (para o author do post). */
  ownerUrn?: string;
  /** Timestamp ISO de expiração do token (quando disponível). */
  expiresAt?: string;
}

export interface CreatePostInput {
  text: string;
  visibility?: "PUBLIC" | "LOGGED_IN" | "CONNECTIONS";
  authorUrn: string;
  shareMediaCategory?: "NONE" | "ARTICLE" | "IMAGE";
  externalContentUrl?: string;
  /** RF-05: confirmação explícita antes de publicar. */
  confirmed: boolean;
}

export interface LinkedInUser {
  sub: string;
  name: string;
  email: string | null;
  picture: string | null;
  /** Devolvido pelo /v2/userinfo oficial (OIDC); ausente ⇒ undefined, nunca inventado. */
  locale?: { country?: string; language?: string };
  emailVerified?: boolean;
}

/**
 * Erro específico para token expirado/inválido.
 * O chamador deve solicitar reautenticação em vez de fazer retry.
 */
export class TokenExpiredError extends Error {
  constructor(message = "Token LinkedIn expirado ou inválido — reautenticação necessária.") {
    super(message);
    this.name = "TokenExpiredError";
  }
}

/**
 * Verifica se o token está expirado com base no campo `expiresAt` da config.
 * Retorna `true` se já passou ou se faltam menos de 60 segundos.
 */
export function isTokenExpired(config: Pick<LinkedInConfig, "expiresAt">): boolean {
  if (!config.expiresAt) return false; // sem data → assume válido, a API confirmará
  const expiryMs = new Date(config.expiresAt).getTime();
  return Date.now() >= expiryMs - 60_000; // margem de 60s
}

/** Lê o perfil do utilizador autorizado (para guardar no CRM/integrações). */
export async function getMe(config: LinkedInConfig): Promise<LinkedInUser> {
  if (isTokenExpired(config)) throw new TokenExpiredError();
  const resp = await fetch(ME_URL, {
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "LinkedIn-Version": LINKEDIN_API_VERSION,
      "X-Restli-Protocol-Version": RESTLI_PROTOCOL_VERSION,
    },
  });
  if (resp.status === 401 || resp.status === 403) throw new TokenExpiredError();
  if (!resp.ok) {
    throw new Error(`linkedin getMe falhou (${resp.status})`);
  }
  const data = (await resp.json()) as {
    sub?: string;
    name?: string;
    email?: string | null;
    picture?: string | null;
    locale?: { country?: string; language?: string } | null;
    email_verified?: boolean;
  };
  return {
    sub: data.sub ?? "",
    name: data.name ?? "",
    email: data.email ?? null,
    picture: data.picture ?? null,
    ...(data.locale ? { locale: data.locale } : {}),
    ...(typeof data.email_verified === "boolean" ? { emailVerified: data.email_verified } : {}),
  };
}

/**
 * Normaliza o URN do autor para o formato exigido pela API do LinkedIn (`urn:li:person:<sub>`).
 *
 * Elimina a armadilha de formato: se o chamador enviar apenas o sub (ex: "abc")
 * ou já enviar prefixado (ex: "urn:li:person:abc") ou até acidentalmente duplicado
 * (ex: "urn:li:person:urn:li:person:abc"), garante rigorosamente um único prefixo `urn:li:person:`.
 */
export function normalizeAuthorUrn(raw: string): string {
  const clean = raw.trim().replace(/^(urn:li:person:)+/, "");
  return `urn:li:person:${clean}`;
}

/**
 * Cria/publica um post no LinkedIn.
 * @throws {TokenExpiredError} se o token estiver expirado ou a API devolver 401/403.
 * @throws se `confirmed` não for true (RF-05).
 */
export async function createPost(config: LinkedInConfig, input: CreatePostInput): Promise<{ id: string }> {
  if (!input.confirmed) {
    throw new Error("linkedin: publicação exige confirmação explícita (RF-05)");
  }

  // Verificação de expiração antes da chamada de rede (evita gastar rate limit)
  if (isTokenExpired(config)) throw new TokenExpiredError();

  const payload = {
    author: normalizeAuthorUrn(input.authorUrn),
    commentary: input.text,
    visibility: input.visibility ?? "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
    ...(input.shareMediaCategory && input.shareMediaCategory !== "NONE"
      ? { content: { article: { source: input.externalContentUrl } }, shareMediaCategory: input.shareMediaCategory }
      : {}),
  };

  const resp = await fetch(POSTS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
      "LinkedIn-Version": LINKEDIN_API_VERSION,
      "X-Restli-Protocol-Version": RESTLI_PROTOCOL_VERSION,
    },
    body: JSON.stringify(payload),
  });

  // 401/403 = token inválido ou expirado → erro específico, não retry
  if (resp.status === 401 || resp.status === 403) {
    throw new TokenExpiredError();
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`linkedin createPost falhou (${resp.status}) ${text}`);
  }

  // ID real do post — nunca fallback para UUID (garante que só marcamos como published com ID real)
  const id = resp.headers.get("x-restli-id");
  if (!id) throw new Error("linkedin createPost: API não retornou x-restli-id — post pode não ter sido criado.");
  return { id };
}

