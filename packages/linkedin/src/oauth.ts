/**
 * OAuth LinkedIn — Authorization Code + PKCE (RFC 7636).
 *
 * ADR-004: sem scraping, sem automação de browser — só a API autorizada.
 * O `verifier`/`state` são gerados aqui; o `state` deve ser persistido (BD)
 * para validar o callback (nunca só em memória — PLR secção 4). A troca do
 * código por token acontece SERVER-SIDE (Edge Function), nunca no cliente.
 */

const OAUTH_AUTHORIZE_URL = "https://www.linkedin.com/oauth/v2/authorization";
const OAUTH_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";

export interface OAuthConfig {
  clientId: string;
  redirectUri: string;
  scopes: string[];
}

export interface OAuthAuthorizeInput extends OAuthConfig {
  /** Chave de estado persistida (para validar o callback). */
  state: string;
}

/** Gera um verifier PKCE e o respetivo challenge (S256). */
export async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await sha256Base64Url(verifier);
  return { verifier, challenge };
}

/** Constrói o URL de autorização. */
export function buildAuthorizeUrl(input: OAuthAuthorizeInput & { codeChallenge: string }): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: input.scopes.join(" "),
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${OAUTH_AUTHORIZE_URL}?${params.toString()}`;
}

/** Valida o estado devolvido no callback contra o estado persistido. */
export function validateCallbackState(expected: string, received: string): boolean {
  return Boolean(expected && received && expected === received);
}

/**
 * Troca o código de autorização por token — SERVER-SIDE apenas (Edge Function).
 * @deprecated Não expor ao cliente. A troca acontece na Edge Function
 * `linkedin-oauth-callback` (Vault + client secret); o bundle do cliente
 * nunca deve conter esta função (PLR secção 4). Mantida aqui apenas para
 * testes unitários do módulo.
 * @returns payload de token (access_token, expires_in, scope).
 */
export async function exchangeCodeForToken(
  input: OAuthConfig & { code: string; codeVerifier: string },
): Promise<{ accessToken: string; expiresIn: number; scope: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    code_verifier: input.codeVerifier,
  });

  const resp = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`linkedin oauth: troca falhou (${resp.status}) ${text}`);
  }
  const data = (await resp.json()) as { access_token?: string; expires_in?: number; scope?: string };
  if (!data.access_token) {
    throw new Error("linkedin oauth: resposta sem access_token");
  }
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 86_400,
    scope: data.scope ?? "",
  };
}

// --- helpers ---

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Base64Url(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return base64UrlEncode(new Uint8Array(digest));
}
