import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionUser } from "./appState";
import type { Workspace } from "@ghost/domain";
import { DEFAULT_AI_QUOTA_MONTHLY_TOKENS, DEFAULT_VOICE_CONFIG } from "@ghost/domain";

/**
 * Autenticação (RF-01): nada é mostrado sem sessão.
 *
 * Quando `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` estiverem definidos,
 * usa Supabase Auth real (signInWithPassword / signUp).
 *
 * Sem cloud configurada, o modo demo só é ativado se `VITE_DEMO_MODE === "true"`
 * (dev/E2E offline — Playwright força esta variável). Sem cloud E sem o flag
 * demo explícito, o login é recusado com erro (AA-02 da auditoria): o modo
 * demo nunca deve ser o fallback silencioso de um build de produção.
 */

const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

export interface AuthResult {
  user: SessionUser | null;
  error: string | null;
}

function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) return null; // ausentes → modo demo/E2E (AA-02)
  const cleanUrl = url.trim();
  const cleanAnonKey = anonKey.trim();
  if (!cleanUrl || !cleanAnonKey) return null; // vazias após trim
  // Valor presente mas inválido → erro explícito que nomeia a variável
  // (ex.: valor colado no painel com '=' ou espaço — "Invalid supabaseUrl"
  // genérico do supabase-js não diz qual var está mal).
  if (!/^https:\/\/.+/.test(cleanUrl)) {
    throw new Error(
      `VITE_SUPABASE_URL invalida: comeca por "${cleanUrl.slice(0, 12)}" — espera-se https://... (valor colado com '=' ou espaco no painel?)`,
    );
  }
  return { url: cleanUrl, anonKey: cleanAnonKey };
}

function hasSupabaseConfig(): boolean {
  return Boolean(supabaseConfig());
}

/**
 * Cliente Supabase singleton. A sessão do supabase-js é guardada pelo próprio
 * pacote em localStorage (chave `sb-...-auth-token`), por isso entre arranques
 * da app `getSession()` consegue restaurar a sessão sem novo login.
 */
let client: SupabaseClient | null = null;

function getClient(): SupabaseClient | null {
  const config = supabaseConfig();
  if (!config) return null;
  if (!client) client = createClient(config.url, config.anonKey);
  return client;
}

/** Modo demo exige flag explícito (AA-02): VITE_DEMO_MODE === "true". */
function demoModeEnabled(): boolean {
  return import.meta.env?.VITE_DEMO_MODE === "true";
}

interface SupabaseUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider: string; identity_data?: Record<string, unknown> }>;
}

export function sessionUserFrom(
  user: SupabaseUserLike | string,
  rawEmail?: string,
  accessToken?: string,
): SessionUser {
  if (typeof user === "string") {
    return { id: user, email: rawEmail ?? "", demo: false, accessToken, provider: "email" };
  }

  const email = user.email ?? rawEmail ?? "";
  const meta = user.user_metadata ?? {};
  const name =
    (meta.full_name as string) ||
    (meta.name as string) ||
    (meta.given_name && meta.family_name ? `${meta.given_name} ${meta.family_name}` : undefined);
  const avatarUrl = (meta.avatar_url as string) || (meta.picture as string) || undefined;

  const isLinkedIn =
    user.app_metadata?.provider === "linkedin_oidc" ||
    user.app_metadata?.provider === "linkedin" ||
    user.identities?.some((i) => i.provider === "linkedin_oidc" || i.provider === "linkedin");

  const linkedinId =
    (meta.sub as string) ||
    (user.identities?.find((i) => i.provider === "linkedin_oidc" || i.provider === "linkedin")?.identity_data?.sub as string) ||
    undefined;

  return {
    id: user.id,
    email,
    demo: false,
    accessToken,
    name,
    avatarUrl,
    linkedinId,
    provider: isLinkedIn ? "linkedin" : "email",
  };
}

