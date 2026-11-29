/**
 * Cliente da LinkedIn API autorizada.
 *
 * RF-05: NUNCA publica sem confirmação explícita — `createPost` exige que o
 * chamador passe `confirmed: true`; caso contrário devolve um erro. O token de
 * acesso é fornecido pelo chamador server-side (nunca armazenado no cliente).
 */

const POSTS_URL = "https://api.linkedin.com/rest/posts";
const IMAGES_INIT_URL = "https://api.linkedin.com/rest/images?action=initializeUpload";
const ME_URL = "https://api.linkedin.com/v2/userinfo";

export const LINKEDIN_MAX_IMAGES = 4;
export const LINKEDIN_MAX_IMAGE_BYTES = 8_000_000;
const LINKEDIN_MAX_ALT_TEXT = 4086;

/**
 * Versão da LinkedIn API REST a usar nos pedidos versionados (`/rest/*`).
 * O LinkedIn depreca versões periodicamente — actualizar aqui para todos
 * os endpoints de uma só vez. Formato: YYYYMM.
 *
 * Open Permissions (self-serve) — limites desta versão:
 *  - /v2/userinfo devolve apenas: sub, name, given_name, family_name, picture,
 *    locale e, com scope `email`, o email e o email_verified.
 *  - /rest/posts permite publicar, editar e apagar posts do membro autenticado.
 *  - Sem acesso a página de empresa, feed, conexões ou dados de perfil além dos acima.
 *  - Sem refresh token neste nível de acesso (só parceiros MDP aprovados);
 *    tokens duram 60 dias e o membro tem de reautorizar.
 *
 * AUDITORIA 2026-09-19: `/v2/userinfo` é o endpoint OIDC e NÃO é versionado.
 * Enviar-lhe `LinkedIn-Version` é, na melhor das hipóteses, ruído, e na pior um
 * 426/400 que fazia o snapshot de identidade voltar `null` sem razão aparente.
 * Os cabeçalhos versionados ficam restritos a `/rest/*`.
 */
export const LINKEDIN_API_VERSION = "202609";
export const RESTLI_PROTOCOL_VERSION = "2.0.0";

export interface LinkedInConfig {
  accessToken: string;
  /** URI da imagem da pessoa/empresa (para o author do post). */
  ownerUrn?: string;
  /** Timestamp ISO de expiração do token (quando disponível). */
  expiresAt?: string;
}

export interface LinkedInImageInput {
  bytes: Uint8Array;
  mime: string;
  altText?: string;
}

export interface CreatePostInput {
  text: string;
  visibility?: "PUBLIC" | "LOGGED_IN" | "CONNECTIONS";
  authorUrn: string;
  /** Só é usado para decidir se há artigo anexado; o payload de /rest/posts não tem este campo. */
  shareMediaCategory?: "NONE" | "ARTICLE" | "IMAGE";
  externalContentUrl?: string;
  /** Imagens opcionais a carregar via `/rest/images?action=initializeUpload` + PUT. */
  images?: LinkedInImageInput[];
  /** RF-05: confirmação explícita antes de publicar. */
  confirmed: boolean;
}

export interface LinkedInUser {
  sub: string;
  name: string;
  email: string | null;
  picture: string | null;
  /**
   * Devolvido pelo /v2/userinfo oficial (OIDC); ausente ⇒ undefined, nunca inventado.
   *
   * AUDITORIA 2026-09-19: a documentação oficial descreve `locale` como texto
   * (ex.: "en-US") e as respostas reais trazem frequentemente um objecto
   * (`{country, language}`). Aceitamos as duas formas — assumir só uma fazia o
   * snapshot inteiro ser rejeitado pelo schema por causa de um campo decorativo.
   */
  locale?: { country?: string; language?: string } | string;
  emailVerified?: boolean;
}

/**
 * Erro específico para token expirado/inválido (HTTP 401).
 * O chamador deve solicitar reautenticação em vez de fazer retry.
 */
