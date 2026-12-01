import { SyncEngine, createSupabaseGateway, type CloudGateway } from "@ghost/sync";
import type { AppStore } from "./store";
import type { SessionUser } from "./appState";
import { getSupabaseClient } from "./authService";
import { friendlySyncError } from "./syncErrors";

/**
 * Gateway "demo": não contacta nenhuma cloud; marca as entradas como enviadas.
 * Usado quando não há Supabase configurado (dev/E2E offline).
 */
class DemoGateway implements CloudGateway {
  private sent: string[] = [];
  async upsert(table: string, _row: Record<string, unknown>): Promise<void> {
    this.sent.push(table);
  }
  async delete(_table: string, _id: string): Promise<void> {
    /* noop */
  }
}

export interface SyncSummary {
  sent: number;
  failed: number;
  demo: boolean;
  /**
   * Mensagem para a interface. Já traduzida — nunca o texto do Postgres.
   * Ver `syncErrors.ts` para a razão.
   */
  error?: string;
  /** Natureza da falha, para a UI escolher o que oferecer a seguir. */
  errorKind?: string;
}

/**
 * Devolve o cliente singleton, ou `null` se não houver nenhum utilizável.
 *
 * O `try` não é defensivo por hábito: `getSupabaseClient()` valida a
 * configuração e LANÇA quando `VITE_SUPABASE_URL` está malformada (o erro
 * existe para dizer qual variável está mal, e é útil). Deixar essa excepção
 * subir daqui transformaria uma configuração torta numa sincronização que nem
 * chega a tentar — que é o oposto do que este caminho deve fazer: sem cliente
 * partilhado, cria-se um local e segue-se.
 */
function sharedSupabaseClient(): ReturnType<typeof getSupabaseClient> {
  try {
    return getSupabaseClient();
  } catch {
    return null;
  }
}

function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && anonKey ? { url, anonKey } : null;
}

export async function runSync(store: AppStore, user?: SessionUser | null): Promise<SyncSummary> {
  const config = supabaseConfig();
  const demo = !config || Boolean(user?.demo);
  try {
    const outbox = store.asOutboxSource();
    // CLIENT-02: passar o singleton. Antes, cada ciclo de sync construía um
    // gateway novo e cada gateway chamava `createClient` — uma instância de
    // GoTrueClient por ciclo, sobre a mesma chave de sessão.
    const shared = sharedSupabaseClient();
    const gateway: CloudGateway = !demo && config
      ? createSupabaseGateway({
        url: config.url,
        anonKey: config.anonKey,
        accessToken: user?.accessToken,
        ...(shared ? { client: shared } : {}),
      })
      : new DemoGateway();
    const engine = new SyncEngine(outbox, gateway);
    const result = await engine.runOnce();

    // MEDIA-04: a primeira mensagem de erro viaja até à UI (lastSync) — até
    // aqui as falhas de flush existiam só no objeto de retorno e morriam
    // ignoradas. SYNC-ERR-01: viaja TRADUZIDA; o original fica no diagnóstico.
    const friendly = friendlySyncError(result.errors[0]?.message);
    if (friendly) {
      console.error("[sync] falha ao enviar entrada do outbox:", friendly.detail);
    }

    return {
      sent: result.sent,
      failed: result.failed,
      demo,
      ...(friendly ? { error: friendly.message, errorKind: friendly.kind } : {}),
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const friendly = friendlySyncError(raw);
    console.error("[sync] ciclo de sincronização falhou:", raw);
    return {
      sent: 0,
      failed: 0,
      demo,
      ...(friendly ? { error: friendly.message, errorKind: friendly.kind } : {}),
    };
  }
}

/** Lock para evitar ciclos concorrentes de sincronização */
let isSyncing = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Aplica `lastSync` no appState apenas se o utilizador ativo não mudou
 * (nem fez logout) enquanto o ciclo de sincronização decorria (P2-1).
 */
function applyLastSyncIfSameUser(
  getUser: () => SessionUser | null,
  cycleUserId: string | null,
  summary: SyncSummary,
): void {
  if ((getUser()?.id ?? null) !== cycleUserId) return;
  void import("./appState").then(({ useAppStore }) => {
    if ((getUser()?.id ?? null) !== cycleUserId) return;
    const state = useAppStore.getState();
    if ("user" in state && (state.user?.id ?? null) !== cycleUserId) return;
    state.setLastSync({
      sent: summary.sent,
      failed: summary.failed,
      error: summary.error,
    });
  });
}

/**
 * Dispara uma sincronização debounced após mutações locais (Fase 5).
 * Agrupa chamadas num intervalo configurável (padrão 2000ms) para evitar
 * sobrecarga de requisições à cloud durante digitação ou alterações rápidas.
 */
export function triggerDebouncedSync(
  store: AppStore,
  getUser: () => SessionUser | null,
  delayMs = 2000,
): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  debounceTimer = setTimeout(async () => {
    debounceTimer = null;
    if (isSyncing || store.outboxCount === 0) return;

    isSyncing = true;
    try {
      const user = getUser();
      const cycleUserId = user?.id ?? null;
      const summary = await runSync(store, user);
      applyLastSyncIfSameUser(getUser, cycleUserId, summary);
    } catch {
      // Falhas no auto-sync nunca quebram a UI
    } finally {
      isSyncing = false;
    }
  }, delayMs);
}

/**
 * Inicia o ciclo de sincronização automática (Fase 5).
 * 1. Ouve adições no outbox da store e dispara sync debounced imediato (2s).
 * 2. Mantém um timer de verificação periódica a cada `intervalMs` (padrão 60s).
 * Devolve uma função de cleanup para o useEffect do React.
 */
export function startAutoSync(
  store: AppStore,
  getUser: () => SessionUser | null,
  intervalMs = 60_000,
): () => void {
  // 1. Reage a cada mutação enfileirada no outbox
  const unsubOutbox = store.subscribeOutbox(() => {
    triggerDebouncedSync(store, getUser, 2000);
  });
  if (store.outboxCount > 0) {
    triggerDebouncedSync(store, getUser, 0);
  }

  // 2. Ciclo periódico de segurança (a cada 60s)
  const timer = setInterval(async () => {
    if (isSyncing || store.outboxCount === 0) return;
    isSyncing = true;
    try {
      const user = getUser();
      const cycleUserId = user?.id ?? null;
      const summary = await runSync(store, user);
      applyLastSyncIfSameUser(getUser, cycleUserId, summary);
    } catch {
      // Ignora falhas periódicas silenciosas
    } finally {
      isSyncing = false;
    }
  }, intervalMs);

  return () => {
    unsubOutbox();
    clearInterval(timer);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };
}