/** Inicia sessão (Supabase Auth quando configurado; demo local caso contrário). */
export async function signIn(email: string, password: string): Promise<AuthResult> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) {
    return { user: null, error: "Indica email e password." };
  }

  const config = supabaseConfig();
  if (!config) {
    if (!demoModeEnabled()) {
      return {
        user: null,
        error: "Sem Supabase configurado e modo demo desativado (VITE_DEMO_MODE=true).",
      };
    }
    return {
      user: { id: DEMO_USER_ID, email: normalized, demo: true, provider: "email" },
      error: null,
    };
  }

  const c = createClient(config.url, config.anonKey);
  const { data, error } = await c.auth.signInWithPassword({
    email: normalized,
    password,
  });
  if (error || !data.user) {
    return { user: null, error: error?.message ?? "Falha na autenticação." };
  }
  return {
    user: sessionUserFrom(data.user, data.user.email ?? normalized, data.session?.access_token),
    error: null,
  };
}

/** Inicia sessão com LinkedIn OAuth (OIDC com escopos openid, profile, email, w_member_social). */
export async function signInWithLinkedIn(): Promise<AuthResult> {
  const config = supabaseConfig();
  if (!config) {
    if (!demoModeEnabled()) {
      return {
        user: null,
        error: "Sem Supabase configurado e modo demo desativado (VITE_DEMO_MODE=true).",
      };
    }
    // Perfil realista de demonstração do LinkedIn
    return {
      user: {
        id: DEMO_USER_ID,
        email: "manuel.bento@linkedin-demo.local",
        demo: true,
        name: "Dr. Manuel Bento",
        avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80",
        linkedinId: "urn:li:person:demo_mbento_9981",
        provider: "linkedin",
      },
      error: null,
    };
  }

  const c = getClient() ?? createClient(config.url, config.anonKey);

  // O redirectTo deve apontar para a raiz da app — o supabase-js apanha
  // automaticamente o fragmento (#access_token=...) ou o ?code= ao voltar.
  const redirectTo = typeof window !== "undefined"
    ? `${window.location.origin}${window.location.pathname}`
    : undefined;

  const { error } = await c.auth.signInWithOAuth({
    provider: "linkedin_oidc",
    options: {
      redirectTo,
      scopes: "openid profile email w_member_social",
    },
  });

  if (error) {
    // Fallback gracioso: provider 'linkedin' legacy se linkedin_oidc não estiver ativo no Supabase.
    // O type do supabase-js não inclui 'linkedin' (só 'linkedin_oidc'), pelo que fazemos cast
    // controlado através de unknown em vez de `as any` para satisfazer @typescript-eslint/no-explicit-any.
    const legacyProvider = "linkedin" as unknown as Parameters<typeof c.auth.signInWithOAuth>[0]["provider"];
    const fallback = await c.auth.signInWithOAuth({
      provider: legacyProvider,
      options: {
        redirectTo,
        scopes: "r_liteprofile r_emailaddress w_member_social",
      },
    });
    if (fallback.error) {
      return { user: null, error: `LinkedIn OAuth não configurado no Supabase: ${fallback.error.message}. Ativa o provider LinkedIn OIDC em Authentication → Providers.` };
    }
  }

  // O browser está a ser redirecionado para o LinkedIn — retornamos null.
  // O App.tsx apanha o SIGNED_IN via subscribeAuth quando o Supabase
  // processa o redirect de retorno (ver handleOAuthCallback).
  return { user: null, error: null };
}

/**
 * Deve ser chamado uma vez no arranque da app (antes do restoreSession).
 * O supabase-js processa automaticamente o fragmento de URL (#access_token=…)
 * que o LinkedIn/Supabase anexa no redirect de retorno.
 * Devolve o utilizador se acabou de completar um fluxo OAuth, null caso contrário.
 */
export async function handleOAuthCallback(): Promise<SessionUser | null> {
  const c = getClient();
  if (!c) return null;
  // O supabase-js v2 processa o hash/query automaticamente quando se cria o
  // cliente. Basta ler a sessão — se há tokens no URL, já foram consumidos.
  const { data } = await c.auth.getSession();
  const session = data.session;
  if (!session?.user) return null;
  // Limpa o hash da URL sem recarregar a página
  if (typeof window !== "undefined" && window.location.hash) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return sessionUserFrom(session.user, session.user.email ?? "", session.access_token);
}

