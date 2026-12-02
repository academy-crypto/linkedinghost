/**
 * LinkedIn OAuth connect — construção do redirect de autorização.
 * Server-side apenas (exchangeCodeForToken nunca é chamado no bundle).
 * O client_id vem do VITE_LINKEDIN_CLIENT_ID (env).
 */

import { getSupabaseClient } from "./authService";

export interface LinkedInConfig {
  clientId?: string;
  redirectUri?: string;
  usePkce?: boolean;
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

let cachedServerClientId: string | null = null;

export function resetLinkedInClientIdCache(): void {
  cachedServerClientId = null;
}

async function resolveLinkedInClientIdFromServer(supabaseUrl: string): Promise<string | null> {
  if (cachedServerClientId) return cachedServerClientId;
  try {
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
    const res = await fetch(
      `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/linkedin-oauth-callback?action=config`,
      {
        method: "GET",
        headers: anonKey ? { apikey: anonKey } : {},
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { clientId?: unknown };
    if (typeof data?.clientId === "string" && data.clientId.trim()) {
      cachedServerClientId = data.clientId.trim();
      return cachedServerClientId;
    }
    return null;
  } catch {
    return null;
  }
}

/** Constrói o URL de autorização OAuth. Devolve erro se o client_id ou o redirect_uri (via VITE_SUPABASE_URL) não estiver configurado (WP-05 / F8). */
export async function buildAuthorizeRedirect(
  config?: LinkedInConfig,
): Promise<AuthorizeRedirectResult> {
  const supabaseUrl = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
    (typeof process !== "undefined" ? process.env.VITE_SUPABASE_URL : undefined))?.trim();

  let clientId =
    config?.clientId !== undefined
      ? config.clientId.trim()
      : (import.meta.env.VITE_LINKEDIN_CLIENT_ID as string | undefined)?.trim() || "";

  if (!clientId && config?.clientId === undefined && supabaseUrl && /^https?:\/\//i.test(supabaseUrl)) {
    clientId = (await resolveLinkedInClientIdFromServer(supabaseUrl)) ?? "";
  }

  if (!clientId) {
    return {
      ok: false,
      error:
        "Requer configuração do client_id do LinkedIn (VITE_LINKEDIN_CLIENT_ID na Vercel ou LINKEDIN_CLIENT_ID na Supabase).",
    };
  }

  const redirectUri =
    config?.redirectUri ||
    (supabaseUrl ? `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/linkedin-oauth-callback` : undefined);
  if (!redirectUri) {
    return { ok: false, error: "Requer configuração do URL do Supabase (VITE_SUPABASE_URL)" };
  }

  const { generatePkcePair, buildAuthorizeUrl } = await import("@ghost/linkedin");

  const state = crypto.randomUUID();
  const { verifier, challenge } = await generatePkcePair();

  const url = buildAuthorizeUrl({
    clientId,
    redirectUri,
    scopes: ["w_member_social", "openid", "profile", "email"],
    state,
    ...(config?.usePkce ? { codeChallenge: challenge } : {}),
  });

  return { ok: true, url, state, verifier };
}

export interface PersistOAuthStateInput {
  workspaceId: string;
  state: string;
  verifier: string;
  scopes?: string[];
}

export interface PersistOAuthStateResult {
  ok: boolean;
  error?: string;
}

/**
 * Grava em integration_connections (via chamada autenticada com o JWT do utilizador,
 * respeitando RLS) o oauth_state e o code_verifier gerados, com status 'pending',
 * antes do redirecionamento para o LinkedIn (RF-01 / Fase 2.2).
 */
export async function persistOAuthStateBeforeRedirect(
  input: PersistOAuthStateInput,
): Promise<PersistOAuthStateResult> {
  const supabase = getSupabaseClient();
  // Se não houver cliente Supabase configurado (modo demo offline/E2E),
  // a persistência cloud é ignorada e fica a cargo do store local.
  if (!supabase) {
    return { ok: true };
  }

  const scopes = input.scopes ?? ["w_member_social", "openid", "profile", "email"];
  const now = new Date().toISOString();

  try {
    const { data: existing, error: selectErr } = await supabase
      .from("integration_connections")
      .select("id")
      .eq("workspace_id", input.workspaceId)
      .eq("provider", "linkedin")
      .maybeSingle();

    if (selectErr) {
      return { ok: false, error: `Erro ao verificar ligação LinkedIn: ${selectErr.message}` };
    }

    if (existing?.id) {
      const { error: updateErr } = await supabase
        .from("integration_connections")
        .update({
          status: "pending",
          oauth_state: input.state,
          code_verifier: input.verifier,
          scopes,
          token_ref: null,
          updated_at: now,
        })
        .eq("id", existing.id);

      if (updateErr) {
        return { ok: false, error: `Erro ao gravar estado OAuth: ${updateErr.message}` };
      }
    } else {
      const { error: insertErr } = await supabase
        .from("integration_connections")
        .insert({
          workspace_id: input.workspaceId,
          provider: "linkedin",
          status: "pending",
          scopes,
          oauth_state: input.state,
          code_verifier: input.verifier,
          token_ref: null,
          created_at: now,
          updated_at: now,
        });

      if (insertErr) {
        return { ok: false, error: `Erro ao registar estado OAuth: ${insertErr.message}` };
      }
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message || "Falha inesperada ao comunicar com o Supabase.",
    };
  }
}

/**
 * Estado da ligação LinkedIn, tal como a UI de Definições o deve apresentar.
 *
 * AUDITORIA 2026-09-19 — a razão de isto ser uma função pura e não três
 * ternários dentro do JSX: a regra tem um caso que se esquece sempre, e é
 * precisamente o perigoso. `expires_at` nulo ou ilegível NÃO significa "o token
 * está bom"; significa que não sabemos nada sobre ele. Acontece em ligações
 * anteriores ao campo existir e sempre que o callback OAuth grava o token mas
 * falha a actualizar a linha. O comportamento anterior (`expiresAt ? ... :
 * false`) resolvia esse caso para "não expirado" e a UI mostrava "Ligação
 * ativa" por cima de um token que podia estar morto há semanas — a publicação
 * agendada falhava em silêncio e o utilizador não tinha como saber porquê.
 *
 * `expiring_soon` também conta como "requer reautenticação": um token que morre
 * dentro de 24h vai levar consigo os posts agendados para amanhã, e avisar
 * depois de o estrago estar feito não serve de nada.
 */
export type LinkedInConnectionUiState =
  | "not_connected"
  | "active"
  | "expiring_soon"
  | "needs_reconnect";

/** Janela de aviso antes da expiração (24h), alinhada com `@ghost/linkedin`. */
export const CONNECTION_EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;

export interface LinkedInConnectionLike {
  status?: string | null;
  expiresAt?: string | null;
}

export function linkedInConnectionState(
  conn: LinkedInConnectionLike | null | undefined,
  now: number = Date.now(),
): LinkedInConnectionUiState {
  if (!conn || !conn.status) return "not_connected";
  if (conn.status === "pending") return "not_connected";
  if (conn.status !== "connected") return "needs_reconnect"; // revoked | expired | error

  if (!conn.expiresAt) return "needs_reconnect";
  const expiry = new Date(conn.expiresAt).getTime();
  if (Number.isNaN(expiry)) return "needs_reconnect";
  if (now >= expiry) return "needs_reconnect";
  if (now >= expiry - CONNECTION_EXPIRY_WARNING_MS) return "expiring_soon";
  return "active";
}