export class TokenExpiredError extends Error {
  constructor(message = "Token LinkedIn expirado ou inválido — reautenticação necessária.") {
    super(message);
    this.name = "TokenExpiredError";
  }
}

/**
 * HTTP 403 — o token é válido mas a autorização não cobre a operação.
 *
 * AUDITORIA 2026-09-19: até aqui o 403 era convertido em `TokenExpiredError`,
 * o que mandava o utilizador reconectar em loop. Reconectar NÃO resolve um
 * scope em falta: se o membro autorizou a app sem `w_member_social` (ou se o
 * produto "Share on LinkedIn" foi removido no Developer Portal), a nova ligação
 * traz exactamente a mesma limitação. São problemas diferentes e precisam de
 * mensagens diferentes.
 */
export class InsufficientScopeError extends Error {
  /** Corpo devolvido pelo LinkedIn, para o log do servidor (nunca para o cliente). */
  readonly body: string;
  constructor(body = "") {
    super(
      "A ligação LinkedIn não tem permissão para publicar (scope w_member_social em falta ou revogado).",
    );
    this.name = "InsufficientScopeError";
    this.body = body;
  }
}

/**
 * HTTP 429 — limite de taxa da API do LinkedIn.
 *
 * Os limites são diários (por aplicação e por membro), repõem-se à meia-noite
 * UTC e não são publicados na documentação. O importante para quem chama: o
 * pedido foi RECUSADO, logo o post não saiu, e repetir já a seguir volta a
 * falhar.
 */
