import { createClient } from "@supabase/supabase-js";
import type { SessionUser } from "./appState";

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

  const client = createClient(config.url, config.anonKey);
  const { data, error } = await client.auth.signInWithPassword({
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

  const client = createClient(config.url, config.anonKey);
  const { data, error } = await client.auth.signUp({ email: normalized, password });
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
  const config = supabaseConfig();
  if (config) {
    const client = createClient(config.url, config.anonKey);
    await client.auth.signOut();
  }
  // Demo: a sessão vive no appState; nada a limpar no servidor.
}

export { hasSupabaseConfig };
