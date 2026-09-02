import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionUser } from "./appState";
import type { Workspace } from "@ghost/domain";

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
  return url && anonKey ? { url, anonKey } : null;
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

function sessionUserFrom(id: string, email: string, accessToken?: string): SessionUser {
  return { id, email, demo: false, accessToken };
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
      user: { id: DEMO_USER_ID, email: normalized, demo: true },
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
    user: sessionUserFrom(data.user.id, data.user.email ?? normalized, data.session?.access_token),
    error: null,
  };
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
    user: sessionUserFrom(data.user.id, data.user.email ?? normalized, data.session?.access_token),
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
  return sessionUserFrom(session.user.id, session.user.email ?? "", session.access_token);
}

/**
 * Subscrição a mudanças de estado de autenticação (login/logout/refresh).
 * Devolve uma função de cleanup para cancelar a subscrição.
 */
export function subscribeAuth(onChange: (user: SessionUser | null) => void): () => void {
  const c = getClient();
  if (!c) return () => {};
  const { data } = c.auth.onAuthStateChange((_event, session) => {
    onChange(session?.user ? sessionUserFrom(session.user.id, session.user.email ?? "", session.access_token) : null);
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
    .select("id, name, persona, created_at, updated_at")
    .eq("id", memberWsId)
    .limit(1);
  if (wErr || !wsRows || wsRows.length === 0) return null;

  const row = wsRows[0]!;
  return {
    id: row.id,
    name: row.name,
    persona: row.persona as Workspace["persona"],
    voice: { tone: "neutro", audience: "", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    aiQuotaMonthlyTokens: 100_000,
    aiQuotaUsedTokens: 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export { hasSupabaseConfig };