export class RateLimitedError extends Error {
  /** Valor do cabeçalho `Retry-After`, em segundos, quando o LinkedIn o envia. */
  readonly retryAfterSeconds?: number;
  constructor(retryAfterSeconds?: number) {
    super("Limite de chamadas à API do LinkedIn atingido.");
    this.name = "RateLimitedError";
    if (typeof retryAfterSeconds === "number") this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Qualquer outra resposta de erro da API.
 *
 * `deterministic` é o campo que interessa a quem publica: `true` significa que
 * o LinkedIn rejeitou o pedido de forma inequívoca (4xx) e o post NÃO foi
 * criado; `false` significa que não sabemos (5xx). Sem esta distinção, uma
 * recusa limpa por payload inválido era tratada como "o post pode ter saído" e
 * exigia confirmação humana para sempre.
 */
export class LinkedInApiError extends Error {
  readonly status: number;
  readonly body: string;
  readonly deterministic: boolean;
  constructor(status: number, body: string) {
    super(`linkedin: a API respondeu ${status}`);
    this.name = "LinkedInApiError";
    this.status = status;
    this.body = body;
    // 4xx = recusa do pedido (nada foi criado). 5xx = estado desconhecido.
    this.deterministic = status >= 400 && status < 500;
  }
}

/** Lê `Retry-After` em segundos; aceita segundos ou data HTTP. */
function parseRetryAfter(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const when = Date.parse(raw);
  if (!Number.isNaN(when)) return Math.max(0, Math.round((when - Date.now()) / 1000));
  return undefined;
}

/**
 * Converte uma resposta de erro da API no erro tipado correspondente.
 * Centralizado para que `getMe` e `createPost` não divirjam.
 */
async function toApiError(resp: Response): Promise<Error> {
  if (resp.status === 401) return new TokenExpiredError();
  if (resp.status === 403) return new InsufficientScopeError(await readBody(resp));
  if (resp.status === 429) {
    const header = typeof resp.headers?.get === "function" ? resp.headers.get("retry-after") : null;
    return new RateLimitedError(parseRetryAfter(header));
  }
  return new LinkedInApiError(resp.status, (await readBody(resp)).slice(0, 500));
}

/** Lê o corpo sem nunca deixar que a leitura do corpo derrube o tratamento do erro. */
async function readBody(resp: Response): Promise<string> {
  try {
    return typeof resp.text === "function" ? await resp.text() : "";
  } catch {
    return "";
  }
}

/** Estado de validade do token, tal como a UI o deve apresentar. */
export type TokenExpiryState = "valid" | "expiring_soon" | "expired" | "unknown";

/** Janela em que se avisa o utilizador antes de o token morrer (24h). */
export const TOKEN_EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;

/**
 * Classifica a validade do token a partir de `expiresAt`.
 *
 * AUDITORIA 2026-09-19: `unknown` existe porque a ausência de `expires_at` não
 * é boa notícia. Uma ligação sem data de expiração é uma ligação sobre a qual
 * não sabemos nada — tratá-la como válida era o que permitia à UI mostrar
 * "Ligação ativa" com um token morto.
 */
export function tokenExpiryState(
  config: Pick<LinkedInConfig, "expiresAt">,
  now: number = Date.now(),
): TokenExpiryState {
  if (!config.expiresAt) return "unknown";
  const expiryMs = new Date(config.expiresAt).getTime();
  if (Number.isNaN(expiryMs)) return "unknown";
  if (now >= expiryMs - 60_000) return "expired"; // margem de 60s
  if (now >= expiryMs - TOKEN_EXPIRY_WARNING_MS) return "expiring_soon";
  return "valid";
}

/**
 * Verifica se o token está expirado com base no campo `expiresAt` da config.
 * Retorna `true` se já passou ou se faltam menos de 60 segundos.
 *
 * Sem `expiresAt` devolve `false` de propósito: quem chama server-side já
 * confirmou a validade em `refresh_linkedin_token` e não repassa a data. Para
 * decidir o que MOSTRAR ao utilizador usa-se `tokenExpiryState`, que distingue
 * "não sei" de "está bom".
 */
export function isTokenExpired(config: Pick<LinkedInConfig, "expiresAt">): boolean {
  return tokenExpiryState(config) === "expired";
}

/** Lê o perfil do utilizador autorizado (para guardar no CRM/integrações). */
export async function getMe(config: LinkedInConfig): Promise<LinkedInUser> {
  if (isTokenExpired(config)) throw new TokenExpiredError();
  // `/v2/userinfo` é OIDC e não versionado — só o Bearer.
  const resp = await fetch(ME_URL, {
    headers: { Authorization: `Bearer ${config.accessToken}` },
  });
  if (!resp.ok) throw await toApiError(resp);
  const data = (await resp.json()) as {
    sub?: string;
    name?: string;
    email?: string | null;
    picture?: string | null;
    locale?: { country?: string; language?: string } | string | null;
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
 * Escapa texto para o formato "little" do `commentary` do LinkedIn.
 * Derived from CogSend (MIT License) — Copyright (c) 2026 DeepakNess.
 *
 * Caracteres reservados `\ | { } @ [ ] ( ) < > # * _ ~` têm de ser escapados
 * com backslash (um `(` sem escape trunca o resto do post). Excepção: `#` que
 * inicia palavra (`#hashtag`), para preservar hashtags nativas.
 */
export function escapeLittleText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>#*_~]/g, (ch, offset: number) => {
    if (ch === "#") {
      const before = offset === 0 ? "" : (text[offset - 1] ?? "");
      const after = text[offset + 1] ?? "";
      if ((before === "" || /\s/.test(before)) && /[\p{L}\p{N}]/u.test(after)) return ch;
    }
    return `\\${ch}`;
  });
}

async function uploadImageAsset(
  accessToken: string,
  ownerUrn: string,
  image: LinkedInImageInput,
): Promise<{ id: string; altText?: string }> {
  const initResp = await fetch(IMAGES_INIT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "LinkedIn-Version": LINKEDIN_API_VERSION,
      "X-Restli-Protocol-Version": RESTLI_PROTOCOL_VERSION,
    },
    body: JSON.stringify({
      initializeUploadRequest: { owner: ownerUrn },
    }),
  });
  if (!initResp.ok) throw await toApiError(initResp);

  const initData = (await initResp.json()) as {
    value?: { uploadUrl?: string; image?: string };
  };
  const uploadUrl = initData.value?.uploadUrl;
  const imageUrn = initData.value?.image;
  if (!uploadUrl || !imageUrn) {
    throw new Error("linkedin image init: resposta sem uploadUrl/image.");
  }

  const putResp = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": image.mime },
    body: image.bytes as unknown as BodyInit,
  });
  if (!putResp.ok) throw await toApiError(putResp);

  const trimmedAlt = image.altText?.trim();
  const altText = trimmedAlt ? trimmedAlt.slice(0, LINKEDIN_MAX_ALT_TEXT) : undefined;
  return { id: imageUrn, ...(altText ? { altText } : {}) };
}

