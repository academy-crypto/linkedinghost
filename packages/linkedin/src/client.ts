/**
 * Cliente da LinkedIn API autorizada.
 *
 * RF-05: NUNCA publica sem confirmação explícita — `createPost` exige que o
 * chamador passe `confirmed: true`; caso contrário devolve um erro. O token de
 * acesso é fornecido pelo chamador server-side (nunca armazenado no cliente).
 */

const POSTS_URL = "https://api.linkedin.com/rest/posts";
const ME_URL = "https://api.linkedin.com/v2/userinfo";

export interface LinkedInConfig {
  accessToken: string;
  /** URI da imagem da pessoa/empresa (para o author do post). */
  ownerUrn?: string;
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
}

/** Lê o perfil do utilizador autorizado (para guardar no CRM/integrações). */
export async function getMe(config: LinkedInConfig): Promise<LinkedInUser> {
  const resp = await fetch(ME_URL, {
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "LinkedIn-Version": "202401",
    },
  });
  if (!resp.ok) {
    throw new Error(`linkedin getMe falhou (${resp.status})`);
  }
  const data = (await resp.json()) as {
    sub?: string;
    name?: string;
    email?: string | null;
    picture?: string | null;
  };
  return {
    sub: data.sub ?? "",
    name: data.name ?? "",
    email: data.email ?? null,
    picture: data.picture ?? null,
  };
}

/**
 * Cria/publica um post no LinkedIn.
 * @throws se `confirmed` não for true (RF-05).
 */
export async function createPost(config: LinkedInConfig, input: CreatePostInput): Promise<{ id: string }> {
  if (!input.confirmed) {
    throw new Error("linkedin: publicação exige confirmação explícita (RF-05)");
  }

  const payload = {
    author: `urn:li:person:${input.authorUrn}`,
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
      "LinkedIn-Version": "202401",
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`linkedin createPost falhou (${resp.status}) ${text}`);
  }
  const id = resp.headers.get("x-restli-id") ?? crypto.randomUUID();
  return { id };
}
