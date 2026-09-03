/**
 * LinkedIn OAuth connect — construção do redirect de autorização.
 * Server-side apenas (exchangeCodeForToken nunca é chamado no bundle).
 * O client_id vem do VITE_LINKEDIN_CLIENT_ID (env).
 */

export interface LinkedInConfig {
  clientId?: string;
  redirectUri: string;
}

export interface AuthorizeRedirectSuccess {
  ok: true;
  url: string;
  state: string;
  verifier: string;
}

export interface AuthorizeRedirectError {
  ok: false;
  error: string;
}

export type AuthorizeRedirectResult = AuthorizeRedirectSuccess | AuthorizeRedirectError;

/** Constrói o URL de autorização OAuth + PKCE. Devolve erro se o client_id não estiver configurado. */
export async function buildAuthorizeRedirect(
  config?: LinkedInConfig,
): Promise<AuthorizeRedirectResult> {
  const clientId = config?.clientId ?? import.meta.env.VITE_LINKEDIN_CLIENT_ID;
  if (!clientId) {
    return { ok: false, error: "Requer configuração do client_id do LinkedIn (VITE_LINKEDIN_CLIENT_ID)" };
  }

  const { generatePkcePair, buildAuthorizeUrl } = await import("@ghost/linkedin");

  const state = crypto.randomUUID();
  const { verifier, challenge } = await generatePkcePair();
  const redirectUri = config?.redirectUri ?? `${window.location.origin}/oauth/linkedin/callback`;

  const url = buildAuthorizeUrl({
    clientId,
    redirectUri,
    scopes: ["w_member_social", "openid", "profile", "email"],
    state,
    codeChallenge: challenge,
  });

  return { ok: true, url, state, verifier };
}