/**
 * Cria/publica um post no LinkedIn.
 * @throws {TokenExpiredError} 401 — token expirado ou inválido.
 * @throws {InsufficientScopeError} 403 — sem `w_member_social`.
 * @throws {RateLimitedError} 429 — limite de taxa atingido.
 * @throws {LinkedInApiError} outra resposta de erro da API.
 * @throws se `confirmed` não for true (RF-05).
 */
export async function createPost(config: LinkedInConfig, input: CreatePostInput): Promise<{ id: string }> {
  if (!input.confirmed) {
    throw new Error("linkedin: publicação exige confirmação explícita (RF-05)");
  }

  // Verificação de expiração antes da chamada de rede (evita gastar rate limit)
  if (isTokenExpired(config)) throw new TokenExpiredError();

  const author = normalizeAuthorUrn(input.authorUrn);
  const images = input.images ?? [];
  if (images.length > LINKEDIN_MAX_IMAGES) {
    throw new LinkedInApiError(400, `LinkedIn allows max ${LINKEDIN_MAX_IMAGES} images`);
  }
  for (const img of images) {
    if (img.bytes.length > LINKEDIN_MAX_IMAGE_BYTES) {
      throw new LinkedInApiError(400, "LinkedIn allows max 8MB per image");
    }
    if (img.mime.toLowerCase() === "image/webp") {
      throw new LinkedInApiError(400, "LinkedIn does not accept WebP — use JPEG, PNG, or GIF");
    }
  }

  const uploadedImages: Array<{ id: string; altText?: string }> = [];
  for (const img of images) {
    uploadedImages.push(await uploadImageAsset(config.accessToken, author, img));
  }

  // AUDITORIA 2026-09-19: `shareMediaCategory` pertence ao schema legado
  // `/v2/ugcPosts` e não existe em `/rest/posts` — ia no corpo apenas para ser
  // ignorado, ou rejeitado. E `content.article` só é válido com `source`
  // preenchido: enviá-lo com `undefined` produzia um 400 opaco.
  const hasArticle =
    uploadedImages.length === 0 &&
    input.shareMediaCategory === "ARTICLE" &&
    Boolean(input.externalContentUrl?.trim());

  let content: Record<string, unknown> | undefined;
  if (uploadedImages.length === 1) {
    content = { media: uploadedImages[0]! };
  } else if (uploadedImages.length > 1) {
    content = { multiImage: { images: uploadedImages } };
  } else if (hasArticle) {
    content = { article: { source: input.externalContentUrl!.trim() } };
  }

  const payload = {
    author,
    commentary: escapeLittleText(input.text),
    visibility: input.visibility ?? "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
    ...(content ? { content } : {}),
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

  if (!resp.ok) throw await toApiError(resp);

  // ID real do post — nunca fallback para UUID (garante que só marcamos como published com ID real)
  const id = resp.headers.get("x-restli-id");
  if (!id) throw new Error("linkedin createPost: API não retornou x-restli-id — post pode não ter sido criado.");
  return { id };
}