/**
 * Regista um utilizador (apenas cloud). Usado pelo E2E para criar a conta de
 * teste; em modo demo devolve erro (sem cloud não faz sentido registar).
 */
export async function signUp(email: string, password: string): Promise<AuthResult> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) {
    return { user: null, error: "Indica email e password." };
  }

  const config = supabaseConfig();
  if (!config) {
    return { user: null, error: "Sem Supabase configurado — não é possível registar." };
  }

  const c = createClient(config.url, config.anonKey);
  const { data, error } = await c.auth.signUp({ email: normalized, password });
  if (error) {
    // O utilizador pode já existir — sinaliza para o chamador tentar login.
    if (/already registered|user already/i.test(error.message)) {
      return { user: null, error: "already_registered" };
    }
    return { user: null, error: error.message };
  }
  if (!data.user) {
    return { user: null, error: "Confirmação de email pendente — verifica a caixa de correio." };
  }
  return {
    user: sessionUserFrom(data.user, data.user.email ?? normalized, data.session?.access_token),
    error: null,
  };
}

export async function signOut(): Promise<void> {
  const c = getClient();
  if (c) {
    await c.auth.signOut();
  }
  // Demo: a sessão vive no appState; nada a limpar no servidor.
}

// ---------------------------------------------------------------------------
// Restauro de sessão e carregamento de workspace da cloud
// ---------------------------------------------------------------------------

/**
 * Restaura a sessão Supabase guardada em localStorage (pelo supabase-js).
 * Devolve o utilizador se houver sessão válida; null em modo demo ou sem sessão.
 */
export async function restoreSession(): Promise<SessionUser | null> {
  const c = getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  const session = data.session;
  if (!session?.user) return null;
  return sessionUserFrom(session.user, session.user.email ?? "", session.access_token);
}

/**
 * Subscrição a mudanças de estado de autenticação (login/logout/refresh).
 * Devolve uma função de cleanup para cancelar a subscrição.
 */
export function subscribeAuth(onChange: (user: SessionUser | null) => void): () => void {
  const c = getClient();
  if (!c) return () => {};
  const { data } = c.auth.onAuthStateChange((_event, session) => {
    onChange(session?.user ? sessionUserFrom(session.user, session.user.email ?? "", session.access_token) : null);
  });
  return () => data.subscription.unsubscribe();
}

/**
 * Carrega o primeiro workspace do utilizador a partir da cloud.
 * Consulta `workspace_members` → `workspaces` e reconstrói um Workspace
 * completo com valores por omissão para voice e quotas.
 *
 * Devolve null se o utilizador não tiver workspace na cloud.
 */
export async function fetchWorkspaceFromCloud(user: SessionUser): Promise<Workspace | null> {
  const c = getClient();
  if (!c || user.demo) return null;

  // 1. Encontrar workspace_ids do utilizador
  const { data: members, error: mErr } = await c
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", user.id)
    .limit(1);
  if (mErr || !members || members.length === 0) return null;
  const memberWsId = members[0]!.workspace_id as string;

  // 2. Carregar o workspace
  const { data: wsRows, error: wErr } = await c
    .from("workspaces")
    .select("id, name, persona, created_at, updated_at, ai_quota_monthly_tokens, ai_quota_used_tokens")
    .eq("id", memberWsId)
    .limit(1);
  if (wErr || !wsRows || wsRows.length === 0) return null;

  const row = wsRows[0]!;
  return {
    id: row.id,
    name: row.name,
    persona: row.persona as Workspace["persona"],
    voice: { ...DEFAULT_VOICE_CONFIG },
    // DATA-02: ler a quota real da cloud; fallback ao default/0 cobre linhas
    // antigas criadas antes da migração 20260908000000_workspace_quota.
    aiQuotaMonthlyTokens: Number(row.ai_quota_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
    aiQuotaUsedTokens: Number(row.ai_quota_used_tokens ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export { hasSupabaseConfig };
